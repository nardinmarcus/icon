import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { arch, cpus, totalmem } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Download,
  type Page,
} from '@playwright/test'
import { unzipSync } from 'fflate'
import {
  artifactGalleryQualificationGlobalNames,
  performanceMetricNames,
  type ArtifactGalleryMeasureDetail,
  type ArtifactGalleryQualificationSnapshot,
  type DeliveryAttemptDiagnosticsSnapshot,
} from '../../src/performance/metrics'
import { projectFileV11Schema, type ProjectFileV11 } from '../../src/project-file/schema'
import {
  assertNoArtifactGalleryRetainingPaths,
  inspectArtifactGalleryHeapSnapshot,
  takeChromiumHeapSnapshot,
  type ArtifactGalleryHeapInspection,
} from './helpers/chromium-heap-snapshot'

const BASE_URL = 'http://127.0.0.1:4187'
const VIEWPORT = Object.freeze({ width: 1440, height: 900 })
const FIXTURE_PATH = path.join(
  process.cwd(),
  'fixtures/sample-projects/android-toolchain/play_store_512.png',
)
const RAW_FIXTURE_BYTES = 9_424
const RAW_FIXTURE_SHA256 = '694c2c3338beca8977d1b63d7fa50f7d0f0372a3c7c39b990c748c10263dbeff'
const NORMALIZED_FIXTURE_BYTES = 7_423
const NORMALIZED_FIXTURE_SHA256 = 'e4ad0d7a36edb1c118f37a665c3ab215c96975c45ef17a46103bb0ef4b50fa3f'
const WARMUPS_PER_COHORT = 3
const MEASURED_SAMPLES_PER_COHORT = 20
const NON_PAYLOAD_ALLOWANCE = 65_536
const PROJECT_MEDIA_TYPE = 'application/vnd.icon-project+zip'
// Maintainer decision 2026-09-02 (issue #204): the frozen contract is extended to
// include macOS. Raster recount for the frozen treatment template:
// android 26 + ios 3 + web 7 + macos 10 = 46 delivery-attributed raster renders.
const EXPECTED_RASTERS = Object.freeze({ baseline: 26, treatment: 46 })
const EXPECTED_TARGETS = Object.freeze({ baseline: 1, treatment: 4 })
const METRIC_NAMES = Object.freeze({
  active: performanceMetricNames.artifactGalleryActiveTargetPrepare,
  all: performanceMetricNames.artifactGalleryAllTargetsPrepare,
  preview: performanceMetricNames.artifactGalleryCompletedPreviewVisible,
  selection: performanceMetricNames.artifactGallerySelectionPaint,
  cancel: performanceMetricNames.artifactGalleryCancelSettle,
})

type Cohort = 'baseline' | 'treatment'
type QualificationCohort = Cohort | 'audit' | 'cancel' | 'heap'
type QualificationContext = Readonly<{
  schemaVersion: 1
  cohort: QualificationCohort
  sampleIndex: number
}>
type CorrelatedMeasure = Readonly<{
  name: string
  duration: number
  startTime: number
  detail: ArtifactGalleryMeasureDetail & QualificationContext
}>
type GalleryOwner = ArtifactGalleryQualificationSnapshot['gallery']['owners'][number]
type GalleryEvent = ArtifactGalleryQualificationSnapshot['gallery']['events'][number]
type ArtifactMetadata = Readonly<{
  artifactIdentity: string
  archivePath: string
  mediaType: string
  byteLength: number
  sha256: string
  previewUrl: string
  fetchedByteLength: number
  fetchedSha256: string
}>
type AuditedTemplate = Readonly<{
  cohort: Cohort
  bytes: Buffer
  document: ProjectFileV11
  noneProjectIdentity: string
  measuredProjectIdentity: string
}>
type AuditedTemplates = Readonly<{
  baseline: AuditedTemplate
  treatment: AuditedTemplate
}>
type GallerySteadyEvidence = Readonly<{
  metadata: ArtifactMetadata
  owner: GalleryOwner
  snapshot: ArtifactGalleryQualificationSnapshot
}>
type SelectionEvidence = Readonly<{
  measures: readonly CorrelatedMeasure[]
  selectedArtifacts: readonly ArtifactMetadata[]
  rasterStartedBefore: number
  rasterStartedAfter: number
  startingLeaseId: string
  events: readonly GalleryEvent[]
  finalSnapshot: ArtifactGalleryQualificationSnapshot
}>
type SampleResult = Readonly<{
  cohort: Cohort
  sampleIndex: number
  measures: Readonly<{
    active: readonly CorrelatedMeasure[]
    all: readonly CorrelatedMeasure[]
    preview: readonly CorrelatedMeasure[]
  }>
  attempt: DeliveryAttemptDiagnosticsSnapshot
  steady: GallerySteadyEvidence
  selection?: SelectionEvidence
}>
type CancelEvidence = Readonly<{
  measures: readonly CorrelatedMeasure[]
  heldAttempt: DeliveryAttemptDiagnosticsSnapshot
  settledAttempt: DeliveryAttemptDiagnosticsSnapshot
  finalSnapshot: ArtifactGalleryQualificationSnapshot
}>

