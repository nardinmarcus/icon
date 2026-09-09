import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { arch, cpus, platform, release, totalmem } from 'node:os'
import path from 'node:path'
import { expect, test, type Browser, type BrowserContext, type Download, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { performanceMetricNames } from '../../src/performance/metrics'

const BASE_URL = 'http://127.0.0.1:4187'
const COLD_SAMPLES = 10
const IMPORT_SAMPLES = 10
const PREVIEW_CONTEXTS = 5
const PREVIEW_SAMPLES_PER_CONTEXT = 10
const EXPORT_SAMPLES = 50
const VIEWPORT = { width: 1440, height: 900 }
const FIXTURE_PATH = path.join(process.cwd(), 'tests/e2e/fixtures/path-only.svg')

type Measurement = Readonly<{
  samples: readonly number[]
  medianMs: number
  p95Ms: number
  maxMs: number
}>

function nearestRank(samples: readonly number[], percentile: number): number {
  const sorted = [...samples].sort((left, right) => left - right)
  return sorted[Math.max(0, Math.ceil(percentile * sorted.length) - 1)]
}

function summarize(samples: readonly number[]): Measurement {
  return {
    samples: samples.map((sample) => Number(sample.toFixed(2))),
    medianMs: Number(nearestRank(samples, 0.5).toFixed(2)),
    p95Ms: Number(nearestRank(samples, 0.95).toFixed(2)),
    maxMs: Number(Math.max(...samples).toFixed(2)),
  }
}

async function sourceSnapshot(): Promise<Readonly<{ gitHead: string | null; digest: string; fileCount: number }>> {
  const listing = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: process.cwd(),
    encoding: 'buffer',
  })
  if (listing.status !== 0) throw new Error(listing.stderr.toString('utf8'))
  const files = listing.stdout.toString('utf8').split('\0')
    .filter((relativePath) => (
      relativePath
      && relativePath !== 'tasks/slice5b-performance-baseline.md'
      && !relativePath.startsWith('tasks/release-evidence/')
    ))
    .sort()
  const hash = createHash('sha256')
  for (const relativePath of files) {
    hash.update(relativePath).update('\0')
    hash.update(await readFile(path.join(process.cwd(), relativePath))).update('\0')
  }
  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: process.cwd(), encoding: 'utf8' })
  return {
    gitHead: revision.status === 0 ? revision.stdout.trim() : null,
    digest: `sha256-${hash.digest('hex')}`,
    fileCount: files.length,
  }
}

function verifiedReleaseCandidateId(): string | null {
  const verification = spawnSync(process.execPath, ['scripts/release-candidate.mjs', 'verify'], {
    cwd: process.cwd(),
    encoding: 'utf8',
  })
  if (verification.status !== 0) {
    if (process.env.ICON_RELEASE_CANDIDATE_ID) {
      throw new Error(`Release candidate verification failed: ${verification.stderr.trim()}`)
    }
    return null
  }
  const result = JSON.parse(verification.stdout) as { candidateId?: unknown }
  if (typeof result.candidateId !== 'string' || !/^sha256-[0-9a-f]{64}$/.test(result.candidateId)) {
    throw new Error('Release candidate verification returned an invalid candidate ID.')
  }
  if (
    process.env.ICON_RELEASE_CANDIDATE_ID
    && process.env.ICON_RELEASE_CANDIDATE_ID !== result.candidateId
  ) {
    throw new Error('Performance run candidate ID differs from the verified repository candidate.')
  }
  return result.candidateId
}

async function metric(page: Page, name: string): Promise<number> {
  await page.waitForFunction((metricName) => (
    performance.getEntriesByName(metricName, 'measure').length === 1
  ), name)
  return page.evaluate((metricName) => (
    performance.getEntriesByName(metricName, 'measure')[0]?.duration ?? Number.NaN
  ), name)
}

async function clearMetric(page: Page, name: string): Promise<void> {
  await page.evaluate((metricName) => performance.clearMeasures(metricName), name)
}

async function freshPage(browser: Browser): Promise<Readonly<{
  context: BrowserContext
  page: Page
  shellDuration: number
}>> {
  const context = await browser.newContext({ baseURL: BASE_URL, viewport: VIEWPORT })
  const page = await context.newPage()
  const response = await page.goto('/', { waitUntil: 'domcontentloaded' })
  expect(response).not.toBeNull()
  expect(response?.fromServiceWorker()).toBe(false)
  await expect(page.getByRole('heading', { name: 'Icon workbench' })).toBeVisible()
  const shellDuration = await metric(page, performanceMetricNames.shellReady)
  expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(false)
  return { context, page, shellDuration }
}

