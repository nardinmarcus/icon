import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { release } from 'node:os'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { unzipSync } from 'fflate'
import { decodeCanonicalRgbaPng } from '../../src/export/png'
import baseline from './canonical-render.v1.json' with { type: 'json' }

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

async function downloadBytes(download: import('@playwright/test').Download): Promise<Buffer> {
  const stream = await download.createReadStream()
  if (!stream) throw new Error('Golden download stream is unavailable.')
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

test('matches the pinned canonical pixels and artifact bytes', async ({ page, browser, browserName }) => {
  expect(baseline.schemaVersion).toBe(1)
  const packageDocument = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
    devDependencies: Record<string, string>
  }
  const actualEnvironment = {
    platform: process.platform,
    architecture: process.arch,
    osRelease: release(),
    osBuild: process.platform === 'darwin'
      ? execFileSync('/usr/bin/sw_vers', ['-buildVersion'], { encoding: 'utf8' }).trim()
      : 'unsupported',
    browserName,
    browserVersion: browser.version(),
    playwrightVersion: packageDocument.devDependencies['@playwright/test'],
  }
  expect(actualEnvironment).toEqual({
    platform: baseline.environment.platform,
    architecture: baseline.environment.architecture,
    osRelease: baseline.environment.osRelease,
    osBuild: baseline.environment.osBuild,
    browserName: baseline.environment.browserName,
    browserVersion: baseline.environment.browserVersion,
    playwrightVersion: baseline.environment.playwrightVersion,
  })

  const sourcePath = path.join(process.cwd(), baseline.fixture.sourcePath)
  expect(sha256(readFileSync(sourcePath))).toBe(baseline.fixture.sourceSha256)
  expect(baseline.comparison.maxChannelDelta).toBe(0)

  await page.goto('/')
  await page.getByLabel('Choose source image').setInputFiles(sourcePath)
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('path-only')
  const preview = page.getByLabel('Rendered icon preview')
  await expect(preview).toBeVisible()
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  }))

  const previewProof = await preview.evaluate(async (node) => {
    const canvas = node as HTMLCanvasElement
    const context = canvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true })
    if (!context) throw new Error('Canonical preview canvas is unavailable.')
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height, { colorSpace: 'srgb' }).data
    const digest = await crypto.subtle.digest('SHA-256', Uint8Array.from(pixels))
    const rgbaSha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    return {
      width: canvas.width,
      height: canvas.height,
      rgbaSha256,
      colorSpace: context.getContextAttributes().colorSpace,
      deviceScaleFactor: window.devicePixelRatio,
      colorScheme: matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark',
    }
  })
  expect(page.viewportSize()).toEqual(baseline.environment.viewport)
  expect(previewProof).toEqual({
    width: baseline.fixture.size,
    height: baseline.fixture.size,
    rgbaSha256: baseline.comparison.rgbaSha256,
    colorSpace: baseline.environment.colorSpace,
    deviceScaleFactor: baseline.environment.deviceScaleFactor,
    colorScheme: baseline.environment.colorScheme,
  })
  await expect(page.getByText(`Preview · ${baseline.fixture.previewTarget[0].toUpperCase()}${baseline.fixture.previewTarget.slice(1)} / ${baseline.fixture.previewScope[0].toUpperCase()}${baseline.fixture.previewScope.slice(1)}`)).toBeVisible()

  // Download through the current Download Review confirmation flow (Download
  // targets scope -> Compile -> 'Confirm & Download'); the pinned golden bytes
  // are produced by the same deterministic delivery attempt as before.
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
    throw new Error('The golden export produced an unexpected Doctor warning review.')
  }
  const entries = unzipSync(await downloadBytes(await downloadPromise))
  const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json'])) as {
    status: string
    project: { schemaVersion: number }
  }
  expect(report).toMatchObject({
    status: 'passed',
    project: { schemaVersion: baseline.fixture.projectSchemaVersion },
  })
  const artifactSha256 = Object.fromEntries(Object.entries(entries)
    .filter(([relativePath]) => relativePath !== 'icon-doctor.json')
    .map(([relativePath, bytes]) => [relativePath, sha256(bytes)]))
  expect(artifactSha256).toEqual(baseline.artifactSha256)

  const exported = decodeCanonicalRgbaPng(entries[baseline.fixture.exportArtifact])
  expect(exported).toMatchObject({ width: baseline.fixture.size, height: baseline.fixture.size })
  expect(sha256(exported.rgba)).toBe(baseline.comparison.rgbaSha256)
  expect(sha256(exported.rgba)).toBe(previewProof.rgbaSha256)
})