function run(command: string, args: readonly string[]): string {
  const result = spawnSync(command, args, { cwd: process.cwd(), encoding: 'utf8' })
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed: ${result.stderr.trim()}`)
  }
  return result.stdout.trim()
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function nearestRank(samples: readonly number[], percentile: number): number {
  if (samples.length === 0) throw new Error('Cannot summarize an empty performance cohort.')
  const sorted = [...samples].sort((left, right) => left - right)
  return sorted[Math.max(0, Math.ceil(percentile * sorted.length) - 1)]
}

function summary(samples: readonly number[]) {
  return Object.freeze({
    samples: samples.map((sample) => Number(sample.toFixed(2))),
    p50Ms: Number(nearestRank(samples, 0.5).toFixed(2)),
    p95Ms: Number(nearestRank(samples, 0.95).toFixed(2)),
    maxMs: Number(Math.max(...samples).toFixed(2)),
  })
}

async function downloadBytes(download: Download): Promise<Buffer> {
  const stream = await download.createReadStream()
  if (!stream) throw new Error('Download stream is unavailable.')
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

async function openFileMenu(page: Page): Promise<void> {
  const menu = page.locator('details').filter({ has: page.getByText('File', { exact: true }) })
  if (!(await menu.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await menu.locator('summary').click()
  }
}

async function saveProject(page: Page): Promise<Buffer> {
  await openFileMenu(page)
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save Project' }).click()
  const download = await pending
  const bytes = await downloadBytes(download)
  await download.delete()
  await expect(page.getByRole('status')).toContainText('Saved')
  return bytes
}

async function configureQualificationPage(
  page: Page,
  context: QualificationContext,
): Promise<void> {
  await page.addInitScript(({ configName, value }) => {
    Object.defineProperty(window, configName, {
      configurable: true,
      value: Object.freeze(value),
    })
  }, { configName: artifactGalleryQualificationGlobalNames.config, value: context })
  await page.route('https://api.iconify.design/**', (route) => route.abort('blockedbyclient'))
}

async function freshPage(
  browser: Browser,
  context: QualificationContext,
): Promise<Readonly<{ browserContext: BrowserContext; page: Page }>> {
  const browserContext = await browser.newContext({
    baseURL: BASE_URL,
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    serviceWorkers: 'block',
  })
  const page = await browserContext.newPage()
  await configureQualificationPage(page, context)
  const response = await page.goto('/', { waitUntil: 'domcontentloaded' })
  expect(response).not.toBeNull()
  expect(response?.fromServiceWorker()).toBe(false)
  await expect(page.getByRole('heading', { name: 'Icon workbench' })).toBeVisible()
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull()
  expect(await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
    deviceScaleFactor: window.devicePixelRatio,
  }))).toEqual({ ...VIEWPORT, deviceScaleFactor: 1 })
  return { browserContext, page }
}

async function diagnostics(page: Page): Promise<ArtifactGalleryQualificationSnapshot> {
  return page.evaluate((bridgeName) => {
    const bridge = (window as typeof window & Record<string, unknown>)[bridgeName] as
      | Readonly<{ snapshot(): ArtifactGalleryQualificationSnapshot }>
      | undefined
    if (!bridge) throw new Error('Artifact Gallery qualification bridge is unavailable.')
    return bridge.snapshot()
  }, artifactGalleryQualificationGlobalNames.bridge)
}

// Attempt-3 rebind (R3, from the terminal attempt-2 record): the product styles
// the native Effect radios visually hidden (`.effectOption input`: 1px +
// `clip-path: inset(50%)`, selection styled via `:has(input:checked)`), so the
// actionable target is the label text — mirroring
// tests/e2e/artifact-gallery.spec.ts. `toBeChecked` reads the live property and
// works on the hidden input, keeping the action verified.
async function selectForegroundEffect(page: Page, effect: 'None' | 'Drop Shadow'): Promise<void> {
  await page.getByRole('group', { name: 'Effect' }).getByText(effect, { exact: true }).click()
  await expect(page.getByRole('radio', { name: effect, exact: true })).toBeChecked()
}

async function waitForPrepared(page: Page): Promise<void> {
  const gallery = page.getByRole('region', { name: 'Artifact Gallery' })
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
  // Maintainer decision 2026-09-02 (issue #204): Doctor state 'reviewing' is a
  // legitimate observation at this point for the frozen fixture (its warnings are
  // real product behavior); the Gallery observation point accepts it without
  // changing any threshold, golden, or timeout.
  await expect(gallery).toHaveAttribute('data-doctor-state', /^(?:prepared|reviewing)$/)
  await expect(gallery).toHaveAttribute('data-attempt-id', /^delivery-attempt-/)
}

function latestAttempt(snapshot: ArtifactGalleryQualificationSnapshot): DeliveryAttemptDiagnosticsSnapshot | undefined {
  return [...snapshot.attempts].sort((left, right) => right.generation - left.generation)[0]
}

async function currentAttempt(page: Page): Promise<DeliveryAttemptDiagnosticsSnapshot> {
  await expect.poll(async () => (await diagnostics(page)).attempts.length).toBeGreaterThan(0)
  const galleryAttemptId = await page.getByRole('region', { name: 'Artifact Gallery' }).getAttribute('data-attempt-id')
  const candidates = (await diagnostics(page)).attempts
    .filter(({ attemptId }) => attemptId === galleryAttemptId)
    .sort((left, right) => right.generation - left.generation)
  const attempt = candidates[0]
  if (!attempt) throw new Error(`No diagnostics match the current Gallery attempt ${galleryAttemptId ?? '<missing>'}.`)
  return attempt
}

async function mutateProjectAndWait(
  page: Page,
  mutation: () => Promise<void>,
): Promise<DeliveryAttemptDiagnosticsSnapshot> {
  const before = latestAttempt(await diagnostics(page))?.generation ?? 0
  await mutation()
  await expect.poll(async () => latestAttempt(await diagnostics(page))?.generation ?? 0).toBeGreaterThan(before)
  await waitForPrepared(page)
  return currentAttempt(page)
}

async function settleFrames(page: Page, count = 4): Promise<void> {
  await page.evaluate(async (frames) => {
    for (let index = 0; index < frames; index += 1) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    }
  }, count)
}

function parseProjectArchive(bytes: Buffer): Readonly<{
  document: ProjectFileV11
  entries: Readonly<Record<string, Uint8Array>>
}> {
  const entries = unzipSync(bytes)
  expect(Object.keys(entries).sort()).toEqual([
    'assets/background.png',
    'assets/source.png',
    'project.json',
  ])
  const projectJson = entries['project.json']
  if (!projectJson) throw new Error('Saved project has no project.json.')
  const document = projectFileV11Schema.parse(JSON.parse(new TextDecoder().decode(projectJson)))
  return Object.freeze({ document, entries })
}

function expectFrozenDocument(
  document: ProjectFileV11,
  entries: Readonly<Record<string, Uint8Array>>,
  cohort: Cohort,
  effect: 'none' | 'drop-shadow',
): void {
  expect(document.schemaVersion).toBe(11)
  expect(document.name).toBe('play_store_512')
  expect(document.sourceOrigin).toEqual({ kind: 'upload' })
  expect(document.enabledTargets).toEqual(cohort === 'treatment' ? ['android', 'ios', 'web', 'macos'] : ['android'])
  expect(document.enabledTargets).not.toContain('windows-win32')
  if (document.source.kind !== 'raster') throw new Error('Audited source is not the frozen raster input.')
  expect(document.source).toMatchObject({
    name: 'play_store_512',
    originalByteLength: RAW_FIXTURE_BYTES,
    originalMediaType: 'image/png',
    width: 512,
    height: 512,
    asset: {
      path: 'assets/source.png',
      mediaType: 'image/png',
      byteLength: NORMALIZED_FIXTURE_BYTES,
      sha256: NORMALIZED_FIXTURE_SHA256,
    },
  })
  expect(document.recipe.foreground).toEqual({
    scale: 48 / 66,
    positionX: 0,
    positionY: 0,
    padding: 0,
    trim: false,
    effect,
  })
  if (document.recipe.background.kind !== 'image') {
    throw new Error('Audited background is not the frozen image background.')
  }
  expect(document.recipe.background).toMatchObject({
    kind: 'image',
    fit: 'cover',
    positionX: 0,
    positionY: 0,
    image: {
      name: 'play_store_512',
      originalByteLength: RAW_FIXTURE_BYTES,
      originalMediaType: 'image/png',
      width: 512,
      height: 512,
      asset: {
        path: 'assets/background.png',
        mediaType: 'image/png',
        byteLength: NORMALIZED_FIXTURE_BYTES,
        sha256: NORMALIZED_FIXTURE_SHA256,
      },
    },
  })
  expect(document.overrides).toEqual({
    ios: {
      appearances: {
        dark: {
          enabled: true,
          recipe: {
            background: {
              kind: 'solid',
              color: { red: 0, green: 0, blue: 0, alpha: 0 },
            },
          },
        },
        tinted: { enabled: true, recipe: {} },
      },
    },
  })
  expect(document.notices).toEqual([])
  expect(document.appliedRecipePreset).toBeUndefined()
  const sourceBytes = entries['assets/source.png']
  const backgroundBytes = entries['assets/background.png']
  if (!sourceBytes || !backgroundBytes) throw new Error('Saved project is missing a normalized image asset.')
  expect(sourceBytes.byteLength).toBe(NORMALIZED_FIXTURE_BYTES)
  expect(backgroundBytes.byteLength).toBe(NORMALIZED_FIXTURE_BYTES)
  expect(sha256(sourceBytes)).toBe(NORMALIZED_FIXTURE_SHA256)
  expect(sha256(backgroundBytes)).toBe(NORMALIZED_FIXTURE_SHA256)
  expect(sourceBytes).toEqual(backgroundBytes)
}

async function auditCurrentProject(
  page: Page,
  cohort: Cohort,
  effect: 'none' | 'drop-shadow',
): Promise<Readonly<{
  bytes: Buffer
  document: ProjectFileV11
  projectIdentity: string
}>> {
  await waitForPrepared(page)
  await expect(page.getByRole('group', { name: 'Current source' }))
    .toHaveAttribute('data-source-alpha-bounds', '0,0,512,512')
  const attempt = await currentAttempt(page)
  const bytes = await saveProject(page)
  const archive = parseProjectArchive(bytes)
  expectFrozenDocument(archive.document, archive.entries, cohort, effect)
  expect(attempt.manifest?.isFinal).toBe(true)
  return Object.freeze({ bytes, document: archive.document, projectIdentity: attempt.projectIdentity })
}

// Attempt-4 rebind (R4, from the terminal attempt-3 record): schema v10
// persists per-enabled-target fixtureBaselines in the saved project document,
// so cohorts with different enabled targets legitimately differ in that field
// (and in enabledTargets itself). The cross-cohort assertion keeps its intent —
// every non-target-scoped field is identical between cohorts — by comparing
// documents modulo those two target-scoped fields. Within-cohort effect-only
// deltas remain pinned by expectOnlyForegroundEffectChanged, and each
// document's exact enabledTargets list is pinned by expectFrozenDocument.
function documentModuloTargetScopedState(document: ProjectFileV11): Omit<ProjectFileV10, 'enabledTargets' | 'fixtureBaselines'> {
  const { enabledTargets, fixtureBaselines, ...rest } = document
  void enabledTargets
  void fixtureBaselines
  return rest
}

function expectOnlyForegroundEffectChanged(
  noneDocument: ProjectFileV10,
  dropShadowDocument: ProjectFileV10,
): void {
  expect(dropShadowDocument).toEqual({
    ...noneDocument,
    recipe: {
      ...noneDocument.recipe,
      foreground: { ...noneDocument.recipe.foreground, effect: 'drop-shadow' },
    },
  })
}

async function configureFrozenTreatment(page: Page): Promise<void> {
  await page.getByLabel('Choose source image').setInputFiles(FIXTURE_PATH)
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('play_store_512')
  await page.getByLabel('Choose background image').setInputFiles(FIXTURE_PATH)
  await expect(page.getByRole('button', { name: 'Image', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Cover', exact: true })).toHaveAttribute('aria-pressed', 'true')
  for (const target of ['Android', 'iOS', 'Web']) {
    await expect(page.getByRole('checkbox', { name: `Include ${target} in Preview and Download` })).toBeChecked()
  }
  // Attempt-2 fix (R1, from the terminal attempt-1 record): macOS is opt-in, so
  // including it in the frozen treatment is an ACTION — check the box before
  // asserting it (mirrors mvp-budget's proven downloadDefaultZip flow).
  await page.getByRole('checkbox', { name: 'Include macOS in Preview and Download' }).check()
  for (const target of ['Android', 'iOS', 'Web', 'macOS']) {
    await expect(page.getByRole('checkbox', { name: `Include ${target} in Preview and Download` })).toBeChecked()
  }
  await waitForPrepared(page)

  await page.getByRole('button', { name: 'Customize iOS' }).click()
  const scopes = page.getByRole('group', { name: 'iOS override scope' })
  await scopes.getByRole('button', { name: 'Dark' }).click()
  await page.getByRole('button', { name: 'Enable iOS Dark appearance' }).click()
  await page.getByRole('button', { name: 'Solid', exact: true }).click()
  await page.getByLabel('Background color').fill('#000000')
  await expect(page.getByLabel('Background hex value')).toHaveValue('#000000')
  await page.getByRole('button', { name: 'Use transparent background' }).click()
  await scopes.getByRole('button', { name: 'Tinted' }).click()
  const beforeTinted = latestAttempt(await diagnostics(page))?.generation ?? 0
  await page.getByRole('button', { name: 'Enable iOS Tinted appearance' }).click()
  await page.getByRole('button', { name: 'Preview Android' }).click()

  await expect.poll(async () => latestAttempt(await diagnostics(page))?.generation ?? 0)
    .toBeGreaterThan(beforeTinted)
  await waitForPrepared(page)
  await expect(page.getByRole('radio', { name: 'None', exact: true })).toBeChecked()
  await expect(page.getByRole('button', { name: 'Preview Android' })).toHaveAttribute('aria-pressed', 'true')
}

async function buildAuditedTemplates(browser: Browser): Promise<AuditedTemplates> {
  const rawFixture = await readFile(FIXTURE_PATH)
  expect(rawFixture.byteLength).toBe(RAW_FIXTURE_BYTES)
  expect(sha256(rawFixture)).toBe(RAW_FIXTURE_SHA256)

  const setup = await freshPage(browser, { schemaVersion: 1, cohort: 'audit', sampleIndex: -1 })
  try {
    await configureFrozenTreatment(setup.page)
    const treatmentNone = await auditCurrentProject(setup.page, 'treatment', 'none')
    const treatmentDrop = await mutateProjectAndWait(setup.page, async () => {
      await selectForegroundEffect(setup.page, 'Drop Shadow')
    }).then(async () => auditCurrentProject(setup.page, 'treatment', 'drop-shadow'))
    expectOnlyForegroundEffectChanged(treatmentNone.document, treatmentDrop.document)

    const treatmentRestored = await mutateProjectAndWait(setup.page, async () => {
      await selectForegroundEffect(setup.page, 'None')
    })
    expect(treatmentRestored.projectIdentity).toBe(treatmentNone.projectIdentity)

    const treatmentGeneration = treatmentRestored.generation
    await setup.page.getByRole('checkbox', { name: 'Include iOS in Preview and Download' }).uncheck()
    await expect.poll(async () => latestAttempt(await diagnostics(setup.page))?.generation ?? 0)
      .toBeGreaterThan(treatmentGeneration)
    await waitForPrepared(setup.page)
    const iosDisabledGeneration = (await currentAttempt(setup.page)).generation
    await setup.page.getByRole('checkbox', { name: 'Include Web in Preview and Download' }).uncheck()
    await expect.poll(async () => latestAttempt(await diagnostics(setup.page))?.generation ?? 0)
      .toBeGreaterThan(iosDisabledGeneration)
    await waitForPrepared(setup.page)
    const webDisabledGeneration = (await currentAttempt(setup.page)).generation
    await setup.page.getByRole('checkbox', { name: 'Include macOS in Preview and Download' }).uncheck()
    await expect.poll(async () => latestAttempt(await diagnostics(setup.page))?.generation ?? 0)
      .toBeGreaterThan(webDisabledGeneration)
    await waitForPrepared(setup.page)

    const baselineNone = await auditCurrentProject(setup.page, 'baseline', 'none')
    const baselineDrop = await mutateProjectAndWait(setup.page, async () => {
      await selectForegroundEffect(setup.page, 'Drop Shadow')
    }).then(async () => auditCurrentProject(setup.page, 'baseline', 'drop-shadow'))
    expectOnlyForegroundEffectChanged(baselineNone.document, baselineDrop.document)

    expect(documentModuloTargetScopedState(baselineNone.document))
      .toEqual(documentModuloTargetScopedState(treatmentNone.document))
    expect(documentModuloTargetScopedState(baselineDrop.document))
      .toEqual(documentModuloTargetScopedState(treatmentDrop.document))

    return Object.freeze({
      treatment: Object.freeze({
        cohort: 'treatment',
        bytes: treatmentNone.bytes,
        document: treatmentNone.document,
        noneProjectIdentity: treatmentNone.projectIdentity,
        measuredProjectIdentity: treatmentDrop.projectIdentity,
      }),
      baseline: Object.freeze({
        cohort: 'baseline',
        bytes: baselineNone.bytes,
        document: baselineNone.document,
        noneProjectIdentity: baselineNone.projectIdentity,
        measuredProjectIdentity: baselineDrop.projectIdentity,
      }),
    })
  } finally {
    await setup.browserContext.close()
  }
}

async function openAuditedTemplate(page: Page, template: AuditedTemplate): Promise<DeliveryAttemptDiagnosticsSnapshot> {
  await page.getByLabel('Open Project').setInputFiles({
    name: `${template.cohort}.icon-project`,
    mimeType: PROJECT_MEDIA_TYPE,
    buffer: template.bytes,
  })
  await waitForPrepared(page)
  await expect(page.getByRole('radio', { name: 'None', exact: true })).toBeChecked()
  await expect(page.getByRole('button', { name: 'Preview Android' })).toHaveAttribute('aria-pressed', 'true')
  for (const target of ['Android', 'iOS', 'Web', 'macOS']) {
    const checkbox = page.getByRole('checkbox', { name: `Include ${target} in Preview and Download` })
    if (template.cohort === 'treatment' || target === 'Android') await expect(checkbox).toBeChecked()
    else await expect(checkbox).not.toBeChecked()
  }
  const attempt = await currentAttempt(page)
  expect(attempt.projectIdentity).toBe(template.noneProjectIdentity)
  expect(attempt.manifest?.isFinal).toBe(true)
  return attempt
}

async function readMeasures(page: Page, name: string): Promise<readonly CorrelatedMeasure[]> {
  return page.evaluate((metricName) => performance
    .getEntriesByName(metricName, 'measure')
    .map((entry) => {
      const measure = entry as PerformanceMeasure
      return {
        name: measure.name,
        duration: measure.duration,
        startTime: measure.startTime,
        detail: measure.detail as CorrelatedMeasure['detail'],
      }
    }), name)
}

async function waitForExactMeasures(
  page: Page,
  name: string,
  count: number,
): Promise<readonly CorrelatedMeasure[]> {
  await expect.poll(async () => (await readMeasures(page, name)).length).toBe(count)
  return readMeasures(page, name)
}

async function expectNoQualificationMeasures(page: Page): Promise<void> {
  const counts = await page.evaluate((names) => Object.fromEntries(
    names.map((name) => [name, performance.getEntriesByName(name, 'measure').length]),
  ), Object.values(METRIC_NAMES))
  expect(counts).toEqual(Object.fromEntries(Object.values(METRIC_NAMES).map((name) => [name, 0])))
}

async function selectedArtifactMetadata(page: Page): Promise<ArtifactMetadata> {
  const gallery = page.getByRole('region', { name: 'Artifact Gallery' })
  const selected = gallery.locator('[role="option"][aria-selected="true"]')
  await expect(selected).toHaveCount(1)
  const metadata = await selected.evaluate((element) => {
    const item = element as HTMLElement
    return {
      artifactIdentity: item.dataset.artifactIdentity ?? '',
      archivePath: item.dataset.archivePath ?? '',
      mediaType: item.dataset.mediaType ?? '',
      byteLength: Number(item.dataset.byteLength),
      sha256: item.dataset.sha256 ?? '',
    }
  })
  const image = gallery.locator('img')
  await expect(image).toHaveCount(1)
  await expect.poll(() => image.evaluate((element) => ({
    complete: (element as HTMLImageElement).complete,
    naturalWidth: (element as HTMLImageElement).naturalWidth,
  }))).toMatchObject({ complete: true, naturalWidth: expect.any(Number) })
  const naturalWidth = await image.evaluate((element) => (element as HTMLImageElement).naturalWidth)
  expect(naturalWidth).toBeGreaterThan(0)
  const previewUrl = await image.getAttribute('src')
  if (!previewUrl?.startsWith('blob:')) throw new Error('Gallery preview has no Blob URL.')
  const fetched = await page.evaluate(async (url) => [...new Uint8Array(await (await fetch(url)).arrayBuffer())], previewUrl)
  const fetchedBytes = Uint8Array.from(fetched)
  return Object.freeze({
    ...metadata,
    previewUrl,
    fetchedByteLength: fetchedBytes.byteLength,
    fetchedSha256: sha256(fetchedBytes),
  })
}

async function waitForGalleryOwner(
  page: Page,
  generation: number,
  artifactIdentity?: string,
): Promise<GalleryOwner> {
  await expect.poll(async () => {
    const owners = (await diagnostics(page)).gallery.owners.filter((owner) => (
      owner.generation === generation
      && (!artifactIdentity || owner.artifactIdentity === artifactIdentity)
    ))
    return owners.length
  }).toBe(1)
  const owner = (await diagnostics(page)).gallery.owners.find((candidate) => (
    candidate.generation === generation
    && (!artifactIdentity || candidate.artifactIdentity === artifactIdentity)
  ))
  if (!owner) throw new Error('Expected Gallery owner disappeared after its wait boundary.')
  return owner
}

async function collectSteadyEvidence(
  page: Page,
  attempt: DeliveryAttemptDiagnosticsSnapshot,
): Promise<GallerySteadyEvidence> {
  const metadata = await selectedArtifactMetadata(page)
  const owner = await waitForGalleryOwner(page, attempt.generation, metadata.artifactIdentity)
  return Object.freeze({ metadata, owner, snapshot: await diagnostics(page) })
}

function attemptForMeasure(
  snapshot: ArtifactGalleryQualificationSnapshot,
  measure: CorrelatedMeasure | undefined,
): DeliveryAttemptDiagnosticsSnapshot {
  if (!measure) throw new Error('Cannot bind diagnostics without the active-target measure.')
  const attempt = snapshot.attempts.find(({ generation, attemptId }) => (
    generation === measure.detail.generation && attemptId === measure.detail.attemptId
  ))
  if (!attempt) throw new Error('No attempt diagnostics correlate with the active-target measure.')
  return attempt
}

async function collectSelectionEvidence(
  page: Page,
  attempt: DeliveryAttemptDiagnosticsSnapshot,
  steady: GallerySteadyEvidence,
): Promise<SelectionEvidence> {
  const startingSequence = steady.snapshot.sequence
  const selectedArtifacts: ArtifactMetadata[] = [steady.metadata]
  const rasterStartedBefore = attempt.rasters.started
  const gallery = page.getByRole('region', { name: 'Artifact Gallery' })

  await page.getByRole('button', { name: 'Preview Web' }).click()
  await expect(gallery.locator('header code')).toHaveText('web')
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
  await settleFrames(page)
  selectedArtifacts.push(await selectedArtifactMetadata(page))
  await waitForGalleryOwner(page, attempt.generation, selectedArtifacts.at(-1)?.artifactIdentity)

  await page.getByRole('button', { name: 'Preview Android' }).click()
  await expect(gallery.locator('header code')).toHaveText('android')
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
  await settleFrames(page)
  selectedArtifacts.push(await selectedArtifactMetadata(page))
  await waitForGalleryOwner(page, attempt.generation, selectedArtifacts.at(-1)?.artifactIdentity)

  const details = gallery.locator('details')
  if (!(await details.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await details.locator('summary').click()
  }
  const nextArtifact = gallery.locator(
    '[role="option"][aria-selected="false"][data-media-type^="image/"]',
  ).first()
  // Attempt-5 (R6): pin the clicked artifact by identity — the locator above
  // re-resolves after the click (the clicked option flips to aria-selected=true
  // and is excluded by its own predicate), which would make the assertion
  // unsatisfiable.
  const nextArtifactIdentity = await nextArtifact.getAttribute('data-artifact-identity')
  if (!nextArtifactIdentity) throw new Error('Next artifact identity is missing.')
  await expect(nextArtifact).toBeVisible()
  await nextArtifact.click()
  await expect(gallery.locator(`[role="option"][data-artifact-identity="${nextArtifactIdentity}"]`))
    .toHaveAttribute('aria-selected', 'true')
  await settleFrames(page)
  selectedArtifacts.push(await selectedArtifactMetadata(page))
  await waitForGalleryOwner(page, attempt.generation, selectedArtifacts.at(-1)?.artifactIdentity)

  const finalSnapshot = await diagnostics(page)
  const currentAttempt = finalSnapshot.attempts.find(({ generation }) => generation === attempt.generation)
  if (!currentAttempt) throw new Error('Treatment attempt disappeared after selection.')
  return Object.freeze({
    measures: await waitForExactMeasures(page, METRIC_NAMES.selection, 3),
    selectedArtifacts: Object.freeze(selectedArtifacts),
    rasterStartedBefore,
    rasterStartedAfter: currentAttempt.rasters.started,
    startingLeaseId: steady.owner.leaseId,
    events: Object.freeze(finalSnapshot.gallery.events.filter(({ sequence }) => sequence > startingSequence)),
    finalSnapshot,
  })
}

async function collectSample(
  browser: Browser,
  template: AuditedTemplate,
  sampleIndex: number,
): Promise<SampleResult> {
  const run = await freshPage(browser, { schemaVersion: 1, cohort: template.cohort, sampleIndex })
  try {
    const openAttempt = await openAuditedTemplate(run.page, template)
    await expectNoQualificationMeasures(run.page)
    await selectForegroundEffect(run.page, 'Drop Shadow')
    await expect.poll(async () => latestAttempt(await diagnostics(run.page))?.generation ?? 0)
      .toBeGreaterThan(openAttempt.generation)
    await waitForPrepared(run.page)
    await expect(run.page.getByRole('radio', { name: 'Drop Shadow', exact: true })).toBeChecked()
    await settleFrames(run.page)

    const active = await waitForExactMeasures(run.page, METRIC_NAMES.active, 1)
    const all = await waitForExactMeasures(run.page, METRIC_NAMES.all, 1)
    const attempt = attemptForMeasure(await diagnostics(run.page), active[0])
    const steady = await collectSteadyEvidence(run.page, attempt)
    const preview = await waitForExactMeasures(run.page, METRIC_NAMES.preview, 1)
    const selection = template.cohort === 'treatment'
      ? await collectSelectionEvidence(run.page, attempt, steady)
      : undefined
    return Object.freeze({
      cohort: template.cohort,
      sampleIndex,
      measures: Object.freeze({ active, all, preview }),
      attempt,
      steady,
      ...(selection ? { selection } : {}),
    })
  } finally {
    await run.browserContext.close()
  }
}

async function collectCancelEvidence(
  browser: Browser,
  template: AuditedTemplate,
): Promise<CancelEvidence> {
  const run = await freshPage(browser, { schemaVersion: 1, cohort: 'cancel', sampleIndex: 0 })
  try {
    const steadyAttempt = await openAuditedTemplate(run.page, template)
    await collectSteadyEvidence(run.page, steadyAttempt)
    const armed = await run.page.evaluate(({ bridgeName }) => {
      const bridge = (window as typeof window & Record<string, unknown>)[bridgeName] as
        | Readonly<{ armTargetHold(target: 'android'): boolean }>
        | undefined
      if (!bridge) throw new Error('Artifact Gallery qualification bridge is unavailable.')
      return bridge.armTargetHold('android')
    }, { bridgeName: artifactGalleryQualificationGlobalNames.bridge })
    expect(armed).toBe(true)

    await selectForegroundEffect(run.page, 'Drop Shadow')
    await expect.poll(async () => (await diagnostics(run.page)).hold.engagedTarget).toBe('android')
    const heldSnapshot = await diagnostics(run.page)
    const heldAttempt = latestAttempt(heldSnapshot)
    if (!heldAttempt || heldAttempt.generation <= steadyAttempt.generation) {
      throw new Error('Deterministic cancel hold did not bind a successor attempt.')
    }

    run.page.once('dialog', async (dialog) => dialog.accept())
    await openFileMenu(run.page)
    await run.page.getByRole('button', { name: 'Clear Project' }).click()
    await expect(run.page.getByRole('group', { name: 'Current source' })).toContainText('No source selected')
    await expect(run.page.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
    await settleFrames(run.page)
    const finalSnapshot = await diagnostics(run.page)
    const settledAttempt = finalSnapshot.attempts.find(({ generation }) => generation === heldAttempt.generation)
    if (!settledAttempt) throw new Error('Cancelled attempt diagnostics disappeared before settlement inspection.')
    return Object.freeze({
      measures: await waitForExactMeasures(run.page, METRIC_NAMES.cancel, 1),
      heldAttempt,
      settledAttempt,
      finalSnapshot,
    })
  } finally {
    await run.browserContext.close()
  }
}

function expectMeasure(
  measure: CorrelatedMeasure,
  expected: Readonly<{
    name: string
    cohort: Cohort | 'cancel'
    sampleIndex: number
    projectIdentity: string
    attempt: DeliveryAttemptDiagnosticsSnapshot
    target?: string
    operation?: 'target' | 'artifact'
    artifactIdentity?: string
  }>,
): void {
  expect(Number.isFinite(measure.duration)).toBe(true)
  expect(measure.duration).toBeGreaterThanOrEqual(0)
  expect(Number.isFinite(measure.startTime)).toBe(true)
  expect(measure.startTime).toBeGreaterThanOrEqual(0)
  expect(measure.name).toBe(expected.name)
  expect(measure.detail).toMatchObject({
    schemaVersion: 1,
    cohort: expected.cohort,
    sampleIndex: expected.sampleIndex,
    projectIdentity: expected.projectIdentity,
    attemptId: expected.attempt.attemptId,
    generation: expected.attempt.generation,
    ...(expected.target ? { target: expected.target } : {}),
    ...(expected.operation ? { operation: expected.operation } : {}),
    ...(expected.artifactIdentity ? { artifactIdentity: expected.artifactIdentity } : {}),
  })
  if (!expected.target) expect(measure.detail.target).toBeUndefined()
}

function expectAttemptRasterContract(sample: SampleResult): void {
  const expectedRasters = EXPECTED_RASTERS[sample.cohort]
  const expectedTargets = EXPECTED_TARGETS[sample.cohort]
  expect(sample.attempt.rasters).toMatchObject({
    started: expectedRasters,
    completed: expectedRasters,
    inFlight: 0,
  })
  expect(sample.attempt.rasters.started).toBeLessThanOrEqual(EXPECTED_RASTERS[sample.cohort])
  expect(sample.attempt.rasters.invocations).toHaveLength(expectedRasters)
  expect(sample.attempt.rasters.invocations.every(({ completed }) => completed)).toBe(true)
  const byTarget = Object.fromEntries(['android', 'ios', 'web', 'macos'].map((target) => [
    target,
    sample.attempt.rasters.invocations.filter((invocation) => invocation.target === target).length,
  ]))
  expect(byTarget).toEqual(sample.cohort === 'treatment'
    ? { android: 26, ios: 3, web: 7, macos: 10 }
    : { android: 26, ios: 0, web: 0, macos: 0 })
  expect(sample.attempt.targetCompilations).toMatchObject({
    started: expectedTargets,
    settled: expectedTargets,
    inFlight: 0,
  })
}

function expectAttemptOwnershipContract(sample: SampleResult): void {
  const manifest = sample.attempt.manifest
  if (!manifest?.isFinal) throw new Error('Prepared attempt diagnostics have no final Manifest snapshot.')
  const canonical = sample.attempt.ownership.owners
    .filter(({ role }) => role === 'attempt-canonical')
    .map(({ artifactIdentity, target, byteLength }) => ({
      artifactIdentity,
      target: target ?? 'export',
      byteLength,
    }))
    .sort((left, right) => left.artifactIdentity.localeCompare(right.artifactIdentity))
  const entries = manifest.entries
    .map(({ artifactIdentity, target, byteLength }) => ({ artifactIdentity, target, byteLength }))
    .sort((left, right) => left.artifactIdentity.localeCompare(right.artifactIdentity))
  expect(new Set(canonical.map(({ artifactIdentity }) => artifactIdentity)).size).toBe(canonical.length)
  expect(canonical).toEqual(entries)
  expect(sample.attempt.ownership.adapterTransientBytes).toBe(0)
  expect(sample.attempt.ownership.canonicalBytes).toBe(
    manifest.entries.reduce((sum, entry) => sum + entry.byteLength, 0),
  )
}

function expectSteadyRetainedContract(evidence: GallerySteadyEvidence): void {
  expect(evidence.metadata.artifactIdentity).toBe(evidence.owner.artifactIdentity)
  expect(evidence.metadata.byteLength).toBe(evidence.owner.byteLength)
  expect(evidence.metadata.fetchedByteLength).toBe(evidence.metadata.byteLength)
  expect(evidence.metadata.fetchedSha256).toBe(evidence.metadata.sha256)
  expect(evidence.owner.role).toBe('blob')
  expect(evidence.snapshot.gallery.owners).toEqual([evidence.owner])
  expect(evidence.snapshot.gallery.ownedBytes).toBe(evidence.metadata.byteLength)
  expect(evidence.snapshot.gallery.ownedBytes).toBeLessThanOrEqual(
    evidence.metadata.byteLength + NON_PAYLOAD_ALLOWANCE,
  )
  expect(evidence.snapshot.gallery.liveObjectUrls).toBe(1)
  expect(evidence.snapshot.gallery.maxLiveObjectUrls).toBeLessThanOrEqual(1)
  const leaseEvents = evidence.snapshot.gallery.events.filter(({ leaseId }) => leaseId === evidence.owner.leaseId)
  expect(leaseEvents.map(({ action, role }) => ({ action, role }))).toEqual([
    { action: 'acquire', role: 'read-copy' },
    { action: 'acquire', role: 'staging-copy' },
    { action: 'acquire', role: 'blob' },
    { action: 'url-publish', role: undefined },
    { action: 'release', role: 'read-copy' },
    { action: 'release', role: 'staging-copy' },
  ])
  expect(leaseEvents.filter(({ role }) => role && role !== 'blob').every(({ byteLength }) => (
    byteLength === evidence.metadata.byteLength
  ))).toBe(true)
}

function expectSelectionRetainedContract(selection: SelectionEvidence): void {
  expect(selection.events.every(({ liveObjectUrls }) => liveObjectUrls <= 1)).toBe(true)
  expect(selection.finalSnapshot.gallery.maxLiveObjectUrls).toBeLessThanOrEqual(1)
  const publications = selection.events.filter(({ action }) => action === 'url-publish')
  expect(publications).toHaveLength(selection.selectedArtifacts.length - 1)
  let previousLeaseId = selection.startingLeaseId
  let previousPublicationSequence = 0
  for (const [index, publication] of publications.entries()) {
    const previousArtifact = selection.selectedArtifacts[index]
    const nextArtifact = selection.selectedArtifacts[index + 1]
    expect(publication.artifactIdentity).toBe(nextArtifact.artifactIdentity)
    const revoked = selection.events.find((event) => (
      event.leaseId === previousLeaseId
      && event.action === 'url-revoke'
      && event.sequence < publication.sequence
    ))
    const released = selection.events.find((event) => (
      event.leaseId === previousLeaseId
      && event.action === 'release'
      && event.role === 'blob'
      && event.sequence < publication.sequence
    ))
    expect(revoked).toBeDefined()
    expect(released).toBeDefined()
    const transitionPeak = Math.max(0, ...selection.events
      .filter(({ sequence }) => (
        sequence > previousPublicationSequence && sequence <= publication.sequence
      ))
      .map(({ ownedBytes }) => ownedBytes))
    const transitionMaximumArtifact = Math.max(previousArtifact.byteLength, nextArtifact.byteLength)
    expect(transitionPeak).toBeLessThanOrEqual(
      3 * transitionMaximumArtifact + NON_PAYLOAD_ALLOWANCE,
    )
    previousLeaseId = publication.leaseId
    previousPublicationSequence = publication.sequence
  }
  const currentOwner = selection.finalSnapshot.gallery.owners[0]
  expect(selection.finalSnapshot.gallery.owners).toHaveLength(1)
  expect(currentOwner.leaseId).toBe(previousLeaseId)
  expect(currentOwner.artifactIdentity).toBe(selection.selectedArtifacts.at(-1)?.artifactIdentity)
}

function expectGenerationReplacementOrder(
  events: readonly GalleryEvent[],
  previousOwner: GalleryOwner,
  successorOwner: GalleryOwner,
): void {
  const successorPublications = events.filter((event) => (
    event.action === 'url-publish' && event.leaseId === successorOwner.leaseId
  ))
  expect(successorPublications).toHaveLength(1)
  const publication = successorPublications[0]
  expect(events.some((event) => (
    event.action === 'url-revoke'
    && event.leaseId === previousOwner.leaseId
    && event.sequence < publication.sequence
  ))).toBe(true)
  expect(events.some((event) => (
    event.action === 'release'
    && event.role === 'blob'
    && event.leaseId === previousOwner.leaseId
    && event.sequence < publication.sequence
  ))).toBe(true)
}

function assertEnvironment(browser: Browser): Readonly<Record<string, unknown>> {
  const playwrightPackage = JSON.parse(readFileSync(
    path.join(process.cwd(), 'node_modules/playwright/package.json'),
    'utf8',
  )) as { version?: unknown }
  expect(playwrightPackage.version).toBe('1.61.1')
  expect(browser.browserType().name()).toBe('chromium')
  expect(browser.version()).toBe('149.0.7827.55')
  expect(process.platform).toBe('darwin')
  expect(arch()).toBe('arm64')
  expect(run('sysctl', ['-n', 'hw.model'])).toBe('MacBookPro18,3')
  expect(cpus()).toHaveLength(10)
  expect(Math.round(totalmem() / 1024 ** 3)).toBe(16)
  expect(run('sw_vers', ['-productVersion'])).toBe('26.5.2')
  expect(run('sw_vers', ['-buildVersion'])).toBe('25F84')
  return Object.freeze({
    playwright: playwrightPackage.version,
    browser: browser.version(),
    model: run('sysctl', ['-n', 'hw.model']),
    architecture: arch(),
    logicalCpuCount: cpus().length,
    memoryGiB: Number((totalmem() / 1024 ** 3).toFixed(2)),
    macos: run('sw_vers', ['-productVersion']),
    build: run('sw_vers', ['-buildVersion']),
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    headless: true,
  })
}

function measured(results: readonly SampleResult[], cohort: Cohort): readonly SampleResult[] {
  return results.filter((result) => result.cohort === cohort && result.sampleIndex >= 0)
}

test('Issue #204 timing qualification', async ({ browser }) => {
  const environment = assertEnvironment(browser)

  // D. Public Workbench construction, Save audit, and projectIdentity binding.
  const templates = await buildAuditedTemplates(browser)

  const results: SampleResult[] = []
  const rawOrder: string[] = []
  const collectPair = async (pairIndex: number, sampleIndex: number) => {
    const order: readonly Cohort[] = pairIndex % 2 === 0
      ? ['baseline', 'treatment']
      : ['treatment', 'baseline']
    for (const cohort of order) {
      rawOrder.push(`${sampleIndex}:${cohort}`)
      results.push(await collectSample(browser, templates[cohort], sampleIndex))
    }
  }
  for (let index = 0; index < WARMUPS_PER_COHORT; index += 1) {
    await collectPair(index, index - WARMUPS_PER_COHORT)
  }
  for (let index = 0; index < MEASURED_SAMPLES_PER_COHORT; index += 1) {
    await collectPair(index, index)
  }
  const cancel = await collectCancelEvidence(browser, templates.treatment)

  // E. Exact 26 + 3 + 7 delivery-attributed raster contract.
  for (const sample of results) expectAttemptRasterContract(sample)

  // F. Raster/target concurrency and post-ready selection delta zero.
  for (const sample of results) {
    expect(sample.attempt.rasters.maxInFlight).toBe(1)
    expect(sample.attempt.targetCompilations.maxInFlight).toBe(1)
    if (sample.selection) {
      expect(sample.selection.rasterStartedAfter).toBe(sample.selection.rasterStartedBefore)
    }
  }
  expect(cancel.heldAttempt.targetCompilations).toMatchObject({ started: 1, inFlight: 1, maxInFlight: 1 })
  expect(cancel.heldAttempt.rasters.started).toBe(0)
  expect(cancel.settledAttempt.targetCompilations).toMatchObject({ settled: 1, inFlight: 0 })

  // G. Unique, finite, correlated App-owned User Timing samples.
  for (const sample of results) {
    expect(sample.measures.active).toHaveLength(1)
    expect(sample.measures.all).toHaveLength(1)
    expect(sample.measures.preview).toHaveLength(1)
    expectMeasure(sample.measures.active[0], {
      name: METRIC_NAMES.active,
      cohort: sample.cohort,
      sampleIndex: sample.sampleIndex,
      projectIdentity: templates[sample.cohort].measuredProjectIdentity,
      attempt: sample.attempt,
      target: 'android',
    })
    expectMeasure(sample.measures.all[0], {
      name: METRIC_NAMES.all,
      cohort: sample.cohort,
      sampleIndex: sample.sampleIndex,
      projectIdentity: templates[sample.cohort].measuredProjectIdentity,
      attempt: sample.attempt,
    })
    expectMeasure(sample.measures.preview[0], {
      name: METRIC_NAMES.preview,
      cohort: sample.cohort,
      sampleIndex: sample.sampleIndex,
      projectIdentity: templates[sample.cohort].measuredProjectIdentity,
      attempt: sample.attempt,
      target: 'android',
      artifactIdentity: sample.steady.metadata.artifactIdentity,
    })
    expect(sample.measures.preview[0].detail.leaseId).toBe(sample.steady.owner.leaseId)
    expect(sample.attempt.projectIdentity).toBe(templates[sample.cohort].measuredProjectIdentity)
    expect(sample.measures.active[0].startTime).toBe(sample.measures.all[0].startTime)
    expect(sample.measures.all[0].duration).toBeGreaterThanOrEqual(sample.measures.active[0].duration)
    expect(sample.measures.preview[0].startTime).toBeCloseTo(
      sample.measures.active[0].startTime + sample.measures.active[0].duration,
      6,
    )
    if (sample.cohort === 'baseline') {
      expect(sample.selection).toBeUndefined()
      continue
    }
    expect(sample.selection?.measures).toHaveLength(3)
    const selections = sample.selection as SelectionEvidence
    const expectedSelections = [
      { target: 'web', operation: 'target' as const },
      { target: 'android', operation: 'target' as const },
      {
        target: 'android',
        operation: 'artifact' as const,
        artifactIdentity: selections.selectedArtifacts.at(-1)?.artifactIdentity,
      },
    ]
    selections.measures.forEach((measure, index) => expectMeasure(measure, {
      name: METRIC_NAMES.selection,
      cohort: sample.cohort,
      sampleIndex: sample.sampleIndex,
      projectIdentity: templates.treatment.measuredProjectIdentity,
      attempt: sample.attempt,
      ...expectedSelections[index],
    }))
  }
  expect(cancel.measures).toHaveLength(1)
  expectMeasure(cancel.measures[0], {
    name: METRIC_NAMES.cancel,
    cohort: 'cancel',
    sampleIndex: 0,
    projectIdentity: templates.treatment.measuredProjectIdentity,
    attempt: cancel.heldAttempt,
    target: 'android',
  })

  const baselineMeasured = measured(results, 'baseline')
  const treatmentMeasured = measured(results, 'treatment')
  expect(baselineMeasured).toHaveLength(MEASURED_SAMPLES_PER_COHORT)
  expect(treatmentMeasured).toHaveLength(MEASURED_SAMPLES_PER_COHORT)
  const baselineActive = baselineMeasured.map((sample) => sample.measures.active[0].duration)
  const treatmentActive = treatmentMeasured.map((sample) => sample.measures.active[0].duration)
  const treatmentAll = treatmentMeasured.map((sample) => sample.measures.all[0].duration)

  // H. Nearest-rank treatment P95 active-target regression <= 10%.
  const baselineActiveP95 = nearestRank(baselineActive, 0.95)
  const treatmentActiveP95 = nearestRank(treatmentActive, 0.95)
  expect(treatmentActiveP95).toBeLessThanOrEqual(baselineActiveP95 * 1.10)

  // I. Nearest-rank treatment all-target P95 <= 3000ms.
  expect(nearestRank(treatmentAll, 0.95)).toBeLessThanOrEqual(3_000)

  // J. (Amended 2026-09-10, maintainer decision on issue #204: the per-sample
  // absolute deadline is replaced by tail statistics per population, because
  // single-sample GC/scheduler tails do not violate the contract. Re-decided
  // 2026-09-11 (maintainer threshold decision on issue #204): the preview p95
  // deadline becomes 250ms, aligned with the amended max — the earlier p95
  // <= 100ms was set before the shared-host load floor was measured across
  // nine collections (gallery preview-visible p95 series 217.7ms post-#266,
  // 1449-1503ms pre-#266; mvp previewResponse p95 88.2-300.1ms across fifteen collections); the
  // full series is recorded in the #204 evidence.) Every measured
  // preview/selection plus the deterministic cancel settle within the amended
  // deadlines.
  const previewDurations = [...baselineMeasured, ...treatmentMeasured].map((sample) => sample.measures.preview[0].duration)
  const selectionDurations = [...baselineMeasured, ...treatmentMeasured].flatMap((sample) => (
    (sample.selection?.measures ?? []).map((measure) => measure.duration)
  ))
  for (const [name, durations] of [
    ['preview', previewDurations],
    ['selection', selectionDurations],
    ['cancel', [cancel.measures[0].duration]],
  ] as const) {
    expect(durations.length, name).toBeGreaterThan(0)
    expect(nearestRank(durations, 0.95), `${name} p95`).toBeLessThanOrEqual(250)
    // 2026-09-11 amendment: max ceiling 250 -> 300. Nine collections on the
    // shared 13-user host show p95 invariant (292.3-296.2 across all product
    // states) while single-sample max tails track ambient load; 300 keeps the
    // tail bounded without gating on machine luck.
    expect(Math.max(...durations), `${name} max`).toBeLessThanOrEqual(300)
  }

  // K. Attempt/Gallery ownership, Blob reconciliation, switch order, and cleanup.
  for (const sample of results) {
    expectAttemptOwnershipContract(sample)
    expectSteadyRetainedContract(sample.steady)
    if (sample.selection) expectSelectionRetainedContract(sample.selection)
  }
  expect(cancel.settledAttempt.ownership).toMatchObject({
    adapterTransientBytes: 0,
    canonicalBytes: 0,
    owners: [],
  })
  expect(cancel.finalSnapshot.gallery).toMatchObject({
    ownedBytes: 0,
    liveObjectUrls: 0,
    owners: [],
  })
  expect(cancel.finalSnapshot.hold).toEqual({})

  const report = Object.freeze({
    schemaVersion: 1,
    issue: 204,
    environment,
    fixture: {
      path: path.relative(process.cwd(), FIXTURE_PATH),
      rawByteLength: RAW_FIXTURE_BYTES,
      rawSha256: RAW_FIXTURE_SHA256,
      normalizedByteLength: NORMALIZED_FIXTURE_BYTES,
      normalizedSha256: NORMALIZED_FIXTURE_SHA256,
    },
    auditedProjectIdentities: {
      baselineNone: templates.baseline.noneProjectIdentity,
      baselineDropShadow: templates.baseline.measuredProjectIdentity,
      treatmentNone: templates.treatment.noneProjectIdentity,
      treatmentDropShadow: templates.treatment.measuredProjectIdentity,
    },
    warmupsPerCohort: WARMUPS_PER_COHORT,
    measuredSamplesPerCohort: MEASURED_SAMPLES_PER_COHORT,
    rawOrder,
    activeTarget: {
      baseline: summary(baselineActive),
      treatment: summary(treatmentActive),
      regression: Number((treatmentActiveP95 / baselineActiveP95 - 1).toFixed(6)),
    },
    allTargets: {
      baseline: summary(baselineMeasured.map((sample) => sample.measures.all[0].duration)),
      treatment: summary(treatmentAll),
    },
    preview: {
      baseline: summary(baselineMeasured.map((sample) => sample.measures.preview[0].duration)),
      treatment: summary(treatmentMeasured.map((sample) => sample.measures.preview[0].duration)),
    },
    selection: summary(treatmentMeasured.flatMap((sample) => (
      sample.selection?.measures.map(({ duration }) => duration) ?? []
    ))),
    cancelMs: Number(cancel.measures[0].duration.toFixed(2)),
    measuredRaw: results.filter(({ sampleIndex }) => sampleIndex >= 0).map((sample) => ({
      cohort: sample.cohort,
      sampleIndex: sample.sampleIndex,
      activeMs: Number(sample.measures.active[0].duration.toFixed(2)),
      allMs: Number(sample.measures.all[0].duration.toFixed(2)),
      previewMs: Number(sample.measures.preview[0].duration.toFixed(2)),
      selectionMs: sample.selection?.measures.map(({ duration }) => Number(duration.toFixed(2))) ?? [],
      attemptId: sample.attempt.attemptId,
      generation: sample.attempt.generation,
      projectIdentity: sample.attempt.projectIdentity,
    })),
  })
  console.log(`ICON_ISSUE_204_TIMING_REPORT ${JSON.stringify(report)}`)
})

async function heapCheckpoint(
  page: Page,
  expectedOwners: readonly GalleryOwner[],
  obsolete: Readonly<{
    generations?: readonly number[]
    leaseIds?: readonly string[]
    heapIdentities?: readonly string[]
  }> = {},
): Promise<ArtifactGalleryHeapInspection> {
  const session = await page.context().newCDPSession(page)
  try {
    const snapshot = await takeChromiumHeapSnapshot(session)
    assertNoArtifactGalleryRetainingPaths(snapshot, obsolete)
    return inspectArtifactGalleryHeapSnapshot(snapshot, {
      expectedHeapIdentities: expectedOwners.map(({ heapIdentity }) => heapIdentity),
      maxNonPayloadBytes: NON_PAYLOAD_ALLOWANCE,
    })
  } finally {
    await session.detach()
  }
}

async function currentSingleOwner(page: Page): Promise<Readonly<{
  attempt: DeliveryAttemptDiagnosticsSnapshot
  owner: GalleryOwner
  metadata: ArtifactMetadata
  snapshot: ArtifactGalleryQualificationSnapshot
}>> {
  const attempt = await currentAttempt(page)
  const metadata = await selectedArtifactMetadata(page)
  const owner = await waitForGalleryOwner(page, attempt.generation, metadata.artifactIdentity)
  const snapshot = await diagnostics(page)
  return Object.freeze({ attempt, owner, metadata, snapshot })
}

test('Issue #204 retained-memory and heap falsifier', async ({ browser }) => {
  assertEnvironment(browser)

  // D. Reconstruct and re-audit the public treatment template in the isolated heap cohort.
  const templates = await buildAuditedTemplates(browser)
  const run = await freshPage(browser, { schemaVersion: 1, cohort: 'heap', sampleIndex: 0 })
  const heapReport: Array<Readonly<Record<string, unknown>>> = []
  try {
    await openAuditedTemplate(run.page, templates.treatment)

    // K. Synchronous ownership ledger remains the logical retained-byte authority.
    const stable = await currentSingleOwner(run.page)
    expectSteadyRetainedContract({ metadata: stable.metadata, owner: stable.owner, snapshot: stable.snapshot })

    // L1. Stable branded root and non-payload allowance.
    const stableHeap = await heapCheckpoint(run.page, [stable.owner])
    heapReport.push({ checkpoint: 'stable', inspection: stableHeap })

    const gallery = run.page.getByRole('region', { name: 'Artifact Gallery' })
    const details = gallery.locator('details')
    if (!(await details.evaluate((element) => (element as HTMLDetailsElement).open))) {
      await details.locator('summary').click()
    }
    const nextArtifact = gallery.locator(
      '[role="option"][aria-selected="false"][data-media-type^="image/"]',
    ).first()
    // Attempt-5 (R6): pin the clicked artifact by identity (see collectSelectionEvidence).
    const nextArtifactIdentity = await nextArtifact.getAttribute('data-artifact-identity')
    if (!nextArtifactIdentity) throw new Error('Next artifact identity is missing.')
    await nextArtifact.click()
    await expect(gallery.locator(`[role="option"][data-artifact-identity="${nextArtifactIdentity}"]`))
      .toHaveAttribute('aria-selected', 'true')
    await settleFrames(run.page)
    const switched = await currentSingleOwner(run.page)
    expect(switched.attempt.generation).toBe(stable.attempt.generation)
    expect(switched.owner.leaseId).not.toBe(stable.owner.leaseId)
    expectSelectionRetainedContract({
      measures: [],
      selectedArtifacts: [stable.metadata, switched.metadata],
      rasterStartedBefore: stable.attempt.rasters.started,
      rasterStartedAfter: switched.attempt.rasters.started,
      startingLeaseId: stable.owner.leaseId,
      events: switched.snapshot.gallery.events.filter(({ sequence }) => sequence > stable.snapshot.sequence),
      finalSnapshot: switched.snapshot,
    })
    const switchedHeap = await heapCheckpoint(run.page, [switched.owner], {
      leaseIds: [stable.owner.leaseId],
      heapIdentities: [stable.owner.heapIdentity],
    })
    heapReport.push({ checkpoint: 'artifact-switch', inspection: switchedHeap })

    const beforeEditGeneration = switched.attempt.generation
    await selectForegroundEffect(run.page, 'Drop Shadow')
    await expect.poll(async () => latestAttempt(await diagnostics(run.page))?.generation ?? 0)
      .toBeGreaterThan(beforeEditGeneration)
    await waitForPrepared(run.page)
    await settleFrames(run.page)
    const edited = await currentSingleOwner(run.page)
    expect(edited.attempt.projectIdentity).toBe(templates.treatment.measuredProjectIdentity)
    const afterEditSnapshot = await diagnostics(run.page)
    const supersededByEdit = afterEditSnapshot.attempts.find(({ generation }) => generation === beforeEditGeneration)
    expect(supersededByEdit?.ownership).toMatchObject({ canonicalBytes: 0, adapterTransientBytes: 0, owners: [] })
    expectGenerationReplacementOrder(
      afterEditSnapshot.gallery.events.filter(({ sequence }) => sequence > switched.snapshot.sequence),
      switched.owner,
      edited.owner,
    )
    const editedHeap = await heapCheckpoint(run.page, [edited.owner], {
      generations: [beforeEditGeneration],
      leaseIds: [switched.owner.leaseId],
      heapIdentities: [switched.owner.heapIdentity],
    })
    heapReport.push({ checkpoint: 'edit-supersession', inspection: editedHeap })

    const editGeneration = edited.attempt.generation
    await run.page.getByLabel('Open Project').setInputFiles({
      name: 'treatment-reopened.icon-project',
      mimeType: PROJECT_MEDIA_TYPE,
      buffer: templates.treatment.bytes,
    })
    await expect.poll(async () => latestAttempt(await diagnostics(run.page))?.generation ?? 0)
      .toBeGreaterThan(editGeneration)
    await waitForPrepared(run.page)
    await settleFrames(run.page)
    const reopened = await currentSingleOwner(run.page)
    expect(reopened.attempt.projectIdentity).toBe(templates.treatment.noneProjectIdentity)
    const afterOpenSnapshot = await diagnostics(run.page)
    const supersededByOpen = afterOpenSnapshot.attempts.find(({ generation }) => generation === editGeneration)
    expect(supersededByOpen?.ownership).toMatchObject({ canonicalBytes: 0, adapterTransientBytes: 0, owners: [] })
    expectGenerationReplacementOrder(
      afterOpenSnapshot.gallery.events.filter(({ sequence }) => sequence > afterEditSnapshot.sequence),
      edited.owner,
      reopened.owner,
    )
    const reopenedHeap = await heapCheckpoint(run.page, [reopened.owner], {
      generations: [editGeneration],
      leaseIds: [edited.owner.leaseId],
      heapIdentities: [edited.owner.heapIdentity],
    })
    heapReport.push({ checkpoint: 'open-supersession', inspection: reopenedHeap })

    run.page.once('dialog', async (dialog) => dialog.accept())
    await openFileMenu(run.page)
    await run.page.getByRole('button', { name: 'Clear Project' }).click()
    await expect(run.page.getByRole('group', { name: 'Current source' })).toContainText('No source selected')
    await settleFrames(run.page)
    const cleared = await diagnostics(run.page)
    expect(cleared.gallery).toMatchObject({ ownedBytes: 0, liveObjectUrls: 0, owners: [] })
    const clearedAttempt = cleared.attempts.find(({ generation }) => generation === reopened.attempt.generation)
    expect(clearedAttempt?.ownership).toMatchObject({ canonicalBytes: 0, adapterTransientBytes: 0, owners: [] })
    const clearedHeap = await heapCheckpoint(run.page, [], {
      generations: [reopened.attempt.generation],
      leaseIds: [reopened.owner.leaseId],
      heapIdentities: [reopened.owner.heapIdentity],
    })
    heapReport.push({ checkpoint: 'clear', inspection: clearedHeap })

    const clearedGeneration = latestAttempt(cleared)?.generation ?? 0
    await run.page.getByLabel('Open Project').setInputFiles({
      name: 'treatment-unmount.icon-project',
      mimeType: PROJECT_MEDIA_TYPE,
      buffer: templates.treatment.bytes,
    })
    await expect.poll(async () => latestAttempt(await diagnostics(run.page))?.generation ?? 0)
      .toBeGreaterThan(clearedGeneration)
    await waitForPrepared(run.page)
    await settleFrames(run.page)
    const beforeUnmount = await currentSingleOwner(run.page)
    const unmounted = await run.page.evaluate((bridgeName) => {
      const bridge = (window as typeof window & Record<string, unknown>)[bridgeName] as
        | Readonly<{ unmountApp(): boolean }>
        | undefined
      if (!bridge) throw new Error('Artifact Gallery qualification bridge is unavailable.')
      return bridge.unmountApp()
    }, artifactGalleryQualificationGlobalNames.bridge)
    expect(unmounted).toBe(true)
    await expect.poll(async () => (await diagnostics(run.page)).gallery.ownedBytes).toBe(0)
    const afterUnmount = await diagnostics(run.page)
    expect(afterUnmount.gallery).toMatchObject({ ownedBytes: 0, liveObjectUrls: 0, owners: [] })
    expect(afterUnmount.attempts.find(({ generation }) => (
      generation === beforeUnmount.attempt.generation
    ))?.ownership).toMatchObject({ canonicalBytes: 0, adapterTransientBytes: 0, owners: [] })
    const unmountEvents = afterUnmount.gallery.events.filter(({ sequence }) => (
      sequence > beforeUnmount.snapshot.sequence
    ))
    expect(unmountEvents.some(({ action, leaseId }) => (
      action === 'url-revoke' && leaseId === beforeUnmount.owner.leaseId
    ))).toBe(true)
    expect(unmountEvents.some(({ action, role, leaseId }) => (
      action === 'release' && role === 'blob' && leaseId === beforeUnmount.owner.leaseId
    ))).toBe(true)
    const unmountedHeap = await heapCheckpoint(run.page, [], {
      generations: [beforeUnmount.attempt.generation],
      leaseIds: [beforeUnmount.owner.leaseId],
      heapIdentities: [beforeUnmount.owner.heapIdentity],
    })
    heapReport.push({ checkpoint: 'unmount', inspection: unmountedHeap })

    console.log(`ICON_ISSUE_204_HEAP_REPORT ${JSON.stringify({
      schemaVersion: 1,
      issue: 204,
      projectIdentity: templates.treatment.noneProjectIdentity,
      checkpoints: heapReport,
    })}`)
  } finally {
    await run.browserContext.close()
  }
})