async function importSource(page: Page): Promise<number> {
  await clearMetric(page, performanceMetricNames.pathOnlyImport)
  await page.getByLabel('Choose source image').setInputFiles(FIXTURE_PATH)
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('path-only')
  await expect(page.getByRole('slider', { name: 'Foreground scale', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
  for (const target of ['Android', 'iOS', 'Web']) {
    await expect(page.getByRole('checkbox', { name: `Include ${target} in Preview and Download` })).toBeChecked()
  }
  return metric(page, performanceMetricNames.pathOnlyImport)
}

async function downloadBytes(download: Download): Promise<Buffer> {
  const stream = await download.createReadStream()
  if (!stream) throw new Error('Download stream is unavailable.')
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

// Downloads one product ZIP through the current Download Review confirmation
// flow (mirrors tests/e2e/helpers/download-flow.ts): 'Download ZIP' opens the
// Download targets scope dialog, the Compile action opens the immutable
// Download Review, and 'Confirm & Download' delivers the attempt. The default
// fixture produces no Doctor warnings; an unexpected warning review fails
// closed instead of silently accepting a drifted export.
async function downloadDefaultZip(page: Page): Promise<Download> {
  // Maintainer decision 2026-09-02 (issue #204): the frozen default-export
  // contract is extended to include macOS. macOS is an opt-in Supported Target,
  // so the export flow enables it before compiling the recounted artifact set.
  await page.getByRole('checkbox', { name: 'Include macOS in Preview and Download' }).check()
  await expect(page.getByRole('checkbox', { name: 'Include macOS in Preview and Download' })).toBeChecked()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download ZIP' }).click()
  const scope = page.getByRole('dialog', { name: 'Download targets' })
  await scope.getByRole('button', { name: /^Compile/ }).click()
  const review = page.getByRole('dialog', { name: 'Download Review' })
  await review.getByRole('button', { name: 'Confirm & Download' }).click()
  const reviewButtons = page.getByRole('button', { name: /^Review warning:/ })
  const outcome = await Promise.race([
    downloadPromise.then(() => 'download' as const),
    reviewButtons.first().waitFor().then(() => 'review' as const).catch(() => 'pending' as const),
  ])
  if (outcome === 'review') {
    throw new Error('The default export produced an unexpected Doctor warning review.')
  }
  return downloadPromise
}

function assertDefaultExport(bytes: Buffer): void {
  const entries = unzipSync(bytes)
  const reportBytes = entries['icon-doctor.json']
  expect(reportBytes).toBeDefined()
  const report = JSON.parse(new TextDecoder().decode(reportBytes)) as {
    status: string
    artifacts: Array<{ target: string }>
  }
  expect(report.status).toBe('passed')
  // Recounted Every Enabled Target artifact set including macOS (issue #204,
  // maintainer decision 2026-09-02): previous android/ios/web set of 28 plus
  // macOS's 12 files (10 raster PNGs + Contents.json + README) = 40 artifacts
  // across ['android','ios','macos','web']; ZIP entries + icon-doctor.json = 41.
  expect(report.artifacts).toHaveLength(40)
  expect([...new Set(report.artifacts.map((artifact) => artifact.target))].sort()).toEqual(['android', 'ios', 'macos', 'web'])
  expect(Object.keys(entries)).toHaveLength(41)
}

test('meets the frozen production performance budgets', async ({ browser }) => {
  test.slow()
  const releaseCandidateId = verifiedReleaseCandidateId()
  const sourceBefore = await sourceSnapshot()

  const coldShellSamples: number[] = []
  for (let index = 0; index < COLD_SAMPLES; index += 1) {
    const run = await freshPage(browser)
    coldShellSamples.push(run.shellDuration)
    await run.context.close()
  }

  const importSamples: number[] = []
  for (let index = 0; index < IMPORT_SAMPLES; index += 1) {
    const run = await freshPage(browser)
    importSamples.push(await importSource(run.page))
    await run.context.close()
  }

  const previewSamples: number[] = []
  for (let contextIndex = 0; contextIndex < PREVIEW_CONTEXTS; contextIndex += 1) {
    const run = await freshPage(browser)
    await importSource(run.page)
    const scale = run.page.getByRole('slider', { name: 'Foreground scale', exact: true })
    for (let sampleIndex = 0; sampleIndex < PREVIEW_SAMPLES_PER_CONTEXT; sampleIndex += 1) {
      await clearMetric(run.page, performanceMetricNames.previewResponse)
      await scale.fill(sampleIndex % 2 === 0 ? '0.81' : '0.82')
      previewSamples.push(await metric(run.page, performanceMetricNames.previewResponse))
    }
    await run.context.close()
  }

  const exportSamples: number[] = []
  for (let index = 0; index < EXPORT_SAMPLES; index += 1) {
    const run = await freshPage(browser)
    await importSource(run.page)
    await clearMetric(run.page, performanceMetricNames.defaultExport)
    const download = await downloadDefaultZip(run.page)
    exportSamples.push(await metric(run.page, performanceMetricNames.defaultExport))
    expect(download.suggestedFilename()).toMatch(/\.zip$/)
    assertDefaultExport(await downloadBytes(download))
    await download.delete()
    await run.context.close()
  }

  const sourceAfter = await sourceSnapshot()
  expect(sourceAfter).toEqual(sourceBefore)

  const report = {
    schemaVersion: 3,
    measuredAt: new Date().toISOString(),
    releaseCandidateId,
    source: 'production build; browser-native markers; fresh contexts; no Service Worker controller or cached navigation',
    sourceSnapshot: sourceBefore,
    environment: {
      os: `${platform()} ${release()}`,
      architecture: arch(),
      cpu: cpus()[0]?.model ?? 'unknown',
      logicalCpuCount: cpus().length,
      memoryGiB: Number((totalmem() / 1024 ** 3).toFixed(2)),
      node: process.version,
      browser: `Chromium ${browser.version()}`,
      headless: true,
      viewport: VIEWPORT,
      fixture: 'tests/e2e/fixtures/path-only.svg',
    },
    coldShell: summarize(coldShellSamples),
    pathOnlyImport: summarize(importSamples),
    previewResponse: summarize(previewSamples),
    defaultExport: summarize(exportSamples),
    budgets: {
      previewP95Ms: 300,
      defaultExportP95Ms: 3_000,
    },
  }

  console.log(`SLICE5B_PERFORMANCE ${JSON.stringify(report)}`)
  expect(report.previewResponse.p95Ms, JSON.stringify(report.previewResponse)).toBeLessThanOrEqual(300)
  expect(report.defaultExport.p95Ms, JSON.stringify(report.defaultExport)).toBeLessThanOrEqual(3_000)
})
