import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import type {
  DeliveryCompilationAttempt,
  exportService as ExportService,
  WarningReviewDecision,
} from './export/export-project'
import type { recoveryService as RecoveryService } from './recovery/recovery'
import { packageZip } from './export/zip'
import { sourceExampleCatalog } from './source-examples/catalog'
import type { ImportedText, ProjectDocument } from './model/types'
import { createDefaultProject } from './model/project'
import { IconError } from './core/IconError'
import type { DoctorIssue, DoctorSeverity } from './diagnostics/issues'
import type { PwaRuntime } from './pwa'
import { sourceTextCatalog } from './source-text/catalog'
import * as iconProject from './project-file/icon-project'
import type { ProjectShareAdapter } from './project-file/project-share'
import { setPathKitFactoryForTests } from './import/pathkit-engine'
import { createSourceIconsService, type SourceIconRegistryEntry } from './source-icons/service'
import type { CatalogIconRecord } from './source-icons/compiler'
import type { DeliveryManifestRevision } from './export/delivery-manifest'
import type { LivePreflightSnapshot } from './diagnostics/live-preflight'
import type { ExtrasBundle } from './export/extras-compiler'
import {
  artifactGalleryQualificationGlobalNames,
  performanceMetricNames,
  readArtifactGalleryQualificationSnapshot,
  resetArtifactGalleryQualificationState,
} from './performance/metrics'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>'
const sourceExamples = sourceExampleCatalog.list()

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

function sourceFile(name: string, contents: string | Promise<string> = svg): File {
  const file = new File([], name, { type: 'image/svg+xml' })
  Object.defineProperty(file, 'arrayBuffer', {
    value: async () => new TextEncoder().encode(await contents).buffer,
  })
  return file
}

function projectOpenInput(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>('input[type="file"][accept*=".icon-project"]')
  if (!input) throw new Error('Project file input is missing.')
  return input
}

function sourceTransfer(
  files: readonly File[],
  options: Readonly<{ mixed?: boolean; directory?: boolean }> = {},
): DataTransfer {
  const fileItems = files.map((file) => ({
    kind: 'file',
    type: file.type,
    getAsFile: () => file,
    webkitGetAsEntry: () => ({ isDirectory: Boolean(options.directory), isFile: !options.directory }),
  }))
  const items = options.mixed
    ? [...fileItems, { kind: 'string', type: 'text/plain', getAsFile: () => null }]
    : fileItems
  return {
    items: Object.assign(items, { item: (index: number) => items[index] ?? null }),
    files: Object.assign([...files], { item: (index: number) => files[index] ?? null }),
  } as unknown as DataTransfer
}

function compiledText(text: string, fontId: string): ImportedText {
  const sha256 = 'd'.repeat(64)
  return {
    kind: 'text',
    name: text,
    intent: {
      text,
      letterSpacing: 0,
      font: { id: fontId, version: '1.0.0', fingerprint: `sha256-${'a'.repeat(64)}` },
    },
    compilation: {
      registryId: 'builtin-fonts',
      registryVersion: '1.0.0',
      registryHash: `sha256-${'b'.repeat(64)}`,
      rendererId: 'text-renderer',
      rendererVersion: '1.0.0',
      rendererHash: `sha256-${'c'.repeat(64)}`,
    },
    canonicalAsset: {
      kind: 'raster',
      name: `${text}.png`,
      byteLength: 1,
      originalMediaType: 'image/png',
      width: 2,
      height: 1,
      rgba: new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 0]),
      alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
      normalizedPng: new Uint8Array([1]),
      sha256,
    },
    sha256,
  }
}

function testSourceIconsService() {
  const license = {
    status: 'known' as const,
    spdxId: 'Apache-2.0',
    name: 'Apache License 2.0',
    url: 'https://www.apache.org/licenses/LICENSE-2.0',
    text: { status: 'unavailable' as const },
  }
  const home: SourceIconRegistryEntry = {
    provider: 'material-symbols',
    collectionId: 'material-symbols',
    collectionName: 'Material Symbols',
    iconId: 'home',
    name: 'Home',
    searchTerms: ['house'],
    colorMode: 'monochrome',
    variants: (['filled', 'outline', 'round'] as const).map((id) => ({
      id,
      asset: { shardId: 'material-test', assetKey: `home:${id}` },
    })),
    author: 'Google',
    license,
    sourceUrl: 'https://fonts.google.com/icons',
    brand: false,
  }
  const registry = {
    search: vi.fn(async () => [home]),
    searchCached: vi.fn(async () => [home]),
    resolve: vi.fn(async (
      identity: { provider: string; collectionId: string; iconId: string; variant: string },
      options?: Readonly<{ signal?: AbortSignal }>,
    ): Promise<CatalogIconRecord> => {
      void options
      return {
        ...identity,
      collectionName: home.collectionName,
      name: home.name,
      nativeVariants: home.variants.map(({ id }) => id),
      colorMode: home.colorMode,
      registryId: 'source-icons-test',
      registryVersion: '1.0.0',
      registryHash: `sha256-${'1'.repeat(64)}`,
      resolverId: 'source-icons-test-resolver',
      resolverVersion: '1.0.0',
      resolverHash: `sha256-${'2'.repeat(64)}`,
      rawAssetSha256: '3'.repeat(64),
      rawSvg: svg,
      author: home.author,
      license,
      sourceUrl: home.sourceUrl,
        brand: false,
      }
    }),
  }
  const service = createSourceIconsService({
    registry,
    resolver: async (record, options) => {
      const color = options.color ?? { red: 0, green: 0, blue: 0, alpha: 255 }
      const hashCharacter = color.red === 255 ? 'f' : record.variant === 'round' ? 'e' : 'd'
      const sha256 = hashCharacter.repeat(64)
      return {
        kind: 'catalog',
        name: record.name,
        intent: {
          provider: record.provider,
          collectionId: record.collectionId,
          iconId: record.iconId,
          variant: record.variant,
          colorMode: 'monochrome',
          color,
        },
        provenance: {
          collectionName: record.collectionName,
          nativeVariants: [...record.nativeVariants],
          registryId: record.registryId,
          registryVersion: record.registryVersion,
          registryHash: record.registryHash,
          resolverId: record.resolverId,
          resolverVersion: record.resolverVersion,
          resolverHash: record.resolverHash,
          rawAssetSha256: record.rawAssetSha256,
          normalizedAssetSha256: sha256,
          author: record.author,
          license,
          sourceUrl: record.sourceUrl,
          brand: false,
        },
        canonicalAsset: {
          kind: 'path-only-svg',
          name: record.name,
          byteLength: svg.length,
          viewBox: { minX: 0, minY: 0, width: 10, height: 10 },
          paths: [{ d: 'M0 0h10v10z', fill: color, fillRule: 'nonzero', opacity: 1 }],
          filledBounds: { minX: 0, minY: 0, width: 10, height: 10 },
          normalizedSource: svg,
          sha256,
        },
        sha256,
      }
    },
  })
  return { service, registry }
}

function testDoctorIssue({
  issueId,
  ruleId = `test.${issueId}`,
  severity,
  target = 'web',
  title,
}: Readonly<{
  issueId: string
  ruleId?: string
  severity: DoctorSeverity
  target?: 'android' | 'ios' | 'web' | 'export'
  title: string
}>): DoctorIssue {
  const targetForConfirmation = target === 'export' ? 'web' : target
  return {
    schemaVersion: 1,
    issueId,
    severity,
    target,
    ruleId,
    classification: severity === 'warning' ? 'heuristic' : 'deterministic',
    enforcement: severity === 'info' ? 'integration-doc' : severity === 'warning' ? 'doctor' : 'validator',
    title,
    summary: `${title} summary.`,
    appliesTo: [`${target}/scope`],
    affectedArtifacts: [{ artifactId: `${issueId}-artifact`, path: `${target}/${issueId}.png` }],
    sourceDetails: [{
      sourceId: `${issueId}-source`,
      title: `${title} source`,
      sourceUrl: 'https://example.test/icon-guidance',
      locator: 'Section 1',
      documentVersion: '2026-01-01',
      checkedAt: '2026-07-18',
    }],
    nextAction: `Resolve ${title.toLowerCase()}.`,
    fixture: { id: `${target}-spec`, version: '1.0.0', hash: `sha256-${'f'.repeat(64)}` },
    ...(severity === 'warning'
      ? {
          confirmation: {
            key: `confirmation-${issueId}`,
            recipeHash: `sha256-${'e'.repeat(64)}`,
            target: targetForConfirmation,
            fixtureHash: `sha256-${'f'.repeat(64)}`,
            ruleId,
            acknowledged: false,
          },
        }
      : {}),
  }
}

function mockZipDownload() {
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  vi.stubGlobal('URL', {
    createObjectURL: vi.fn(() => 'blob:icon-doctor-test'),
    revokeObjectURL: vi.fn(),
  })
  return click
}

function testExtrasBundle(): ExtrasBundle {
  const projectIdentity = `sha256-${'a'.repeat(64)}`
  const requestIdentity = `sha256-${'b'.repeat(64)}`
  const compilerIdentity = { id: 'icon-extras-compiler', version: '1.0.0', hash: `sha256-${'c'.repeat(64)}` }
  const provenanceContractIdentity = { id: 'icon-extras-provenance', version: '1.0.0', hash: `sha256-${'d'.repeat(64)}` }
  const rendererIdentity = { id: 'icon-project-renderer', version: '1.0.0', hash: `sha256-${'e'.repeat(64)}` }
  const encoderIdentities = [
    { id: 'icon-png-encoder', version: '1.0.0', hash: `sha256-${'f'.repeat(64)}` },
    { id: 'icon-zip-encoder', version: '1.0.0', hash: `sha256-${'1'.repeat(64)}` },
    { id: 'icon-webp-encoder', version: '1.6.0', hash: `sha256-${'e'.repeat(64)}` },
    { id: 'icon-extras-svg-eligibility', version: '1.0.0', hash: `sha256-${'2'.repeat(64)}` },
    { id: 'icon-extras-svg-serializer', version: '1.0.0', hash: `sha256-${'9'.repeat(64)}` },
  ]
  const provenance = {
    schemaVersion: 2 as const,
    identity: `sha256-${'2'.repeat(64)}`,
    platformValidated: false,
    semantics: 'non-platform-extras',
    projectIdentity,
    requestIdentity,
    compilerIdentity,
    provenanceContractIdentity,
    rendererIdentity,
    encoderIdentities,
    source: {
      kind: 'safe-svg',
      sha256: `sha256-${'3'.repeat(64)}`,
      origin: 'upload',
    },
  } satisfies ExtrasBundle['provenance']
  const inventory = {
    schemaVersion: 2 as const,
    identity: `sha256-${'4'.repeat(64)}`,
    platformValidated: false as const,
    semantics: 'non-platform-extras' as const,
    projectIdentity,
    requestIdentity,
    compilerIdentity,
    provenanceContractIdentity,
    rendererIdentity,
    encoderIdentities,
    provenanceIdentity: provenance.identity,
    archivePolicy: {
      maximumAssets: 60 as const,
      metadataEntries: 2 as const,
      maximumEntries: 62 as const,
      inventoryPath: 'extras-inventory.json',
      provenancePath: 'extras-provenance.json',
    },
    entries: [
      {
        path: 'png/icon-64x64.png',
        format: 'png' as const,
        width: 64,
        height: 64,
        byteLength: 64,
        sha256: `sha256-${'5'.repeat(64)}`,
        encoderIdentity: encoderIdentities[0],
      },
      {
        path: 'webp/icon-64x64.webp',
        format: 'webp' as const,
        width: 64,
        height: 64,
        byteLength: 90,
        sha256: `sha256-${'6'.repeat(64)}`,
        encoderIdentity: encoderIdentities[2],
      },
      {
        path: 'svg/icon.svg',
        format: 'svg' as const,
        width: 512,
        height: 512,
        byteLength: 431,
        sha256: `sha256-${'8'.repeat(64)}`,
        encoderIdentity: encoderIdentities[4],
      },
      {
        path: 'png/icon-128x128.png',
        format: 'png' as const,
        width: 128,
        height: 128,
        byteLength: 128,
        sha256: `sha256-${'7'.repeat(64)}`,
        encoderIdentity: encoderIdentities[0],
      },
    ],
  } satisfies ExtrasBundle['inventory']

  return {
    filename: 'icon-extras.zip',
    bytes: new Uint8Array([11, 22, 33]),
    inventory,
    provenance,
  } satisfies ExtrasBundle
}

let testAttemptSequence = 0

function testDeliveryManifest(attemptId: string): DeliveryManifestRevision {
  const identity = `sha256-${'a'.repeat(64)}`
  return {
    schemaVersion: 1,
    attemptId,
    revision: 1,
    identity,
    projectIdentity: identity,
    dependencyIdentity: identity,
    isFinal: true,
    targets: [{ target: 'web', status: 'ready' }],
    entries: [{
      target: 'web',
      artifactIdentity: 'web:test-icon',
      artifactId: 'test-icon',
      path: 'icons/test-icon.png',
      mediaType: 'image/png',
      byteLength: 4,
      sha256: 'b'.repeat(64),
      provenanceRefs: [{ kind: 'renderer', id: 'test-renderer', version: '1.0.0', hash: identity }],
      licenseRefs: [{ status: 'declared', name: 'Test License' }],
      fixtureRefs: [],
      ruleRefs: ['test.rule'],
    }],
  }
}

function testGalleryManifest(attemptId: string): DeliveryManifestRevision {
  const manifest = testDeliveryManifest(attemptId)
  return {
    ...manifest,
    targets: [
      { target: 'android', status: 'ready' },
      { target: 'ios', status: 'ready' },
      { target: 'web', status: 'ready' },
    ],
    entries: [
      {
        ...manifest.entries[0],
        target: 'android',
        artifactIdentity: 'android:first',
        artifactId: 'first',
        path: 'mipmap/first.png',
        byteLength: 4,
      },
      {
        ...manifest.entries[0],
        target: 'android',
        artifactIdentity: 'android:second',
        artifactId: 'second',
        path: 'mipmap/second.png',
        mediaType: 'application/json',
        byteLength: 2,
      },
      {
        ...manifest.entries[0],
        target: 'ios',
        artifactIdentity: 'ios:any',
        artifactId: 'ios-appicon-any',
        path: 'Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png',
        byteLength: 4,
      },
      {
        ...manifest.entries[0],
        target: 'web',
        artifactIdentity: 'web:favicon',
        artifactId: 'web-favicon',
        path: 'favicon.png',
        byteLength: 4,
      },
    ],
  }
}

function attemptGalleryCapabilitiesForTest(
  manifest: DeliveryManifestRevision,
  preparation: Promise<DeliveryManifestRevision> = Promise.resolve(manifest),
  generation = 1,
): Pick<
  DeliveryCompilationAttempt,
  'generation' | 'prepareTarget' | 'prioritizeTarget' | 'readDiagnostics'
> {
  return {
    generation,
    prepareTarget: vi.fn(() => preparation),
    prioritizeTarget: vi.fn(),
    readDiagnostics: () => ({
      generation,
      attemptId: manifest.attemptId,
      projectIdentity: `project-test-generation-${generation}`,
      ownership: { adapterTransientBytes: 0, canonicalBytes: 0, owners: [] },
      targetCompilations: { started: 0, settled: 0, inFlight: 0, maxInFlight: 0 },
      rasters: { started: 0, completed: 0, inFlight: 0, maxInFlight: 0, invocations: [] },
    }),
  }
}

function attemptExporterForTest(
  exportProject: (
    project: ProjectDocument,
    options?: Parameters<(typeof ExportService)['exportProject']>[1],
  ) => Promise<unknown>,
  createAttemptGate?: Promise<void>,
): typeof ExportService {
  return {
    createAttempt: vi.fn(async (project, options = {}) => {
      if (createAttemptGate) await createAttemptGate
      const attemptId = `delivery-attempt-test-${testAttemptSequence += 1}`
      const manifest = testDeliveryManifest(attemptId)
      options.onManifest?.(manifest)
      return {
        attemptId,
        projectIdentity: `project-test-${testAttemptSequence}`,
        dependencies: {} as DeliveryCompilationAttempt['dependencies'],
        manifest,
        ...attemptGalleryCapabilitiesForTest(manifest),
        prepare: vi.fn(async () => ({ manifest, issues: [] })),
        finalize: vi.fn(async (finalizeOptions = {}) => (
          await exportProject(project, {
            signal: options.signal,
            onProgress: options.onProgress,
            onIssues: options.onIssues,
            reviewWarnings: finalizeOptions.reviewWarnings,
          }) as Awaited<ReturnType<(typeof ExportService)['exportProject']>>
        )),
        cancel: vi.fn(),
        readArtifactBytes: vi.fn(),
      }
    }),
    exportProject: exportProject as (typeof ExportService)['exportProject'],
  }
}

function beforeUnloadPrevented(): boolean {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

function openDoctorDetails(): void {
  const doctor = screen.getByRole('region', { name: 'Icon Doctor' })
  const disclosure = within(doctor).queryByRole('button', { name: 'Show details' })
  if (disclosure) fireEvent.click(disclosure)
}

async function openPreparedDownloadReview(
  downloadName = 'Download ZIP',
  dialogName = 'Download Review',
): Promise<HTMLElement> {
  const gallery = await screen.findByRole('region', { name: /^(?:Generated files|生成的文件)$/ })
  await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))
  // Optional Manifest review lives in the File menu (#286).
  const reviewName = downloadName === '下载 ZIP' ? '先检查文件再下载' : 'Review files, then download'
  fireEvent.click(screen.getByRole('button', { name: reviewName }))
  return screen.findByRole('dialog', { name: dialogName })
}

// One-click Download ZIP (#286): no target or Manifest confirmation.
async function downloadZip(downloadName = 'Download ZIP'): Promise<void> {
  const gallery = await screen.findByRole('region', { name: /^(?:Generated files|生成的文件)$/ })
  await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))
  fireEvent.click(screen.getByRole('button', { name: downloadName }))
}

afterEach(() => {
  cleanup()
  performance.clearMeasures()
  performance.clearMarks()
  resetArtifactGalleryQualificationState()
  const qualificationRoot = globalThis as typeof globalThis & Record<string, unknown>
  delete qualificationRoot[artifactGalleryQualificationGlobalNames.config]
  delete qualificationRoot[artifactGalleryQualificationGlobalNames.bridge]
  window.localStorage.removeItem('icon.display-locale.v1')
  window.localStorage.removeItem('icon.appearance-preference.v1')
  document.documentElement.removeAttribute('data-workbench-appearance')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function uploadSvg(container: HTMLElement, name: string) {
  const input = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
  if (!input) throw new Error('Source input is missing.')
  fireEvent.change(input, {
    target: {
      files: [{
        name: `${name}.svg`,
        type: 'image/svg+xml',
        size: svg.length,
        arrayBuffer: async () => new TextEncoder().encode(svg).buffer,
      }],
    },
  })
  await expectCurrentUpload(name)
}

function currentSourceSummary(): HTMLElement {
  return screen.getByRole('group', { name: 'Current source' })
}

function imageSourceIntake(): HTMLElement {
  fireEvent.click(screen.getByRole('tab', { name: 'Image' }))
  return screen.getByRole('group', { name: 'Image source intake' })
}

async function expectCurrentUpload(name: string): Promise<void> {
  await waitFor(() => expect(currentSourceSummary()).toHaveTextContent(new RegExp(`Upload.*${name}.*1 paths`)))
}

function memoryRecovery() {
  const save = vi.fn(async (project: ProjectDocument) => {
    void project
    return { mode: 'indexeddb' as const }
  })
  return {
    save,
    service: {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save,
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService,
  }
}

function testPwaRuntime(overrides: Partial<PwaRuntime> = {}): PwaRuntime {
  return {
    online: true,
    offline: false,
    offlineReady: false,
    updateAvailable: false,
    reloadRequired: false,
    registrationFailed: false,
    updatePolicy: { state: 'clear' },
    canExport: () => true,
    activateUpdate: vi.fn(async () => undefined),
    dismissUpdate: vi.fn(),
    ...overrides,
  }
}

function stubDesktopCompareLayout(): void {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: query === '(min-width: 1180px)',
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })))
}

function stubNarrowLayout(): void {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: query === '(max-width: 1179px)' || query === '(max-width: 899px)',
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })))
}

function criticalUpdateRuntime(targetVersion = '9.0.0'): PwaRuntime {
  return testPwaRuntime({
    canExport: () => false,
    updatePolicy: {
      state: 'blocked',
      reason: 'critical',
      persistence: 'stored',
      record: {
        schemaVersion: 1,
        blockedAppVersion: '0.1.0',
        targetVersion,
        severity: 'critical',
        discoveredAt: 1,
      },
    },
  })
}

describe('App', () => {
  it('exposes the production-import alpha bounds only to the qualification observer', async () => {
    const qualificationRoot = globalThis as typeof globalThis & Record<string, unknown>
    qualificationRoot[artifactGalleryQualificationGlobalNames.config] = {
      schemaVersion: 1,
      cohort: 'fixture-audit',
      sampleIndex: -1,
    }
    const source = {
      kind: 'raster' as const,
      name: 'qualified-raster',
      byteLength: 4,
      originalMediaType: 'image/png' as const,
      width: 2,
      height: 2,
      rgba: new Uint8ClampedArray(16).fill(255),
      alphaBounds: { minX: 0, minY: 0, width: 2, height: 2 },
      normalizedPng: new Uint8Array([1, 2, 3, 4]),
      sha256: 'a'.repeat(64),
    }
    const project = createDefaultProject(source, { kind: 'upload' })
    const recovery = {
      load: vi.fn(async () => ({
        mode: 'indexeddb' as const,
        project: { mode: 'editable' as const, project, fixtureDifferences: [] },
      })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService

    render(<App
      recovery={recovery}
      exporter={attemptExporterForTest(vi.fn())}
    />)

    await screen.findByText(/Restored recovery snapshot/)
    expect(currentSourceSummary()).toHaveAttribute('data-source-alpha-bounds', '0,0,2,2')
  })

  it('downloads one separately labeled PNG Extras Bundle from the bilingual Workbench surface', async () => {
    const bundle = testExtrasBundle()
    const extrasService = {
      start: vi.fn(async () => bundle),
      cancel: vi.fn(),
    }
    const exporter = attemptExporterForTest(vi.fn())
    const download = mockZipDownload()
    const { container } = render(<App exporter={exporter} extrasService={extrasService} />)

    const panel = screen.getByRole('region', { name: 'Extra sizes' })
    expect(within(panel).queryByText(/Not platform-validated/)).not.toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Generate extra sizes' })).toBeDisabled()

    await uploadSvg(container, 'extras-surface')
    await waitFor(() => expect(exporter.createAttempt).toHaveBeenCalledOnce())
    const platformAttemptCount = vi.mocked(exporter.createAttempt).mock.calls.length

    fireEvent.change(within(panel).getByRole('textbox', { name: 'Square sizes' }), {
      target: { value: '64, 128' },
    })
    fireEvent.click(within(panel).getByRole('button', { name: 'Generate extra sizes' }))

    const extrasDownload = await within(panel).findByRole('button', { name: 'Download extra sizes' })
    expect(extrasService.start).toHaveBeenCalledOnce()
    expect(extrasService.start).toHaveBeenCalledWith(expect.any(Object), '64, 128', ['png'], expect.objectContaining({ onProgress: expect.any(Function) }))
    expect(within(panel).getByText('png/icon-64x64.png')).toBeVisible()
    expect(within(panel).getByText(bundle.inventory.identity)).not.toBeVisible()
    fireEvent.click(within(panel).getByText('Details'))
    expect(within(panel).getByText(bundle.inventory.identity)).toBeVisible()
    expect(download).not.toHaveBeenCalled()
    expect(exporter.createAttempt).toHaveBeenCalledTimes(platformAttemptCount)
    expect(exporter.exportProject).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    expect(within(panel).queryByText(/未经平台验证/)).not.toBeInTheDocument()
    fireEvent.click(within(panel).getByRole('button', { name: '下载额外尺寸' }))

    await waitFor(() => expect(download).toHaveBeenCalledOnce())
    const downloadedBlob = vi.mocked(URL.createObjectURL).mock.calls[0]?.[0]
    if (!(downloadedBlob instanceof Blob)) throw new Error('The Extras Bundle download is missing.')
    await expect(downloadedBlob.arrayBuffer()).resolves.toEqual(bundle.bytes.buffer)
    expect(extrasDownload).toBeInTheDocument()
    expect(exporter.createAttempt).toHaveBeenCalledTimes(platformAttemptCount)
  })

  it('renders compiler-owned Extras request failures bilingually without exposing a download', async () => {
    const compilerMessage = 'Duplicate size from the compiler must not reach the Workbench.'
    const extrasService = {
      start: vi.fn(async () => {
        throw new IconError('extras.request-duplicate', compilerMessage)
      }),
      cancel: vi.fn(),
    }
    const exporter = attemptExporterForTest(vi.fn())
    const { container } = render(<App exporter={exporter} extrasService={extrasService} />)

    await uploadSvg(container, 'extras-invalid-request')
    await waitFor(() => expect(exporter.createAttempt).toHaveBeenCalledOnce())
    const platformAttemptCount = vi.mocked(exporter.createAttempt).mock.calls.length
    const panel = screen.getByRole('region', { name: 'Extra sizes' })

    expect(within(panel).getByRole('textbox', { name: 'Square sizes' })).toHaveAccessibleDescription(
      'Enter up to 20 unique square sizes from 16 through 4096, separated by commas or spaces. Each selected format produces one file per size.',
    )
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Square sizes' }), {
      target: { value: '64, 64' },
    })
    fireEvent.click(within(panel).getByRole('button', { name: 'Generate extra sizes' }))

    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      'Each format and size pair can be requested only once.',
    )
    expect(within(panel).queryByText(compilerMessage)).not.toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Download extra sizes' })).not.toBeInTheDocument()
    expect(extrasService.start).toHaveBeenCalledWith(expect.any(Object), '64, 64', ['png'], expect.objectContaining({ onProgress: expect.any(Function) }))
    expect(exporter.createAttempt).toHaveBeenCalledTimes(platformAttemptCount)
    expect(exporter.exportProject).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    expect(within(panel).getByRole('textbox', { name: '正方形尺寸' })).toHaveAccessibleDescription(
      '最多输入 20 个唯一的正方形尺寸，范围为 16 至 4096，以逗号或空格分隔。每种选中的格式会为每个尺寸生成一个文件。',
    )
    expect(within(panel).getByRole('alert')).toHaveTextContent('每种格式与尺寸的组合只能请求一次。')
    expect(within(panel).queryByText(compilerMessage)).not.toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: '下载额外尺寸' })).not.toBeInTheDocument()
    expect(exporter.createAttempt).toHaveBeenCalledTimes(platformAttemptCount)
  })

  it('keeps the pending Extras surface alive with sub-250ms heartbeats and honest progress facts', async () => {
    let resolveStart: ((bundle: ExtrasBundle) => void) | undefined
    const extrasService = {
      start: vi.fn((_project: unknown, _draft: string, _formats: unknown, options?: Readonly<{ onProgress?: (progress: { completedAssets: number; totalAssets: number }) => void }>) => {
        options?.onProgress?.({ completedAssets: 3, totalAssets: 41 })
        return new Promise<ExtrasBundle>((resolve) => { resolveStart = resolve })
      }),
      cancel: vi.fn(),
    }
    const exporter = attemptExporterForTest(vi.fn())
    const { container } = render(<App exporter={exporter} extrasService={extrasService} />)

    await uploadSvg(container, 'extras-heartbeat')
    await waitFor(() => expect(exporter.createAttempt).toHaveBeenCalledOnce())
    const panel = screen.getByRole('region', { name: 'Extra sizes' })
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Square sizes' }), { target: { value: '64, 128' } })

    vi.useFakeTimers()
    try {
      fireEvent.click(within(panel).getByRole('button', { name: 'Generate extra sizes' }))
      await act(async () => { await Promise.resolve() })

      expect(within(panel).getByRole('status')).toHaveTextContent('Generating extra sizes · 3 of 41')
      const heartbeat = panel.querySelector('[data-extras-heartbeat]')
      expect(heartbeat).not.toBeNull()
      const beatsBefore = Number(heartbeat!.textContent)
      expect(beatsBefore).not.toBeNaN()

      await act(async () => { await vi.advanceTimersByTimeAsync(250) })
      expect(Number(heartbeat!.textContent)).toBeGreaterThan(beatsBefore)

      resolveStart?.(testExtrasBundle())
      await act(async () => { await Promise.resolve() })

      expect(within(panel).getByRole('button', { name: 'Download extra sizes' })).toBeVisible()
      expect(within(panel).queryByRole('status')).toBeNull()
      expect(panel.querySelector('[data-extras-heartbeat]')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('surfaces the envelope capacity ceiling bilingually without exposing a download', async () => {
    const extrasService = {
      start: vi.fn(async () => {
        throw new IconError('extras.archive-capacity', 'capacity exceeded')
      }),
      cancel: vi.fn(),
    }
    const exporter = attemptExporterForTest(vi.fn())
    const { container } = render(<App exporter={exporter} extrasService={extrasService} />)

    await uploadSvg(container, 'extras-capacity')
    await waitFor(() => expect(exporter.createAttempt).toHaveBeenCalledOnce())
    const panel = screen.getByRole('region', { name: 'Extra sizes' })
    fireEvent.click(within(panel).getByRole('button', { name: 'Generate extra sizes' }))

    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      'The request is too large and no package was produced. The project is unchanged; remove large sizes or generate again without SVG.',
    )
    expect(within(panel).queryByRole('button', { name: 'Download extra sizes' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    expect(within(panel).getByRole('alert')).toHaveTextContent(
      '请求过大，未生成任何包。项目未改变；请去掉较大尺寸或去掉 SVG 后重新生成。',
    )
  })

  it('surfaces the square-pixel budget request error bilingually', async () => {
    const extrasService = {
      start: vi.fn(async () => {
        throw new IconError('extras.request-pixel-budget', 'budget exceeded')
      }),
      cancel: vi.fn(),
    }
    const exporter = attemptExporterForTest(vi.fn())
    const { container } = render(<App exporter={exporter} extrasService={extrasService} />)

    await uploadSvg(container, 'extras-pixel-budget')
    await waitFor(() => expect(exporter.createAttempt).toHaveBeenCalledOnce())
    const panel = screen.getByRole('region', { name: 'Extra sizes' })
    fireEvent.click(within(panel).getByRole('button', { name: 'Generate extra sizes' }))

    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      'The requested sizes exceed the budget of 20,000,000 square pixels. Remove a large size and generate again.',
    )

    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    expect(within(panel).getByRole('alert')).toHaveTextContent(
      '请求的尺寸超出了 20,000,000 平方像素的上限。请去掉一个较大的尺寸后重新生成。',
    )
  })

  it('requests WebP alone or alongside PNG through accessible bilingual format controls', async () => {
    const bundle = testExtrasBundle()
    const extrasService = {
      start: vi.fn(async () => bundle),
      cancel: vi.fn(),
    }
    const exporter = attemptExporterForTest(vi.fn())
    const { container } = render(<App exporter={exporter} extrasService={extrasService} />)

    await uploadSvg(container, 'extras-webp-formats')
    await waitFor(() => expect(exporter.createAttempt).toHaveBeenCalledOnce())
    const panel = screen.getByRole('region', { name: 'Extra sizes' })

    const webpBox = within(panel).getByRole('checkbox', { name: 'WebP (lossless)' })
    const pngBox = within(panel).getByRole('checkbox', { name: 'PNG' })
    expect(pngBox).toBeChecked()
    expect(webpBox).not.toBeChecked()
    expect(within(panel).getByRole('group', { name: 'Formats' })).toHaveAccessibleDescription(
      'Choose PNG, lossless WebP, SVG, or any combination.',
    )

    fireEvent.click(webpBox)
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Square sizes' }), { target: { value: '64' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Generate extra sizes' }))

    await within(panel).findByRole('button', { name: 'Download extra sizes' })
    expect(extrasService.start).toHaveBeenCalledWith(expect.any(Object), '64', ['png', 'webp'], expect.objectContaining({ onProgress: expect.any(Function) }))
    expect(within(panel).getByText('Extra sizes ready · 2 PNG · 1 WebP · 1 SVG')).toBeVisible()
    expect(within(panel).getByText('webp/icon-64x64.webp')).toBeVisible()

    fireEvent.click(pngBox)
    fireEvent.click(webpBox)
    expect(within(panel).getByRole('button', { name: 'Generate extra sizes' })).toBeDisabled()

    fireEvent.click(pngBox)
    fireEvent.click(within(panel).getByRole('button', { name: 'Generate extra sizes' }))
    await within(panel).findByRole('button', { name: 'Download extra sizes' })
    expect(extrasService.start).toHaveBeenLastCalledWith(expect.any(Object), '64', ['png'], expect.objectContaining({ onProgress: expect.any(Function) }))

    fireEvent.click(pngBox)
    fireEvent.click(webpBox)
    fireEvent.click(within(panel).getByRole('button', { name: 'Generate extra sizes' }))
    await within(panel).findByRole('button', { name: 'Download extra sizes' })
    expect(extrasService.start).toHaveBeenLastCalledWith(expect.any(Object), '64', ['webp'], expect.objectContaining({ onProgress: expect.any(Function) }))

    fireEvent.click(pngBox)
    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    const zhPanel = screen.getByRole('region', { name: '额外尺寸' })
    expect(within(zhPanel).getByRole('checkbox', { name: 'WebP（无损）' })).toBeChecked()
    expect(within(zhPanel).getByText('额外尺寸已就绪 · PNG 2 个 · WebP 1 个 · SVG 1 个')).toBeVisible()
  })

  it('requests SVG alone or alongside raster sizes through an accessible bilingual eligibility surface', async () => {
    const bundle = testExtrasBundle()
    const extrasService = {
      start: vi.fn(async () => bundle),
      cancel: vi.fn(),
    }
    const exporter = attemptExporterForTest(vi.fn())
    const { container } = render(<App exporter={exporter} extrasService={extrasService} />)

    await uploadSvg(container, 'extras-svg-formats')
    await waitFor(() => expect(exporter.createAttempt).toHaveBeenCalledOnce())
    const panel = screen.getByRole('region', { name: 'Extra sizes' })

    const svgBox = within(panel).getByRole('checkbox', { name: 'SVG (vector)' })
    const pngBox = within(panel).getByRole('checkbox', { name: 'PNG' })
    expect(svgBox).not.toBeChecked()
    expect(svgBox).toHaveAccessibleDescription(
      'SVG adds one 512 × 512 vector file when the source is a path-only SVG with a solid background and no foreground effect. Otherwise your PNG and WebP sizes still work.',
    )

    fireEvent.click(svgBox)
    fireEvent.click(pngBox)
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Square sizes' }), { target: { value: '64' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Generate extra sizes' }))

    await within(panel).findByRole('button', { name: 'Download extra sizes' })
    expect(extrasService.start).toHaveBeenLastCalledWith(expect.any(Object), '64', ['svg'], expect.objectContaining({ onProgress: expect.any(Function) }))
    expect(within(panel).getByText('svg/icon.svg')).toBeVisible()
    expect(within(panel).getByText('512 × 512 viewBox · 431 bytes')).toBeVisible()

    fireEvent.click(pngBox)
    fireEvent.click(within(panel).getByRole('button', { name: 'Generate extra sizes' }))
    await within(panel).findByRole('button', { name: 'Download extra sizes' })
    expect(extrasService.start).toHaveBeenLastCalledWith(expect.any(Object), '64', ['png', 'svg'], expect.objectContaining({ onProgress: expect.any(Function) }))

    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    const zhPanel = screen.getByRole('region', { name: '额外尺寸' })
    const zhSvgBox = within(zhPanel).getByRole('checkbox', { name: 'SVG（矢量）' })
    expect(zhSvgBox).toBeChecked()
    expect(zhSvgBox).toHaveAccessibleDescription(
      '当来源是纯路径 SVG、背景为纯色且没有前景效果时，SVG 会额外生成一个 512 × 512 的矢量文件。否则 PNG 和 WebP 尺寸照常生成。',
    )
    expect(within(zhPanel).getByText('512 × 512 视窗 · 431 字节')).toBeVisible()
    expect(within(zhPanel).getByText('额外尺寸已就绪 · PNG 2 个 · WebP 1 个 · SVG 1 个')).toBeVisible()
  })

  it('reports ineligible SVG requests bilingually with the recovery path and no download', async () => {
    const compilerMessage = 'Ineligible detail from the compiler must not reach the Workbench.'
    const extrasService = {
      start: vi.fn(async () => {
        throw new IconError('extras.svg.background-image', compilerMessage)
      }),
      cancel: vi.fn(),
    }
    const exporter = attemptExporterForTest(vi.fn())
    const { container } = render(<App exporter={exporter} extrasService={extrasService} />)

    await uploadSvg(container, 'extras-svg-ineligible')
    await waitFor(() => expect(exporter.createAttempt).toHaveBeenCalledOnce())
    const platformAttemptCount = vi.mocked(exporter.createAttempt).mock.calls.length
    const panel = screen.getByRole('region', { name: 'Extra sizes' })

    fireEvent.click(within(panel).getByRole('checkbox', { name: 'SVG (vector)' }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Generate extra sizes' }))

    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      'Image backgrounds cannot be serialized to SVG. No package was produced; your PNG and WebP sizes remain available — generate again without SVG.',
    )
    expect(within(panel).queryByText(compilerMessage)).not.toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Download extra sizes' })).not.toBeInTheDocument()
    expect(extrasService.start).toHaveBeenLastCalledWith(expect.any(Object), '64, 128, 256, 512', ['png', 'svg'], expect.objectContaining({ onProgress: expect.any(Function) }))
    expect(exporter.createAttempt).toHaveBeenCalledTimes(platformAttemptCount)
    expect(exporter.exportProject).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    const zhPanel = screen.getByRole('region', { name: '额外尺寸' })
    expect(within(zhPanel).getByRole('alert')).toHaveTextContent(
      '图片背景无法序列化为 SVG。未生成任何包；您的 PNG 与 WebP 尺寸仍然可用——去掉 SVG 后重新生成即可。',
    )
    expect(within(zhPanel).queryByText(compilerMessage)).not.toBeInTheDocument()
    expect(within(zhPanel).queryByRole('button', { name: '下载额外尺寸' })).not.toBeInTheDocument()
  })

  it('cancels an in-flight Extras request bilingually and restores focus to the generate control', async () => {
    type PendingExtrasRequest = ReturnType<typeof deferred<ExtrasBundle>>
    const pending: PendingExtrasRequest[] = []
    const extrasService = {
      start: vi.fn(() => {
        const request = deferred<ExtrasBundle>()
        pending.push(request)
        return request.promise
      }),
      cancel: vi.fn(() => {
        const request = pending[pending.length - 1]
        if (!request) return
        request.promise.catch(() => undefined)
        request.reject(new DOMException('extras-user-cancelled', 'AbortError'))
      }),
    }
    const exporter = attemptExporterForTest(vi.fn())
    const { container } = render(<App exporter={exporter} extrasService={extrasService} />)

    await uploadSvg(container, 'extras-cancel')
    await waitFor(() => expect(exporter.createAttempt).toHaveBeenCalledOnce())
    const panel = screen.getByRole('region', { name: 'Extra sizes' })
    expect(within(panel).queryByRole('button', { name: 'Cancel extra sizes' })).not.toBeInTheDocument()

    fireEvent.click(within(panel).getByRole('button', { name: 'Generate extra sizes' }))
    const cancelButton = within(panel).getByRole('button', { name: 'Cancel extra sizes' })
    expect(cancelButton).toBeEnabled()
    expect(within(panel).getByRole('button', { name: 'Generating extra sizes…' })).toBeDisabled()

    fireEvent.click(cancelButton)
    expect(extrasService.cancel).toHaveBeenLastCalledWith('extras-user-cancelled')
    const generateButton = await within(panel).findByRole('button', { name: 'Generate extra sizes' })
    expect(generateButton).toBeEnabled()
    await waitFor(() => expect(generateButton).toHaveFocus())
    expect(within(panel).queryByRole('button', { name: 'Cancel extra sizes' })).not.toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Download extra sizes' })).not.toBeInTheDocument()
    expect(within(panel).queryByRole('alert')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    const zhPanel = screen.getByRole('region', { name: '额外尺寸' })
    expect(within(zhPanel).queryByRole('button', { name: '取消生成额外尺寸' })).not.toBeInTheDocument()
    fireEvent.click(within(zhPanel).getByRole('button', { name: '生成额外尺寸' }))
    fireEvent.click(within(zhPanel).getByRole('button', { name: '取消生成额外尺寸' }))
    expect(extrasService.cancel).toHaveBeenLastCalledWith('extras-user-cancelled')
    const zhGenerateButton = await within(zhPanel).findByRole('button', { name: '生成额外尺寸' })
    expect(zhGenerateButton).toBeEnabled()
    await waitFor(() => expect(zhGenerateButton).toHaveFocus())
    expect(within(zhPanel).queryByRole('button', { name: '取消生成额外尺寸' })).not.toBeInTheDocument()
    expect(within(zhPanel).queryByRole('button', { name: '下载额外尺寸' })).not.toBeInTheDocument()
    expect(within(zhPanel).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('presents only current bilingual Live Preflight states accessibly', async () => {
    const oldRequest = deferred<LivePreflightSnapshot>()
    const currentRequest = deferred<LivePreflightSnapshot>()
    const rejectedRequest = deferred<LivePreflightSnapshot>()
    const requests = [oldRequest, currentRequest, rejectedRequest]
    let requestIndex = 0
    const createLivePreflight = vi.fn(() => requests[requestIndex++].promise)
    const { container } = render(<App createLivePreflight={createLivePreflight} />)

    await uploadSvg(container, 'old-preflight')
    await waitFor(() => expect(createLivePreflight).toHaveBeenCalledTimes(1))
    let region = screen.getByRole('region', { name: 'Quick check' })
    expect(within(region).getByText(
      'Checking…',
    )).toHaveAttribute('aria-live', 'polite')
    expect(within(region).queryAllByRole('button').every((button) => (
      button.getAttribute('aria-controls') === 'live-preflight-details'
    ))).toBe(true)
    expect(within(region).queryByRole('link')).not.toBeInTheDocument()

    await uploadSvg(container, 'current-preflight')
    await waitFor(() => expect(createLivePreflight).toHaveBeenCalledTimes(2))
    await act(async () => {
      oldRequest.resolve({
        scope: 'partial',
        projectIdentity: 'old-snapshot-identity',
        issues: [testDoctorIssue({
          issueId: 'old-shadow',
          ruleId: 'android.play.icon.no-outer-shadow',
          severity: 'warning',
          title: 'Old outer shadow warning',
        })],
      })
      await oldRequest.promise
    })
    region = screen.getByRole('region', { name: 'Quick check' })
    expect(within(region).getByText(
      'Checking…',
    )).toHaveAttribute('aria-live', 'polite')
    expect(region).not.toHaveTextContent('old-snapshot-identity')
    expect(region).not.toHaveTextContent('Play icon outer-shadow review')

    await act(async () => {
      currentRequest.resolve({
        scope: 'partial',
        projectIdentity: 'current-snapshot-identity',
        issues: [testDoctorIssue({
          issueId: 'current-safe-zone',
          ruleId: 'android.launcher.adaptive.safe-zone',
          severity: 'warning',
          title: 'Current safe-zone warning',
        })],
      })
      await currentRequest.promise
    })
    region = screen.getByRole('region', { name: 'Quick check' })
    expect(within(region).getByText(
      'Checked the current version.',
    )).toHaveAttribute('aria-live', 'polite')
    expect(region).toHaveTextContent('Adaptive icon safe-zone review')

    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    region = screen.getByRole('region', { name: '快速检查' })
    expect(within(region).getByText(
      '已检查当前版本。',
    )).toHaveAttribute('aria-live', 'polite')
    expect(region).toHaveTextContent('Adaptive 图标安全区复核')

    const rejectedInput = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!rejectedInput) throw new Error('Source input is missing.')
    fireEvent.change(rejectedInput, { target: { files: [sourceFile('rejected-preflight.svg')] } })
    await waitFor(() => expect(screen.getByRole('group', { name: '当前来源' })).toHaveTextContent(
      /上传.*rejected-preflight.*1 条路径/,
    ))
    await waitFor(() => expect(createLivePreflight).toHaveBeenCalledTimes(3))
    region = screen.getByRole('region', { name: '快速检查' })
    expect(within(region).getByText('正在检查…')).toHaveAttribute(
      'aria-live',
      'polite',
    )
    await act(async () => {
      rejectedRequest.reject(new Error('controlled current rejection'))
      await rejectedRequest.promise.catch(() => undefined)
    })
    expect(within(region).getByRole('alert')).toHaveTextContent(
      '快速检查未能运行。项目没有变化；下载前 Icon 医生仍会完整检查。',
    )
    expect(region).not.toHaveTextContent('current-snapshot-identity')
  })

  it('defaults to English and persists a device-local Chinese Display Locale', () => {
    const view = render(<App />)

    expect(screen.getByRole('button', { name: 'EN' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.documentElement).toHaveAttribute('lang', 'en')

    fireEvent.click(screen.getByRole('button', { name: '中文' }))

    expect(screen.getByRole('button', { name: '中文' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.documentElement).toHaveAttribute('lang', 'zh-CN')
    expect(window.localStorage.getItem('icon.display-locale.v1')).toBe('zh-CN')
    expect(screen.getByRole('heading', { name: '来源' })).toBeVisible()
    expect(screen.getByRole('heading', { name: '实时预览' })).toBeVisible()
    expect(screen.getByRole('button', { name: '下载 ZIP' })).toBeDisabled()
    fireEvent.click(screen.getByRole('tab', { name: '图像' }))
    expect(screen.getByRole('button', { name: '试用示例' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '文字' }))
    fireEvent.change(screen.getByRole('textbox', { name: '文字' }), { target: { value: '👍' } })
    expect(screen.getByRole('alert')).toHaveTextContent('Emoji 序列无法用作文字来源。')

    view.unmount()
    render(<App />)
    expect(screen.getByRole('button', { name: '中文' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('previews and applies one Recipe Preset as one recoverable project edit', async () => {
    const selected = await sourceExampleCatalog.select('orbit')
    const project: ProjectDocument = {
      ...createDefaultProject(selected.source, selected.origin),
      enabledTargets: ['android', 'web'],
      overrides: { android: { recipe: { foreground: { scale: 0.9 } } } },
    }
    const recoverySave = vi.fn(async (projectToSave: ProjectDocument) => {
      void projectToSave
      return { mode: 'indexeddb' as const }
    })
    const recovery = {
      load: vi.fn(async () => ({
        mode: 'indexeddb' as const,
        project: { mode: 'editable' as const, project, fixtureDifferences: [] },
      })),
      save: recoverySave,
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    render(<App recovery={recovery} />)

    await screen.findByText(/Restored recovery snapshot/)

    const selector = screen.getByRole('combobox', { name: 'Recipe Preset' })
    expect(within(selector).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Choose a Recipe',
      'Calm Blue',
      'Soft Depth',
    ])
    fireEvent.change(selector, { target: { value: 'soft-depth' } })

    const review = await screen.findByRole('region', { name: 'Review Recipe changes' })
    expect(within(review).getByRole('columnheader', { name: 'Field' })).toBeVisible()
    expect(within(review).getByRole('columnheader', { name: 'Before' })).toBeVisible()
    expect(within(review).getByRole('columnheader', { name: 'After' })).toBeVisible()
    expect(within(review).getByRole('row', {
      name: /Background type.*Solid.*Linear Gradient/,
    })).toBeVisible()
    expect(within(review).getByRole('row', {
      name: /Foreground scale.*0\.7272727272727273.*0\.78/,
    })).toBeVisible()
    expect(recoverySave).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    const localizedReview = screen.getByRole('region', { name: '复核配方更改' })
    expect(within(localizedReview).getByRole('columnheader', { name: '更改前' })).toBeVisible()
    expect(within(localizedReview).getByRole('columnheader', { name: '更改后' })).toBeVisible()
    expect(within(localizedReview).getByRole('row', {
      name: /背景类型.*纯色.*线性渐变/,
    })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: '应用配方' }))
    expect(screen.getByRole('status')).toHaveTextContent('已应用配方 · Soft Depth · 可撤销')
    expect(screen.getByRole('button', { name: '撤销' })).toBeEnabled()

    await waitFor(() => expect(recoverySave).toHaveBeenCalledOnce(), { timeout: 1_500 })
    const recovered = recoverySave.mock.calls[0]?.[0]
    expect(recovered).toBeDefined()
    expect(recovered?.source).toEqual(project.source)
    expect(recovered?.sourceOrigin).toEqual(project.sourceOrigin)
    expect(recovered?.enabledTargets).toEqual(project.enabledTargets)
    expect(recovered?.overrides).toEqual(project.overrides)
    expect(recovered?.recipe).toEqual({
      background: {
        kind: 'linear-gradient',
        startColor: { red: 45, green: 52, blue: 90, alpha: 255 },
        endColor: { red: 99, green: 102, blue: 241, alpha: 255 },
        angleDegrees: 135,
      },
      foreground: {
        scale: 0.78,
        positionX: 0.04,
        positionY: -0.03,
        padding: 0.06,
        trim: true,
        effect: 'drop-shadow',
      },
    })
    expect(recovered?.appliedRecipePreset).toEqual({
      presetId: 'soft-depth',
      presetVersion: '1.0.0',
      presetFingerprint: '189a6618471c526c5254c23e56b12b9d67657eb13a344513673414edc9d6cfd4',
    })

    fireEvent.click(screen.getByRole('button', { name: '撤销' }))
    expect(screen.getByRole('button', { name: '撤销' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '重做' })).toBeEnabled()
    expect(screen.getByRole('region', { name: '复核配方更改' })).toBeVisible()
  }, 10_000)

  it('keeps Workbench Appearance device-local, bilingual, and separate from Preview Context and history', async () => {
    const exportProject = vi.fn()
    const exporter = attemptExporterForTest(exportProject)
    const { service: recovery, save: recoverySave } = memoryRecovery()
    const projectFileOrZipDownload = mockZipDownload()
    const view = render(<App exporter={exporter} recovery={recovery} />)
    await waitFor(() => expect(recovery.load).toHaveBeenCalledOnce())

    expect(within(screen.getByRole('group', { name: 'Workbench Appearance' }))
      .getAllByRole('button')
      .map((button) => button.textContent)).toEqual(['System', 'Light', 'Dark'])
    const storageBeforeAppearanceChange = Object.fromEntries(
      Array.from({ length: window.localStorage.length }, (_, index) => window.localStorage.key(index))
        .filter((key): key is string => key !== null)
        .map((key) => [key, window.localStorage.getItem(key)]),
    )
    const appearanceAuthoritySnapshot = () => ({
      beforeUnloadPrevented: beforeUnloadPrevented(),
      previewAndroidPressed: screen.getByRole('button', { name: 'Preview Android' }).getAttribute('aria-pressed'),
      undoDisabled: (screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled,
      redoDisabled: (screen.getByRole('button', { name: 'Redo' }) as HTMLButtonElement).disabled,
      saveProjectDisabled: (screen.getByRole('button', { name: 'Save Project' }) as HTMLButtonElement).disabled,
      downloadZipDisabled: (screen.getByRole('button', { name: 'Download ZIP' }) as HTMLButtonElement).disabled,
      openProjectDisabled: (screen.getByRole('button', { name: 'Open Project' }) as HTMLButtonElement).disabled,
      doctorDetailsVisible: screen.queryByRole('button', { name: 'Show details' }) !== null,
      downloadReviewVisible: screen.queryByRole('dialog', { name: 'Download Review' }) !== null,
      lastExportVisible: screen.queryByText('Last export passed') !== null,
    })
    const authorityBeforeAppearanceChange = appearanceAuthoritySnapshot()
    expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Preview Android' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(within(screen.getByRole('group', { name: 'Workbench Appearance' })).getByRole('button', { name: 'Dark' }))

    expect(document.documentElement).toHaveAttribute('data-workbench-appearance', 'dark')
    expect(window.localStorage.getItem('icon.appearance-preference.v1')).toBe('dark')
    const storageAfterAppearanceChange = Object.fromEntries(
      Array.from({ length: window.localStorage.length }, (_, index) => window.localStorage.key(index))
        .filter((key): key is string => key !== null)
        .map((key) => [key, window.localStorage.getItem(key)]),
    )
    const storageKeysBeforeAndAfter = new Set([
      ...Object.keys(storageBeforeAppearanceChange),
      ...Object.keys(storageAfterAppearanceChange),
    ])
    expect([...storageKeysBeforeAndAfter].filter(
      (key) => storageAfterAppearanceChange[key] !== storageBeforeAppearanceChange[key],
    )).toEqual(['icon.appearance-preference.v1'])
    expect(Object.keys(storageBeforeAppearanceChange).filter(
      (key) => !(key in storageAfterAppearanceChange),
    )).toEqual([])
    expect(appearanceAuthoritySnapshot()).toEqual(authorityBeforeAppearanceChange)
    expect(recoverySave).not.toHaveBeenCalled()
    expect(recovery.clear).not.toHaveBeenCalled()
    expect(exporter.createAttempt).not.toHaveBeenCalled()
    expect(exportProject).not.toHaveBeenCalled()
    expect(projectFileOrZipDownload).not.toHaveBeenCalled()
    expect(URL.createObjectURL).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Preview Android' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    expect(within(screen.getByRole('group', { name: '工作台外观' })).getByRole('button', { name: '深色' })).toHaveAttribute('aria-pressed', 'true')

    view.unmount()
    render(<App />)
    expect(within(screen.getByRole('group', { name: '工作台外观' })).getByRole('button', { name: '深色' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.documentElement).toHaveAttribute('data-workbench-appearance', 'dark')
  })

  it('keeps System Appearance synchronized with operating-system changes after initial load', () => {
    const systemAppearanceListeners = new Set<(event: MediaQueryListEvent) => void>()
    const addSystemAppearanceListener = vi.fn((
      type: string,
      listener: (event: MediaQueryListEvent) => void,
    ) => {
      if (type === 'change') systemAppearanceListeners.add(listener)
    })
    const removeSystemAppearanceListener = vi.fn((
      type: string,
      listener: (event: MediaQueryListEvent) => void,
    ) => {
      if (type === 'change') systemAppearanceListeners.delete(listener)
    })
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query === '(prefers-color-scheme: dark)',
      media: query,
      onchange: null,
      addEventListener: query === '(prefers-color-scheme: dark)'
        ? addSystemAppearanceListener
        : vi.fn(),
      removeEventListener: query === '(prefers-color-scheme: dark)'
        ? removeSystemAppearanceListener
        : vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })))

    const view = render(<App />)

    expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.documentElement).toHaveAttribute('data-workbench-appearance', 'dark')
    expect(addSystemAppearanceListener).toHaveBeenCalledOnce()
    expect(systemAppearanceListeners.size).toBe(1)
    const initialSystemListener = [...systemAppearanceListeners][0]
    if (!initialSystemListener) throw new Error('Initial System Appearance listener is missing.')

    act(() => {
      initialSystemListener({ matches: false, media: '(prefers-color-scheme: dark)' } as MediaQueryListEvent)
    })

    expect(document.documentElement).toHaveAttribute('data-workbench-appearance', 'light')
    expect(window.localStorage.getItem('icon.appearance-preference.v1')).toBe('system')

    fireEvent.click(within(screen.getByRole('group', { name: 'Workbench Appearance' })).getByRole('button', { name: 'Dark' }))
    expect(document.documentElement).toHaveAttribute('data-workbench-appearance', 'dark')
    expect(systemAppearanceListeners.size).toBe(0)
    expect(removeSystemAppearanceListener).toHaveBeenCalledOnce()
    expect(removeSystemAppearanceListener).toHaveBeenLastCalledWith('change', initialSystemListener)

    act(() => {
      initialSystemListener({ matches: false, media: '(prefers-color-scheme: dark)' } as MediaQueryListEvent)
    })
    expect(document.documentElement).toHaveAttribute('data-workbench-appearance', 'dark')

    fireEvent.click(screen.getByRole('button', { name: 'Light' }))
    expect(document.documentElement).toHaveAttribute('data-workbench-appearance', 'light')
    expect(systemAppearanceListeners.size).toBe(0)
    expect(addSystemAppearanceListener).toHaveBeenCalledOnce()

    act(() => {
      initialSystemListener({ matches: true, media: '(prefers-color-scheme: dark)' } as MediaQueryListEvent)
    })
    expect(document.documentElement).toHaveAttribute('data-workbench-appearance', 'light')

    fireEvent.click(screen.getByRole('button', { name: 'System' }))
    expect(document.documentElement).toHaveAttribute('data-workbench-appearance', 'dark')
    expect(addSystemAppearanceListener).toHaveBeenCalledTimes(2)
    expect(systemAppearanceListeners.size).toBe(1)
    const resubscribedSystemListener = [...systemAppearanceListeners][0]
    if (!resubscribedSystemListener) throw new Error('Resubscribed System Appearance listener is missing.')
    expect(resubscribedSystemListener).not.toBe(initialSystemListener)

    act(() => {
      resubscribedSystemListener({
        matches: false,
        media: '(prefers-color-scheme: dark)',
      } as MediaQueryListEvent)
    })
    expect(document.documentElement).toHaveAttribute('data-workbench-appearance', 'light')
    expect(window.localStorage.getItem('icon.appearance-preference.v1')).toBe('system')

    view.unmount()
    expect(systemAppearanceListeners.size).toBe(0)
    expect(removeSystemAppearanceListener).toHaveBeenCalledTimes(2)
    expect(removeSystemAppearanceListener).toHaveBeenLastCalledWith(
      'change',
      resubscribedSystemListener,
    )
  })

  it('resolves System from a newly subscribed dark MediaQueryList without waiting for a change event', () => {
    const systemMediaQueries: Array<Readonly<{
      mediaQuery: MediaQueryList
      addEventListener: ReturnType<typeof vi.fn>
    }>> = []
    vi.stubGlobal('matchMedia', vi.fn((query: string) => {
      const isSystemAppearance = query === '(prefers-color-scheme: dark)'
      const addEventListener = vi.fn()
      const mediaQuery = {
        matches: isSystemAppearance && systemMediaQueries.length > 0,
        media: query,
        onchange: null,
        addEventListener,
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      } as unknown as MediaQueryList
      if (isSystemAppearance) systemMediaQueries.push({ mediaQuery, addEventListener })
      return mediaQuery
    }))

    render(<App />)

    expect(systemMediaQueries).toHaveLength(2)
    const [initialSystemMediaQuery, subscribedSystemMediaQuery] = systemMediaQueries
    if (!initialSystemMediaQuery || !subscribedSystemMediaQuery) {
      throw new Error('Expected distinct initial and subscribed System Appearance media queries.')
    }
    expect(initialSystemMediaQuery.mediaQuery).not.toBe(subscribedSystemMediaQuery.mediaQuery)
    expect(initialSystemMediaQuery.mediaQuery.matches).toBe(false)
    expect(subscribedSystemMediaQuery.mediaQuery.matches).toBe(true)
    expect(initialSystemMediaQuery.addEventListener).not.toHaveBeenCalled()
    expect(subscribedSystemMediaQuery.addEventListener).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.documentElement).toHaveAttribute('data-workbench-appearance', 'dark')
  })

  it('retranslates authoring, project, target, recovery, and help messages without moving focus or writing history', async () => {
    stubDesktopCompareLayout()
    const { service: recovery, save: recoverySave } = memoryRecovery()
    render(<App recovery={recovery} />)

    fireEvent.click(screen.getByRole('tab', { name: 'Image' }))
    fireEvent.click(screen.getByRole('button', { name: 'Try a sample' }))
    await waitFor(() => expect(recoverySave).toHaveBeenCalledOnce(), { timeout: 1_500 })
    recoverySave.mockClear()

    const includeWeb = screen.getByRole('checkbox', { name: 'Include Web in Preview and Download' })
    fireEvent.click(includeWeb)
    expect(screen.getByRole('status')).toHaveTextContent('Web · Excluded')

    const scale = screen.getByRole('slider', { name: 'Foreground scale' })
    scale.focus()
    fireEvent.click(screen.getByRole('button', { name: '中文' }))

    expect(screen.getByRole('slider', { name: '前景缩放' })).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent('Web · 已排除')
    expect(screen.getByRole('heading', { name: '前景' })).toBeVisible()
    expect(screen.getByRole('heading', { name: '背景' })).toBeVisible()
    expect(screen.getByRole('heading', { name: '目标' })).toBeVisible()
    expect(screen.getByRole('checkbox', { name: '在预览和下载中包含 Web' })).not.toBeChecked()
    const foregroundPanel = screen.getByRole('heading', { name: '前景' }).closest('[data-workbench-section="foreground"]')
    expect(foregroundPanel).not.toBeNull()
    expect(within(foregroundPanel as HTMLElement).getByText('所有平台共用')).toBeVisible()
    expect(screen.getByRole('textbox', { name: '背景十六进制值' })).toBeVisible()
    const exactScale = screen.getByRole('spinbutton', { name: '前景缩放精确值' })
    fireEvent.change(exactScale, { target: { value: 'not-a-number' } })
    expect(screen.getByText('前景缩放必须是数值。')).toHaveAttribute('role', 'alert')
    fireEvent.click(screen.getByRole('button', { name: 'EN' }))
    expect(screen.getByText('Foreground scale requires a numeric value.')).toHaveAttribute('role', 'alert')
    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    const retransmittedExactScale = screen.getByRole('spinbutton', { name: '前景缩放精确值' })
    expect(screen.getByText('前景缩放必须是数值。')).toHaveAttribute('role', 'alert')
    fireEvent.keyDown(retransmittedExactScale, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: '自定义 Android' }))
    expect(screen.getByLabelText('Android Adaptive 缩放覆盖状态')).toHaveTextContent('继承')
    expect(screen.getByRole('button', { name: '将 Android Adaptive 重置为 共享' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '图层' }))
    expect(screen.getByText('构图来源并应用无。')).toBeVisible()
    const publicInformation = screen.getByRole('contentinfo', { name: '公共信息' })
    expect(within(publicInformation).getByRole('link', { name: '隐私' })).toHaveAttribute('href', '/privacy.html')
    expect(within(publicInformation).getByRole('link', { name: '第三方声明' })).toHaveAttribute('href', '/notices.html')
    expect(within(publicInformation).getByRole('link', { name: '规范来源' })).toHaveAttribute('href', '/sources.html')
    expect(within(publicInformation).getByRole('link', { name: '集成帮助' })).toHaveAttribute('href', '/integration.html')

    await waitFor(() => expect(recoverySave).toHaveBeenCalledOnce(), { timeout: 1_500 })
    recoverySave.mockClear()
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 800)))
    expect(recoverySave).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '撤销' })).toBeEnabled()
  }, 10_000)

  it('keeps one Source to Doctor delivery journey bilingual without changing project facts', async () => {
    const issue = {
      ...testDoctorIssue({
        issueId: 'canonical-web-fact',
        ruleId: 'web.canonical.fact',
        severity: 'info',
        title: 'Canonical English diagnostic',
      }),
      affectedArtifacts: [{ artifactId: 'web-icon-192', path: 'web/icons/icon-192.png' }],
    }
    const artifacts = [{
      target: 'web',
      path: 'web/icons/icon-192.png',
      mediaType: 'image/png',
      byteLength: 3,
      sha256: 'a'.repeat(64),
      sourceRuleIds: ['web.canonical.fact'],
    }] as const
    const exportBytes = new Uint8Array([7, 8, 9])
    const exportProject = vi.fn(async (_project, options) => {
      options?.onProgress?.('verify', 'web')
      options?.onIssues?.([issue])
      return {
        filename: 'icon-delivery.zip',
        bytes: exportBytes,
        report: { status: 'passed' as const, issues: [issue], artifacts },
      }
    })
    const exporter = attemptExporterForTest(exportProject)
    const { service: recovery, save: recoverySave } = memoryRecovery()
    const download = mockZipDownload()
    const writeText = vi.fn(async (payload: string) => { void payload })
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    render(<App exporter={exporter} recovery={recovery} />)

    fireEvent.click(screen.getByRole('tab', { name: 'Image' }))
    fireEvent.click(screen.getByRole('button', { name: 'Try a sample' }))
    expect(await screen.findByText(
      `Sample selected · ${sourceExamples[0].name} · ready to export`,
    )).toBeVisible()
    await waitFor(() => expect(recoverySave).toHaveBeenCalledOnce(), { timeout: 1_500 })
    recoverySave.mockClear()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Save Project' }))
    expect(await screen.findByText(/Saved .*\.icon-project · verified project round trip/)).toBeVisible()
    await downloadZip()
    expect(await screen.findByText('Last export passed')).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Downloaded icon-delivery.zip · 1 icon file (Web 1) + Icon Doctor report')
    fireEvent.click(within(screen.getByRole('region', { name: 'Icon Doctor' })).getByRole('button', { name: 'Show details' }))
    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostics' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce())
    const englishDiagnostics = writeText.mock.calls[0][0]
    writeText.mockClear()

    fireEvent.click(screen.getByRole('button', { name: '中文' }))

    expect(screen.getByRole('heading', { name: '来源' })).toBeVisible()
    expect(screen.getByRole('tab', { name: '图像' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('heading', { name: '实时预览' })).toBeVisible()
    expect(screen.getByRole('button', { name: '保存项目' })).toBeEnabled()
    expect(screen.getByRole('heading', { name: 'Icon 医生' })).toBeVisible()
    expect(screen.getByText('上次导出已通过')).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('已复制 Icon 医生诊断信息 · 已排除项目数据')
    const canonicalIssue = screen.getByText('诊断问题 · web.canonical.fact').closest('li') as HTMLElement
    expect(within(canonicalIssue).getByText('web · web.canonical.fact')).not.toBeVisible()
    fireEvent.click(within(canonicalIssue).getByText('技术细节'))
    expect(screen.getByText('web · web.canonical.fact')).toBeVisible()
    expect(screen.getByText('诊断问题 · web.canonical.fact').closest('li')).toHaveTextContent(
      'web-icon-192 (web/icons/icon-192.png)',
    )
    expect(screen.getByText('前景效果 · 无')).toBeVisible()
    expect(screen.getByRole('button', { name: '撤销' })).toBeDisabled()

    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 800)))
    expect(recoverySave).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '复制诊断信息' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce())
    expect(writeText.mock.calls[0][0]).toBe(englishDiagnostics)
    expect(writeText.mock.calls[0][0]).toContain('web.canonical.fact')
    expect(writeText.mock.calls[0][0]).toContain('Canonical English diagnostic')

    fireEvent.click(screen.getByRole('button', { name: '保存项目' }))
    expect(await screen.findByText(/\u5df2\u4fdd\u5b58 .*\.icon-project · 项目往返验证通过/)).toBeVisible()
    await downloadZip('下载 ZIP')
    expect(await screen.findByText('已下载 icon-delivery.zip · 1 个图标文件（Web 1）+ Icon 医生报告')).toBeVisible()

    expect(exportProject).toHaveBeenCalledTimes(2)
    expect(exportProject.mock.calls[1][0]).toEqual(exportProject.mock.calls[0][0])
    expect(artifacts).toEqual([expect.objectContaining({
      target: 'web',
      path: 'web/icons/icon-192.png',
      sourceRuleIds: ['web.canonical.fact'],
    })])
    expect(exportBytes).toEqual(new Uint8Array([7, 8, 9]))
    expect(download).toHaveBeenCalledTimes(4)
  }, 15_000)

  it('renders the workbench with export and project save disabled until a valid source exists', () => {
    render(<App />)

    expect(screen.getByRole('heading', { name: 'Icon workbench' })).toBeVisible()
    expect(screen.getByText('File')).toBeVisible()
    const publicInformation = screen.getByRole('contentinfo', { name: 'Public information' })
    expect(publicInformation).not.toHaveTextContent('Web technical preview.')
    expect(publicInformation).not.toHaveTextContent(/Public MVP certification remains incomplete/)
    expect(within(publicInformation).queryByText(/Source files, rendering, validation, and ZIP packaging stay in this browser/)).not.toBeInTheDocument()
    expect(within(publicInformation).getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy.html')
    expect(within(publicInformation).getByRole('link', { name: 'Third-party notices' })).toHaveAttribute('href', '/notices.html')
    expect(within(publicInformation).getByRole('link', { name: 'Specification sources' })).toHaveAttribute('href', '/sources.html')
    expect(within(publicInformation).getByRole('link', { name: 'Integration help' })).toHaveAttribute('href', '/integration.html')
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save Project' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Open Project' })).toBeEnabled()
    expect(screen.getAllByRole('status').some((status) => status.textContent?.includes('Choose an icon'))).toBe(true)
  })

  it('shares the exact normal Save bytes once and marks the unchanged project saved', async () => {
    const adapter: ProjectShareAdapter = {
      canShare: vi.fn(() => true),
      share: vi.fn(async () => 'shared' as const),
    }
    const { container } = render(
      <App exporter={attemptExporterForTest(vi.fn())} projectShareAdapter={adapter} />,
    )
    await uploadSvg(container, 'share-exact')
    const download = mockZipDownload()

    fireEvent.click(screen.getByRole('button', { name: 'Save Project' }))
    await screen.findByText(/Saved .*\.icon-project · verified project round trip/)
    const createObjectURL = vi.mocked(URL.createObjectURL)
    const savedBlob = createObjectURL.mock.calls[0]?.[0]
    if (!(savedBlob instanceof Blob)) throw new Error('The normal Save download is missing.')
    const savedBytes = new Uint8Array(await savedBlob.arrayBuffer())
    createObjectURL.mockClear()
    download.mockClear()

    fireEvent.click(screen.getByRole('button', { name: 'Share Project' }))

    await waitFor(() => expect(adapter.share).toHaveBeenCalledOnce())
    const sharedPayload = vi.mocked(adapter.share).mock.calls[0][0]
    expect(sharedPayload.bytes).toEqual(savedBytes)
    expect(createObjectURL).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
    expect(beforeUnloadPrevented()).toBe(false)
    expect(screen.getByRole('status')).toHaveTextContent(
      'Project shared · exact project file handed to the system',
    )
  })

  it('downloads the same canonical fallback once when file sharing is unavailable', async () => {
    const adapter: ProjectShareAdapter = {
      canShare: vi.fn(() => false),
      share: vi.fn(async () => 'shared' as const),
    }
    const { container } = render(
      <App exporter={attemptExporterForTest(vi.fn())} projectShareAdapter={adapter} />,
    )
    await uploadSvg(container, 'share-fallback')
    const download = mockZipDownload()

    fireEvent.click(screen.getByRole('button', { name: 'Share Project' }))

    await screen.findByText('File sharing unavailable · saved share-fallback.icon-project instead')
    expect(adapter.canShare).toHaveBeenCalledOnce()
    expect(adapter.share).not.toHaveBeenCalled()
    expect(download).toHaveBeenCalledOnce()
    await waitFor(() => expect(beforeUnloadPrevented()).toBe(false))
  })

  it('keeps a dirty shared project dirty without changing history, recovery, Doctor, Manifest, or storage', async () => {
    const exportProject = vi.fn()
    const { service: recovery, save: recoverySave } = memoryRecovery()
    const adapter: ProjectShareAdapter = {
      canShare: vi.fn(() => true),
      share: vi.fn(async () => 'shared' as const),
    }
    const { container } = render(
      <App
        exporter={attemptExporterForTest(exportProject)}
        recovery={recovery}
        projectShareAdapter={adapter}
      />,
    )
    await uploadSvg(container, 'share-state')
    await waitFor(() => expect(recoverySave).toHaveBeenCalled())

    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 800)))
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled()
    await waitFor(() => expect(beforeUnloadPrevented()).toBe(false), { timeout: 3_000 })
    const leaveWarningBefore = beforeUnloadPrevented()
    recoverySave.mockClear()
    const doctorBefore = screen.getByLabelText('Android diagnostic').textContent
    const storageBefore = Array.from({ length: window.localStorage.length }, (_, index) => {
      const key = window.localStorage.key(index)
      return key ? [key, window.localStorage.getItem(key)] : undefined
    }).filter(Boolean)
    const manifestBefore = screen.queryByText('Last export passed')?.textContent
    const download = mockZipDownload()

    fireEvent.click(screen.getByRole('button', { name: 'Share Project' }))
    await screen.findByText('Project shared · exact project file handed to the system')
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 800)))

    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled()
    expect(screen.getByLabelText('Android diagnostic')).toHaveTextContent(doctorBefore ?? '')
    expect(screen.queryByText('Last export passed')?.textContent).toBe(manifestBefore)
    expect(recoverySave).not.toHaveBeenCalled()
    expect(exportProject).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
    expect(Array.from({ length: window.localStorage.length }, (_, index) => {
      const key = window.localStorage.key(index)
      return key ? [key, window.localStorage.getItem(key)] : undefined
    }).filter(Boolean)).toEqual(storageBefore)
    expect(beforeUnloadPrevented()).toBe(leaveWarningBefore)
  }, 10_000)

  it.each([
    ['rejected', 'System sharing was not allowed · use Save Project to keep this project', false],
    ['cancelled', 'Share cancelled · project remains unsaved', false],
    ['failed', 'Project share failed. The project is unchanged; use Save Project to keep it.', true],
  ] as const)('keeps the project dirty, downloads nothing, and returns focus to Save when sharing is %s', async (outcome, message, alerts) => {
    let settleShare!: () => void
    const shareResult = new Promise<'shared' | 'rejected' | 'cancelled'>((resolve, reject) => {
      settleShare = () => {
        if (outcome === 'failed') reject(new DOMException('The document is not active.', 'InvalidStateError'))
        else resolve(outcome)
      }
    })
    const adapter: ProjectShareAdapter = {
      canShare: vi.fn(() => true),
      share: vi.fn(() => shareResult),
    }
    const { container } = render(
      <App exporter={attemptExporterForTest(vi.fn())} projectShareAdapter={adapter} />,
    )
    await uploadSvg(container, `share-${outcome}`)
    const download = mockZipDownload()

    const shareButton = screen.getByRole('button', { name: 'Share Project' })
    fireEvent.click(shareButton)
    await waitFor(() => expect(adapter.share).toHaveBeenCalledOnce())

    await act(async () => {
      settleShare()
      await shareResult.catch(() => undefined)
    })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(
      outcome === 'failed' ? 'Project share stopped · project unchanged' : message,
    ))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save Project' })).toHaveFocus())
    const projectActionError = document.querySelector('#project-action-error')
    if (alerts) {
      expect(shareButton).toHaveAttribute('aria-describedby', 'project-action-error')
      expect(projectActionError).toHaveAttribute('role', 'alert')
      expect(projectActionError).toHaveTextContent(message)
    } else {
      const shareDescriptionIds = shareButton.getAttribute('aria-describedby')?.split(/\s+/) ?? []
      expect(shareDescriptionIds).not.toContain('project-action-error')
      expect(projectActionError).not.toBeInTheDocument()
    }
    expect(download).not.toHaveBeenCalled()
    expect(beforeUnloadPrevented()).toBe(true)
  })

  it('warns only for work that differs from the last formal Open or Save baseline', async () => {
    const selected = await sourceExampleCatalog.select('orbit')
    const saved = await iconProject.saveIconProject(createDefaultProject(selected.source, selected.origin))
    const { service } = memoryRecovery()
    render(<App recovery={service} />)

    expect(beforeUnloadPrevented()).toBe(false)
    fireEvent.change(projectOpenInput(), {
      target: {
        files: [{
          name: 'clean.icon-project',
          arrayBuffer: async () => saved.bytes.slice().buffer,
        }],
      },
    })
    await screen.findByText(/Opened clean\.icon-project · ready to export/)
    expect(beforeUnloadPrevented()).toBe(false)

    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
    expect(beforeUnloadPrevented()).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(beforeUnloadPrevented()).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    expect(beforeUnloadPrevented()).toBe(true)

    mockZipDownload()
    fireEvent.click(screen.getByRole('button', { name: 'Save Project' }))
    await screen.findByText(/verified project round trip/)
    await waitFor(() => expect(beforeUnloadPrevented()).toBe(false))

    const backgroundHex = screen.getByLabelText('Background hex value')
    fireEvent.change(backgroundHex, { target: { value: '#bad' } })
    expect(beforeUnloadPrevented()).toBe(true)
    fireEvent.keyDown(backgroundHex, { key: 'Escape' })
    expect(beforeUnloadPrevented()).toBe(false)
  })

  it('stops warning on leave once unsaved work is confirmed in persistent recovery', async () => {
    const { service, save } = memoryRecovery()
    const { container } = render(<App recovery={service} />)
    await uploadSvg(container, 'recovery-is-not-save')

    await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 3_000 })
    await waitFor(() => expect(beforeUnloadPrevented()).toBe(false), { timeout: 3_000 })
    // Recovery is not a formal Save: the project still offers Save Project.
    expect(screen.getByRole('button', { name: 'Save Project' })).toBeEnabled()

    // Inside the autosave debounce a refresh would lose the edit.
    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
    expect(beforeUnloadPrevented()).toBe(true)
    await waitFor(() => expect(beforeUnloadPrevented()).toBe(false), { timeout: 3_000 })
  }, 10_000)

  it('keeps warning on leave when an older autosave completes after a newer edit', async () => {
    const { service, save } = memoryRecovery()
    const pending: Array<() => void> = []
    save.mockImplementation(async () => {
      await new Promise<void>((resolve) => { pending.push(resolve) })
      return { mode: 'indexeddb' as const }
    })
    const { container } = render(<App recovery={service} />)
    await uploadSvg(container, 'recovery-overlap')
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1), { timeout: 1_500 })

    // A newer edit lands while the first autosave is still in flight; that save
    // confirms only the older snapshot, so a refresh would still lose the edit.
    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
    await act(async () => { pending.shift()?.() })
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 50)))
    expect(beforeUnloadPrevented()).toBe(true)

    await waitFor(() => expect(save).toHaveBeenCalledTimes(2), { timeout: 1_500 })
    await act(async () => { pending.shift()?.() })
    await waitFor(() => expect(beforeUnloadPrevented()).toBe(false))
  })

  it('keeps warning on leave when recovery falls back to memory or fails', async () => {
    const { service, save } = memoryRecovery()
    save.mockImplementation(async () => ({
      mode: 'memory' as const,
      warning: 'Automatic recovery is unavailable after refresh; save a project file to keep your work.',
    }) as never)
    const { container } = render(<App recovery={service} />)
    await uploadSvg(container, 'recovery-memory-only')
    await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 3_000 })
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 50)))
    expect(beforeUnloadPrevented()).toBe(true)

    save.mockClear()
    save.mockImplementation(async () => { throw new Error('quota') })
    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
    await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 3_000 })
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 50)))
    expect(beforeUnloadPrevented()).toBe(true)
  }, 10_000)

  it('does not warn on leave for a project just restored from persistent recovery', async () => {
    const selected = await sourceExampleCatalog.select('orbit')
    const saved = await iconProject.saveIconProject(createDefaultProject(selected.source, selected.origin))
    const restored = await iconProject.openIconProject(saved.bytes)
    const { service } = memoryRecovery()
    vi.mocked(service.load).mockResolvedValue({ mode: 'indexeddb', project: restored })
    render(<App recovery={service} />)

    await screen.findByText(/Restored recovery snapshot/)
    expect(beforeUnloadPrevented()).toBe(false)
  })

  it('warns for an unapplied Text draft', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('tab', { name: 'Text' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Text' }), { target: { value: 'DRAFT' } })
    expect(beforeUnloadPrevented()).toBe(true)
  })

  it('clears UI only after deleting recovery and preserves the project when deletion fails', async () => {
    const firstClear = deferred<void>()
    const clear = vi.fn()
      .mockImplementationOnce(() => firstClear.promise)
      .mockResolvedValueOnce(undefined)
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear,
    } as unknown as typeof RecoveryService
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const { container } = render(<App recovery={recovery} />)
    await uploadSvg(container, 'clear-boundary')

    fireEvent.click(screen.getByRole('button', { name: 'Clear Project' }))
    expect(clear).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()

    confirm.mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: 'Clear Project' }))
    expect(clear).toHaveBeenCalledOnce()
    await act(async () => {
      firstClear.reject(new Error('IndexedDB delete failed.'))
      await firstClear.promise.catch(() => undefined)
    })
    expect(await screen.findByText('IndexedDB delete failed.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
    expect(screen.getByLabelText('Current source')).toHaveTextContent('clear-boundary')

    fireEvent.click(screen.getByRole('button', { name: 'Clear Project' }))
    await screen.findByText('Project cleared · automatic recovery snapshot deleted')
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
    expect(screen.getByLabelText('Current source')).toHaveTextContent('No source selected')
    expect(clear).toHaveBeenCalledTimes(2)
  })

  it('measures successful project clear until the old preparation rejects with AbortError', async () => {
    vi.stubGlobal(artifactGalleryQualificationGlobalNames.config, {
      schemaVersion: 1,
      cohort: 'cancel',
      sampleIndex: 6,
    })
    resetArtifactGalleryQualificationState()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const manifest = {
      ...testGalleryManifest('delivery-attempt-cancel-settle'),
      isFinal: false,
      entries: [],
      targets: testGalleryManifest('delivery-attempt-cancel-settle').targets.map((state) => ({
        ...state,
        status: 'pending' as const,
      })),
    } satisfies DeliveryManifestRevision
    const preparation = deferred<{
      manifest: DeliveryManifestRevision
      issues: readonly DoctorIssue[]
    }>()
    const cancel = vi.fn(() => preparation.reject(new DOMException('Cancelled.', 'AbortError')))
    const prepare = vi.fn(() => preparation.promise)
    const attempt: DeliveryCompilationAttempt = {
      attemptId: manifest.attemptId,
      projectIdentity: 'project-cancel-settle',
      dependencies: {} as DeliveryCompilationAttempt['dependencies'],
      manifest,
      ...attemptGalleryCapabilitiesForTest(manifest, Promise.resolve(manifest), 7),
      prepare,
      finalize: vi.fn(),
      cancel,
      readArtifactBytes: vi.fn(),
    }
    const exporter = {
      createAttempt: vi.fn(async () => attempt),
      exportProject: vi.fn(),
    } as unknown as typeof ExportService
    const recovery = memoryRecovery().service
    const { container } = render(<App exporter={exporter} recovery={recovery} />)
    await uploadSvg(container, 'cancel-settle')
    await waitFor(() => expect(prepare).toHaveBeenCalledOnce())

    fireEvent.click(screen.getByRole('button', { name: 'Clear Project' }))

    await waitFor(() => expect(cancel).toHaveBeenCalledOnce())
    await waitFor(() => expect(performance.getEntriesByName(
      performanceMetricNames.artifactGalleryCancelSettle,
      'measure',
    )).toHaveLength(1))
    const measure = performance.getEntriesByName(
      performanceMetricNames.artifactGalleryCancelSettle,
      'measure',
    )[0] as PerformanceMeasure
    expect(measure.detail).toMatchObject({
      schemaVersion: 1,
      cohort: 'cancel',
      sampleIndex: 6,
      projectIdentity: attempt.projectIdentity,
      attemptId: attempt.attemptId,
      generation: 7,
      target: 'android',
    })
    expect(measure.duration).toBeGreaterThanOrEqual(0)
    expect(cancel).toHaveBeenCalledOnce()
    expect(readArtifactGalleryQualificationSnapshot().gallery).toMatchObject({
      ownedBytes: 0,
      liveObjectUrls: 0,
      owners: [],
    })
    expect(await screen.findByText('Project cleared · automatic recovery snapshot deleted')).toBeVisible()
  })

  it('suppresses a pending automatic save while recovery deletion is in flight', async () => {
    let resolveClear: (() => void) | undefined
    const clear = vi.fn(() => new Promise<void>((resolve) => { resolveClear = resolve }))
    const save = vi.fn(async () => ({ mode: 'indexeddb' as const }))
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save,
      clear,
    } as unknown as typeof RecoveryService
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { container } = render(<App recovery={recovery} />)
    await uploadSvg(container, 'clear-race')
    save.mockClear()

    fireEvent.click(screen.getByRole('button', { name: 'Clear Project' }))
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 800)))
    expect(clear).toHaveBeenCalledOnce()
    expect(save).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Current source')).toHaveTextContent('clear-race')

    await act(async () => { resolveClear?.() })
    await screen.findByText('Project cleared · automatic recovery snapshot deleted')
    expect(save).not.toHaveBeenCalled()
  })

  it('keeps an available update passive, verifies recovery first, and freezes every project mutation through handoff', async () => {
    let resolveCheckpoint: ((value: { ok: true; mode: 'indexeddb'; sha256: string }) => void) | undefined
    const checkpoint = vi.fn(() => new Promise<{ ok: true; mode: 'indexeddb'; sha256: string }>((resolve) => {
      resolveCheckpoint = resolve
    }))
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
      checkpoint,
    } as unknown as typeof RecoveryService
    const activateUpdate = vi.fn(async () => undefined)
    const pwaRuntime = testPwaRuntime({ updateAvailable: true, activateUpdate })
    const { container } = render(<App recovery={recovery} pwaRuntime={pwaRuntime} />)

    expect(screen.getByRole('region', { name: 'Application update' })).toHaveTextContent('Update available')
    expect(activateUpdate).not.toHaveBeenCalled()
    await uploadSvg(container, 'update-safe')
    fireEvent.click(screen.getByRole('button', { name: 'Customize Android' }))
    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
    const resetScope = screen.getByRole('button', { name: 'Reset Android Adaptive to shared' })
    expect(resetScope).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Secure work and update' }))
    await waitFor(() => expect(checkpoint).toHaveBeenCalledOnce())
    expect(activateUpdate).not.toHaveBeenCalled()
    expect(resetScope).toBeDisabled()
    expect(screen.getByLabelText('Choose source image')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save Project' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()

    await act(async () => {
      resolveCheckpoint?.({ ok: true, mode: 'indexeddb', sha256: 'a'.repeat(64) })
    })
    await waitFor(() => expect(activateUpdate).toHaveBeenCalledOnce())
    expect(checkpoint.mock.invocationCallOrder[0]).toBeLessThan(activateUpdate.mock.invocationCallOrder[0])
    expect(resetScope).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Verifying recovery…' })).toBeDisabled()
  })

  it('keeps the current version and history editable when recovery checkpoint verification fails', async () => {
    const checkpoint = vi.fn(async () => ({
      ok: false as const,
      reason: 'readback-mismatch' as const,
      message: 'The recovery checkpoint could not be verified.',
    }))
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
      checkpoint,
    } as unknown as typeof RecoveryService
    const activateUpdate = vi.fn(async () => undefined)
    const { container } = render(
      <App
        recovery={recovery}
        pwaRuntime={testPwaRuntime({ updateAvailable: true, activateUpdate })}
      />,
    )
    await uploadSvg(container, 'update-failure')
    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })

    fireEvent.click(screen.getByRole('button', { name: 'Secure work and update' }))
    const updateAlert = await screen.findByText(/Save a \.icon-project file before trying again/)
    expect(updateAlert).toHaveAttribute('role', 'alert')
    expect(activateUpdate).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Foreground scale')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled()
    expect(screen.getByRole('status')).toHaveTextContent('current version and editing history remain active')
  })

  it('keeps project custody actions available while a critical update blocks every new ZIP export', async () => {
    const exporter = attemptExporterForTest(vi.fn())
    const { service } = memoryRecovery()
    const { container } = render(
      <App exporter={exporter} recovery={service} pwaRuntime={criticalUpdateRuntime()} />,
    )
    await uploadSvg(container, 'critical-custody')

    expect(screen.getByRole('alert', { name: 'Critical update required' })).toHaveTextContent('Version 9.0.0 or later')
    expect(screen.queryByRole('button', { name: 'Later' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save Project' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Open Project' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Clear Project' })).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Download ZIP' }))
    expect(exporter.exportProject).not.toHaveBeenCalled()
  })

  it('aborts an in-flight ExportAttempt when a critical update arrives and never hands off its late ZIP', async () => {
    let releaseAttemptCreation: (() => void) | undefined
    const attemptCreationGate = new Promise<void>((resolve) => { releaseAttemptCreation = resolve })
    let resolveExport: ((value: unknown) => void) | undefined
    let exportSignal: AbortSignal | undefined
    const exporter = attemptExporterForTest(
      vi.fn((_project, options) => new Promise((resolve) => {
        exportSignal = options?.signal
        resolveExport = resolve
      })),
      attemptCreationGate,
    )
    const { service } = memoryRecovery()
    const clearRuntime = testPwaRuntime()
    const view = render(<App exporter={exporter} recovery={service} pwaRuntime={clearRuntime} />)
    await uploadSvg(view.container, 'critical-race')
    const download = mockZipDownload()

    await act(async () => {
      releaseAttemptCreation?.()
      await attemptCreationGate
    })
    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))
    await downloadZip()
    await waitFor(() => expect(exporter.exportProject).toHaveBeenCalledOnce())
    expect(exportSignal?.aborted).toBe(false)

    view.rerender(<App exporter={exporter} recovery={service} pwaRuntime={criticalUpdateRuntime()} />)
    await waitFor(() => expect(exportSignal?.aborted).toBe(true))
    await act(async () => {
      resolveExport?.({
        filename: 'late-critical.zip',
        bytes: new Uint8Array([1]),
        report: { status: 'passed', artifacts: [], issues: [] },
      })
    })

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('critical update required'))
    expect(download).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
  })

  it('can activate an update without recovery when no project or read-only data exists', async () => {
    const checkpoint = vi.fn()
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
      checkpoint,
    } as unknown as typeof RecoveryService
    const activateUpdate = vi.fn(async () => undefined)
    render(<App recovery={recovery} pwaRuntime={testPwaRuntime({ updateAvailable: true, activateUpdate })} />)

    fireEvent.click(screen.getByRole('button', { name: 'Secure work and update' }))
    await waitFor(() => expect(activateUpdate).toHaveBeenCalledOnce())
    expect(checkpoint).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Open Project' })).toBeDisabled()
  })

  it('marks exact cached and unavailable fonts while offline', async () => {
    const fonts = sourceTextCatalog.list()
    const cachedUrl = sourceTextCatalog.assetUrl(fonts[0].id)
    const match = vi.fn(async (url: string) => url === cachedUrl ? { status: 200 } : undefined)
    vi.stubGlobal('caches', { open: vi.fn(async () => ({ match, put: vi.fn() })) })
    render(<App pwaRuntime={testPwaRuntime({ online: false, offline: true, offlineReady: true })} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Text' }))

    const fontSelect = screen.getByRole('combobox', { name: 'Font' })
    await waitFor(() => expect(fontSelect.querySelectorAll('option')[0]).toHaveTextContent('Cached'))
    expect(fontSelect.querySelectorAll('option')[1]).toHaveTextContent('Unavailable offline')
    expect(fontSelect.querySelectorAll('option')[1]).toBeDisabled()
    expect(screen.getByRole('textbox', { name: 'Text' })).toBeEnabled()
    expect(screen.getByRole('region', { name: 'Network status' })).toHaveTextContent('Offline')
  })

  it('reports late offline readiness without inserting a banner above active controls', () => {
    const view = render(<App pwaRuntime={testPwaRuntime()} />)
    expect(screen.getByText('Online', { exact: true })).toBeVisible()
    expect(screen.queryByText(/Shared recipe/)).not.toBeInTheDocument()

    view.rerender(<App pwaRuntime={testPwaRuntime({ offlineReady: true })} />)

    expect(screen.getByText('Online · works offline too')).toHaveAttribute('aria-live', 'polite')
    expect(screen.queryByRole('region', { name: 'Offline setup status' })).not.toBeInTheDocument()
  })

  it('renders the desktop scene wall with a hero specimen, on-demand sheets, and a tool dock', async () => {
    const { container } = render(<App />)
    await uploadSvg(container, 'scene-wall')

    const settings = screen.getByRole('complementary', { name: 'Source and settings' })
    const preview = screen.getByRole('region', { name: 'Live Preview' })
    const scenarios = screen.getByRole('region', { name: 'Scenario preview' })
    const inspector = screen.getByRole('complementary', { name: 'Inspector' })
    const dock = screen.getByRole('group', { name: 'Workbench tools' })

    expect(settings).toContainElement(screen.getByRole('heading', { name: 'Source' }))
    expect(preview).toContainElement(screen.getByRole('heading', { name: 'Live Preview' }))
    expect(preview).toContainElement(screen.getByTestId('canvas-scene'))
    expect(preview).not.toContainElement(scenarios)
    expect(within(preview).getByRole('group', { name: 'Edits apply to' })).toBeInTheDocument()
    expect(within(dock).getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
    // Nothing covers the wall after a source arrives; one sheet slot is shared by editors and the Inspector.
    expect(within(dock).getByRole('button', { name: 'Foreground' })).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(within(dock).getByRole('button', { name: 'Foreground' }))
    expect(within(dock).getByRole('button', { name: 'Foreground' })).toHaveAttribute('aria-expanded', 'true')
    const doctorToggle = within(dock).getByRole('button', { name: /^Icon Doctor · / })
    expect(doctorToggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(doctorToggle)
    expect(doctorToggle).toHaveAttribute('aria-expanded', 'true')
    expect(within(dock).getByRole('button', { name: 'Foreground' })).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(within(dock).getByRole('button', { name: 'Background' }))
    expect(within(dock).getByRole('button', { name: 'Background' })).toHaveAttribute('aria-expanded', 'true')
    expect(doctorToggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(within(dock).getByRole('button', { name: 'Background' })).toHaveAttribute('aria-expanded', 'false')
    expect(within(dock).getByRole('button', { name: 'Background' })).toHaveFocus()
    const platformChips = within(scenarios).getAllByRole('button', { pressed: true })
      .filter((chip) => /Android|iOS|Web|macOS/.test(chip.textContent ?? ''))
    expect(platformChips.length).toBeGreaterThanOrEqual(3)
    expect(within(inspector).getByRole('region', { name: 'Quick check' })).toBeInTheDocument()
    expect(within(inspector).getByRole('heading', { name: 'Icon Doctor' })).toBeInTheDocument()
    const artifactGallery = await within(inspector).findByRole('region', { name: 'Generated files' })
    expect(inspector).toContainElement(artifactGallery)
    expect(preview).not.toContainElement(screen.getByRole('heading', { name: 'Icon Doctor' }))
    const previewStage = preview.querySelector('[data-scene]')
    expect(previewStage?.compareDocumentPosition(scenarios)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(container.querySelectorAll('[data-workbench-step]')).toHaveLength(0)
  })

  it('moves and scales the foreground by dragging the hero specimen as single undoable gestures', async () => {
    const { container } = render(<App />)
    await uploadSvg(container, 'direct-manipulation')
    const canvas = within(screen.getByRole('region', { name: 'Live Preview' })).getByRole('img', { name: 'Rendered icon preview' })
    const surface = canvas.parentElement as HTMLElement
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 200))
    const scale = screen.getByRole('slider', { name: 'Foreground scale' }) as HTMLInputElement
    const startScale = Number(scale.value)

    fireEvent.pointerDown(canvas, { button: 0, pointerId: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 150, clientY: 100 })
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 150, clientY: 100 })
    expect(Number((screen.getAllByRole('slider')[1] as HTMLInputElement).value)).toBeCloseTo(0.5)

    const handle = surface.querySelector<HTMLElement>('[data-corner="se"]')
    if (!handle) throw new Error('Scale handle is missing.')
    // Scaling is measured from the moved foreground's centre (x = 150, y = 100).
    fireEvent.pointerDown(handle, { button: 0, pointerId: 2, clientX: 250, clientY: 200 })
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 200, clientY: 150 })
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 200, clientY: 150 })
    expect(Number(scale.value)).toBeCloseTo(Math.round(startScale * 0.5 * 100) / 100)

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(Number(scale.value)).toBeCloseTo(startScale)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(Number((screen.getAllByRole('slider')[1] as HTMLInputElement).value)).toBeCloseTo(0)
  })

  it('jumps to settings sections and preview targets from the command palette', async () => {
    const { container } = render(<App />)
    await uploadSvg(container, 'command-palette')
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView

    fireEvent.keyDown(window, { key: 'k', metaKey: true })
    const palette = screen.getByRole('combobox', { name: 'Command' })
    expect(palette).toHaveFocus()
    fireEvent.change(palette, { target: { value: 'background' } })
    expect(within(screen.getByRole('listbox', { name: 'Command' })).getAllByRole('option').map((option) => option.textContent)).toEqual(['Go to Background'])
    fireEvent.keyDown(palette, { key: 'Enter' })
    expect(screen.queryByRole('combobox', { name: 'Command' })).toBeNull()
    expect(scrollIntoView).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByRole('button', { name: /Command/ }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Command' }), { target: { value: 'preview ios' } })
    fireEvent.click(within(screen.getByRole('listbox', { name: 'Command' })).getByRole('option', { name: 'Preview iOS' }))
    expect(screen.getByRole('button', { name: 'Preview iOS' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: /Command/ }))
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Command' }), { key: 'Escape' })
    expect(screen.queryByRole('combobox', { name: 'Command' })).toBeNull()
    expect(screen.getByRole('button', { name: /Command/ })).toHaveFocus()
  })

  it('keeps target preview, inclusion, diagnostic, and override state independent', async () => {
    // #333: the default exporter's eager prepare always fails in jsdom (no 2D
    // canvas), so whether "Ready" was observed depended on beating that failure.
    // A deterministic exporter keeps this test about independent target state.
    const exporter = attemptExporterForTest(vi.fn(async () => ({})))
    const { container } = render(<App exporter={exporter} />)
    await uploadSvg(container, 'targets')

    const androidPreview = screen.getByRole('button', { name: 'Preview Android' })
    const iosPreview = screen.getByRole('button', { name: 'Preview iOS' })
    const androidEnabled = screen.getByRole('checkbox', { name: 'Include Android in Preview and Download' })
    expect(screen.getAllByRole('checkbox', { name: / in Preview and Download$/ }).map((control) => (
      control.getAttribute('aria-label')
    ))).toEqual([
      'Include Android in Preview and Download',
      'Include iOS in Preview and Download',
      'Include Web in Preview and Download',
      'Include macOS in Preview and Download',
      'Include Windows Win32 in Preview and Download',
    ])
    expect(screen.getByRole('checkbox', { name: 'Include macOS in Preview and Download' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Include Windows Win32 in Preview and Download' })).not.toBeChecked()
    const windowsRailItem = container.querySelector('[data-workbench-section="targets"] [data-platform="windows-win32"]')
    expect(windowsRailItem).not.toBeNull()
    expect(windowsRailItem).toHaveAttribute('data-enabled', 'false')

    expect(androidPreview).toHaveAttribute('aria-pressed', 'true')
    expect(androidEnabled).toBeChecked()
    await waitFor(() => expect(exporter.createAttempt).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByLabelText('Android diagnostic')).toHaveTextContent('Ready'))
    expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Shared')

    fireEvent.click(iosPreview)
    expect(iosPreview).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()

    fireEvent.click(androidPreview)
    fireEvent.click(androidEnabled)
    expect(androidEnabled).not.toBeChecked()
    expect(iosPreview).toHaveAttribute('aria-pressed', 'true')
    expect(iosPreview).toHaveFocus()

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(androidEnabled).toBeChecked()
    expect(iosPreview).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(androidEnabled)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include Web in Preview and Download' }))
    expect(screen.getByRole('checkbox', { name: 'Include iOS in Preview and Download' })).toBeDisabled()
  })

  it('keeps explicit macOS intent visible while current target controls remain coherent', async () => {
    const selected = await sourceExampleCatalog.select('orbit')
    const project: ProjectDocument = {
      ...createDefaultProject(selected.source, selected.origin),
      enabledTargets: ['web', 'macos'],
    }
    const save = vi.fn(async (projectToSave: ProjectDocument) => {
      void projectToSave
      return { mode: 'indexeddb' as const }
    })
    const recovery = {
      load: vi.fn(async () => ({
        mode: 'indexeddb' as const,
        project: { mode: 'editable' as const, project, fixtureDifferences: [] },
      })),
      save,
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    render(<App recovery={recovery} />)

    await screen.findByText(/Restored recovery snapshot/)
    expect(screen.getByText('2 enabled')).toBeVisible()
    const android = screen.getByRole('checkbox', { name: 'Include Android in Preview and Download' })
    const web = screen.getByRole('checkbox', { name: 'Include Web in Preview and Download' })
    expect(screen.getByRole('checkbox', { name: 'Include macOS in Preview and Download' })).toBeChecked()
    expect(web).toBeEnabled()

    fireEvent.click(android)
    expect(android).toBeChecked()
    expect(web).toBeEnabled()
    fireEvent.click(web)
    expect(web).not.toBeChecked()
    expect(screen.getByText('2 enabled')).toBeVisible()
    await waitFor(() => expect(save.mock.calls.at(-1)?.[0].enabledTargets).toEqual(['android', 'macos']))
  })

  it('keeps the restored recovery status and skips re-saving the snapshot it just restored', async () => {
    const selected = await sourceExampleCatalog.select('orbit')
    const project = createDefaultProject(selected.source, selected.origin)
    const save = vi.fn(async (projectToSave: ProjectDocument) => {
      void projectToSave
      return { mode: 'indexeddb' as const }
    })
    const recovery = {
      load: vi.fn(async () => ({
        mode: 'indexeddb' as const,
        project: { mode: 'editable' as const, project, fixtureDifferences: [] },
      })),
      save,
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    render(<App recovery={recovery} exporter={attemptExporterForTest(vi.fn())} />)

    await screen.findByText(/Restored recovery snapshot/)
    await new Promise((resolve) => window.setTimeout(resolve, 1_000))
    expect(save).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent(/Restored recovery snapshot/)

    fireEvent.click(screen.getByRole('checkbox', { name: 'Include macOS in Preview and Download' }))
    await waitFor(() => expect(save).toHaveBeenCalledOnce())
    expect(save.mock.calls[0][0].enabledTargets).toContain('macos')
  })

  it('customizes the explicit macOS AppIcon scope without writing an iOS override', async () => {
    const selected = await sourceExampleCatalog.select('orbit')
    const project: ProjectDocument = {
      ...createDefaultProject(selected.source, selected.origin),
      enabledTargets: ['macos'],
    }
    const save = vi.fn(async (projectToSave: ProjectDocument) => {
      void projectToSave
      return { mode: 'indexeddb' as const }
    })
    const recovery = {
      load: vi.fn(async () => ({
        mode: 'indexeddb' as const,
        project: { mode: 'editable' as const, project, fixtureDifferences: [] },
      })),
      save,
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    render(<App recovery={recovery} />)

    await screen.findByText(/Restored recovery snapshot/)
    fireEvent.click(screen.getByRole('button', { name: 'Preview macOS' }))
    fireEvent.click(screen.getByRole('button', { name: 'Customize macOS' }))
    expect(screen.getByRole('button', { name: 'AppIcon' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })

    await waitFor(() => expect(save.mock.calls.at(-1)?.[0].overrides).toMatchObject({
      macos: { recipe: { foreground: { scale: 0.9 } } },
    }))
    expect(save.mock.calls.at(-1)?.[0].overrides.ios).toBeUndefined()
  })

  it('enables Windows Win32 only through explicit opt-in and keeps it out of the default Download scope', async () => {
    const selected = await sourceExampleCatalog.select('orbit')
    const project: ProjectDocument = {
      ...createDefaultProject(selected.source, selected.origin),
      enabledTargets: ['web', 'windows-win32'],
    }
    const save = vi.fn(async (projectToSave: ProjectDocument) => {
      void projectToSave
      return { mode: 'indexeddb' as const }
    })
    const recovery = {
      load: vi.fn(async () => ({
        mode: 'indexeddb' as const,
        project: { mode: 'editable' as const, project, fixtureDifferences: [] },
      })),
      save,
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    render(<App recovery={recovery} />)

    await screen.findByText(/Restored recovery snapshot/)
    expect(screen.getByText('2 enabled')).toBeVisible()
    expect(screen.getByRole('checkbox', { name: 'Include Windows Win32 in Preview and Download' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Include macOS in Preview and Download' })).not.toBeChecked()

    fireEvent.click(screen.getByRole('checkbox', { name: 'Include Windows Win32 in Preview and Download' }))
    expect(screen.getByRole('checkbox', { name: 'Include Windows Win32 in Preview and Download' })).not.toBeChecked()
    expect(screen.getByText('1 enabled')).toBeVisible()
    await waitFor(() => expect(save.mock.calls.at(-1)?.[0].enabledTargets).toEqual(['web']))
  })

  it('customizes the explicit Windows Win32 Application Icon scope without writing an iOS override', async () => {
    const selected = await sourceExampleCatalog.select('orbit')
    const project: ProjectDocument = {
      ...createDefaultProject(selected.source, selected.origin),
      enabledTargets: ['windows-win32'],
    }
    const save = vi.fn(async (projectToSave: ProjectDocument) => {
      void projectToSave
      return { mode: 'indexeddb' as const }
    })
    const recovery = {
      load: vi.fn(async () => ({
        mode: 'indexeddb' as const,
        project: { mode: 'editable' as const, project, fixtureDifferences: [] },
      })),
      save,
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    render(<App recovery={recovery} />)

    await screen.findByText(/Restored recovery snapshot/)
    fireEvent.click(screen.getByRole('button', { name: 'Preview Windows Win32' }))
    fireEvent.click(screen.getByRole('button', { name: 'Customize Windows Win32' }))
    expect(screen.getByRole('button', { name: 'Application Icon' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })

    await waitFor(() => expect(save.mock.calls.at(-1)?.[0].overrides).toMatchObject({
      'windows-win32': { recipe: { foreground: { scale: 0.9 } } },
    }))
    expect(save.mock.calls.at(-1)?.[0].overrides.ios).toBeUndefined()
  })

  it('offers Compare only for an editable desktop project and keeps Doctor/Download bound to Current', async () => {
    stubDesktopCompareLayout()
    let resolveExport: ((value: {
      filename: string
      bytes: Uint8Array
      report: { status: 'passed'; artifacts: never[]; issues: never[] }
    }) => void) | undefined
    const exportProject = vi.fn((project: ProjectDocument) => {
      void project
      return new Promise((resolve) => { resolveExport = resolve })
    })
    const exporter = attemptExporterForTest(exportProject)
    const { container } = render(<App exporter={exporter} recovery={memoryRecovery().service} />)

    expect(screen.queryByRole('button', { name: 'Compare' })).not.toBeInTheDocument()
    await uploadSvg(container, 'compare-current')
    const compare = screen.getByRole('button', { name: 'Compare' })
    fireEvent.click(compare)
    expect(screen.getByRole('button', { name: 'Exit compare' })).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Update baseline' })).toBeDisabled()

    const exactScale = screen.getByRole('spinbutton', { name: 'Foreground scale exact value' })
    fireEvent.focus(exactScale)
    fireEvent.change(exactScale, { target: { value: '72' } })
    fireEvent.keyDown(exactScale, { key: 'Enter' })
    expect(screen.getByRole('button', { name: 'Update baseline' })).toBeEnabled()
    mockZipDownload()
    await downloadZip()
    await waitFor(() => expect(exportProject).toHaveBeenCalledOnce())
    expect(screen.getByRole('slider', { name: 'Foreground scale' })).toBeDisabled()
    expect(screen.getByRole('spinbutton', { name: 'Foreground scale exact value' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel Export' })).toBeEnabled()
    const exportedProject = exportProject.mock.calls[0][0] as ProjectDocument
    expect(exportedProject.recipe.foreground.scale).toBe(0.72)
    expect(screen.getByRole('button', { name: 'Update baseline' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Exit compare' })).toBeDisabled()

    await act(async () => {
      resolveExport?.({
        filename: 'compare-current.zip',
        bytes: new Uint8Array([1]),
        report: { status: 'passed', artifacts: [], issues: [] },
      })
    })
    await screen.findByText('Last export passed')
    expect(screen.getByRole('group', { name: /A · Baseline/ })).toBeVisible()
    expect(screen.getByRole('group', { name: /B · Current/ })).toBeVisible()
  })

  it('summarizes active desktop Layers and navigates to the existing shared controls', async () => {
    stubDesktopCompareLayout()
    const { container } = render(<App recovery={memoryRecovery().service} />)

    expect(screen.queryByRole('button', { name: 'Layers' })).not.toBeInTheDocument()
    await uploadSvg(container, 'layers-shared')

    const layers = screen.getByRole('button', { name: 'Layers' })
    fireEvent.click(layers)
    expect(layers).toHaveAttribute('aria-expanded', 'true')
    const summary = screen.getByRole('region', { name: 'Layers · Android / Adaptive' })
    const rows = within(summary).getAllByRole('listitem')
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveTextContent(/Foreground.*Shared.*Source/)
    expect(rows[1]).toHaveTextContent(/Source.*Shared.*inside Foreground/)
    expect(rows[2]).toHaveTextContent(/Background.*Shared.*behind Foreground/)

    fireEvent.click(within(rows[1]).getByRole('button', { name: 'Go to Source' }))
    expect(screen.getByRole('tab', { name: 'Image' })).toHaveFocus()
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Go to Foreground' }))
    expect(screen.getByRole('slider', { name: 'Foreground scale' })).toHaveFocus()
    fireEvent.click(within(rows[2]).getByRole('button', { name: 'Go to Background' }))
    expect(screen.getByRole('group', { name: 'Background type' })).toHaveFocus()
  })

  it('routes an inherited Customized Layers intent to its authoritative parent scope', async () => {
    stubDesktopCompareLayout()
    const { container } = render(<App recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'layers-customized')

    fireEvent.click(screen.getByRole('button', { name: 'Customize Android' }))
    fireEvent.change(screen.getByRole('slider', { name: 'Foreground scale' }), { target: { value: '0.9' } })
    const backgroundHex = screen.getByRole('textbox', { name: 'Background hex value' })
    fireEvent.change(backgroundHex, { target: { value: '#ff0000' } })
    fireEvent.blur(backgroundHex)
    fireEvent.click(within(screen.getByRole('group', { name: 'Android override scope' })).getByRole('button', { name: 'Monochrome' }))

    fireEvent.click(screen.getByRole('button', { name: 'Layers' }))
    const summary = screen.getByRole('region', { name: 'Layers · Android / Monochrome' })
    const rows = within(summary).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent(/Foreground.*Customized/)
    expect(rows[1]).toHaveTextContent(/Source.*Shared/)
    expect(rows[2]).toHaveTextContent(/Background.*Customized/)

    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Go to Foreground' }))
    expect(screen.getByRole('button', { name: 'Customize Android' })).toHaveAttribute('aria-expanded', 'true')
    expect(within(screen.getByRole('group', { name: 'Android override scope' })).getByRole('button', { name: 'Adaptive' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('slider', { name: 'Foreground scale' })).toHaveFocus()
  })

  it('defaults a valid source to the calibrated Canvas while keeping both scenes keyboard-operable', async () => {
    const { container } = render(<App recovery={memoryRecovery().service} />)

    expect(screen.queryByRole('radiogroup', { name: 'Preview scene' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('home-screen-scene')).not.toBeInTheDocument()
    expect(screen.getByText('Preview · Android / Adaptive')).toBeVisible()
    expect(screen.queryByText('Preview · Android / Adaptive · Home Screen')).not.toBeInTheDocument()
    expect(screen.queryByRole('note', { name: 'Neutral contextual guidance · not device certification.' })).not.toBeInTheDocument()
    expect(screen.getByText('Choose a source to begin the Live Preview.')).toBeVisible()
    expect(screen.queryByText(/This canvas shows one variant/)).not.toBeInTheDocument()
    await uploadSvg(container, 'scene-selection')

    const sceneSelector = screen.getByRole('radiogroup', { name: 'Preview scene' })
    const homeScreen = within(sceneSelector).getByRole('radio', { name: 'Home Screen' })
    const canvas = within(sceneSelector).getByRole('radio', { name: 'Canvas' })
    expect(within(sceneSelector).getAllByRole('radio')).toHaveLength(2)
    expect(homeScreen).toHaveAttribute('aria-checked', 'false')
    expect(canvas).toHaveAttribute('aria-checked', 'true')
    expect(screen.queryByTestId('home-screen-scene')).not.toBeInTheDocument()
    expect(screen.getByTestId('canvas-scene')).toBeVisible()
    expect(screen.getByText('Preview · Android / Adaptive · Canvas')).toBeVisible()

    canvas.focus()
    fireEvent.keyDown(canvas, { key: 'Home' })
    expect(homeScreen).toHaveFocus()
    expect(homeScreen).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('home-screen-scene')).toBeVisible()
    expect(screen.getByText('Preview · Android / Adaptive · Home Screen')).toBeVisible()

    fireEvent.keyDown(homeScreen, { key: 'End' })
    expect(canvas).toHaveFocus()
    expect(canvas).toHaveAttribute('aria-checked', 'true')
    fireEvent.keyDown(canvas, { key: 'ArrowLeft' })
    expect(homeScreen).toHaveFocus()
    fireEvent.keyDown(homeScreen, { key: 'ArrowRight' })
    expect(canvas).toHaveFocus()
  })

  it('keeps keyboard Scenario Gallery selection outside project, history, recovery, Doctor, and Download', async () => {
    const exporter = attemptExporterForTest(vi.fn())
    const { service, save } = memoryRecovery()
    const { container } = render(<App exporter={exporter} recovery={service} />)
    await uploadSvg(container, 'scenario-gallery')
    await waitFor(() => expect(save).toHaveBeenCalled())
    // Let autosave confirm the project in persistent recovery so the leave warning is stable.
    await waitFor(() => expect(beforeUnloadPrevented()).toBe(false), { timeout: 3_000 })
    save.mockClear()

    const authorityBeforeSelection = {
      beforeUnloadPrevented: beforeUnloadPrevented(),
      undoDisabled: screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled'),
      doctor: screen.getByLabelText('Android diagnostic').textContent,
    }
    const gallery = screen.getByRole('region', { name: 'Scenario preview' })
    expect(gallery).toHaveTextContent('Preview only; it does not change the Download.')
    const selector = within(gallery).getByRole('radiogroup', { name: 'Preview scenarios' })
    const scenarios = within(selector).getAllByRole('radio')
    expect(scenarios).toHaveLength(12)
    expect(scenarios.every((scenario) => (
      scenario.querySelector('canvas[data-scenario-preview]')?.getAttribute('aria-hidden') === 'true'
    ))).toBe(true)
    expect(scenarios.map((scenario) => scenario.textContent)).toEqual(expect.arrayContaining([
      expect.stringContaining('Adaptive'),
      expect.stringContaining('Themed'),
      expect.stringContaining('Legacy'),
      expect.stringContaining('Play Store'),
      expect.stringContaining('Any'),
      expect.stringContaining('Dark'),
      expect.stringContaining('Tinted'),
      expect.stringContaining('favicon'),
      expect.stringContaining('Apple Touch'),
      expect.stringContaining('regular PWA'),
      expect.stringContaining('maskable PWA'),
      expect.stringContaining('AppIcon'),
    ]))

    const adaptive = within(selector).getByRole('radio', { name: /Adaptive/ })
    const maskable = within(selector).getByRole('radio', { name: /maskable PWA/ })
    expect(adaptive).toHaveAttribute('aria-checked', 'true')
    adaptive.focus()
    fireEvent.keyDown(adaptive, { key: 'End' })

    expect(maskable).toHaveFocus()
    expect(maskable).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('button', { name: 'Preview Web' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Preview · Web / Maskable · Canvas')).toBeVisible()
    expect(screen.getByRole('group', { name: 'Web Maskable calibration guides' })).toBeVisible()
    expect(within(gallery).getByText('Selecting a scenario only changes this preview.')).toBeVisible()

    for (const [name, scenarioId, authority] of [
      [/Web · favicon · Preview only/, 'web-favicon', '16/32px'],
      [/Web · Apple Touch · Preview only/, 'web-apple-touch', '180px'],
      [/Web · regular PWA · Preview only/, 'web-regular-pwa', '192/512px · regular'],
      [/Web · maskable PWA · Preview only/, 'web-maskable-pwa', '192/512px · maskable · 80% safe zone'],
    ] as const) {
      fireEvent.click(within(gallery).getByRole('radio', { name }))
      expect(screen.getByTestId('canvas-scene')).toHaveAttribute('data-scenario', scenarioId)
      expect(within(gallery).getByText(authority, { exact: false })).toBeVisible()
    }
    expect(save).not.toHaveBeenCalled()
    expect(exporter.exportProject).not.toHaveBeenCalled()
    expect({
      beforeUnloadPrevented: beforeUnloadPrevented(),
      undoDisabled: screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled'),
      doctor: screen.getByLabelText('Android diagnostic').textContent,
    }).toEqual(authorityBeforeSelection)

    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    const chineseGallery = screen.getByRole('region', { name: '场景预览' })
    expect(chineseGallery).toHaveTextContent('仅供预览，不影响下载内容')
    expect(within(chineseGallery).getByRole('radiogroup', { name: '预览场景' })).toBeVisible()
    expect(within(chineseGallery).getByRole('radio', { name: /Web · 可遮罩 PWA · 仅预览/ }))
      .toHaveAttribute('aria-checked', 'true')
    expect(within(chineseGallery).getByText('选择场景只会改变此预览。')).toBeVisible()
    expect(within(chineseGallery).getByText('192/512px · 可遮罩 · 80% 安全区', { exact: false })).toBeVisible()
    expect(save).not.toHaveBeenCalled()
  }, 10_000)

  it('keeps disabled target scenarios visible but unavailable for Preview Context selection', async () => {
    const { container } = render(<App recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'disabled-gallery-target')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include Web in Preview and Download' }))

    const gallery = screen.getByRole('region', { name: 'Scenario preview' })
    const favicon = within(gallery).getByRole('radio', { name: /Web · favicon/ })
    expect(favicon).toBeDisabled()
    fireEvent.click(favicon)
    expect(screen.getByRole('button', { name: 'Preview Android' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Preview · Android / Adaptive · Canvas')).toBeVisible()

    const adaptive = within(gallery).getByRole('radio', { name: /Android · Adaptive/ })
    const tinted = within(gallery).getByRole('radio', { name: /iOS · Tinted/ })
    adaptive.focus()
    fireEvent.keyDown(adaptive, { key: 'End' })
    expect(tinted).toHaveFocus()
    fireEvent.keyDown(tinted, { key: 'ArrowRight' })
    expect(adaptive).toHaveFocus()
  })

  it('derives the default-off macOS AppIcon scenario from governed fixtures and keeps it preview-only', async () => {
    const { container } = render(<App />)
    await uploadSvg(container, 'macos-scenario-gallery')

    const gallery = screen.getByRole('region', { name: 'Scenario preview' })
    const appIcon = within(gallery).getByRole('radio', { name: 'macOS · AppIcon · Preview only' })
    expect(appIcon).toBeDisabled()

    fireEvent.click(screen.getByRole('checkbox', { name: 'Include macOS in Preview and Download' }))
    expect(appIcon).toBeEnabled()
    fireEvent.click(appIcon)

    expect(screen.getByRole('button', { name: 'Preview macOS' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Preview · macOS / AppIcon · Canvas')).toBeVisible()
    expect(screen.getByTestId('canvas-scene')).toHaveAttribute('data-scenario', 'macos-appicon')
    expect(within(gallery).getByText('16/32/128/256/512pt · 1x/2x · 10 AppIcon slots', { exact: false })).toBeVisible()
    expect(gallery).toHaveTextContent('Preview only; it does not change the Download.')

    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    const chineseGallery = screen.getByRole('region', { name: '场景预览' })
    expect(within(chineseGallery).getByRole('radio', { name: 'macOS · AppIcon · 仅预览' }))
      .toHaveAttribute('aria-checked', 'true')
    expect(within(chineseGallery).getByText('16/32/128/256/512pt · 1x/2x · 10 个 AppIcon 槽位', { exact: false }))
      .toBeVisible()
  })

  it('creates a sparse Android Adaptive override only on first edit and resets it as one undoable step', async () => {
    const { container } = render(<App />)
    await uploadSvg(container, 'override')

    const customize = screen.getByRole('button', { name: 'Customize Android' })
    fireEvent.click(customize)
    expect(customize).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
    expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Shared')
    expect(screen.getByLabelText('Android Adaptive scale override status')).toHaveTextContent('Inherited')

    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
    expect(screen.getByText('Customizing: Android / Adaptive')).toBeVisible()
    expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Custom · 1')
    expect(screen.getByLabelText('Android Adaptive scale override status')).toHaveTextContent('Custom')
    expect(screen.getByLabelText('Android Adaptive positionX override status')).toHaveTextContent('Inherited')

    fireEvent.click(screen.getByRole('button', { name: 'Reset Android Adaptive to shared' }))
    expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Shared')
    expect(screen.getByRole('checkbox', { name: 'Include Android in Preview and Download' })).toBeChecked()

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Custom · 1')
    expect(screen.getByText('90%', { exact: true })).toBeVisible()
  })

  it('materializes sparse intent only after a valid changed numeric value', async () => {
    const { service, save } = memoryRecovery()
    const { container } = render(<App recovery={service} />)
    await uploadSvg(container, 'numeric-override')
    await waitFor(() => expect(save).toHaveBeenCalled())
    save.mockClear()

    try {
      vi.useFakeTimers()
      fireEvent.click(screen.getByRole('button', { name: 'Customize Android' }))
      const numeric = screen.getByRole('spinbutton', { name: 'Foreground scale exact value' })

      fireEvent.focus(numeric)
      fireEvent.change(numeric, { target: { value: '73' } })
      fireEvent.keyDown(numeric, { key: 'Enter' })
      expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Shared')
      expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
      await act(async () => vi.advanceTimersByTimeAsync(750))
      expect(save).not.toHaveBeenCalled()

      fireEvent.focus(numeric)
      fireEvent.keyDown(numeric, { key: 'Enter' })
      expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Shared')
      expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()

      fireEvent.focus(numeric)
      fireEvent.change(numeric, { target: { value: '151' } })
      fireEvent.keyDown(numeric, { key: 'Escape' })
      expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Shared')

      fireEvent.focus(numeric)
      fireEvent.change(numeric, { target: { value: '72' } })
      fireEvent.keyDown(numeric, { key: 'Enter' })
      expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Custom · 1')
      expect(screen.getByLabelText('Android Adaptive scale override status')).toHaveTextContent('Custom')
      expect(screen.getByLabelText('Android Adaptive positionX override status')).toHaveTextContent('Inherited')

      await act(async () => vi.advanceTimersByTimeAsync(750))
      expect(save).toHaveBeenCalled()
      save.mockClear()
      fireEvent.focus(numeric)
      fireEvent.change(numeric, { target: { value: '072' } })
      fireEvent.keyDown(numeric, { key: 'Enter' })
      await act(async () => vi.advanceTimersByTimeAsync(750))
      expect(save).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
      expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Shared')
      fireEvent.click(screen.getByRole('button', { name: 'Redo' }))

      fireEvent.click(screen.getByRole('button', { name: 'Customize Android' }))
      expect(screen.getByRole('spinbutton', { name: 'Foreground scale exact value' })).toHaveValue('73')
    } finally {
      vi.useRealTimers()
    }
  })

  it('switches among all Android MVP scopes without creating sparse intent', async () => {
    const { service } = memoryRecovery()
    const { container } = render(<App recovery={service} />)
    await uploadSvg(container, 'android-scopes')

    fireEvent.click(screen.getByRole('button', { name: 'Customize Android' }))
    const scopes = screen.getByRole('group', { name: 'Android override scope' })
    expect(within(scopes).getByRole('button', { name: 'Adaptive' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(scopes).getByRole('button', { name: 'Monochrome' })).toBeVisible()
    expect(within(scopes).getByRole('button', { name: 'Legacy' })).toBeVisible()
    expect(within(scopes).getByRole('button', { name: 'Play Store' })).toBeVisible()

    fireEvent.click(within(scopes).getByRole('button', { name: 'Legacy' }))
    expect(screen.getByText('Preview · Android / Legacy · Canvas')).toBeVisible()
    expect(screen.getByRole('radio', { name: 'Square' })).toBeChecked()
    expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Shared')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()

    fireEvent.click(within(scopes).getByRole('button', { name: 'Play Store' }))
    expect(screen.getByText('Preview · Android / Play Store · Canvas')).toBeVisible()
    expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Shared')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
  })

  it('stores Legacy shape or recipe intent only after a user edit and keeps it undoable', async () => {
    const { service, save } = memoryRecovery()
    const { container } = render(<App recovery={service} />)
    await uploadSvg(container, 'legacy-intent')
    fireEvent.click(screen.getByRole('button', { name: 'Customize Android' }))
    fireEvent.click(screen.getByRole('button', { name: 'Legacy' }))

    fireEvent.click(screen.getByRole('radio', { name: 'Circle' }))
    expect(screen.getByRole('radio', { name: 'Circle' })).toBeChecked()
    expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Custom · 1')

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByRole('radio', { name: 'Square' })).toBeChecked()
    expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Shared')

    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
    expect(screen.getByRole('radio', { name: 'Square' })).toBeChecked()
    expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Custom · 1')
    await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 2_000 })
    const saved = save.mock.calls.at(-1)?.[0] as ProjectDocument
    expect(saved.overrides.android?.subconfigs?.legacy).toEqual({
      recipe: { foreground: { scale: 0.9 } },
    })

    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.7272727272727273' } })
    expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Shared')
  })

  it('limits Play Store to background plus scale and position, then resets the scope in one step', async () => {
    const { service, save } = memoryRecovery()
    const { container } = render(<App recovery={service} />)
    await uploadSvg(container, 'play-store')
    fireEvent.click(screen.getByRole('button', { name: 'Customize Android' }))
    fireEvent.click(screen.getByRole('button', { name: 'Play Store' }))

    expect(screen.getByLabelText('Foreground scale')).toBeVisible()
    expect(screen.getByLabelText('Position X')).toBeVisible()
    expect(screen.getByLabelText('Position Y')).toBeVisible()
    expect(screen.queryByLabelText('Padding')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Trim transparent edges')).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Effect' })).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Background type' })).toBeVisible()

    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
    fireEvent.change(screen.getByLabelText('Background color'), { target: { value: '#ff0000' } })
    expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Custom · 2')
    await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 2_000 })
    const saved = save.mock.calls.at(-1)?.[0] as ProjectDocument
    expect(saved.overrides.android?.subconfigs?.playStore?.recipe).toEqual({
      background: {
        kind: 'solid',
        color: { red: 255, green: 0, blue: 0, alpha: 255 },
      },
      foreground: { scale: 0.9 },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Reset Android Play Store to Adaptive' }))
    expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Shared')
    expect(screen.getByText('73%', { exact: true })).toBeVisible()
    expect(screen.getByLabelText('Background color')).toHaveValue('#0b6bd3')

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByLabelText('Android overrides')).toHaveTextContent('Custom · 2')
    expect(screen.getByLabelText('Foreground scale')).toHaveValue('0.9')
    expect(screen.getByLabelText('Background color')).toHaveValue('#ff0000')
  })

  it('selects iOS Any, Dark, and Tinted without intent, then preserves a Dark recipe across disable and enable', async () => {
    const { service, save } = memoryRecovery()
    const { container } = render(<App recovery={service} />)
    await uploadSvg(container, 'ios-appearances')

    fireEvent.click(screen.getByRole('button', { name: 'Customize iOS' }))
    const scopes = screen.getByRole('group', { name: 'iOS override scope' })
    expect(within(scopes).getByRole('button', { name: 'Any' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(scopes).getByRole('button', { name: 'Dark' })).toBeVisible()
    expect(within(scopes).getByRole('button', { name: 'Tinted' })).toBeVisible()

    fireEvent.click(within(scopes).getByRole('button', { name: 'Dark' }))
    expect(screen.getByText('Not delivered · iOS / Dark is disabled')).toBeVisible()
    expect(screen.getByLabelText('iOS overrides')).toHaveTextContent('Shared')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Reset iOS Dark to Any' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Enable iOS Dark appearance' }))
    expect(screen.getByText('Delivered · iOS / Dark')).toBeVisible()
    await waitFor(() => {
      const saved = save.mock.calls.at(-1)?.[0] as ProjectDocument | undefined
      expect(saved?.overrides.ios?.appearances?.dark).toEqual({ enabled: true, recipe: {} })
    }, { timeout: 2_000 })

    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
    expect(screen.getByText('Delivered · iOS / Dark')).toBeVisible()
    expect(screen.getByLabelText('iOS overrides')).toHaveTextContent('Custom · 2')

    fireEvent.click(screen.getByRole('button', { name: 'Disable iOS Dark appearance' }))
    expect(screen.getByText('Not delivered · iOS / Dark is disabled')).toBeVisible()
    await waitFor(() => {
      const saved = save.mock.calls.at(-1)?.[0] as ProjectDocument | undefined
      expect(saved?.overrides.ios?.appearances?.dark).toEqual({
        enabled: false,
        recipe: { foreground: { scale: 0.9 } },
      })
    }, { timeout: 2_000 })

    fireEvent.click(screen.getByRole('button', { name: 'Enable iOS Dark appearance' }))
    expect(screen.getByText('Delivered · iOS / Dark')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByText('Not delivered · iOS / Dark is disabled')).toBeVisible()
    expect(screen.getByLabelText('Foreground scale')).toHaveValue('0.9')
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    expect(screen.getByText('Delivered · iOS / Dark')).toBeVisible()
    expect(screen.getByLabelText('Foreground scale')).toHaveValue('0.9')
  })

  it('auto-enables an iOS appearance on first edit and resets the complete node as one undoable step', async () => {
    const { service, save } = memoryRecovery()
    const { container } = render(<App recovery={service} />)
    await uploadSvg(container, 'ios-tinted-intent')
    fireEvent.click(screen.getByRole('button', { name: 'Customize iOS' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tinted' }))

    fireEvent.change(screen.getByLabelText('Position Y'), { target: { value: '0.25' } })
    expect(screen.getByText('Delivered · iOS / Tinted')).toBeVisible()
    await waitFor(() => {
      const saved = save.mock.calls.at(-1)?.[0] as ProjectDocument | undefined
      expect(saved?.overrides.ios?.appearances?.tinted).toEqual({
        enabled: true,
        recipe: { foreground: { positionY: 0.25 } },
      })
    }, { timeout: 2_000 })

    fireEvent.click(screen.getByRole('button', { name: 'Reset iOS Tinted to Any' }))
    expect(screen.getByText('Not delivered · iOS / Tinted is disabled')).toBeVisible()
    expect(screen.getByLabelText('iOS overrides')).toHaveTextContent('Shared')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByText('Delivered · iOS / Tinted')).toBeVisible()
    expect(screen.getByLabelText('Position Y')).toHaveValue('0.25')
  })

  it('stores Dark transparent background intent with truthful alpha and restores it through Undo', async () => {
    const { service, save } = memoryRecovery()
    const { container } = render(<App recovery={service} />)
    await uploadSvg(container, 'ios-dark-alpha')
    fireEvent.click(screen.getByRole('button', { name: 'Customize iOS' }))
    const scopes = screen.getByRole('group', { name: 'iOS override scope' })
    fireEvent.click(within(scopes).getByRole('button', { name: 'Dark' }))

    expect(screen.getByText('Dark appearance requires a transparent background for iOS delivery.')).toBeVisible()
    expect(screen.getByText('Solid · Alpha 100%')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Use transparent background' }))
    expect(screen.getByText('Solid · Alpha 0%')).toBeVisible()
    expect(screen.getByText('Alpha 0%')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Use transparent background' })).toBeDisabled()
    await waitFor(() => {
      const saved = save.mock.calls.at(-1)?.[0] as ProjectDocument | undefined
      expect(saved?.overrides.ios?.appearances?.dark).toEqual({
        enabled: true,
        recipe: {
          background: {
            kind: 'solid',
            color: { red: 11, green: 107, blue: 211, alpha: 0 },
          },
        },
      })
    }, { timeout: 2_000 })

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByText('Solid · Alpha 100%')).toBeVisible()
    expect(screen.getByText('Not delivered · iOS / Dark is disabled')).toBeVisible()
  })

  it('preserves target overrides in the read-only settings drawer below 1180px', async () => {
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query === '(max-width: 1179px)' || query === '(max-width: 899px)',
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })))
    const selected = await sourceExampleCatalog.select('orbit')
    const project = {
      ...createDefaultProject(selected.source, selected.origin),
      overrides: { android: { recipe: { foreground: { scale: 0.9 } } } },
    }
    const recovery = {
      load: vi.fn(async () => ({
        mode: 'indexeddb' as const,
        project: { mode: 'editable' as const, project, fixtureDifferences: [] },
      })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService

    render(<App recovery={recovery} />)

    const settings = await screen.findByText('Source and settings', { selector: 'summary' })
    expect(settings.closest('details')).not.toHaveAttribute('open')
    fireEvent.click(settings)
    expect(await screen.findByLabelText('Android overrides')).toHaveTextContent('Custom · 1')
    expect(screen.queryByRole('button', { name: 'Customize Android' })).not.toBeInTheDocument()
    expect(screen.getByText('1 custom field across 1 scope is preserved. Edit overrides at 900px or wider.')).toBeVisible()
  })

  it('opens a new workbench on Image while keeping Icons first in automatically activated keyboard tabs (#289)', () => {
    render(<App />)

    const icons = screen.getByRole('tab', { name: 'Icons' })
    const image = screen.getByRole('tab', { name: 'Image' })
    const text = screen.getByRole('tab', { name: 'Text' })
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Icons', 'Image', 'Text'])
    expect(image).toHaveAttribute('aria-selected', 'true')
    expect(icons).toHaveAttribute('tabindex', '-1')
    expect(icons).toHaveAttribute('aria-controls', 'source-panel-icons')
    expect(image).toHaveAttribute('aria-controls', 'source-panel-image')
    expect(text).toHaveAttribute('tabindex', '-1')
    expect(text).toHaveAttribute('aria-controls', 'source-panel-text')

    fireEvent.click(icons)
    icons.focus()
    fireEvent.keyDown(icons, { key: 'ArrowRight' })
    expect(image).toHaveFocus()
    expect(image).toHaveAttribute('aria-selected', 'true')

    fireEvent.keyDown(image, { key: 'ArrowRight' })
    expect(text).toHaveFocus()
    expect(text).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(text, { key: 'ArrowRight' })
    expect(icons).toHaveFocus()
    expect(icons).toHaveAttribute('aria-selected', 'true')

    fireEvent.keyDown(icons, { key: 'End' })
    expect(text).toHaveFocus()
    fireEvent.keyDown(text, { key: 'Home' })
    expect(icons).toHaveFocus()
    fireEvent.keyDown(icons, { key: 'ArrowLeft' })
    expect(text).toHaveFocus()
    fireEvent.keyDown(text, { key: 'ArrowLeft' })
    expect(image).toHaveFocus()
    fireEvent.keyDown(image, { key: 'ArrowLeft' })
    expect(icons).toHaveFocus()
  })

  it('selects, restyles, and recolors a verified Catalog Source while preserving the shared recipe', async () => {
    const { service, registry } = testSourceIconsService()
    render(<App sourceIcons={service} />)

    fireEvent.click(screen.getByRole('tab', { name: 'Icons' }))
    expect(screen.getByRole('tab', { name: 'Icons' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('searchbox', { name: 'Search icons' })).toBeVisible()
    expect(screen.getByRole('radio', { name: 'All' })).toBeChecked()
    const home = await screen.findByRole('button', { name: /Home.*Material Symbols.*filled.*Apache-2.0/i })
    expect(screen.getByText(/\d+ of \d+ catalog results shown\./)).toBeVisible()
    fireEvent.click(home)

    await waitFor(() => expect(currentSourceSummary()).toHaveTextContent(/Icon.*Home.*Material Symbols.*filled.*Apache-2.0/))
    expect(screen.getByText('Provider · material-symbols')).toBeInTheDocument()
    openDoctorDetails()
    expect(screen.getByText(/Source · Catalog material-symbols · Material Symbols · home · Apache-2.0/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
    expect(registry.resolve).toHaveBeenCalledWith(
      expect.objectContaining({ iconId: 'home', variant: 'filled' }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )

    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
    expect(screen.getByText('90%', { exact: true })).toBeVisible()
    fireEvent.change(screen.getByRole('combobox', { name: 'Icon style' }), { target: { value: 'round' } })
    await waitFor(() => expect(currentSourceSummary()).toHaveTextContent(/round/))
    expect(screen.getByText('90%', { exact: true })).toBeVisible()

    const color = screen.getByLabelText('Icon color')
    fireEvent.change(color, { target: { value: '#ff0000' } })
    await waitFor(() => expect(color).toHaveValue('#ff0000'))
    expect(screen.getByRole('tab', { name: 'Icons' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled()
  })

  it('announces pending Iconify results while cached results and the global workflow status remain available', async () => {
    const { service, registry } = testSourceIconsService()
    const { service: recovery } = memoryRecovery()
    let finishComplete!: (entries: SourceIconRegistryEntry[]) => void
    const completeSearch = new Promise<SourceIconRegistryEntry[]>((resolve) => { finishComplete = resolve })
    registry.search.mockImplementation(() => completeSearch)

    render(<App sourceIcons={service} recovery={recovery} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Icons' }))

    expect(await screen.findByRole('button', { name: /Home.*Material Symbols.*filled.*Apache-2.0/i })).toBeVisible()
    expect(screen.getByText('Loading Iconify results… 3 of 3 local and cached results shown.')).toBeVisible()
    expect(screen.getByRole('status')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeVisible()

    await act(async () => {
      finishComplete([])
      await completeSearch
    })
    const iconsPanel = screen.getByRole('tabpanel', { name: 'Icons' })
    expect(iconsPanel).toBeVisible()
    await waitFor(() => expect(within(iconsPanel).getByText('No matching verified icons.')).toBeVisible())
  })

  it('loads real Catalog artwork only after a result enters the preview boundary', async () => {
    const callbacks: IntersectionObserverCallback[] = []
    const observedTargets: Element[] = []
    const previewBoundaryRegistered = deferred<void>()
    const observe = vi.fn((target: Element) => {
      observedTargets.push(target)
      if (observedTargets.length === 3) previewBoundaryRegistered.resolve()
    })
    const disconnect = vi.fn()
    class TestIntersectionObserver implements IntersectionObserver {
      readonly root = null
      readonly rootMargin = '64px'
      readonly scrollMargin = '0px'
      readonly thresholds = [0]
      constructor(next: IntersectionObserverCallback) { callbacks.push(next) }
      observe = observe
      disconnect = disconnect
      takeRecords = () => []
      unobserve = vi.fn()
    }
    vi.stubGlobal('IntersectionObserver', TestIntersectionObserver)
    const { service, registry } = testSourceIconsService()
    render(<App sourceIcons={service} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Icons' }))
    const home = await screen.findByRole('button', { name: /Home.*Material Symbols.*filled.*Apache-2.0/i })

    await act(async () => {
      await previewBoundaryRegistered.promise
    })
    expect(observe).toHaveBeenCalledTimes(3)
    expect(registry.resolve).not.toHaveBeenCalled()
    const target = observedTargets.find((observedTarget) => home.contains(observedTarget))
    if (!target) throw new Error('Home preview target was not observed.')
    await act(async () => {
      callbacks[0]?.([{ isIntersecting: true, target } as IntersectionObserverEntry], {} as IntersectionObserver)
    })

    await waitFor(() => expect(home.querySelector('img')).toHaveAttribute('loading', 'lazy'))
    expect(home.querySelector('img')).toHaveAttribute('src', expect.stringContaining('data:image/svg+xml'))
    expect(registry.resolve).toHaveBeenCalledTimes(1)
    expect(disconnect).toHaveBeenCalled()
  })

  it('cancels a removed lazy preview and announces its integrity failure accessibly', async () => {
    let rejectPending!: (error: Error) => void
    const pending = new Promise<CatalogIconRecord>((_resolve, reject) => { rejectPending = reject })
    const { service, registry } = testSourceIconsService()
    const { service: recovery } = memoryRecovery()
    registry.resolve.mockImplementation(() => pending)
    const rendered = render(<App sourceIcons={service} recovery={recovery} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Icons' }))
    await screen.findByRole('button', { name: /Home.*Material Symbols.*filled.*Apache-2.0/i })
    await waitFor(() => expect(registry.resolve).toHaveBeenCalled())
    const signal = registry.resolve.mock.calls[0]?.[1]?.signal
    expect(signal).toBeInstanceOf(AbortSignal)
    rendered.unmount()
    expect(signal?.aborted).toBe(true)
    await act(async () => {
      rejectPending(new Error('superseded preview'))
      await pending.catch(() => undefined)
    })

    let rejectIntegrityFailure!: (error: Error) => void
    const integrityFailure = new Promise<CatalogIconRecord>((_resolve, reject) => { rejectIntegrityFailure = reject })
    const resolveCallsBeforeFailure = registry.resolve.mock.calls.length
    registry.resolve.mockImplementation(() => integrityFailure)
    render(<App sourceIcons={service} recovery={recovery} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Icons' }))
    await screen.findByRole('button', { name: /Home.*Material Symbols.*filled.*Apache-2.0/i })
    await waitFor(() => expect(registry.resolve.mock.calls.length).toBeGreaterThan(resolveCallsBeforeFailure))
    await act(async () => {
      rejectIntegrityFailure(new Error('catalog hash mismatch'))
      await integrityFailure.catch(() => undefined)
    })
    const iconsPanel = screen.getByRole('tabpanel', { name: 'Icons' })
    await expect(within(iconsPanel).findAllByRole('status', { name: /preview unavailable/i }))
      .resolves.not.toHaveLength(0)
  })

  it('restores Catalog style controls from the embedded project when catalog search is unavailable', async () => {
    const { service, registry } = testSourceIconsService()
    const searched = await service.search({ query: 'home', category: 'all' })
    if (searched.status !== 'applied') throw new Error('Expected the test Catalog search to apply.')
    const selected = await service.select(searched.value.results[0])
    if (selected.status !== 'applied') throw new Error('Expected the test Catalog selection to apply.')
    const project = createDefaultProject(selected.value, { kind: 'catalog' })
    registry.searchCached.mockClear()
    registry.search.mockClear()
    registry.resolve.mockClear()
    registry.searchCached.mockRejectedValue(new Error('catalog cache unavailable'))
    registry.search.mockRejectedValue(new Error('catalog unavailable'))
    const recovery = {
      load: vi.fn(async () => ({
        mode: 'indexeddb' as const,
        project: { mode: 'editable' as const, project, fixtureDifferences: [] },
      })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService

    render(<App sourceIcons={service} recovery={recovery} />)

    await waitFor(() => expect(currentSourceSummary()).toHaveTextContent(/Icon.*Home.*filled/))
    expect(screen.getByRole('combobox', { name: 'Icon style' })).toHaveValue('filled')
    expect(within(screen.getByRole('combobox', { name: 'Icon style' })).getAllByRole('option').map((option) => option.textContent))
      .toEqual(['filled', 'outline', 'round'])
    await waitFor(() => expect(registry.searchCached).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(registry.search).toHaveBeenCalledTimes(1))
    expect(registry.resolve).not.toHaveBeenCalled()
  })

  it('keeps Source, history, recovery, and export atomic when a Catalog asset action fails', async () => {
    const { service, registry } = testSourceIconsService()
    const { service: recovery, save } = memoryRecovery()
    const exportProject = vi.fn(async (project: ProjectDocument) => ({
      filename: `${project.name}.zip`,
      bytes: new Uint8Array([1]),
      report: { status: 'passed' as const, artifacts: [], issues: [] },
    }))
    const exporter = attemptExporterForTest(exportProject)
    render(<App sourceIcons={service} recovery={recovery} exporter={exporter} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Icons' }))
    fireEvent.click(await screen.findByRole('button', { name: /Home.*filled.*Apache-2.0/i }))
    await waitFor(() => expect(currentSourceSummary()).toHaveTextContent(/Icon.*Home.*filled/))
    fireEvent.change(screen.getByRole('combobox', { name: 'Icon style' }), { target: { value: 'round' } })
    await waitFor(() => expect(currentSourceSummary()).toHaveTextContent(/round/))
    await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 1_500 })
    save.mockClear()

    const originalResolve = registry.resolve.getMockImplementation()
    if (!originalResolve) throw new Error('Expected a Catalog resolver implementation.')
    registry.resolve.mockImplementation(async (identity) => {
      if (identity.variant === 'outline') throw new IconError('catalog.asset-integrity', 'Catalog asset is corrupt.')
      return originalResolve(identity)
    })
    fireEvent.click(screen.getByRole('button', { name: /Home.*outline.*Apache-2.0/i }))

    await screen.findByText('Catalog asset is corrupt.')
    expect(currentSourceSummary()).toHaveTextContent(/Icon.*Home.*round/)
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled()
    await new Promise((resolve) => window.setTimeout(resolve, 800))
    expect(save).not.toHaveBeenCalled()

    mockZipDownload()
    await downloadZip()
    await waitFor(() => expect(exportProject).toHaveBeenCalledOnce())
    const exported = exportProject.mock.calls[0][0] as ProjectDocument
    expect(exported.source).toMatchObject({
      kind: 'catalog',
      intent: { iconId: 'home', variant: 'round' },
    })
  })

  it('keeps A Baseline frozen while same-icon Catalog style and color edits update B Current', async () => {
    stubDesktopCompareLayout()
    const { service } = testSourceIconsService()
    render(<App sourceIcons={service} recovery={memoryRecovery().service} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Icons' }))
    fireEvent.click(await screen.findByRole('button', { name: /Home.*filled.*Apache-2.0/i }))
    await waitFor(() => expect(currentSourceSummary()).toHaveTextContent(/Icon.*Home/))

    fireEvent.click(screen.getByRole('button', { name: 'Compare' }))
    const baseline = screen.getByRole('group', { name: /A · Baseline/ })
    expect(baseline).toHaveAccessibleName(/A · Baseline · Android · Adaptive · Canvas · Delivered/)
    fireEvent.change(screen.getByRole('combobox', { name: 'Icon style' }), { target: { value: 'round' } })
    await waitFor(() => expect(currentSourceSummary()).toHaveTextContent(/round/))
    expect(screen.getByRole('button', { name: 'Exit compare' })).toBeVisible()
    expect(baseline).toHaveAccessibleName(/A · Baseline · Android · Adaptive · Canvas · Delivered/)
    expect(screen.getByRole('button', { name: 'Update baseline' })).toBeEnabled()

    fireEvent.change(screen.getByLabelText('Icon color'), { target: { value: '#ff0000' } })
    await waitFor(() => expect(screen.getByLabelText('Icon color')).toHaveValue('#ff0000'))
    expect(screen.getByRole('button', { name: 'Exit compare' })).toBeVisible()
    expect(screen.getByRole('group', { name: /B · Current/ }))
      .toHaveAccessibleName(/B · Current · Android · Adaptive · Canvas · Delivered/)
  })

  it('restores a delayed recovery project without overriding a source tab chosen by the user', async () => {
    const selected = await sourceExampleCatalog.select('orbit')
    const project = createDefaultProject(selected.source, selected.origin)
    type EditableRecovery = {
      mode: 'indexeddb'
      project: { mode: 'editable'; project: ProjectDocument; fixtureDifferences: [] }
    }
    let resolveLoad: ((value: EditableRecovery) => void) | undefined
    const load = vi.fn(() => new Promise<EditableRecovery>((resolve) => { resolveLoad = resolve }))
    const recovery = {
      load,
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService

    render(<App recovery={recovery} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Text' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Text' }), { target: { value: 'DRAFT' } })
    fireEvent.click(screen.getByRole('tab', { name: 'Image' }))
    expect(screen.getByRole('tab', { name: 'Image' })).toHaveAttribute('aria-selected', 'true')

    await act(async () => {
      resolveLoad?.({
        mode: 'indexeddb',
        project: { mode: 'editable', project, fixtureDifferences: [] },
      })
    })

    await screen.findByText(/Restored recovery snapshot/)
    expect(screen.getByLabelText('Current source')).toHaveTextContent('Orbit')
    expect(screen.getByRole('tab', { name: 'Image' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(screen.getByRole('tab', { name: 'Text' }))
    expect(screen.getByRole('textbox', { name: 'Text' })).toHaveValue('DRAFT')
    expect(beforeUnloadPrevented()).toBe(true)
  })

  it('shows a single-column Text draft with exactly 17 registered fonts without creating a project', () => {
    render(<App />)

    fireEvent.click(screen.getByRole('tab', { name: 'Text' }))

    expect(screen.getByRole('textbox', { name: 'Text' })).toHaveValue('')
    expect(screen.getByRole('combobox', { name: 'Font' }).querySelectorAll('option')).toHaveLength(17)
    expect(screen.getByRole('combobox', { name: 'Letter spacing' }).querySelectorAll('option')).toHaveLength(5)
    expect(screen.getByText(/1–12 characters from the supported scripts/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Use Text' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save Project' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
  })

  it('does not report an unsupported IME composition until composition ends', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('tab', { name: 'Text' }))
    const input = screen.getByRole('textbox', { name: 'Text' })

    fireEvent.compositionStart(input)
    fireEvent.change(input, { target: { value: '👍' } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    fireEvent.compositionEnd(input, { data: '👍' })
    expect(await screen.findByRole('alert')).toHaveTextContent('Emoji sequences cannot be used as the text source.')
    expect(input).toHaveAttribute('aria-invalid', 'true')
  })

  it('compiles one valid Text draft for a batched IME composition', async () => {
    const compiler = {
      compile: vi.fn(async (request: Readonly<{ text: string; fontId: string }>) => compiledText(request.text, request.fontId)),
    }
    render(<App textCompiler={compiler as never} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Text' }))
    const input = screen.getByRole('textbox', { name: 'Text' })

    act(() => {
      fireEvent.compositionStart(input)
      fireEvent.compositionUpdate(input, { data: 'ICON' })
      const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      valueSetter?.call(input, 'ICON')
      fireEvent.compositionEnd(input, { data: 'ICON' })
      fireEvent.input(input, { data: 'ICON', inputType: 'insertCompositionText' })
    })

    expect(await screen.findByText('Coverage complete · 4 grapheme clusters')).toBeVisible()
    expect(compiler.compile).toHaveBeenCalledTimes(1)
  })

  it('keeps a Text draft and the Text tab selected when Undo changes only the recipe', async () => {
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    const { container } = render(<App recovery={recovery} />)
    const sourceInput = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!sourceInput) throw new Error('Source input is missing.')
    fireEvent.change(sourceInput, {
      target: { files: [{ name: 'draft.svg', type: 'image/svg+xml', size: svg.length, arrayBuffer: async () => new TextEncoder().encode(svg).buffer }] },
    })
    await expectCurrentUpload('draft')
    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })

    fireEvent.click(screen.getByRole('tab', { name: 'Text' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Text' }), { target: { value: 'DRAFT' } })
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))

    expect(screen.getByRole('tab', { name: 'Text' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('textbox', { name: 'Text' })).toHaveValue('DRAFT')
    expect(screen.getByText('73%', { exact: true })).toBeVisible()
  })

  it('applies one valid Text source transaction while preserving the shared recipe', async () => {
    const compiler = {
      compile: vi.fn(async (request: Readonly<{ text: string; fontId: string }>) => compiledText(request.text, request.fontId)),
    }
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    const { container } = render(<App recovery={recovery} textCompiler={compiler as never} />)
    const sourceInput = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!sourceInput) throw new Error('Source input is missing.')
    fireEvent.change(sourceInput, {
      target: { files: [{ name: 'before-text.svg', type: 'image/svg+xml', size: svg.length, arrayBuffer: async () => new TextEncoder().encode(svg).buffer }] },
    })
    await expectCurrentUpload('before-text')
    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })

    fireEvent.click(screen.getByRole('tab', { name: 'Text' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Text' }), { target: { value: 'ICON' } })
    expect(await screen.findByText(/Coverage complete/)).toBeVisible()
    const apply = screen.getByRole('button', { name: 'Use Text' })
    await waitFor(() => expect(apply).toBeEnabled())
    fireEvent.click(apply)

    await waitFor(() => expect(screen.getByLabelText('Current source')).toHaveTextContent(/Text.*ICON/))
    expect(screen.getByRole('button', { name: 'Update Text' })).toBeDisabled()
    expect(screen.getByText('90%', { exact: true })).toBeVisible()
    openDoctorDetails()
    expect(screen.getByText(/Source · Text “ICON”/)).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByRole('tab', { name: 'Image' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByLabelText('Current source')).toHaveTextContent(/Upload.*before-text/)
    expect(screen.getByText('90%', { exact: true })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    expect(screen.getByRole('tab', { name: 'Text' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('textbox', { name: 'Text' })).toHaveValue('ICON')
    expect(screen.getByLabelText('Current source')).toHaveTextContent(/Text.*ICON/)
  })

  it('trusts an opened clean Text canonical asset without recompiling its font', async () => {
    const source = compiledText('OPEN', 'abeezee')
    const project = createDefaultProject(source, { kind: 'text' })
    const compiler = { compile: vi.fn(async () => { throw new Error('Font should not be loaded.') }) }
    const recovery = {
      load: vi.fn(async () => ({
        mode: 'indexeddb' as const,
        project: { mode: 'editable' as const, project, fixtureDifferences: [] },
      })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService

    render(<App recovery={recovery} textCompiler={compiler as never} />)

    await waitFor(() => expect(screen.getByRole('tab', { name: 'Text' })).toHaveAttribute('aria-selected', 'true'))
    expect(screen.getByRole('textbox', { name: 'Text' })).toHaveValue('OPEN')
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
    expect(compiler.compile).not.toHaveBeenCalled()
  })

  it('keeps an in-flight Text draft when a recovery restore lands after the edit', async () => {
    const project = createDefaultProject(compiledText('ICON 42', 'press-start-2p'), { kind: 'text' })
    const compiler = {
      compile: vi.fn(async (request: Readonly<{ text: string; fontId: string }>) => compiledText(request.text, request.fontId)),
    }
    const initialRecovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    let resolveLateLoad: (outcome: unknown) => void = () => undefined
    const lateRecovery = {
      load: vi.fn(() => new Promise((resolve) => { resolveLateLoad = resolve })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    const view = render(<App recovery={initialRecovery} textCompiler={compiler as never} />)

    fireEvent.click(screen.getByRole('tab', { name: 'Text' }))
    const input = screen.getByRole('textbox', { name: 'Text' })
    fireEvent.change(input, { target: { value: 'USERTEXT9' } })
    expect(await screen.findByText(/Coverage complete · 9 grapheme clusters/)).toBeVisible()

    // A recovery run starts after the in-flight draft exists (identity change
    // re-runs the load effect, as under full-suite load) and its resolution
    // lands late, after the edit.
    view.rerender(<App recovery={lateRecovery} textCompiler={compiler as never} />)
    await act(async () => {
      resolveLateLoad({
        mode: 'indexeddb' as const,
        project: { mode: 'editable' as const, project, fixtureDifferences: [] },
      })
    })

    // User input wins: the late restore must not clobber the dirty draft.
    expect(input).toHaveValue('USERTEXT9')
    expect(screen.getByText('Draft not applied · Download uses the current source; apply before Save.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Update Text' })).toBeEnabled()
  })

  it('keeps only the newest asynchronous Text compilation result', async () => {
    let releaseSlow: ((source: ImportedText) => void) | undefined
    const slow = new Promise<ImportedText>((resolve) => { releaseSlow = resolve })
    const compiler = {
      compile: vi.fn((request: Readonly<{ text: string; fontId: string }>) => (
        request.text === 'SLOW'
          ? slow
          : Promise.resolve(compiledText(request.text, request.fontId))
      )),
    }
    render(<App textCompiler={compiler as never} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Text' }))
    const input = screen.getByRole('textbox', { name: 'Text' })

    fireEvent.change(input, { target: { value: 'SLOW' } })
    expect(screen.getByText('Loading font and checking coverage…')).toBeVisible()
    fireEvent.change(input, { target: { value: 'FAST' } })
    expect(await screen.findByText(/Coverage complete/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Use Text' }))
    await waitFor(() => expect(screen.getByLabelText('Current source')).toHaveTextContent(/Text.*FAST/))

    await act(async () => { releaseSlow?.(compiledText('SLOW', 'abeezee-regular')) })
    expect(screen.getByLabelText('Current source')).toHaveTextContent(/Text.*FAST/)
    expect(screen.getByLabelText('Current source')).not.toHaveTextContent('SLOW')
  })

  it('keeps the current project when Text compilation fails', async () => {
    const compiler = {
      compile: vi.fn(async () => { throw new Error('Selected font does not cover this text.') }),
    }
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    const { container } = render(<App recovery={recovery} textCompiler={compiler as never} />)
    const sourceInput = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!sourceInput) throw new Error('Source input is missing.')
    fireEvent.change(sourceInput, {
      target: { files: [{ name: 'preserved.svg', type: 'image/svg+xml', size: svg.length, arrayBuffer: async () => new TextEncoder().encode(svg).buffer }] },
    })
    await expectCurrentUpload('preserved')

    fireEvent.click(screen.getByRole('tab', { name: 'Text' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Text' }), { target: { value: 'FAIL' } })

    expect(await screen.findByText('Selected font does not cover this text.')).toHaveAttribute('role', 'alert')
    expect(screen.getByLabelText('Current source')).toHaveTextContent(/Upload.*preserved/)
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
  })

  it('applies the first bundled Sample directly from the empty Live Preview intake', async () => {
    const sample = sourceExamples[0]
    if (!sample) throw new Error('A source example is required for this test.')
    render(<App />)

    fireEvent.click(screen.getByRole('tab', { name: 'Text' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Start with your icon' })).getByRole('button', { name: 'Try a sample' }))

    await waitFor(() => expect(screen.getByLabelText('Current source')).toHaveTextContent(new RegExp(`Sample.*${sample.name}`)))
    expect(screen.getByRole('tab', { name: 'Image' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('button', { name: 'Try a sample' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save Project' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
  })

  it('creates a Sample-identified project without adding a no-op history entry', async () => {
    const sample = sourceExamples[0]
    if (!sample) throw new Error('A source example is required for this test.')
    render(<App />)

    fireEvent.click(screen.getByRole('tab', { name: 'Image' }))
    fireEvent.click(screen.getByRole('button', { name: 'Try a sample' }))

    await waitFor(() => expect(screen.getByLabelText('Current source')).toHaveTextContent(new RegExp(`Sample.*${sample.name}`)))
    expect(screen.getByLabelText('Current source')).toHaveTextContent('CC0-1.0')
    openDoctorDetails()
    expect(screen.getByText(`Source · Sample ${sample.name} · CC0-1.0`)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
  })

  it('keeps recipe edits while Sample and Upload replacements remain one-step undoable', async () => {
    const sample = sourceExamples[0]
    if (!sample) throw new Error('A source example is required for this test.')
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    const { container } = render(<App recovery={recovery} />)
    const sourceInput = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!sourceInput) throw new Error('Source input is missing.')

    fireEvent.click(screen.getByRole('tab', { name: 'Image' }))
    fireEvent.click(screen.getByRole('button', { name: 'Try a sample' }))
    await waitFor(() => expect(screen.getByLabelText('Current source')).toHaveTextContent(new RegExp(`Sample.*${sample.name}`)))
    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
    expect(screen.getByText('90%', { exact: true })).toBeVisible()

    fireEvent.change(sourceInput, {
      target: { files: [{ name: 'uploaded.svg', type: 'image/svg+xml', size: svg.length, arrayBuffer: async () => new TextEncoder().encode(svg).buffer }] },
    })
    await expectCurrentUpload('uploaded')
    expect(screen.getByText('90%', { exact: true })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByRole('tab', { name: 'Image' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByLabelText('Current source')).toHaveTextContent(new RegExp(`Sample.*${sample.name}`))
    expect(screen.getByText('90%', { exact: true })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    expect(screen.getByLabelText('Current source')).toHaveTextContent(/Upload.*uploaded/)
    expect(screen.getByText('90%', { exact: true })).toBeVisible()
    openDoctorDetails()
    expect(screen.getByText('Source · Uploaded asset')).toBeVisible()

    fireEvent.change(sourceInput, {
      target: { files: [{ name: 'replacement.svg', type: 'image/svg+xml', size: svg.length, arrayBuffer: async () => new TextEncoder().encode(svg).buffer }] },
    })
    await expectCurrentUpload('replacement')
    expect(screen.getByLabelText('Current source')).toHaveTextContent(/Upload.*replacement/)
    expect(screen.getByText('90%', { exact: true })).toBeVisible()
    openDoctorDetails()
    expect(screen.getByText('Source · Uploaded asset')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByLabelText('Current source')).toHaveTextContent(/Upload.*uploaded/)
    expect(screen.getByText('90%', { exact: true })).toBeVisible()
  })

  it('applies explicit raw SVG text as one atomic Source replacement and rejects invalid text without changing the project', async () => {
    const { service, save } = memoryRecovery()
    const { container } = render(<App recovery={service} />)
    await uploadSvg(container, 'before-paste')
    await waitFor(() => expect(save).toHaveBeenCalled())
    save.mockClear()

    const intake = screen.getByRole('group', { name: 'Image source intake' })
    const rawSvg = screen.getByRole('group', { name: 'Raw SVG text source' })
    expect(rawSvg).not.toBe(intake)

    const input = within(rawSvg).getByRole('textbox', { name: 'Raw SVG text' })
    fireEvent.change(input, {
      target: {
        value: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12"><path fill="#0b6bd3" d="M1 1h10v10H1z"/></svg>',
      },
    })
    fireEvent.click(within(rawSvg).getByRole('button', { name: 'Use pasted SVG' }))

    await waitFor(() => expect(currentSourceSummary()).toHaveTextContent(/Upload.*Pasted SVG.*1 paths/))
    await waitFor(() => expect(save).toHaveBeenCalledOnce())
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(currentSourceSummary()).toHaveTextContent(/Upload.*before-paste/)
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    expect(currentSourceSummary()).toHaveTextContent(/Upload.*Pasted SVG/)

    await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
    expect(save.mock.lastCall?.[0].source.name).toBe('Pasted SVG')
    save.mockClear()
    fireEvent.change(input, {
      target: { value: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>' },
    })
    fireEvent.click(within(rawSvg).getByRole('button', { name: 'Use pasted SVG' }))

    expect(await within(rawSvg).findByRole('alert')).toBeVisible()
    expect(currentSourceSummary()).toHaveTextContent(/Upload.*Pasted SVG/)
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 800)))
    expect(save).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    const chineseRawSvg = screen.getByRole('group', { name: '原始 SVG 文本来源' })
    expect(within(chineseRawSvg).getByRole('textbox', { name: '原始 SVG 文本' })).toBeVisible()
    expect(within(chineseRawSvg).getByRole('button', { name: '使用粘贴的 SVG' })).toBeVisible()
  })

  it('keeps the newest SVG selection when an older file read finishes later', async () => {
    let releaseSlow: ((value: string) => void) | undefined
    const slowText = new Promise<string>((resolve) => { releaseSlow = resolve })
    const { container } = render(<App />)
    const input = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!input) throw new Error('SVG input is missing.')

    fireEvent.change(input, {
      target: { files: [{ name: 'slow.svg', type: 'image/svg+xml', size: svg.length, arrayBuffer: async () => new TextEncoder().encode(await slowText).buffer }] },
    })
    fireEvent.change(input, {
      target: { files: [{ name: 'fast.svg', type: 'image/svg+xml', size: svg.length, arrayBuffer: async () => new TextEncoder().encode(svg).buffer }] },
    })
    await expectCurrentUpload('fast')

    await act(async () => { releaseSlow?.(svg) })
    await expectCurrentUpload('fast')
    expect(currentSourceSummary()).not.toHaveTextContent('slow')
  })

  it('keeps the newest source across picker, drop, and focused paste transports', async () => {
    let releaseSlow: ((value: string) => void) | undefined
    const slowText = new Promise<string>((resolve) => { releaseSlow = resolve })
    const { container } = render(<App />)
    const input = screen.getByLabelText('Choose source image')
    const intake = imageSourceIntake()

    fireEvent.change(input, { target: { files: [sourceFile('slow.svg', slowText)] } })
    fireEvent.drop(intake, { dataTransfer: sourceTransfer([sourceFile('dropped.svg')]) })
    await expectCurrentUpload('dropped')

    intake.focus()
    fireEvent.paste(intake, { clipboardData: sourceTransfer([sourceFile('pasted.svg')]) })
    await expectCurrentUpload('pasted')

    await act(async () => { releaseSlow?.(svg) })
    await expectCurrentUpload('pasted')
    expect(currentSourceSummary()).not.toHaveTextContent('slow')
    expect(currentSourceSummary()).not.toHaveTextContent('dropped')

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByLabelText('Current source')).toHaveTextContent(/Upload.*dropped/)
    expect(container.querySelector('input[accept^=".svg"]')).toBe(input)
  })

  it.each(['Text', 'Open', 'Clear', 'Undo'] as const)(
    'keeps %s authoritative after a superseded image import finishes',
    async (action) => {
      const selected = await sourceExampleCatalog.select('orbit')
      const saved = await iconProject.saveIconProject(createDefaultProject(selected.source, selected.origin))
      const { service, save } = memoryRecovery()
      const compiler = {
        compile: vi.fn(async (request: Readonly<{ text: string; fontId: string }>) => compiledText(request.text, request.fontId)),
      }
      let releaseLate: ((value: string) => void) | undefined
      const lateText = new Promise<string>((resolve) => { releaseLate = resolve })
      render(<App recovery={service} textCompiler={compiler as never} />)
      const input = screen.getByLabelText('Choose source image')

      fireEvent.change(input, { target: { files: [sourceFile('initial.svg')] } })
      await expectCurrentUpload('initial')
      if (action === 'Undo') {
        fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
        expect(screen.getByText('90%', { exact: true })).toBeVisible()
      }
      save.mockClear()

      fireEvent.change(input, { target: { files: [sourceFile('late.svg', lateText)] } })
      expect(screen.getByRole('group', { name: 'Image source intake' })).toHaveAttribute('aria-busy', 'true')

      if (action === 'Text') {
        fireEvent.click(screen.getByRole('tab', { name: 'Text' }))
        fireEvent.change(screen.getByRole('textbox', { name: 'Text' }), { target: { value: 'NEW' } })
        expect(await screen.findByText(/Coverage complete/)).toBeVisible()
        fireEvent.click(screen.getByRole('button', { name: 'Use Text' }))
        await waitFor(() => expect(currentSourceSummary()).toHaveTextContent(/Text.*NEW/))
      } else if (action === 'Open') {
        fireEvent.change(projectOpenInput(), {
          target: {
            files: [{
              name: 'orbit.icon-project',
              arrayBuffer: async () => saved.bytes.slice().buffer,
            }],
          },
        })
        await screen.findByText(/Opened orbit\.icon-project · ready to export/)
      } else if (action === 'Clear') {
        vi.spyOn(window, 'confirm').mockReturnValue(true)
        fireEvent.click(screen.getByRole('button', { name: 'Clear Project' }))
        await screen.findByText('Project cleared · automatic recovery snapshot deleted')
      } else {
        fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
        expect(screen.getByText('73%', { exact: true })).toBeVisible()
      }

      await act(async () => { releaseLate?.(svg) })

      if (action === 'Clear') {
        expect(currentSourceSummary()).toHaveTextContent('No source selected')
        expect(screen.queryByLabelText('Rendered icon preview')).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
        expect(service.clear).toHaveBeenCalledOnce()
        await act(async () => new Promise((resolve) => window.setTimeout(resolve, 800)))
        expect(save).not.toHaveBeenCalled()
        return
      }

      const expectedSource = action === 'Text' ? /Text.*NEW/ : action === 'Undo' ? /Upload.*initial/ : /Sample.*Orbit/
      expect(currentSourceSummary()).toHaveTextContent(expectedSource)
      expect(currentSourceSummary()).not.toHaveTextContent('late')
      expect(screen.getByLabelText('Rendered icon preview')).toBeVisible()
      expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
      openDoctorDetails()
      expect(screen.getByText(action === 'Text' ? /Source · Text “NEW”/ : action === 'Undo' ? 'Source · Uploaded asset' : /Source · Sample Orbit/)).toBeVisible()
      await waitFor(() => {
        const recovered = save.mock.calls.at(-1)?.[0]
        expect(recovered?.source.name).toBe(action === 'Text' ? 'NEW' : action === 'Undo' ? 'initial' : 'Orbit')
      }, { timeout: 1_500 })
    },
  )

  it('preserves recipe edits committed while a shared source intake is reading the file', async () => {
    let releaseReplacement: ((value: string) => void) | undefined
    const replacementText = new Promise<string>((resolve) => { releaseReplacement = resolve })
    render(<App />)
    const input = screen.getByLabelText('Choose source image')

    fireEvent.change(input, { target: { files: [sourceFile('initial.svg')] } })
    await expectCurrentUpload('initial')
    fireEvent.change(input, { target: { files: [sourceFile('replacement.svg', replacementText)] } })
    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
    expect(screen.getByText('90%', { exact: true })).toBeVisible()

    await act(async () => { releaseReplacement?.(svg) })
    await expectCurrentUpload('replacement')
    expect(screen.getByText('90%', { exact: true })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByLabelText('Current source')).toHaveTextContent(/Upload.*initial/)
    expect(screen.getByText('90%', { exact: true })).toBeVisible()
  })

  it('rejects mixed and directory drops atomically while ignoring clipboard text in editable controls', async () => {
    render(<App />)
    const intake = imageSourceIntake()
    fireEvent.drop(intake, { dataTransfer: sourceTransfer([sourceFile('mixed.svg')], { mixed: true }) })
    expect(await screen.findByRole('alert')).toHaveTextContent('without text, links, or folders')
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()

    fireEvent.drop(intake, { dataTransfer: sourceTransfer([sourceFile('folder.svg')], { directory: true }) })
    expect(await screen.findByRole('alert')).toHaveTextContent('Folders are not supported')
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()

    fireEvent.click(screen.getByRole('tab', { name: 'Text' }))
    const textInput = screen.getByRole('textbox', { name: 'Text' })
    textInput.focus()
    fireEvent.paste(textInput, {
      clipboardData: sourceTransfer([], { mixed: true }),
    })
    expect(screen.getByRole('tab', { name: 'Text' })).toHaveAttribute('aria-selected', 'true')
    expect(textInput).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
  })

  it('keeps nested drag state stable and clears it on leave, drop, rejection, and completion', async () => {
    render(<App />)
    const intake = imageSourceIntake()
    const child = screen.getByText(/PNG · JPEG/)
    const validTransfer = sourceTransfer([sourceFile('dragged.svg')])

    fireEvent.dragEnter(intake, { dataTransfer: validTransfer })
    fireEvent.dragEnter(child, { dataTransfer: validTransfer })
    fireEvent.dragLeave(child, { dataTransfer: validTransfer })
    expect(intake).toHaveAttribute('data-drag-active', 'true')

    fireEvent.dragLeave(intake, { dataTransfer: validTransfer })
    expect(intake).not.toHaveAttribute('data-drag-active')

    fireEvent.dragEnter(intake, { dataTransfer: validTransfer })
    fireEvent.drop(intake, { dataTransfer: validTransfer })
    expect(intake).not.toHaveAttribute('data-drag-active')
    await expectCurrentUpload('dragged')
    expect(intake).not.toHaveAttribute('data-drag-active')

    fireEvent.dragEnter(intake, { dataTransfer: sourceTransfer([]) })
    fireEvent.drop(intake, { dataTransfer: sourceTransfer([]) })
    expect(await screen.findByRole('alert')).toHaveTextContent('Drop exactly one local image file')
    expect(intake).not.toHaveAttribute('data-drag-active')
  })

  it('clears drag text and boundary state when a drag session is explicitly cancelled', () => {
    render(<App />)
    const intake = imageSourceIntake()
    const transfer = sourceTransfer([sourceFile('cancelled.svg')])

    fireEvent.dragEnter(intake, { dataTransfer: transfer })
    expect(intake).toHaveAttribute('data-drag-active', 'true')
    expect(intake).toHaveTextContent('Release to Import')

    fireEvent.dragEnd(intake, { dataTransfer: transfer })
    expect(intake).not.toHaveAttribute('data-drag-active')
    expect(intake).toHaveTextContent('Choose Image')
    expect(intake).not.toHaveTextContent('Release to Import')
  })

  it('keeps drag state cleared after an asynchronous corrupt import fails', async () => {
    let releaseCorrupt: ((value: string) => void) | undefined
    const corruptText = new Promise<string>((resolve) => { releaseCorrupt = resolve })
    render(<App />)
    const intake = imageSourceIntake()
    const transfer = sourceTransfer([sourceFile('corrupt.svg', corruptText)])

    fireEvent.dragEnter(intake, { dataTransfer: transfer })
    expect(intake).toHaveAttribute('data-drag-active', 'true')
    expect(intake).toHaveTextContent('Release to Import')
    fireEvent.drop(intake, { dataTransfer: transfer })
    expect(intake).not.toHaveAttribute('data-drag-active')

    await act(async () => { releaseCorrupt?.('<svg') })
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(intake).not.toHaveAttribute('data-drag-active')
    expect(intake).toHaveTextContent('Choose Image')
    expect(intake).not.toHaveTextContent('Release to Import')
  })

  it('cancels the active ExportAttempt through its AbortSignal without creating a download', async () => {
    let releaseAttemptCreation: (() => void) | undefined
    const attemptCreationGate = new Promise<void>((resolve) => { releaseAttemptCreation = resolve })
    const exporter = attemptExporterForTest(
      vi.fn((_project, options) => new Promise((_resolve, reject) => {
        const signal = options?.signal
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
      })),
      attemptCreationGate,
    )
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    const { container } = render(<App exporter={exporter} recovery={recovery} />)
    const input = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!input) throw new Error('SVG input is missing.')
    fireEvent.change(input, {
      target: { files: [{ name: 'cancel.svg', type: 'image/svg+xml', size: svg.length, arrayBuffer: async () => new TextEncoder().encode(svg).buffer }] },
    })
    await expectCurrentUpload('cancel')

    await act(async () => {
      releaseAttemptCreation?.()
      await attemptCreationGate
    })
    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))
    await downloadZip()
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel Export' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Export cancelled'))
    expect(exporter.exportProject).toHaveBeenCalledOnce()
  })

  it('makes the empty Live Preview the primary intake for a new workbench (#289)', async () => {
    render(<App recovery={memoryRecovery().service} />)
    const intake = await screen.findByRole('group', { name: 'Start with your icon' })

    expect(screen.getByRole('tab', { name: 'Image' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getAllByRole('button', { name: 'Try a sample' })).toHaveLength(1)
    expect(within(intake).getByRole('button', { name: 'Try a sample' })).toBeEnabled()

    const fileInput = screen.getByLabelText('Choose source image') as HTMLInputElement
    const pick = vi.spyOn(fileInput, 'click')
    fireEvent.click(within(intake).getByRole('button', { name: 'Upload image' }))
    expect(pick).toHaveBeenCalledOnce()

    fireEvent.click(within(intake).getByRole('button', { name: 'Browse icons' }))
    expect(screen.getByRole('tab', { name: 'Icons' })).toHaveAttribute('aria-selected', 'true')
    await waitFor(() => expect(screen.getByLabelText('Search icons')).toHaveFocus())
  })

  it('imports a file dropped on the empty Live Preview through the source intake (#289)', async () => {
    render(<App recovery={memoryRecovery().service} />)
    const intake = await screen.findByRole('group', { name: 'Start with your icon' })
    const dataTransfer = sourceTransfer([sourceFile('stage-dropped.svg')])
    fireEvent.dragEnter(intake, { dataTransfer })
    expect(intake).toHaveAttribute('data-drag-active', 'true')
    fireEvent.drop(intake, { dataTransfer })
    await expectCurrentUpload('stage-dropped')
    expect(screen.queryByRole('group', { name: 'Start with your icon' })).not.toBeInTheDocument()
  })

  it('downloads once from a single Download ZIP click without any confirmation dialog (#286)', async () => {
    const exporter = attemptExporterForTest(vi.fn(async () => ({
      filename: 'one-click.zip',
      bytes: new Uint8Array([1]),
      report: { status: 'passed', artifacts: [], issues: [] },
    })))
    const { container } = render(<App exporter={exporter} recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'one-click')
    const download = mockZipDownload()
    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))

    fireEvent.click(screen.getByRole('button', { name: 'Download ZIP' }))

    await waitFor(() => expect(download).toHaveBeenCalledOnce())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('prepares and finalizes one explicit Delivery Compilation Attempt without calling the legacy export route', async () => {
    const manifest = testDeliveryManifest('delivery-attempt-workbench-test')
    const prepare = vi.fn(async () => ({ manifest, issues: [] }))
    const finalize = vi.fn(async () => ({
      filename: 'same-attempt.zip',
      bytes: new Uint8Array([1]),
      report: { status: 'passed' as const, artifacts: [], issues: [] },
    }))
    const attempt = {
      attemptId: 'delivery-attempt-workbench-test',
      projectIdentity: 'project-workbench-test',
      dependencies: {},
      manifest,
      ...attemptGalleryCapabilitiesForTest(manifest),
      prepare,
      finalize,
      cancel: vi.fn(),
      readArtifactBytes: vi.fn(),
    }
    const exporter = {
      createAttempt: vi.fn(async () => attempt),
      exportProject: vi.fn(async () => {
        throw new Error('Workbench called the legacy export authority.')
      }),
    } as unknown as typeof ExportService
    const { service } = memoryRecovery()
    const { container } = render(<App exporter={exporter} recovery={service} />)
    await uploadSvg(container, 'same-attempt')
    const download = mockZipDownload()
    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))

    await waitFor(() => expect(exporter.createAttempt).toHaveBeenCalledOnce())
    const review = await openPreparedDownloadReview()
    expect(finalize).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
    fireEvent.click(within(review).getByRole('button', { name: 'Confirm & Download' }))

    await waitFor(() => expect(download).toHaveBeenCalledOnce())
    expect(prepare).toHaveBeenCalledOnce()
    expect(finalize).toHaveBeenCalledOnce()
    expect(exporter.exportProject).not.toHaveBeenCalled()
  })

  it('prepares every Enabled Target with active priority, projects only the active target, and reuses that attempt for Download', async () => {
    const manifest = testGalleryManifest('delivery-attempt-eager-gallery')
    const artifactBytes = new Uint8Array([7, 8, 9, 10])
    const prepare = vi.fn(async () => ({ manifest, issues: [] }))
    const finalize = vi.fn(async () => ({
      filename: 'eager-gallery.zip',
      bytes: new Uint8Array([1]),
      report: { status: 'passed' as const, artifacts: [], issues: [] },
    }))
    const readArtifactBytes = vi.fn((artifactIdentity: string) => (
      artifactIdentity === 'android:first' ? artifactBytes : new Uint8Array([11, 12])
    ))
    const attempt = {
      attemptId: manifest.attemptId,
      projectIdentity: 'project-eager-gallery',
      dependencies: {},
      manifest,
      ...attemptGalleryCapabilitiesForTest(manifest),
      prepare,
      finalize,
      cancel: vi.fn(),
      readArtifactBytes,
    }
    const exporter = {
      createAttempt: vi.fn(async () => attempt),
      exportProject: vi.fn(),
    } as unknown as typeof ExportService
    const createObjectURL = vi.fn((blob: Blob) => {
      void blob
      return 'blob:artifact-gallery'
    })
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL: vi.fn() })
    const { container } = render(<App exporter={exporter} recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'eager-gallery')

    await waitFor(() => expect(exporter.createAttempt).toHaveBeenCalledOnce())
    await waitFor(() => expect(prepare).toHaveBeenCalledOnce())
    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    expect(gallery).toHaveAttribute('data-attempt-id', manifest.attemptId)
    expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
    expect(gallery).toHaveAttribute('data-doctor-state', 'prepared')
    expect(gallery).toHaveAttribute('data-doctor-attempt-id', manifest.attemptId)
    expect(exporter.createAttempt).toHaveBeenCalledWith(
      expect.objectContaining({ enabledTargets: ['android', 'ios', 'web'] }),
      expect.objectContaining({ activeTarget: 'android' }),
    )
    const disclosure = gallery.querySelector('details')
    const summary = gallery.querySelector('summary')
    expect(disclosure).not.toHaveAttribute('open')
    if (!summary) throw new Error('Artifact Gallery summary is missing.')
    fireEvent.click(summary)
    expect(disclosure).toHaveAttribute('open')
    expect(within(gallery).getAllByRole('option')).toHaveLength(2)
    expect(within(gallery).queryByText(/AppIcon-1024|favicon\.png/)).not.toBeInTheDocument()
    expect(within(gallery).getByText('Icon Doctor is ready. The final check runs when you download.')).toBeVisible()
    expect(within(gallery).getByText('In the ZIP: Android 2 · iOS 1 · Web 1')).toBeVisible()
    expect(screen.queryByText('Last export passed')).not.toBeInTheDocument()
    expect(within(gallery).getByText('Default', { exact: true })).toBeVisible()
    expect(readArtifactBytes).toHaveBeenCalledWith('android:first')
    expect(createObjectURL).toHaveBeenCalledOnce()
    const previewBlob = createObjectURL.mock.calls[0][0]
    expect(previewBlob).toBeInstanceOf(Blob)
    await expect(previewBlob.arrayBuffer()).resolves.toEqual(artifactBytes.buffer)
    expect(finalize).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    expect(within(gallery).getByText('这里显示你正在预览的平台的文件。ZIP 会包含所有已启用的平台。', { exact: true })).toBeVisible()
    expect(within(gallery).getByText('Android · 2 个文件')).toBeVisible()
    expect(within(gallery).getByText('ZIP 内容：Android 2 · iOS 1 · Web 1')).toBeVisible()
    expect(within(gallery).getByText('已生成', { exact: true })).toBeVisible()
    expect(gallery.textContent).not.toMatch(/\b(?:attempt|revision|pending|ready|failed)\b/i)
    fireEvent.click(screen.getByRole('button', { name: 'EN' }))

    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const review = await openPreparedDownloadReview()
    expect(review).toHaveAttribute('data-attempt-id', manifest.attemptId)
    fireEvent.click(within(review).getByRole('button', { name: 'Confirm & Download' }))

    await waitFor(() => expect(download).toHaveBeenCalledOnce())
    expect(exporter.createAttempt).toHaveBeenCalledOnce()
    expect(prepare).toHaveBeenCalledOnce()
    expect(finalize).toHaveBeenCalledOnce()
    expect(exporter.exportProject).not.toHaveBeenCalled()
  })

  it('keeps one Delivery Compilation Attempt while switching the Artifact Gallery Android to Web and back', async () => {
    const manifest = testGalleryManifest('delivery-attempt-gallery-switch')
    const prioritizeTrace: string[] = []
    const prepareTarget = vi.fn<(
      target: ProjectDocument['enabledTargets'][number]
    ) => Promise<DeliveryManifestRevision>>()
    prepareTarget.mockResolvedValue(manifest)
    const prioritizeTarget = vi.fn((target: ProjectDocument['enabledTargets'][number]) => {
      prioritizeTrace.push(target)
    })
    const cancel = vi.fn()
    const attempt: DeliveryCompilationAttempt = {
      attemptId: manifest.attemptId,
      projectIdentity: 'project-gallery-switch',
      dependencies: {} as DeliveryCompilationAttempt['dependencies'],
      manifest,
      ...attemptGalleryCapabilitiesForTest(manifest),
      prepare: vi.fn(async () => ({ manifest, issues: [] })),
      prepareTarget,
      prioritizeTarget,
      finalize: vi.fn(),
      cancel,
      readArtifactBytes: vi.fn(),
    }
    const exporter = {
      createAttempt: vi.fn(async (_project: ProjectDocument, options = {}) => {
        ;(options as Parameters<(typeof ExportService)['createAttempt']>[1])?.onManifest?.(manifest)
        return attempt
      }),
      exportProject: vi.fn(),
    } as unknown as typeof ExportService
    const { container } = render(<App exporter={exporter} recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'gallery-switch')

    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))
    expect(gallery).toHaveAttribute('data-attempt-id', manifest.attemptId)

    fireEvent.click(screen.getByRole('button', { name: 'Preview Web' }))
    const webGallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(within(webGallery).getByText('web', { selector: 'code' })).toBeVisible())
    await waitFor(() => expect(webGallery).toHaveAttribute('data-gallery-phase', 'prepared'))
    expect(webGallery).toHaveAttribute('data-attempt-id', manifest.attemptId)

    fireEvent.click(screen.getByRole('button', { name: 'Preview Android' }))
    const androidGallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(within(androidGallery).getByText('android', { selector: 'code' })).toBeVisible())
    await waitFor(() => expect(androidGallery).toHaveAttribute('data-gallery-phase', 'prepared'))
    expect(androidGallery).toHaveAttribute('data-attempt-id', manifest.attemptId)

    expect(exporter.createAttempt).toHaveBeenCalledOnce()
    expect(cancel).not.toHaveBeenCalled()
    expect(prioritizeTrace).toEqual(['android', 'web', 'android'])
    expect(prepareTarget.mock.calls.map(([target]) => target)).toEqual(['android', 'web'])

    const scale = screen.getByRole('slider', { name: 'Foreground scale' })
    fireEvent.pointerDown(scale)
    fireEvent.change(scale, { target: { value: '0.8' } })
    const editingGallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(editingGallery).toHaveAttribute('data-gallery-phase', 'editing'))

    fireEvent.click(screen.getByRole('button', { name: 'Preview Web' }))
    const editingWebGallery = await screen.findByRole('region', { name: 'Generated files' })
    expect(within(editingWebGallery).getByText('web', { selector: 'code' })).toBeVisible()
    expect(editingWebGallery).toHaveAttribute('data-gallery-phase', 'editing')

    fireEvent.click(screen.getByRole('button', { name: 'Preview Android' }))
    const editingAndroidGallery = await screen.findByRole('region', { name: 'Generated files' })
    expect(within(editingAndroidGallery).getByText('android', { selector: 'code' })).toBeVisible()
    expect(editingAndroidGallery).toHaveAttribute('data-gallery-phase', 'editing')
  })

  it('treats fulfilled target preparation as ready without substituting its lagging Manifest', async () => {
    const completeManifest = testGalleryManifest('delivery-attempt-fulfilled-target-lag')
    const latestPendingManifest = {
      ...completeManifest,
      isFinal: false,
      identity: `sha256-${'c'.repeat(64)}`,
      targets: completeManifest.targets.map((state) => ({ ...state, status: 'pending' as const })),
      entries: [],
    } satisfies DeliveryManifestRevision
    const fulfilledReadyManifest = {
      ...latestPendingManifest,
      revision: latestPendingManifest.revision + 1,
      identity: `sha256-${'d'.repeat(64)}`,
      targets: latestPendingManifest.targets.map((state) => state.target === 'android'
        ? { ...state, status: 'ready' as const }
        : state),
      entries: completeManifest.entries.filter((entry) => entry.target === 'android'),
    } satisfies DeliveryManifestRevision
    const overallPreparation = deferred<{
      manifest: DeliveryManifestRevision
      issues: readonly DoctorIssue[]
    }>()
    const targetPreparation = deferred<DeliveryManifestRevision>()
    const prepareTarget = vi.fn(() => targetPreparation.promise)
    const attempt: DeliveryCompilationAttempt = {
      attemptId: latestPendingManifest.attemptId,
      projectIdentity: 'project-fulfilled-target-lag',
      dependencies: {} as DeliveryCompilationAttempt['dependencies'],
      get manifest() { return latestPendingManifest },
      ...attemptGalleryCapabilitiesForTest(latestPendingManifest),
      prepare: vi.fn(() => overallPreparation.promise),
      prepareTarget,
      prioritizeTarget: vi.fn(),
      finalize: vi.fn(),
      cancel: vi.fn(),
      readArtifactBytes: vi.fn(),
    }
    const exporter = {
      createAttempt: vi.fn(async () => attempt),
      exportProject: vi.fn(),
    } as unknown as typeof ExportService
    const { container } = render(<App exporter={exporter} recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'fulfilled-target-lag')

    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(prepareTarget).toHaveBeenCalledWith('android'))
    expect(gallery).toHaveAttribute('data-gallery-phase', 'preparing')
    expect(gallery).toHaveAttribute('data-manifest-identity', latestPendingManifest.identity)

    await act(async () => {
      targetPreparation.resolve(fulfilledReadyManifest)
      await targetPreparation.promise
    })

    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))
    expect(gallery).toHaveAttribute('data-manifest-identity', latestPendingManifest.identity)
    expect(gallery).not.toHaveAttribute('data-manifest-identity', fulfilledReadyManifest.identity)
    expect(gallery.querySelector('[data-target-status]')).toHaveAttribute('data-target-status', 'pending')
  })

  it('records the native edit through distinct active-target and post-review preparation boundaries', async () => {
    vi.stubGlobal(artifactGalleryQualificationGlobalNames.config, {
      schemaVersion: 1,
      cohort: 'treatment',
      sampleIndex: 4,
    })
    resetArtifactGalleryQualificationState()
    const initialManifest = testGalleryManifest('delivery-attempt-timing-initial')
    const treatmentManifest = {
      ...testGalleryManifest('delivery-attempt-timing-treatment'),
      entries: testGalleryManifest('delivery-attempt-timing-treatment').entries.map((entry) => (
        entry.artifactIdentity === 'android:second'
          ? { ...entry, mediaType: 'image/png' }
          : entry
      )),
    } satisfies DeliveryManifestRevision
    const activeTargetManifest = {
      ...treatmentManifest,
      isFinal: false,
      targets: treatmentManifest.targets.map((state) => state.target === 'android'
        ? state
        : { ...state, status: 'pending' as const }),
      entries: treatmentManifest.entries.filter((entry) => entry.target === 'android'),
    } satisfies DeliveryManifestRevision
    const targetPreparation = deferred<DeliveryManifestRevision>()
    const overallPreparation = deferred<{
      manifest: DeliveryManifestRevision
      issues: readonly DoctorIssue[]
    }>()
    let treatmentSettled = false
    const prepareTreatmentTarget = vi.fn((target: ProjectDocument['enabledTargets'][number]) => (
      target === 'android' && !treatmentSettled
        ? targetPreparation.promise
        : Promise.resolve(treatmentManifest)
    ))
    const initialAttempt: DeliveryCompilationAttempt = {
      attemptId: initialManifest.attemptId,
      projectIdentity: 'project-timing-initial',
      dependencies: {} as DeliveryCompilationAttempt['dependencies'],
      manifest: initialManifest,
      ...attemptGalleryCapabilitiesForTest(initialManifest),
      prepare: vi.fn(async () => ({ manifest: initialManifest, issues: [] })),
      finalize: vi.fn(),
      cancel: vi.fn(),
      readArtifactBytes: vi.fn(() => new Uint8Array([1, 2, 3, 4])),
    }
    const treatmentAttempt: DeliveryCompilationAttempt = {
      attemptId: treatmentManifest.attemptId,
      projectIdentity: 'project-timing-treatment',
      dependencies: {} as DeliveryCompilationAttempt['dependencies'],
      get manifest() { return treatmentSettled ? treatmentManifest : activeTargetManifest },
      ...attemptGalleryCapabilitiesForTest(activeTargetManifest, targetPreparation.promise, 2),
      prepareTarget: prepareTreatmentTarget,
      prepare: vi.fn(() => overallPreparation.promise),
      finalize: vi.fn(),
      cancel: vi.fn(),
      readArtifactBytes: vi.fn((artifactIdentity: string) => (
        artifactIdentity === 'android:second'
          ? new Uint8Array([5, 6])
          : new Uint8Array([5, 6, 7, 8])
      )),
    }
    const createAttempt = vi.fn(async (_project: ProjectDocument, options = {}) => {
      const attempt = createAttempt.mock.calls.length === 1 ? initialAttempt : treatmentAttempt
      ;(options as Parameters<(typeof ExportService)['createAttempt']>[1])?.onManifest?.(attempt.manifest)
      return attempt
    })
    const exporter = { createAttempt, exportProject: vi.fn() } as unknown as typeof ExportService
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:timing-preview'),
      revokeObjectURL: vi.fn(),
    })
    const { container } = render(<App exporter={exporter} recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'timing-boundaries')
    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))

    const dropShadow = screen.getByRole('radio', { name: 'Drop Shadow' })
    const click = createEvent.click(dropShadow)
    Object.defineProperty(click, 'timeStamp', { value: performance.now() })
    fireEvent(dropShadow, click)
    await waitFor(() => expect(createAttempt).toHaveBeenCalledTimes(2))

    await act(async () => {
      targetPreparation.resolve(activeTargetManifest)
      await targetPreparation.promise
    })
    await waitFor(() => expect(performance.getEntriesByName(
      performanceMetricNames.artifactGalleryActiveTargetPrepare,
      'measure',
    )).toHaveLength(1))
    expect(performance.getEntriesByName(
      performanceMetricNames.artifactGalleryAllTargetsPrepare,
      'measure',
    )).toHaveLength(0)

    const preview = await waitFor(() => {
      const image = screen.getByRole('region', { name: 'Generated files' }).querySelector('img')
      expect(image).toBeInTheDocument()
      return image as HTMLImageElement
    })
    Object.defineProperties(preview, {
      complete: { configurable: true, value: true },
      naturalWidth: { configurable: true, value: 512 },
    })
    fireEvent.load(preview)
    await waitFor(() => expect(performance.getEntriesByName(
      performanceMetricNames.artifactGalleryCompletedPreviewVisible,
      'measure',
    )).toHaveLength(1))
    fireEvent.load(preview)
    expect(performance.getEntriesByName(
      performanceMetricNames.artifactGalleryCompletedPreviewVisible,
      'measure',
    )).toHaveLength(1)
    const ownership = readArtifactGalleryQualificationSnapshot().gallery
    expect(ownership.owners.filter(({ generation }) => generation === 2)).toEqual([
      expect.objectContaining({ role: 'blob', byteLength: 4 }),
    ])
    expect(ownership.liveObjectUrls).toBe(1)
    expect(ownership.maxLiveObjectUrls).toBe(1)
    // The measured settle re-creates the completed-preview state with the
    // prepared timestamp, which recycles the previous blob URL and lease
    // (revoke/release first, then a fresh acquire/publish cycle) while keeping
    // exactly one live object URL and one blob owner for the generation.
    expect(ownership.events.filter(({ generation }) => generation === 2).map(({ action }) => action)).toEqual([
      'acquire',
      'acquire',
      'acquire',
      'url-publish',
      'release',
      'release',
      'url-revoke',
      'release',
      'acquire',
      'acquire',
      'acquire',
      'url-publish',
      'release',
      'release',
    ])

    await act(async () => {
      treatmentSettled = true
      overallPreparation.resolve({ manifest: treatmentManifest, issues: [] })
      await overallPreparation.promise
    })
    await waitFor(() => expect(performance.getEntriesByName(
      performanceMetricNames.artifactGalleryAllTargetsPrepare,
      'measure',
    )).toHaveLength(1))
    const activeMeasure = performance.getEntriesByName(
      performanceMetricNames.artifactGalleryActiveTargetPrepare,
      'measure',
    )[0] as PerformanceMeasure
    const allMeasure = performance.getEntriesByName(
      performanceMetricNames.artifactGalleryAllTargetsPrepare,
      'measure',
    )[0] as PerformanceMeasure
    expect(activeMeasure.detail).toMatchObject({
      schemaVersion: 1,
      cohort: 'treatment',
      sampleIndex: 4,
      projectIdentity: treatmentAttempt.projectIdentity,
      attemptId: treatmentAttempt.attemptId,
      generation: 2,
      target: 'android',
    })
    expect(allMeasure.detail).toMatchObject({
      projectIdentity: treatmentAttempt.projectIdentity,
      attemptId: treatmentAttempt.attemptId,
      generation: 2,
    })
    expect(activeMeasure.startTime).toBe(allMeasure.startTime)
    expect(allMeasure.duration).toBeGreaterThanOrEqual(activeMeasure.duration)
    await waitFor(() => expect(screen.getByRole('region', { name: 'Generated files' }))
      .toHaveAttribute('data-gallery-phase', 'prepared'))
    await waitFor(() => expect(screen.getByRole('region', { name: 'Generated files' }))
      .toHaveAttribute('data-doctor-state', 'prepared'))

    const clickWithTimelineTimestamp = (element: HTMLElement) => {
      const event = createEvent.click(element)
      Object.defineProperty(event, 'timeStamp', { value: performance.now() })
      fireEvent(element, event)
    }
    clickWithTimelineTimestamp(screen.getByRole('button', { name: 'Preview Web' }))
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Generated files' }))
      .getByText('web', { selector: 'code' })).toBeVisible())
    await waitFor(() => expect(performance.getEntriesByName(
      performanceMetricNames.artifactGallerySelectionPaint,
      'measure',
    )).toHaveLength(1))

    clickWithTimelineTimestamp(screen.getByRole('button', { name: 'Preview Android' }))
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Generated files' }))
      .getByText('android', { selector: 'code' })).toBeVisible())
    await waitFor(() => expect(performance.getEntriesByName(
      performanceMetricNames.artifactGallerySelectionPaint,
      'measure',
    )).toHaveLength(2))

    const currentGallery = screen.getByRole('region', { name: 'Generated files' })
    const summary = currentGallery.querySelector('summary')
    if (!summary) throw new Error('Artifact Gallery summary is missing.')
    fireEvent.click(summary)
    const secondArtifact = within(currentGallery).getByRole('option', { name: /mipmap\/second\.png/ })
    clickWithTimelineTimestamp(secondArtifact)
    await waitFor(() => expect(secondArtifact).toHaveAttribute('aria-selected', 'true'))
    await waitFor(() => expect(performance.getEntriesByName(
      performanceMetricNames.artifactGallerySelectionPaint,
      'measure',
    )).toHaveLength(3))
    const selectionDetails = (performance.getEntriesByName(
      performanceMetricNames.artifactGallerySelectionPaint,
      'measure',
    ) as PerformanceMeasure[]).map(({ detail }) => detail)
    expect(selectionDetails).toEqual([
      expect.objectContaining({ operation: 'target', target: 'web', generation: 2 }),
      expect.objectContaining({ operation: 'target', target: 'android', generation: 2 }),
      expect.objectContaining({
        operation: 'artifact',
        target: 'android',
        artifactIdentity: 'android:second',
        generation: 2,
      }),
    ])
  })

  it('re-creates the completed-preview measurement when the measured prepare settles after an earlier preview load', async () => {
    vi.stubGlobal(artifactGalleryQualificationGlobalNames.config, {
      schemaVersion: 1,
      cohort: 'treatment',
      sampleIndex: 5,
    })
    resetArtifactGalleryQualificationState()
    const initialManifest = testGalleryManifest('delivery-attempt-preview-early-initial')
    const treatmentManifest = testGalleryManifest('delivery-attempt-preview-early-treatment')
    const activeTargetManifest = {
      ...treatmentManifest,
      isFinal: false,
      targets: treatmentManifest.targets.map((state) => state.target === 'android'
        ? state
        : { ...state, status: 'pending' as const }),
      entries: treatmentManifest.entries.filter((entry) => entry.target === 'android'),
    } satisfies DeliveryManifestRevision
    const targetPreparation = deferred<DeliveryManifestRevision>()
    let blobSequence = 0
    const initialAttempt: DeliveryCompilationAttempt = {
      attemptId: initialManifest.attemptId,
      projectIdentity: 'project-preview-early-initial',
      dependencies: {} as DeliveryCompilationAttempt['dependencies'],
      manifest: initialManifest,
      ...attemptGalleryCapabilitiesForTest(initialManifest),
      prepare: vi.fn(async () => ({ manifest: initialManifest, issues: [] })),
      finalize: vi.fn(),
      cancel: vi.fn(),
      readArtifactBytes: vi.fn(() => new Uint8Array([1, 2, 3, 4])),
    }
    const treatmentAttempt: DeliveryCompilationAttempt = {
      attemptId: treatmentManifest.attemptId,
      projectIdentity: 'project-preview-early-treatment',
      dependencies: {} as DeliveryCompilationAttempt['dependencies'],
      manifest: activeTargetManifest,
      ...attemptGalleryCapabilitiesForTest(activeTargetManifest, targetPreparation.promise, 2),
      prepare: vi.fn(async () => ({ manifest: treatmentManifest, issues: [] })),
      finalize: vi.fn(),
      cancel: vi.fn(),
      readArtifactBytes: vi.fn(() => new Uint8Array([5, 6, 7, 8])),
    }
    const createAttempt = vi.fn(async (_project: ProjectDocument, options = {}) => {
      const attempt = createAttempt.mock.calls.length === 1 ? initialAttempt : treatmentAttempt
      ;(options as Parameters<(typeof ExportService)['createAttempt']>[1])?.onManifest?.(attempt.manifest)
      return attempt
    })
    const exporter = { createAttempt, exportProject: vi.fn() } as unknown as typeof ExportService
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => `blob:preview-early-${++blobSequence}`),
      revokeObjectURL: vi.fn(),
    })
    const { container } = render(<App exporter={exporter} recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'timing-boundaries')
    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))

    const dropShadow = screen.getByRole('radio', { name: 'Drop Shadow' })
    const click = createEvent.click(dropShadow)
    Object.defineProperty(click, 'timeStamp', { value: performance.now() })
    fireEvent(dropShadow, click)
    await waitFor(() => expect(createAttempt).toHaveBeenCalledTimes(2))

    // The real pipeline publishes the active-target manifest (phase 'prepared')
    // before the measured prepare settles, so the first preview load carries no
    // visibleStartedAt and must not record the measure.
    // The region remounts for the new attempt, so query the live one: the `gallery`
    // captured before the edit is detached and may never receive this preview.
    const firstPreview = await waitFor(() => {
      const image = screen.getByRole('region', { name: 'Generated files' }).querySelector('img')
      expect(image).not.toBeNull()
      return image as HTMLImageElement
    })
    Object.defineProperties(firstPreview, {
      complete: { configurable: true, value: true },
      naturalWidth: { configurable: true, value: 512 },
    })
    fireEvent.load(firstPreview)
    expect(performance.getEntriesByName(
      performanceMetricNames.artifactGalleryCompletedPreviewVisible,
      'measure',
    )).toHaveLength(0)
    const firstPreviewSrc = firstPreview.getAttribute('src')

    await act(async () => {
      targetPreparation.resolve(activeTargetManifest)
      await targetPreparation.promise
    })
    await waitFor(() => expect(performance.getEntriesByName(
      performanceMetricNames.artifactGalleryActiveTargetPrepare,
      'measure',
    )).toHaveLength(1))

    // The settle must re-create the preview state with the prepared timestamp
    // (fresh blob URL), so the next load records exactly one measure.
    const secondPreview = await waitFor(() => {
      const currentGallery = screen.getByRole('region', { name: 'Generated files' })
      const image = currentGallery.querySelector('img')
      if (!image || image.getAttribute('src') === firstPreviewSrc) {
        throw new Error('Completed-preview state was not re-created after the measured settle.')
      }
      return image as HTMLImageElement
    })
    Object.defineProperties(secondPreview, {
      complete: { configurable: true, value: true },
      naturalWidth: { configurable: true, value: 512 },
    })
    fireEvent.load(secondPreview)
    await waitFor(() => expect(performance.getEntriesByName(
      performanceMetricNames.artifactGalleryCompletedPreviewVisible,
      'measure',
    )).toHaveLength(1))
    const previewMeasure = performance.getEntriesByName(
      performanceMetricNames.artifactGalleryCompletedPreviewVisible,
      'measure',
    )[0] as PerformanceMeasure
    expect(previewMeasure.detail).toMatchObject({
      attemptId: treatmentAttempt.attemptId,
      generation: 2,
      target: 'android',
    })
  })

  it("keeps each Enabled Target's Artifact Gallery state honest before terminal failure and preserves the terminal failure override", async () => {
    const completeManifest = testGalleryManifest('delivery-attempt-target-truth-live')
    const androidEntry = completeManifest.entries.find((entry) => entry.target === 'android')
    if (!androidEntry) throw new Error('Android Gallery fixture is missing.')
    const androidReadyManifest = {
      ...completeManifest,
      isFinal: false,
      targets: [
        { target: 'android', status: 'ready' as const },
        { target: 'ios', status: 'pending' as const },
        { target: 'web', status: 'pending' as const },
      ],
      entries: [androidEntry],
    } satisfies DeliveryManifestRevision
    const webFailedManifest = {
      ...androidReadyManifest,
      revision: androidReadyManifest.revision + 1,
      identity: `sha256-${'e'.repeat(64)}`,
      targets: androidReadyManifest.targets.map((state) => state.target === 'web'
        ? {
            target: 'web' as const,
            status: 'failed' as const,
            failure: { phase: 'render', code: 'test.web.failed' },
          }
        : state),
    } satisfies DeliveryManifestRevision
    const overallPreparation = deferred<{
      manifest: DeliveryManifestRevision
      issues: readonly DoctorIssue[]
    }>()
    const webPreparation = deferred<DeliveryManifestRevision>()
    const androidPreparation = Promise.resolve(androidReadyManifest)
    const prepareTarget = vi.fn<(
      target: ProjectDocument['enabledTargets'][number]
    ) => Promise<DeliveryManifestRevision>>((target) => (
      target === 'android' ? androidPreparation : webPreparation.promise
    ))
    const prioritizeTarget = vi.fn()
    const prepare = vi.fn(() => overallPreparation.promise)
    const finalize = vi.fn()
    const cancel = vi.fn()
    const exportProject = vi.fn()
    const androidBytes = new Uint8Array([7, 8, 9, 10])
    const readArtifactBytes = vi.fn((artifactIdentity: string) => {
      if (artifactIdentity !== androidEntry.artifactIdentity) {
        throw new Error(`Unexpected Artifact identity: ${artifactIdentity}`)
      }
      return androidBytes
    })
    let currentManifest: DeliveryManifestRevision = androidReadyManifest
    const attempt: DeliveryCompilationAttempt = {
      attemptId: androidReadyManifest.attemptId,
      projectIdentity: 'project-target-truth-live',
      dependencies: {} as DeliveryCompilationAttempt['dependencies'],
      get manifest() { return currentManifest },
      ...attemptGalleryCapabilitiesForTest(androidReadyManifest),
      prepare,
      prepareTarget,
      prioritizeTarget,
      finalize,
      cancel,
      readArtifactBytes,
    }
    const exporter = {
      createAttempt: vi.fn(async () => attempt),
      exportProject,
    } as unknown as typeof ExportService
    const firstPreviewUrl = 'blob:target-truth-live-first'
    const secondPreviewUrl = 'blob:target-truth-live-second'
    const createObjectURL = vi.fn()
      .mockReturnValueOnce(firstPreviewUrl)
      .mockReturnValueOnce(secondPreviewUrl)
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
    const { container } = render(<App exporter={exporter} recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'target-truth-live')

    const currentGallery = () => screen.getByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(currentGallery()).toHaveAttribute('data-gallery-phase', 'prepared'))
    expect(currentGallery()).toHaveAttribute('data-manifest-identity', androidReadyManifest.identity)
    expect(currentGallery().querySelector('[data-target-status]')).toHaveAttribute('data-target-status', 'ready')
    expect(within(currentGallery()).getByRole('option')).toHaveAttribute(
      'data-artifact-identity',
      androidEntry.artifactIdentity,
    )
    await waitFor(() => expect(readArtifactBytes).toHaveBeenCalledWith(androidEntry.artifactIdentity))
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(currentGallery().querySelector('img')).toHaveAttribute('src', firstPreviewUrl)
    const firstPreviewBlob = createObjectURL.mock.calls[0][0]
    expect(firstPreviewBlob).toBeInstanceOf(Blob)
    await expect(firstPreviewBlob.arrayBuffer()).resolves.toEqual(androidBytes.buffer)
    expect(revokeObjectURL).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Preview Web' }))
    await waitFor(() => expect(prepareTarget).toHaveBeenCalledWith('web'))
    await waitFor(() => expect(within(currentGallery()).getByText('web', { selector: 'code' })).toBeVisible())
    await waitFor(() => expect(currentGallery()).toHaveAttribute('data-gallery-phase', 'preparing'))
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith(firstPreviewUrl))
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(currentGallery().querySelector(`img[src="${firstPreviewUrl}"]`)).not.toBeInTheDocument()
    await act(async () => {
      currentManifest = webFailedManifest
      webPreparation.reject(new Error('Web target failed.'))
      await expect(webPreparation.promise).rejects.toThrow('Web target failed.')
    })
    await waitFor(() => expect(currentGallery()).toHaveAttribute('data-gallery-phase', 'failed'))
    expect(within(currentGallery()).getByText('Generation failed. No Download is available.')).toBeVisible()
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(revokeObjectURL).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByRole('button', { name: 'Preview Android' }))
    await waitFor(() => expect(within(currentGallery()).getByText('android', { selector: 'code' })).toBeVisible())
    await waitFor(() => expect(currentGallery()).toHaveAttribute('data-gallery-phase', 'prepared'))
    expect(currentGallery()).toHaveAttribute('data-manifest-identity', webFailedManifest.identity)
    expect(currentGallery().querySelector('[data-target-status]')).toHaveAttribute('data-target-status', 'ready')
    expect(within(currentGallery()).getByRole('option')).toHaveAttribute(
      'data-artifact-identity',
      androidEntry.artifactIdentity,
    )
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(2))
    expect(revokeObjectURL).toHaveBeenCalledOnce()
    expect(currentGallery().querySelector('img')).toHaveAttribute('src', secondPreviewUrl)
    const secondPreviewBlob = createObjectURL.mock.calls[1][0]
    expect(secondPreviewBlob).toBeInstanceOf(Blob)
    await expect(secondPreviewBlob.arrayBuffer()).resolves.toEqual(androidBytes.buffer)
    expect(readArtifactBytes.mock.calls.map(([artifactIdentity]) => artifactIdentity)).toEqual([
      androidEntry.artifactIdentity,
      androidEntry.artifactIdentity,
    ])

    await act(async () => {
      overallPreparation.reject(new Error('Overall delivery failed.'))
    })
    await waitFor(() => expect(currentGallery()).toHaveAttribute('data-gallery-phase', 'failed'))
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledTimes(2))
    expect(within(currentGallery()).getByText('Generation failed. No Download is available.')).toBeVisible()
    expect(revokeObjectURL.mock.calls.map(([url]) => url)).toEqual([firstPreviewUrl, secondPreviewUrl])
    expect(currentGallery().querySelector('img')).not.toBeInTheDocument()
    expect(exporter.createAttempt).toHaveBeenCalledOnce()
    expect(prepare).toHaveBeenCalledOnce()
    expect(prioritizeTarget.mock.calls.map(([target]) => target)).toEqual(['android', 'web', 'android'])
    expect(prepareTarget.mock.calls.map(([target]) => target)).toEqual(['android', 'web'])
    expect(finalize).not.toHaveBeenCalled()
    expect(exportProject).not.toHaveBeenCalled()
    expect(cancel).not.toHaveBeenCalled()
  })

  it('shows the exact Chinese Doctor-pending copy while the current attempt is preparing', async () => {
    const manifest = testGalleryManifest('delivery-attempt-pending-gallery')
    let resolvePrepare!: (result: { manifest: DeliveryManifestRevision; issues: never[] }) => void
    const preparing = new Promise<{ manifest: DeliveryManifestRevision; issues: never[] }>((resolve) => {
      resolvePrepare = resolve
    })
    const prepare = vi.fn(() => preparing)
    const attempt = {
      attemptId: manifest.attemptId,
      projectIdentity: 'project-pending-gallery',
      dependencies: {},
      manifest,
      ...attemptGalleryCapabilitiesForTest(manifest, preparing.then((result) => result.manifest)),
      prepare,
      finalize: vi.fn(),
      cancel: vi.fn(),
      readArtifactBytes: vi.fn(),
    }
    const exporter = {
      createAttempt: vi.fn(async (_project: ProjectDocument, options) => {
        options.onManifest?.(manifest)
        return attempt
      }),
      exportProject: vi.fn(),
    } as unknown as typeof ExportService
    const { container } = render(<App exporter={exporter} recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'pending-gallery')

    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(prepare).toHaveBeenCalledOnce())
    await waitFor(() => expect(resolvePrepare).toEqual(expect.any(Function)))
    expect(gallery).toHaveAttribute('data-doctor-state', 'pending')
    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    const summary = gallery.querySelector('summary')
    if (!summary) throw new Error('Artifact Gallery summary is missing.')
    fireEvent.click(summary)
    expect(within(gallery).getByText('Icon 医生尚未就绪。', { exact: true })).toBeVisible()
    expect(gallery.textContent).not.toMatch(/\b(?:attempt|revision|pending|ready|failed)\b/i)

    resolvePrepare({ manifest, issues: [] })
    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))
  })

  it('shows the exact Chinese failure copy when the current attempt fails', async () => {
    const manifest = testGalleryManifest('delivery-attempt-failed-gallery')
    const exporter = {
      createAttempt: vi.fn(async (_project: ProjectDocument, options) => {
        options.onManifest?.(manifest)
        throw new Error('Test delivery preparation failed.')
      }),
      exportProject: vi.fn(),
    } as unknown as typeof ExportService
    const { container } = render(<App exporter={exporter} recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'failed-gallery')

    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'failed'))
    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    expect(within(gallery).getByText('生成失败，无法下载。', { exact: true })).toBeVisible()
    expect(gallery.textContent).not.toMatch(/\b(?:attempt|revision|pending|ready|failed)\b/i)
  })

  it('recovers a user-cancelled Download through Prepare again with a fresh attempt', async () => {
    const firstManifest = testGalleryManifest('delivery-attempt-cancelled-gallery')
    const replacementManifest = testGalleryManifest('delivery-attempt-reprepared-gallery')
    const createObjectURL = vi.fn(() => 'blob:cancelled-gallery-preview')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
    let rejectFinalize: ((reason: DOMException) => void) | undefined
    const finalizing = new Promise<never>((_resolve, reject) => { rejectFinalize = reject })
    const firstAttempt = {
      attemptId: firstManifest.attemptId,
      projectIdentity: 'project-cancelled-gallery',
      dependencies: {},
      manifest: firstManifest,
      ...attemptGalleryCapabilitiesForTest(firstManifest),
      prepare: vi.fn(async () => ({ manifest: firstManifest, issues: [] })),
      finalize: vi.fn(() => finalizing),
      cancel: vi.fn(() => rejectFinalize?.(new DOMException('Cancelled.', 'AbortError'))),
      readArtifactBytes: vi.fn(() => new Uint8Array([1, 2, 3, 4])),
    }
    const replacementAttempt = {
      ...firstAttempt,
      attemptId: replacementManifest.attemptId,
      projectIdentity: 'project-reprepared-gallery',
      manifest: replacementManifest,
      ...attemptGalleryCapabilitiesForTest(replacementManifest),
      prepare: vi.fn(async () => ({ manifest: replacementManifest, issues: [] })),
      finalize: vi.fn(),
      cancel: vi.fn(),
    }
    const exporter = {
      createAttempt: vi.fn()
        .mockResolvedValueOnce(firstAttempt)
        .mockResolvedValueOnce(replacementAttempt),
      exportProject: vi.fn(),
    } as unknown as typeof ExportService
    const { container } = render(<App exporter={exporter} recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'cancelled-gallery')
    await waitFor(() => expect(firstAttempt.prepare).toHaveBeenCalledOnce())
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledOnce())
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const review = await openPreparedDownloadReview()
    fireEvent.click(within(review).getByRole('button', { name: 'Confirm & Download' }))
    await waitFor(() => expect(firstAttempt.finalize).toHaveBeenCalledOnce())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Export' }))

    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'cancelled'))
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:cancelled-gallery-preview'))
    expect(gallery.querySelector('img[src="blob:cancelled-gallery-preview"]')).not.toBeInTheDocument()
    expect(firstAttempt.cancel).toHaveBeenCalledWith('user-cancelled')
    fireEvent.click(within(gallery).getByRole('button', { name: 'Prepare again' }))

    await waitFor(() => expect(exporter.createAttempt).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(gallery).toHaveAttribute('data-attempt-id', replacementManifest.attemptId))
    expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
    expect(replacementAttempt.prepare).toHaveBeenCalledOnce()
  })

  it('keeps the active Gallery preview URL across sibling Manifest revisions and revokes it once on unmount', async () => {
    const manifest = testGalleryManifest('delivery-attempt-gallery-preview-ownership')
    const activeTargetRevision: DeliveryManifestRevision = {
      ...manifest,
      isFinal: false,
      targets: manifest.targets.map((state) => state.target === 'android'
        ? state
        : { ...state, status: 'pending' as const }),
      entries: manifest.entries.filter((entry) => entry.target === 'android'),
    }
    const firstSiblingRevision: DeliveryManifestRevision = {
      ...activeTargetRevision,
      revision: activeTargetRevision.revision + 1,
      identity: `sha256-${'c'.repeat(64)}`,
      targets: manifest.targets.map((state) => state.target === 'web'
        ? { target: state.target, status: 'pending' }
        : state),
      entries: manifest.entries.filter((entry) => entry.target !== 'web'),
    }
    const secondSiblingRevision: DeliveryManifestRevision = {
      ...manifest,
      revision: firstSiblingRevision.revision + 1,
      identity: `sha256-${'d'.repeat(64)}`,
      isFinal: false,
    }
    const finalRevision: DeliveryManifestRevision = {
      ...manifest,
      revision: secondSiblingRevision.revision + 1,
      identity: `sha256-${'e'.repeat(64)}`,
    }
    let attemptOptions: Parameters<(typeof ExportService)['createAttempt']>[1] | undefined
    let resolveOverallPreparation: ((result: Readonly<{
      manifest: DeliveryManifestRevision
      issues: readonly DoctorIssue[]
    }>) => void) | undefined
    const overallPreparation = new Promise<Readonly<{
      manifest: DeliveryManifestRevision
      issues: readonly DoctorIssue[]
    }>>((resolve) => { resolveOverallPreparation = resolve })
    const attempt = {
      attemptId: manifest.attemptId,
      projectIdentity: 'project-gallery-preview-ownership',
      dependencies: {},
      manifest: activeTargetRevision,
      ...attemptGalleryCapabilitiesForTest(activeTargetRevision),
      prepare: vi.fn(() => overallPreparation),
      finalize: vi.fn(),
      cancel: vi.fn(),
      readArtifactBytes: vi.fn(() => new Uint8Array([1, 2, 3, 4])),
    }
    const exporter = {
      createAttempt: vi.fn(async (_project: ProjectDocument, options) => {
        attemptOptions = options
        return attempt
      }),
      exportProject: vi.fn(),
    } as unknown as typeof ExportService
    const createObjectURL = vi.fn()
      .mockReturnValueOnce('blob:gallery-first')
      .mockReturnValue('blob:gallery-recreated')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
    const view = render(<App exporter={exporter} recovery={memoryRecovery().service} />)
    await uploadSvg(view.container, 'gallery-preview-ownership')

    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))
    expect(gallery).toHaveAttribute('data-manifest-revision', String(activeTargetRevision.revision))
    expect(gallery).toHaveAttribute('data-doctor-state', 'pending')
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledOnce())
    expect(within(gallery).getByRole('option', { name: /mipmap\/first\.png/ })).toHaveAttribute('aria-selected', 'true')
    expect(within(gallery).getByRole('option', { name: /mipmap\/first\.png/ })).toHaveAttribute('data-artifact-identity', 'android:first')

    act(() => { attemptOptions?.onManifest?.(firstSiblingRevision) })

    await waitFor(() => expect(gallery).toHaveAttribute('data-manifest-revision', String(firstSiblingRevision.revision)))
    expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
    expect(within(gallery).getByRole('option', { name: /mipmap\/first\.png/ })).toHaveAttribute('aria-selected', 'true')
    expect(within(gallery).getByRole('option', { name: /mipmap\/first\.png/ })).toHaveAttribute('data-artifact-identity', 'android:first')
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(revokeObjectURL).not.toHaveBeenCalled()

    act(() => { attemptOptions?.onManifest?.(secondSiblingRevision) })

    await waitFor(() => expect(gallery).toHaveAttribute('data-manifest-revision', String(secondSiblingRevision.revision)))
    expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
    expect(within(gallery).getByRole('option', { name: /mipmap\/first\.png/ })).toHaveAttribute('aria-selected', 'true')
    expect(within(gallery).getByRole('option', { name: /mipmap\/first\.png/ })).toHaveAttribute('data-artifact-identity', 'android:first')
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(revokeObjectURL).not.toHaveBeenCalled()

    act(() => { resolveOverallPreparation?.({ manifest: finalRevision, issues: [] }) })

    await waitFor(() => expect(gallery).toHaveAttribute('data-manifest-revision', String(finalRevision.revision)))
    expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
    expect(within(gallery).getByRole('option', { name: /mipmap\/first\.png/ })).toHaveAttribute('aria-selected', 'true')
    expect(within(gallery).getByRole('option', { name: /mipmap\/first\.png/ })).toHaveAttribute('data-artifact-identity', 'android:first')
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(revokeObjectURL).not.toHaveBeenCalled()

    view.unmount()
    expect(revokeObjectURL).toHaveBeenCalledOnce()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:gallery-first')
  })

  it('keeps the active Gallery preview URL when a ready target crosses the binding handoff', async () => {
    const manifest = testGalleryManifest('delivery-attempt-gallery-binding-handoff')
    const activeTargetRevision: DeliveryManifestRevision = {
      ...manifest,
      isFinal: false,
      targets: manifest.targets.map((state) => state.target === 'android'
        ? state
        : { ...state, status: 'pending' as const }),
      entries: manifest.entries.filter((entry) => entry.target === 'android'),
    }
    const firstSiblingRevision: DeliveryManifestRevision = {
      ...activeTargetRevision,
      revision: activeTargetRevision.revision + 1,
      identity: `sha256-${'c'.repeat(64)}`,
      targets: manifest.targets.map((state) => state.target === 'web'
        ? { target: state.target, status: 'pending' }
        : state),
      entries: manifest.entries.filter((entry) => entry.target !== 'web'),
    }
    const secondSiblingRevision: DeliveryManifestRevision = {
      ...manifest,
      revision: firstSiblingRevision.revision + 1,
      identity: `sha256-${'d'.repeat(64)}`,
      isFinal: false,
    }
    const finalRevision: DeliveryManifestRevision = {
      ...manifest,
      revision: secondSiblingRevision.revision + 1,
      identity: `sha256-${'e'.repeat(64)}`,
    }
    let attemptOptions: Parameters<(typeof ExportService)['createAttempt']>[1] | undefined
    let resolveTargetPreparation: ((manifest: DeliveryManifestRevision) => void) | undefined
    const targetPreparation = new Promise<DeliveryManifestRevision>((resolve) => {
      resolveTargetPreparation = resolve
    })
    let resolveOverallPreparation: ((result: Readonly<{
      manifest: DeliveryManifestRevision
      issues: readonly DoctorIssue[]
    }>) => void) | undefined
    const overallPreparation = new Promise<Readonly<{
      manifest: DeliveryManifestRevision
      issues: readonly DoctorIssue[]
    }>>((resolve) => { resolveOverallPreparation = resolve })
    const attempt = {
      attemptId: manifest.attemptId,
      projectIdentity: 'project-gallery-binding-handoff',
      dependencies: {},
      manifest: activeTargetRevision,
      ...attemptGalleryCapabilitiesForTest(activeTargetRevision, targetPreparation),
      prepare: vi.fn(() => {
        attemptOptions?.onManifest?.(activeTargetRevision)
        return overallPreparation
      }),
      finalize: vi.fn(),
      cancel: vi.fn(),
      readArtifactBytes: vi.fn(() => new Uint8Array([1, 2, 3, 4])),
    }
    const exporter = {
      createAttempt: vi.fn(async (_project: ProjectDocument, options) => {
        attemptOptions = options
        return attempt
      }),
      exportProject: vi.fn(),
    } as unknown as typeof ExportService
    const createObjectURL = vi.fn()
      .mockReturnValueOnce('blob:gallery-binding-handoff')
      .mockReturnValue('blob:gallery-binding-handoff-recreated')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
    const view = render(<App exporter={exporter} recovery={memoryRecovery().service} />)
    await uploadSvg(view.container, 'gallery-binding-handoff')

    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(attempt.prepareTarget).toHaveBeenCalledOnce())
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledOnce())
    const phaseDuringHandoff = gallery.getAttribute('data-gallery-phase')

    act(() => { resolveTargetPreparation?.(activeTargetRevision) })
    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))
    expect(gallery).toHaveAttribute('data-attempt-id', manifest.attemptId)
    expect(within(gallery).getByRole('option', { name: /mipmap\/first\.png/ })).toHaveAttribute('aria-selected', 'true')
    expect(within(gallery).getByRole('option', { name: /mipmap\/first\.png/ })).toHaveAttribute('data-artifact-identity', 'android:first')

    act(() => { attemptOptions?.onManifest?.(firstSiblingRevision) })
    await waitFor(() => expect(gallery).toHaveAttribute('data-manifest-revision', String(firstSiblingRevision.revision)))
    expect(gallery).toHaveAttribute('data-attempt-id', manifest.attemptId)
    expect(within(gallery).getByRole('option', { name: /mipmap\/first\.png/ })).toHaveAttribute('aria-selected', 'true')

    act(() => { attemptOptions?.onManifest?.(secondSiblingRevision) })
    await waitFor(() => expect(gallery).toHaveAttribute('data-manifest-revision', String(secondSiblingRevision.revision)))
    expect(gallery).toHaveAttribute('data-attempt-id', manifest.attemptId)
    expect(within(gallery).getByRole('option', { name: /mipmap\/first\.png/ })).toHaveAttribute('data-artifact-identity', 'android:first')

    act(() => { resolveOverallPreparation?.({ manifest: finalRevision, issues: [] }) })
    await waitFor(() => expect(gallery).toHaveAttribute('data-manifest-revision', String(finalRevision.revision)))
    expect({
      phaseDuringHandoff,
      finalPhase: gallery.getAttribute('data-gallery-phase'),
      previewSource: gallery.querySelector('img')?.getAttribute('src'),
      createCount: createObjectURL.mock.calls.length,
      revokeCount: revokeObjectURL.mock.calls.length,
    }).toEqual({
      phaseDuringHandoff: 'prepared',
      finalPhase: 'prepared',
      previewSource: 'blob:gallery-binding-handoff',
      createCount: 1,
      revokeCount: 0,
    })

    view.unmount()
    expect(revokeObjectURL).toHaveBeenCalledOnce()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:gallery-binding-handoff')
  })

  it('keeps Gallery selection read-only and revokes display URLs when selection changes and on unmount', async () => {
    vi.stubGlobal(artifactGalleryQualificationGlobalNames.config, {
      schemaVersion: 1,
      cohort: 'selection-lifecycle',
      sampleIndex: 8,
    })
    resetArtifactGalleryQualificationState()
    const manifest = testGalleryManifest('delivery-attempt-gallery-lifecycle')
    const projectArguments: ProjectDocument[] = []
    const attempt = {
      attemptId: manifest.attemptId,
      projectIdentity: 'project-gallery-lifecycle',
      dependencies: {},
      manifest,
      ...attemptGalleryCapabilitiesForTest(manifest),
      prepare: vi.fn(async () => ({ manifest, issues: [] })),
      finalize: vi.fn(),
      cancel: vi.fn(),
      readArtifactBytes: vi.fn((artifactIdentity: string) => (
        artifactIdentity === 'android:first'
          ? new Uint8Array([1, 2, 3, 4])
          : new Uint8Array([5, 6])
      )),
    }
    const exporter = {
      createAttempt: vi.fn(async (project: ProjectDocument) => {
        projectArguments.push(project)
        return attempt
      }),
      exportProject: vi.fn(),
    } as unknown as typeof ExportService
    const createObjectURL = vi.fn((blob: Blob) => {
      void blob
      return 'blob:gallery-first'
    })
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
    const view = render(<App exporter={exporter} recovery={memoryRecovery().service} />)
    await uploadSvg(view.container, 'gallery-lifecycle')

    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledOnce())
    const originalProject = projectArguments[0]
    const disclosure = gallery.querySelector('details')
    const summary = gallery.querySelector('summary')
    if (!summary) throw new Error('Artifact Gallery summary is missing.')
    fireEvent.click(summary)
    expect(disclosure).toHaveAttribute('open')
    fireEvent.click(within(gallery).getByRole('option', { name: /mipmap\/second\.png/ }))

    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:gallery-first'))
    expect(readArtifactGalleryQualificationSnapshot().gallery).toMatchObject({
      ownedBytes: 0,
      liveObjectUrls: 0,
      owners: [],
    })
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(exporter.createAttempt).toHaveBeenCalledOnce()
    expect(projectArguments).toEqual([originalProject])
    expect(within(gallery).getByText('No browser visual preview')).toBeVisible()

    fireEvent.click(within(gallery).getByRole('option', { name: /mipmap\/first\.png/ }))
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(2))
    const ownership = readArtifactGalleryQualificationSnapshot().gallery
    const publications = ownership.events.filter(({ action }) => action === 'url-publish')
    expect(publications).toHaveLength(2)
    const oldBlobRelease = ownership.events.find((event) => (
      event.leaseId === publications[0].leaseId
      && event.action === 'release'
      && event.role === 'blob'
    ))
    expect(oldBlobRelease?.sequence).toBeLessThan(publications[1].sequence)
    expect(ownership).toMatchObject({
      ownedBytes: 4,
      liveObjectUrls: 1,
      maxLiveObjectUrls: 1,
    })
    view.unmount()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:gallery-first')
    expect(readArtifactGalleryQualificationSnapshot().gallery).toMatchObject({
      ownedBytes: 0,
      liveObjectUrls: 0,
      owners: [],
    })
  })

  it('suppresses late Manifest, Doctor and byte publication from a superseded eager attempt', async () => {
    const oldManifest = testGalleryManifest('delivery-attempt-gallery-stale')
    const lateManifest = {
      ...oldManifest,
      revision: oldManifest.revision + 1,
      entries: [{
        ...oldManifest.entries[0],
        artifactIdentity: 'android:stale',
        artifactId: 'stale',
        path: 'mipmap/stale.png',
      }],
    }
    let releaseOldPrepare: ((value: Readonly<{ manifest: typeof oldManifest; issues: readonly DoctorIssue[] }>) => void) | undefined
    const oldPreparing = new Promise<Readonly<{ manifest: typeof oldManifest; issues: readonly DoctorIssue[] }>>((resolve) => {
      releaseOldPrepare = resolve
    })
    let oldOptions: Parameters<(typeof ExportService)['createAttempt']>[1] | undefined
    const oldAttempt = {
      attemptId: oldManifest.attemptId,
      projectIdentity: 'project-gallery-stale',
      dependencies: {},
      manifest: oldManifest,
      ...attemptGalleryCapabilitiesForTest(
        oldManifest,
        oldPreparing.then((result) => result.manifest),
      ),
      prepare: vi.fn(() => oldPreparing),
      finalize: vi.fn(),
      cancel: vi.fn(),
      readArtifactBytes: vi.fn(() => new Uint8Array([1, 2, 3, 4])),
    }
    const replacementManifest = testGalleryManifest('delivery-attempt-gallery-current')
    const replacementAttempt = {
      ...oldAttempt,
      attemptId: replacementManifest.attemptId,
      manifest: replacementManifest,
      ...attemptGalleryCapabilitiesForTest(replacementManifest),
      prepare: vi.fn(async () => ({ manifest: replacementManifest, issues: [] })),
      cancel: vi.fn(),
      readArtifactBytes: vi.fn(() => new Uint8Array([7, 8, 9, 10])),
    }
    const exporter = {
      createAttempt: vi.fn(async (_project: ProjectDocument, options) => {
        if (!oldOptions) {
          oldOptions = options
          return oldAttempt
        }
        return replacementAttempt
      }),
      exportProject: vi.fn(),
    } as unknown as typeof ExportService
    const view = render(<App exporter={exporter} recovery={memoryRecovery().service} />)
    await uploadSvg(view.container, 'gallery-stale')
    await waitFor(() => expect(oldAttempt.prepare).toHaveBeenCalledOnce())

    fireEvent.click(screen.getByRole('checkbox', { name: 'Include Android in Preview and Download' }))
    await waitFor(() => expect(oldAttempt.cancel).toHaveBeenCalledOnce())

    await act(async () => {
      oldOptions?.onManifest?.(lateManifest)
      oldOptions?.onIssues?.([testDoctorIssue({
        issueId: 'stale-gallery-warning',
        severity: 'warning',
        title: 'Stale Gallery warning',
      })])
      releaseOldPrepare?.({ manifest: lateManifest, issues: [] })
      await oldPreparing
    })

    expect(screen.queryByText('mipmap/stale.png')).not.toBeInTheDocument()
    expect(screen.queryByText('Stale Gallery warning')).not.toBeInTheDocument()
    expect(oldAttempt.readArtifactBytes).not.toHaveBeenCalledWith('android:stale')
    expect(screen.getByRole('region', { name: 'Generated files' })).toHaveAttribute(
      'data-attempt-id',
      replacementManifest.attemptId,
    )
  })

  it('cancels a superseded project attempt and ignores its late prepare state', async () => {
    const lateWarning = testDoctorIssue({
      issueId: 'superseded-project-warning',
      severity: 'warning',
      title: 'Superseded project warning',
    })
    const manifest = testDeliveryManifest('delivery-attempt-superseded-project')
    let releasePrepare: ((value: Readonly<{ manifest: typeof manifest; issues: readonly DoctorIssue[] }>) => void) | undefined
    const preparing = new Promise<Readonly<{ manifest: typeof manifest; issues: readonly DoctorIssue[] }>>((resolve) => {
      releasePrepare = resolve
    })
    const prepare = vi.fn(() => preparing)
    const finalize = vi.fn()
    const cancel = vi.fn()
    const attempt = {
      attemptId: manifest.attemptId,
      projectIdentity: 'project-superseded',
      dependencies: {},
      manifest,
      ...attemptGalleryCapabilitiesForTest(manifest, preparing.then((result) => result.manifest)),
      prepare,
      finalize,
      cancel,
      readArtifactBytes: vi.fn(),
    }
    const replacementManifest = testDeliveryManifest('delivery-attempt-replacement-project')
    const replacementAttempt = {
      ...attempt,
      attemptId: replacementManifest.attemptId,
      projectIdentity: 'project-replacement',
      manifest: replacementManifest,
      ...attemptGalleryCapabilitiesForTest(replacementManifest),
      prepare: vi.fn(async () => ({ manifest: replacementManifest, issues: [] })),
      cancel: vi.fn(),
    }
    let firstAttemptOptions: Parameters<(typeof ExportService)['createAttempt']>[1] | undefined
    const exporter = {
      createAttempt: vi.fn(async (_project, options) => {
        if (!firstAttemptOptions) {
          firstAttemptOptions = options
          return attempt
        }
        return replacementAttempt
      }),
      exportProject: vi.fn(),
    } as unknown as typeof ExportService
    const initialRecovery = memoryRecovery().service
    const view = render(<App exporter={exporter} recovery={initialRecovery} />)
    await uploadSvg(view.container, 'superseded-project')
    const download = mockZipDownload()

    fireEvent.click(screen.getByRole('button', { name: 'Download ZIP' }))
    await waitFor(() => expect(prepare).toHaveBeenCalledOnce())

    const replacement = await sourceExampleCatalog.select('orbit')
    const replacementProject = createDefaultProject(replacement.source, replacement.origin)
    const replacementRecovery = {
      load: vi.fn(async () => ({
        mode: 'indexeddb' as const,
        project: { mode: 'editable' as const, project: replacementProject, fixtureDifferences: [] },
      })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    view.rerender(<App exporter={exporter} recovery={replacementRecovery} />)
    await waitFor(() => expect(currentSourceSummary()).toHaveTextContent(replacement.source.name))
    await waitFor(() => expect(cancel).toHaveBeenCalledOnce())
    const replacementStatus = screen.getByRole('status').textContent

    await act(async () => {
      firstAttemptOptions?.onProgress?.('package')
      firstAttemptOptions?.onIssues?.([lateWarning])
      releasePrepare?.({ manifest, issues: [lateWarning] })
      await preparing
    })

    expect(finalize).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
    expect(screen.queryByText('Superseded project warning')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(replacementStatus ?? '')
    expect(exporter.exportProject).not.toHaveBeenCalled()
  })

  it('reviews every warning in the same ExportAttempt before resolving exact confirmation keys and downloading once', async () => {
    const firstWarning = testDoctorIssue({
      issueId: 'maskable-transparency',
      severity: 'warning',
      title: 'Maskable icon contains transparency',
    })
    const secondWarning = testDoctorIssue({
      issueId: 'play-pre-mask',
      severity: 'warning',
      target: 'android',
      title: 'Play icon appears pre-masked',
    })
    const info = testDoctorIssue({
      issueId: 'manifest-guidance',
      severity: 'info',
      title: 'Complete the web manifest integration',
    })
    const issues = [firstWarning, secondWarning, info]
    const decisions: WarningReviewDecision[] = []
    const manifest = testDeliveryManifest('delivery-attempt-warning-review')
    const prepare = vi.fn(async () => ({ manifest, issues }))
    const finalize = vi.fn(async (options = {}) => {
      const decision = await options.reviewWarnings?.([firstWarning, secondWarning])
      if (!decision || decision.kind === 'cancel') throw new DOMException('Cancelled.', 'AbortError')
      decisions.push(decision)
      const acknowledged = issues.map((issue) => issue.confirmation
        ? { ...issue, confirmation: { ...issue.confirmation, acknowledged: true } }
        : issue) as readonly DoctorIssue[]
      return {
        filename: 'warning-review.zip',
        bytes: new Uint8Array([1]),
        report: { status: 'passed-with-warnings' as const, artifacts: [], issues: acknowledged },
      }
    })
    const attempt = {
      attemptId: manifest.attemptId,
      projectIdentity: 'project-warning-review',
      dependencies: {},
      manifest,
      ...attemptGalleryCapabilitiesForTest(manifest),
      prepare,
      finalize,
      cancel: vi.fn(),
      readArtifactBytes: vi.fn(),
    }
    const exporter = {
      createAttempt: vi.fn(async () => attempt),
      exportProject: vi.fn(),
    } as unknown as typeof ExportService
    const { service } = memoryRecovery()
    const { container } = render(<App exporter={exporter} recovery={service} />)
    await uploadSvg(container, 'warning-review')
    const download = mockZipDownload()

    const downloadReview = await openPreparedDownloadReview()
    expect(finalize).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
    fireEvent.click(within(downloadReview).getByRole('button', { name: 'Confirm & Download' }))

    const firstReview = await screen.findByRole('button', {
      name: 'Review warning: Maskable icon contains transparency',
    })
    expect(exporter.createAttempt).toHaveBeenCalledOnce()
    expect(prepare).toHaveBeenCalledOnce()
    expect(finalize).toHaveBeenCalledOnce()
    expect(exporter.exportProject).not.toHaveBeenCalled()
    const secondReview = screen.getByRole('button', { name: 'Review warning: Play icon appears pre-masked' })
    const continueDownload = screen.getByRole('button', { name: 'Continue & Download' })
    expect(continueDownload).toBeDisabled()
    expect(download).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Doctor issue counts')).toHaveTextContent('Warning 2')
    expect(screen.getByLabelText('Doctor issue counts')).toHaveTextContent('Info 1')
    expect(screen.queryByRole('button', { name: /Complete the web manifest integration/ })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Web diagnostic')).toHaveTextContent('Review')
    expect(screen.getByLabelText('Android diagnostic')).toHaveTextContent('Review')
    expect(screen.getByLabelText('iOS diagnostic')).toHaveTextContent('Checked')

    fireEvent.click(firstReview)
    expect(screen.getByRole('button', {
      name: 'Reviewed warning: Maskable icon contains transparency',
    })).toBeDisabled()
    expect(continueDownload).toBeDisabled()
    expect(download).not.toHaveBeenCalled()

    const guides = screen.getByRole('button', { name: 'Calibration guides' })
    fireEvent.click(guides)
    expect(guides).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', {
      name: 'Reviewed warning: Maskable icon contains transparency',
    })).toBeDisabled()
    expect(continueDownload).toBeDisabled()
    fireEvent.click(guides)
    expect(guides).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(secondReview)
    expect(continueDownload).toBeEnabled()
    fireEvent.click(continueDownload)

    await waitFor(() => expect(download).toHaveBeenCalledOnce())
    expect(attempt.manifest).toBe(manifest)
    expect(decisions).toEqual([{
      kind: 'confirm',
      confirmationKeys: ['confirmation-maskable-transparency', 'confirmation-play-pre-mask'],
    }])
    expect(within(screen.getByRole('region', { name: 'Icon Doctor' })).getByText('Passed with confirmed warnings')).toBeVisible()
    expect(screen.getByLabelText('Web diagnostic')).toHaveTextContent('Confirmed warning')
    expect(screen.getByLabelText('Android diagnostic')).toHaveTextContent('Confirmed warning')
    expect(screen.getByLabelText('iOS diagnostic')).toHaveTextContent('Passed')
    expect(within(screen.getByRole('region', { name: 'Web Doctor issues' })).getAllByRole('listitem')).toHaveLength(2)
    expect(within(screen.getByRole('region', { name: 'Android Doctor issues' })).getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getAllByRole('region', { name: / Doctor issues$/ }).map((region) => (
      region.getAttribute('aria-label')
    ))).toEqual(['Android Doctor issues', 'Web Doctor issues'])
    expect(screen.getByRole('heading', { name: 'Icon Doctor', level: 2 })).toHaveFocus()
  })

  it('cancels warning review through the active AbortController without starting or downloading another export', async () => {
    const warning = testDoctorIssue({
      issueId: 'review-cancel',
      severity: 'warning',
      title: 'Review this warning',
    })
    let reviewDecision: WarningReviewDecision | undefined
    let signalWasAborted = false
    const exporter = attemptExporterForTest(
      vi.fn(async (_project, options) => {
        options?.onIssues?.([warning])
        reviewDecision = await options?.reviewWarnings?.([warning])
        signalWasAborted = options?.signal?.aborted ?? false
        throw new DOMException('Cancelled.', 'AbortError')
      }),
    )
    const { service } = memoryRecovery()
    const { container } = render(<App exporter={exporter} recovery={service} />)
    await uploadSvg(container, 'review-cancel')
    const download = mockZipDownload()

    await downloadZip()
    await screen.findByRole('button', { name: 'Review warning: Review this warning' })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Export' }))

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Export cancelled'))
    expect(reviewDecision).toEqual({ kind: 'cancel' })
    expect(signalWasAborted).toBe(true)
    expect(exporter.exportProject).toHaveBeenCalledOnce()
    expect(download).not.toHaveBeenCalled()
    const gallery = screen.getByRole('region', { name: 'Generated files' })
    expect(gallery).toHaveAttribute('data-gallery-phase', 'cancelled')
    expect(within(gallery).getByRole('button', { name: 'Prepare again' })).toBeVisible()
    expect(screen.queryByText('Last export passed')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
  })

  it('offers Fix only for the five approved warning rule identities', async () => {
    const warnings = [
      testDoctorIssue({
        issueId: 'adaptive-safe-zone',
        ruleId: 'android.launcher.adaptive.safe-zone',
        severity: 'warning',
        target: 'android',
        title: 'Android adaptive safe zone',
      }),
      testDoctorIssue({
        issueId: 'play-pre-mask',
        ruleId: 'android.play.icon.no-pre-mask',
        severity: 'warning',
        target: 'android',
        title: 'Google Play pre-mask',
      }),
      testDoctorIssue({
        issueId: 'play-outer-shadow',
        ruleId: 'android.play.icon.no-outer-shadow',
        severity: 'warning',
        target: 'android',
        title: 'Google Play outer shadow',
      }),
      testDoctorIssue({
        issueId: 'maskable-safe-zone',
        ruleId: 'web.maskable.safe-zone',
        severity: 'warning',
        target: 'web',
        title: 'Web maskable safe zone',
      }),
      testDoctorIssue({
        issueId: 'maskable-transparency',
        ruleId: 'web.maskable.transparency',
        severity: 'warning',
        target: 'web',
        title: 'Web maskable transparency',
      }),
    ]
    const noFixIssues = [
      testDoctorIssue({
        issueId: 'integration-info',
        severity: 'info',
        target: 'web',
        title: 'External integration guidance',
      }),
      testDoctorIssue({
        issueId: 'structural-error',
        severity: 'error',
        target: 'android',
        title: 'Structural validator error',
      }),
      testDoctorIssue({
        issueId: 'generic-export',
        severity: 'error',
        target: 'export',
        title: 'Generic export failure',
      }),
      testDoctorIssue({
        issueId: 'unknown-warning',
        severity: 'warning',
        target: 'web',
        title: 'Unknown warning',
      }),
      testDoctorIssue({
        issueId: 'wrong-severity',
        ruleId: 'android.play.icon.no-outer-shadow',
        severity: 'info',
        target: 'android',
        title: 'Info with an approved rule id',
      }),
    ]
    const issues = [...warnings, ...noFixIssues]
    const exporter = attemptExporterForTest(
      vi.fn(async (_project, options) => {
        options?.onIssues?.(issues)
        const decision = await options?.reviewWarnings?.(warnings)
        if (!decision || decision.kind === 'cancel') throw new DOMException('Cancelled.', 'AbortError')
        throw new Error('This test does not continue the warning review.')
      }),
    )
    const { service } = memoryRecovery()
    const { container } = render(<App exporter={exporter} recovery={service} />)
    await uploadSvg(container, 'fix-warning-matrix')

    await downloadZip()
    await screen.findByRole('button', { name: 'Review warning: Android adaptive safe zone' })

    expect(screen.getAllByRole('button', { name: /^Fix:/ }).map((button) => button.getAttribute('aria-label'))).toEqual([
      'Fix: Android adaptive safe zone',
      'Fix: Google Play pre-mask',
      'Fix: Google Play outer shadow',
      'Fix: Web maskable safe zone',
      'Fix: Web maskable transparency',
    ])
    for (const issue of noFixIssues) {
      expect(screen.queryByRole('button', { name: `Fix: ${issue.title}` })).not.toBeInTheDocument()
    }
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Export' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Export cancelled'))
  })

  it('offers Fix for the approved iOS Dark error and no structural error', async () => {
    const darkError = testDoctorIssue({
      issueId: 'ios-dark-transparency',
      ruleId: 'ios.appicon.dark-has-transparency',
      severity: 'error',
      target: 'ios',
      title: 'iOS Dark transparency',
    })
    const exporter = attemptExporterForTest(
      vi.fn(async () => {
        throw new IconError('ios.appicon.validation', 'iOS Dark validation failed.', {
          doctorIssue: darkError,
        })
      }),
    )
    const { service } = memoryRecovery()
    const { container } = render(<App exporter={exporter} recovery={service} />)
    await uploadSvg(container, 'fix-ios-error')

    await downloadZip()

    const fix = await screen.findByRole('button', { name: 'Fix: iOS Dark transparency' })
    expect(fix).toBeVisible()
    expect(screen.queryByRole('button', { name: /Fix: Export failed/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save Project' }))
    expect(fix).toBeDisabled()
    fireEvent.click(fix)
    expect(screen.getByRole('button', { name: 'Preview Android' })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(fix).toBeEnabled())
    fireEvent.click(fix)
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(
      'Fix · iOS / Dark / Use transparent background · make the correction',
    ))
    expect(screen.getByRole('button', { name: 'Preview iOS' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(screen.getByRole('group', { name: 'iOS override scope' })).getByRole('button', { name: 'Dark' }))
      .toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Use transparent background' })).toHaveFocus()
    expect(screen.getByText('Dark appearance requires a transparent background for iOS delivery.')).toBeVisible()
    expect(exporter.exportProject).toHaveBeenCalledTimes(1)
  })

  it.each([
    {
      ruleId: 'android.launcher.adaptive.safe-zone',
      target: 'android' as const,
      title: 'Android adaptive safe zone destination',
      scope: 'Adaptive',
      property: 'Foreground Scale',
      focusRole: 'slider' as const,
      focusName: 'Foreground scale',
      alternative: ' · Position X/Y is an alternative.',
    },
    {
      ruleId: 'android.play.icon.no-pre-mask',
      target: 'android' as const,
      title: 'Google Play background destination',
      scope: 'Play Store',
      property: 'Background',
      focusRole: 'group' as const,
      focusName: 'Background type',
      alternative: '',
    },
    {
      ruleId: 'web.maskable.safe-zone',
      target: 'web' as const,
      title: 'Web maskable scale destination',
      scope: 'Maskable',
      property: 'Foreground Scale',
      focusRole: 'slider' as const,
      focusName: 'Foreground scale',
      alternative: ' · Position X/Y is an alternative.',
    },
    {
      ruleId: 'web.maskable.transparency',
      target: 'web' as const,
      title: 'Web maskable background destination',
      scope: 'Maskable',
      property: 'Background',
      focusRole: 'group' as const,
      focusName: 'Background type',
      alternative: '',
    },
  ])('navigates $ruleId to its exact visible control without editing', async ({
    ruleId,
    target,
    title,
    scope,
    property,
    focusRole,
    focusName,
    alternative,
  }) => {
    const warning = testDoctorIssue({
      issueId: `navigate-${ruleId}`,
      ruleId,
      severity: 'warning',
      target,
      title,
    })
    let reviewDecision: WarningReviewDecision | undefined
    const exporter = attemptExporterForTest(
      vi.fn(async (_project, options) => {
        options?.onIssues?.([warning])
        reviewDecision = await options?.reviewWarnings?.([warning])
        throw new DOMException('Cancelled.', 'AbortError')
      }),
    )
    const { service, save } = memoryRecovery()
    const { container } = render(<App exporter={exporter} recovery={service} />)
    await uploadSvg(container, `fix-${target}-${scope}`)
    await waitFor(() => expect(beforeUnloadPrevented()).toBe(true))
    await waitFor(() => expect(save).toHaveBeenCalledOnce())
    // Let autosave confirm the project in persistent recovery so the leave warning is stable.
    await waitFor(() => expect(beforeUnloadPrevented()).toBe(false), { timeout: 3_000 })
    const authorityBeforeFix = {
      beforeUnloadPrevented: beforeUnloadPrevented(),
      undoDisabled: screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled'),
      recoverySaves: save.mock.calls.length,
    }

    await downloadZip()
    fireEvent.click(await screen.findByRole('button', { name: `Fix: ${title}` }))

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(
      `Fix · ${target === 'android' ? 'Android' : 'Web'} / ${scope} / ${property} · make the correction${alternative}`,
    ))
    expect(reviewDecision).toEqual({ kind: 'cancel' })
    expect(screen.getByRole('button', { name: `Preview ${target === 'android' ? 'Android' : 'Web'}` }))
      .toHaveAttribute('aria-pressed', 'true')
    expect(within(screen.getByRole('group', { name: `${target === 'android' ? 'Android' : 'Web'} override scope` }))
      .getByRole('button', { name: scope })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole(focusRole, { name: focusName })).toHaveFocus()
    expect({
      beforeUnloadPrevented: beforeUnloadPrevented(),
      undoDisabled: screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled'),
      recoverySaves: save.mock.calls.length,
    }).toEqual(authorityBeforeFix)
  }, 10_000)

  it('fails closed when a mapped warning target is no longer enabled', async () => {
    const warning = testDoctorIssue({
      issueId: 'stale-android-shadow',
      ruleId: 'android.play.icon.no-outer-shadow',
      severity: 'warning',
      target: 'android',
      title: 'Stale Android shadow destination',
    })
    let reviewDecision: WarningReviewDecision | undefined
    const exporter = attemptExporterForTest(
      vi.fn(async (_project, options) => {
        options?.onIssues?.([warning])
        reviewDecision = await options?.reviewWarnings?.([warning])
        throw new DOMException('Cancelled.', 'AbortError')
      }),
    )
    const { service } = memoryRecovery()
    const { container } = render(<App exporter={exporter} recovery={service} />)
    await uploadSvg(container, 'fix-disabled-target')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include Android in Preview and Download' }))
    expect(screen.getByRole('button', { name: 'Preview iOS' })).toHaveAttribute('aria-pressed', 'true')
    // Let autosave confirm the project in persistent recovery so the leave warning is stable.
    await waitFor(() => expect(beforeUnloadPrevented()).toBe(false), { timeout: 3_000 })
    const authorityBeforeFix = {
      beforeUnloadPrevented: beforeUnloadPrevented(),
      undoDisabled: screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled'),
      enabledTargets: screen.getAllByRole('checkbox', { name: /in Preview and Download/ })
        .map((checkbox) => (checkbox as HTMLInputElement).checked),
    }

    await downloadZip()
    fireEvent.click(await screen.findByRole('button', { name: 'Fix: Stale Android shadow destination' }))

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Fix destination unavailable · follow Next action'))
    expect(reviewDecision).toEqual({ kind: 'cancel' })
    expect(screen.getByRole('button', { name: 'Preview iOS' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Stale Android shadow destination').closest('li')).toHaveFocus()
    expect({
      beforeUnloadPrevented: beforeUnloadPrevented(),
      undoDisabled: screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled'),
      enabledTargets: screen.getAllByRole('checkbox', { name: /in Preview and Download/ })
        .map((checkbox) => (checkbox as HTMLInputElement).checked),
    }).toEqual(authorityBeforeFix)
  }, 10_000)

  it('fails closed and restores Doctor item focus when the mapped control is missing', async () => {
    const warning = testDoctorIssue({
      issueId: 'missing-effect-control',
      ruleId: 'android.play.icon.no-outer-shadow',
      severity: 'warning',
      target: 'android',
      title: 'Missing Effect destination',
    })
    let reviewDecision: WarningReviewDecision | undefined
    const exporter = attemptExporterForTest(
      vi.fn(async (_project, options) => {
        options?.onIssues?.([warning])
        reviewDecision = await options?.reviewWarnings?.([warning])
        throw new DOMException('Cancelled.', 'AbortError')
      }),
    )
    const { service } = memoryRecovery()
    const { container } = render(<App exporter={exporter} recovery={service} />)
    await uploadSvg(container, 'fix-missing-control')
    const previewBeforeFix = screen.getByText('Preview · Android / Adaptive · Canvas')

    await downloadZip()
    const fix = await screen.findByRole('button', { name: 'Fix: Missing Effect destination' })
    screen.getByRole('group', { name: 'Effect' }).remove()
    fireEvent.click(fix)

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Fix destination unavailable · follow Next action'))
    expect(reviewDecision).toEqual({ kind: 'cancel' })
    expect(screen.getByText('Preview · Android / Adaptive · Canvas')).toBe(previewBeforeFix)
    expect(screen.getByText('Missing Effect destination').closest('li')).toHaveFocus()
  })

  it('uses the visible Preview Context as the narrow-layout Fix destination', async () => {
    stubNarrowLayout()
    let releaseAttemptCreation: (() => void) | undefined
    const attemptCreationGate = new Promise<void>((resolve) => { releaseAttemptCreation = resolve })
    const warning = testDoctorIssue({
      issueId: 'narrow-maskable-scale',
      ruleId: 'web.maskable.safe-zone',
      severity: 'warning',
      target: 'web',
      title: 'Narrow Web maskable destination',
    })
    const exporter = attemptExporterForTest(
      vi.fn(async (_project, options) => {
        options?.onIssues?.([warning])
        await options?.reviewWarnings?.([warning])
        throw new DOMException('Cancelled.', 'AbortError')
      }),
      attemptCreationGate,
    )
    const { service } = memoryRecovery()
    const { container } = render(<App exporter={exporter} recovery={service} />)
    await uploadSvg(container, 'fix-narrow-layout')
    await act(async () => {
      releaseAttemptCreation?.()
      await attemptCreationGate
    })
    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))

    await downloadZip()
    fireEvent.click(await screen.findByRole('button', { name: 'Fix: Narrow Web maskable destination' }))

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(
      'Fix · Web / Maskable / Foreground Scale · requires a window at least 900px wide; make the correction · Position X/Y is an alternative.',
    ))
    expect(screen.getByRole('button', { name: 'Preview Web' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('button', { name: 'Customize Web' })).not.toBeInTheDocument()
    expect(screen.getByText('Preview · Web / Maskable · Canvas')).toHaveFocus()
    expect(screen.queryByRole('group', { name: 'Web override scope' })).not.toBeInTheDocument()
  })

  it('cancels and aborts a pending warning review on unmount without downloading a late result', async () => {
    const warning = testDoctorIssue({
      issueId: 'review-unmount',
      severity: 'warning',
      title: 'Review before unmount',
    })
    let reviewDecision: WarningReviewDecision | undefined
    let signalWasAborted = false
    let releaseExport: (() => void) | undefined
    const releaseGate = new Promise<void>((resolve) => { releaseExport = resolve })
    const exportProject = vi.fn(async (_project, options) => {
      options?.onProgress?.('review')
      options?.onIssues?.([warning])
      reviewDecision = await options?.reviewWarnings?.([warning])
      signalWasAborted = options?.signal?.aborted ?? false
      await releaseGate
      return {
        filename: 'late-warning-review.zip',
        bytes: new Uint8Array([1]),
        report: {
          status: 'passed-with-warnings' as const,
          artifacts: [],
          issues: [{ ...warning, confirmation: { ...warning.confirmation!, acknowledged: true } }],
        },
      }
    })
    const exporter = attemptExporterForTest(exportProject)
    const { service } = memoryRecovery()
    const { container, unmount } = render(<App exporter={exporter} recovery={service} />)
    await uploadSvg(container, 'review-unmount')
    const download = mockZipDownload()

    await downloadZip()
    await screen.findByRole('button', { name: 'Review warning: Review before unmount' })
    unmount()

    await waitFor(() => expect(reviewDecision).toEqual({ kind: 'cancel' }))
    expect(signalWasAborted).toBe(true)
    await act(async () => {
      releaseExport?.()
      await exportProject.mock.results[0].value
    })
    expect(download).not.toHaveBeenCalled()
  })

  it('shows a failed Doctor result only after an export validation fails', async () => {
    const fixtureIssue: DoctorIssue = {
      ...testDoctorIssue({
        issueId: 'web:web.pwa.maskable.sizes',
        severity: 'error',
        title: 'Web maskable dimensions failed',
      }),
      ruleId: 'web.pwa.maskable.sizes',
      summary: 'Maskable icons must match the current Web fixture dimensions.',
      appliesTo: ['Web App Manifest maskable icons'],
      nextAction: 'Regenerate the affected Web maskable icon.',
      sourceDetails: [{
        sourceId: 'web-app-manifest-images',
        title: 'Web App Manifest image resources',
        sourceUrl: 'https://www.w3.org/TR/appmanifest/',
        locator: 'Image resources',
        documentVersion: '2025-09-03',
        checkedAt: '2026-07-18',
      }],
    }
    const exporter = attemptExporterForTest(
      vi.fn(async (_project, options) => {
        options?.onProgress?.('verify', 'web')
        throw new IconError('artifact.validation', 'Artifact validation failed.', {
          target: 'web',
          ruleId: 'web.pwa.maskable.sizes',
          artifactId: 'web-icon-192',
          path: 'icons/icon-192.png',
          doctorIssue: fixtureIssue,
        })
      }),
    )
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    const { container } = render(<App exporter={exporter} recovery={recovery} />)
    const input = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!input) throw new Error('SVG input is missing.')
    fireEvent.change(input, {
      target: { files: [{ name: 'failed.svg', type: 'image/svg+xml', size: svg.length, arrayBuffer: async () => new TextEncoder().encode(svg).buffer }] },
    })
    await expectCurrentUpload('failed')
    expect(await within(screen.getByRole('region', { name: 'Icon Doctor' })).findByText('No problems found so far · final check runs when you download')).toBeVisible()

    await downloadZip()

    expect(await screen.findByText('Artifact validation failed.')).toBeVisible()
    expect(screen.getByText('Export failed during ZIP verification')).toBeVisible()
    expect(screen.getByLabelText('Doctor issue counts')).toHaveTextContent('Error 1')
    expect(screen.getByLabelText('Web diagnostic')).toHaveTextContent('Error')
    expect(screen.getByLabelText('Android diagnostic')).toHaveTextContent('Stopped')
    expect(screen.getByLabelText('iOS diagnostic')).toHaveTextContent('Stopped')
    expect(screen.getByRole('region', { name: 'Web Doctor issues' })).toBeVisible()
    fireEvent.click(within(screen.getByRole('region', { name: 'Web Doctor issues' })).getByText('Technical details'))
    expect(screen.getByText('web · web.pwa.maskable.sizes')).toBeVisible()
    expect(screen.getByText('Web maskable dimensions failed')).toBeVisible()
    expect(screen.getByText(/Maskable icons must match/)).toBeVisible()
    expect(screen.getByText(/Web App Manifest image resources/)).toBeVisible()
    expect(screen.getByText(/Regenerate the affected Web maskable icon/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
    expect(screen.getByRole('heading', { name: 'Icon Doctor', level: 2 })).toHaveFocus()
  })

  it('copies serialized Doctor diagnostics without project or report data and catches clipboard failure', async () => {
    let releaseAttemptCreation: (() => void) | undefined
    const attemptCreationGate = new Promise<void>((resolve) => { releaseAttemptCreation = resolve })
    const exporter = attemptExporterForTest(
      vi.fn(async () => {
        throw new IconError('artifact.validation', 'Private-source validation failed.', {
          target: 'android',
          ruleId: 'android.test.rule',
          path: 'mipmap/icon.png',
        })
      }),
      attemptCreationGate,
    )
    const { service } = memoryRecovery()
    const { container } = render(<App exporter={exporter} recovery={service} />)
    await uploadSvg(container, 'private-project-source')
    await act(async () => {
      releaseAttemptCreation?.()
      await attemptCreationGate
    })
    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))
    await downloadZip()
    await screen.findByText('Export failed during validation')
    const writeText = vi.fn(async (payload: string) => { void payload })
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostics' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce())
    const payload = writeText.mock.calls[0][0]
    const parsed = JSON.parse(payload) as Record<string, unknown>
    expect(Object.keys(parsed)).toEqual(['schemaVersion', 'state', 'counts', 'issues'])
    expect(payload).toContain('android.test.rule')
    expect(payload).not.toContain('private-project-source')
    expect(payload).not.toContain('sourceSha256')
    expect(payload).not.toContain('recipeHash')
    expect(payload).not.toContain('artifacts": [')
    expect(screen.getByRole('status')).toHaveTextContent('project data excluded')

    writeText.mockRejectedValueOnce(new Error('Clipboard denied.'))
    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostics' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('could not be copied'))
  })

  it('opens a future project read-only even when recovery cache clearing fails', async () => {
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => { throw new Error('IndexedDB delete failed') }),
    } as unknown as typeof RecoveryService
    const futureBytes = packageZip({
      'project.json': new TextEncoder().encode(JSON.stringify({ schemaVersion: 12, name: 'Future project' })),
      'assets/source.svg': new TextEncoder().encode(svg),
    })
    const { container } = render(<App recovery={recovery} pwaRuntime={criticalUpdateRuntime()} />)
    const sourceInput = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!sourceInput) throw new Error('Source input is missing.')
    fireEvent.change(sourceInput, {
      target: { files: [{ name: 'current.svg', type: 'image/svg+xml', size: svg.length, arrayBuffer: async () => new TextEncoder().encode(svg).buffer }] },
    })
    await expectCurrentUpload('current')

    fireEvent.change(projectOpenInput(), {
      target: {
        files: [{
          name: 'future.icon-project',
          arrayBuffer: async () => futureBytes.slice().buffer,
        }],
      },
    })

    expect(await screen.findByRole('region', { name: 'Read-only project' })).toHaveTextContent('Future project')
    expect(screen.getByRole('button', { name: 'Extract assets' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('automatic recovery cache could not be cleared')
    expect(recovery.clear).toHaveBeenCalledOnce()
  })

  it('coalesces a foreground scale drag into one Undo and restores it with Redo', async () => {
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    const { container } = render(<App recovery={recovery} />)
    const sourceInput = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!sourceInput) throw new Error('Source input is missing.')
    fireEvent.change(sourceInput, {
      target: { files: [{ name: 'history.svg', type: 'image/svg+xml', size: svg.length, arrayBuffer: async () => new TextEncoder().encode(svg).buffer }] },
    })
    await expectCurrentUpload('history')

    const scale = screen.getByLabelText('Foreground scale')
    expect(screen.getByText('73%', { exact: true })).toBeVisible()
    fireEvent.pointerDown(scale)
    fireEvent.change(scale, { target: { value: '0.8' } })
    fireEvent.change(scale, { target: { value: '0.9' } })
    fireEvent.pointerUp(scale)

    expect(screen.getByText('90%', { exact: true })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByText('73%', { exact: true })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    expect(screen.getByText('90%', { exact: true })).toBeVisible()
  })

  it('exposes four native effect choices and commits one undoable foreground intent', async () => {
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    const { container } = render(<App recovery={recovery} />)
    const sourceInput = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!sourceInput) throw new Error('Source input is missing.')
    fireEvent.change(sourceInput, {
      target: { files: [{ name: 'effect.svg', type: 'image/svg+xml', size: svg.length, arrayBuffer: async () => new TextEncoder().encode(svg).buffer }] },
    })
    await expectCurrentUpload('effect')

    const group = screen.getByRole('group', { name: 'Effect' })
    const none = screen.getByRole('radio', { name: 'None' })
    const dropShadow = screen.getByRole('radio', { name: 'Drop Shadow' })
    expect(group).toContainElement(none)
    expect(within(group).getAllByRole('radio')).toHaveLength(4)
    expect(none).toBeChecked()
    openDoctorDetails()
    expect(screen.getByText('Foreground effect · None')).toBeVisible()

    fireEvent.click(dropShadow)
    expect(dropShadow).toBeChecked()
    expect(screen.getByRole('status')).toHaveTextContent('Foreground effect · Drop Shadow')
    expect(screen.getByText('Foreground effect · Drop Shadow · not applied to the Android monochrome icon')).toBeVisible()

    fireEvent.click(dropShadow)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(none).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    expect(dropShadow).toBeChecked()
  })

  it('rejects invalid UTF-8 SVG bytes without replacing the current project', async () => {
    let previewFails = false
    vi.stubGlobal('ImageData', class {
      readonly data: Uint8ClampedArray
      readonly width: number
      readonly height: number

      constructor(data: Uint8ClampedArray, width: number, height: number) {
        this.data = data
        this.width = width
        this.height = height
      }
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
      putImageData: () => {
        if (previewFails) throw new Error('Controlled preview failure.')
      },
    }) as never)
    const source = compiledText('A', sourceTextCatalog.list()[0].id)
    const project = createDefaultProject(source, { kind: 'text' })
    const recovery = {
      load: vi.fn(async () => ({
        mode: 'indexeddb' as const,
        project: { mode: 'editable' as const, project, fixtureDifferences: [] },
      })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    const { container } = render(<App recovery={recovery} />)
    const sourceInput = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!sourceInput) throw new Error('Source input is missing.')
    await screen.findByText(/Restored recovery snapshot/)
    expect(screen.getByLabelText('Current source')).toHaveTextContent('“A”')

    previewFails = true
    fireEvent.click(screen.getByRole('button', { name: 'Preview iOS' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Preview could not be rendered')

    fireEvent.change(sourceInput, {
      target: { files: [{ name: 'invalid.svg', type: 'image/svg+xml', size: 2, arrayBuffer: async () => Uint8Array.from([0xc3, 0x28]).buffer }] },
    })
    expect(await screen.findByRole('alert')).toHaveTextContent('valid UTF-8')
    expect(screen.getByLabelText('Current source')).toHaveTextContent('“A”')

    fireEvent.click(screen.getByRole('button', { name: 'Preview Web' }))
    expect(screen.getByRole('alert')).toHaveTextContent('valid UTF-8')
    expect(screen.getByLabelText('Current source')).toHaveTextContent('“A”')
  })

  it('commits a solid background color as one undoable shared recipe edit', async () => {
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    const { container } = render(<App recovery={recovery} />)
    const sourceInput = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!sourceInput) throw new Error('Source input is missing.')
    fireEvent.change(sourceInput, {
      target: { files: [{ name: 'background.svg', type: 'image/svg+xml', size: svg.length, arrayBuffer: async () => new TextEncoder().encode(svg).buffer }] },
    })
    await expectCurrentUpload('background')

    fireEvent.change(screen.getByLabelText('Background color'), { target: { value: '#ff0000' } })
    expect(screen.getByLabelText('Background hex value')).toHaveValue('#ff0000')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByLabelText('Background color')).toHaveValue('#0b6bd3')
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    expect(screen.getByLabelText('Background color')).toHaveValue('#ff0000')
  })

  it('switches to a linear gradient and keeps its controls undoable', async () => {
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    const { container } = render(<App recovery={recovery} />)
    const sourceInput = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!sourceInput) throw new Error('Source input is missing.')
    fireEvent.change(sourceInput, {
      target: { files: [{ name: 'gradient.svg', type: 'image/svg+xml', size: svg.length, arrayBuffer: async () => new TextEncoder().encode(svg).buffer }] },
    })
    await expectCurrentUpload('gradient')

    fireEvent.click(screen.getByRole('button', { name: 'Linear' }))
    expect(screen.getByLabelText('Gradient start hex value')).toHaveValue('#0b6bd3')
    expect(screen.getByLabelText('Gradient end hex value')).toHaveValue('#0b6bd3')
    fireEvent.change(screen.getByLabelText('Gradient end color'), { target: { value: '#0000ff' } })
    expect(screen.getByLabelText('Gradient end hex value')).toHaveValue('#0000ff')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByLabelText('Gradient end color')).toHaveValue('#0b6bd3')
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    expect(screen.getByLabelText('Gradient end color')).toHaveValue('#0000ff')
  })

  it('enters an exact foreground scale through the paired numeric control', async () => {
    const { container } = render(<App recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'exact-scale')

    const slider = screen.getByRole('slider', { name: 'Foreground scale' })
    const numeric = screen.getByRole('spinbutton', { name: 'Foreground scale exact value' })
    expect(numeric).toHaveValue('73')

    fireEvent.focus(numeric)
    fireEvent.change(numeric, { target: { value: '72' } })

    expect(slider).toHaveValue('0.72')
    expect(screen.getByText('72%', { exact: true })).toBeVisible()
  })

  it('pairs every applicable foreground and gradient range with an exact numeric control', async () => {
    const { container } = render(<App recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'paired-controls')

    for (const name of [
      'Foreground scale exact value',
      'Foreground position X exact value',
      'Foreground position Y exact value',
      'Foreground padding exact value',
    ]) {
      expect(screen.getByRole('spinbutton', { name })).toBeVisible()
    }

    fireEvent.click(screen.getByRole('button', { name: 'Linear' }))
    expect(screen.getByRole('spinbutton', { name: 'Gradient angle exact value' })).toBeVisible()
  })

  it('rejects an out-of-range numeric draft without changing the project', async () => {
    const { container } = render(<App recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'invalid-range')
    const slider = screen.getByRole('slider', { name: 'Foreground scale' })
    const numeric = screen.getByRole('spinbutton', { name: 'Foreground scale exact value' })
    const canonical = slider.getAttribute('value')

    fireEvent.focus(numeric)
    fireEvent.change(numeric, { target: { value: '151' } })

    expect(slider).toHaveAttribute('value', canonical)
    expect(numeric).toHaveValue('151')
    expect(numeric).toHaveAttribute('aria-invalid', 'true')
    expect(numeric).toHaveAccessibleDescription('Foreground scale accepts 25 to 150% in 1% steps.')

    fireEvent.blur(numeric)
    expect(numeric).toHaveValue('73')
    expect(numeric).toHaveAttribute('aria-invalid', 'false')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('Foreground scale unchanged')
  })

  it('explains incomplete, non-numeric, non-finite, and off-step drafts without changing Preview intent', async () => {
    const { container } = render(<App recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'invalid-drafts')
    const slider = screen.getByRole('slider', { name: 'Foreground scale' })
    const numeric = screen.getByRole('spinbutton', { name: 'Foreground scale exact value' })
    const canonical = slider.getAttribute('value')

    fireEvent.focus(numeric)
    for (const [draft, message] of [
      ['', 'Enter a complete value for Foreground scale.'],
      ['-', 'Enter a complete value for Foreground scale.'],
      ['not-a-number', 'Foreground scale requires a numeric value.'],
      ['1e309', 'Foreground scale requires a finite value.'],
      ['72.5', 'Foreground scale uses 1% steps; 72.5% is not supported.'],
    ] as const) {
      fireEvent.change(numeric, { target: { value: draft } })
      expect(numeric).toHaveAccessibleDescription(message)
      expect(slider).toHaveAttribute('value', canonical)
    }
  })

  it('coalesces every valid change in one numeric focus session into one Undo step', async () => {
    const { service, save } = memoryRecovery()
    const { container } = render(<App recovery={service} />)
    await uploadSvg(container, 'numeric-history')
    await waitFor(() => expect(save).toHaveBeenCalled())
    save.mockClear()
    const numeric = screen.getByRole('spinbutton', { name: 'Foreground scale exact value' })

    fireEvent.focus(numeric)
    fireEvent.change(numeric, { target: { value: '72' } })
    fireEvent.change(numeric, { target: { value: '80' } })
    fireEvent.keyDown(numeric, { key: 'Enter' })

    expect(numeric).toHaveValue('80')
    await waitFor(() => expect(save).toHaveBeenCalled())
    expect((save.mock.calls.at(-1)?.[0] as ProjectDocument).recipe.foreground.scale).toBe(0.8)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(numeric).toHaveValue('73')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    expect(numeric).toHaveValue('80')
  })

  it('restores the focus-entry project on Escape without creating history', async () => {
    const { service, save } = memoryRecovery()
    const { container } = render(<App recovery={service} />)
    await uploadSvg(container, 'numeric-escape')
    await waitFor(() => expect(save).toHaveBeenCalled())
    save.mockClear()
    const slider = screen.getByRole('slider', { name: 'Foreground scale' })
    const numeric = screen.getByRole('spinbutton', { name: 'Foreground scale exact value' })
    const canonical = slider.getAttribute('value')

    fireEvent.focus(numeric)
    fireEvent.change(numeric, { target: { value: '72' } })
    expect(slider).toHaveValue('0.72')
    await new Promise((resolve) => setTimeout(resolve, 750))
    expect(save).not.toHaveBeenCalled()
    fireEvent.keyDown(numeric, { key: 'Escape' })

    expect(slider).toHaveAttribute('value', canonical)
    expect(numeric).toHaveValue('73')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('Foreground scale restored')
    await new Promise((resolve) => setTimeout(resolve, 750))
    expect(save).not.toHaveBeenCalled()
  })

  it('supports Arrow Up and Arrow Down as one-step numeric edits', async () => {
    const { container } = render(<App recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'numeric-arrows')
    const numeric = screen.getByRole('spinbutton', { name: 'Foreground scale exact value' })

    fireEvent.focus(numeric)
    fireEvent.change(numeric, { target: { value: '72' } })
    fireEvent.keyDown(numeric, { key: 'ArrowUp' })
    expect(numeric).toHaveValue('73')
    expect(screen.getByRole('slider', { name: 'Foreground scale' })).toHaveValue('0.73')
    fireEvent.keyDown(numeric, { key: 'ArrowDown' })
    expect(numeric).toHaveValue('72')
    fireEvent.keyDown(numeric, { key: 'Enter' })

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(numeric).toHaveValue('73')
  })

  it('stores path-only Trim, position, and padding as undoable framing edits', async () => {
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    const { container } = render(<App recovery={recovery} />)
    const sourceInput = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!sourceInput) throw new Error('Source input is missing.')
    fireEvent.change(sourceInput, {
      target: { files: [{ name: 'framing.svg', type: 'image/svg+xml', size: svg.length, arrayBuffer: async () => new TextEncoder().encode(svg).buffer }] },
    })
    await expectCurrentUpload('framing')
    const trim = screen.getByLabelText('Trim transparent edges')
    expect(trim).toBeEnabled()
    fireEvent.click(trim)
    expect(trim).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(trim).not.toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    expect(trim).toBeChecked()

    fireEvent.change(screen.getByLabelText('Position X'), { target: { value: '0.25' } })
    fireEvent.change(screen.getByLabelText('Padding'), { target: { value: '0.1' } })
    expect(screen.getByText('+25%', { exact: true })).toBeVisible()
    expect(screen.getByText('10%', { exact: true })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByLabelText('Padding')).toHaveValue('0')
    expect(screen.getByText('+25%', { exact: true })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByLabelText('Position X')).toHaveValue('0')
  })

  it('keeps Trim disabled when a path-only source has no visible filled region', async () => {
    const recovery = {
      load: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      save: vi.fn(async () => ({ mode: 'indexeddb' as const })),
      clear: vi.fn(async () => {}),
    } as unknown as typeof RecoveryService
    const { container } = render(<App recovery={recovery} />)
    const sourceInput = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!sourceInput) throw new Error('Source input is missing.')
    const emptySvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0L10 10"/></svg>'
    fireEvent.change(sourceInput, {
      target: {
        files: [{
          name: 'empty.svg',
          type: 'image/svg+xml',
          size: emptySvg.length,
          arrayBuffer: async () => new TextEncoder().encode(emptySvg).buffer,
        }],
      },
    })
    await expectCurrentUpload('empty')
    expect(screen.getByLabelText('Trim transparent edges')).toBeDisabled()
  })

  it('does not downgrade a canonical geometry failure to safe SVG', async () => {
    const { save, service } = memoryRecovery()
    const { container } = render(<App recovery={service} />)
    await uploadSvg(container, 'current')
    await waitFor(() => expect(save).toHaveBeenCalled())

    const restorePathKit = setPathKitFactoryForTests(async () => {
      throw new Error('simulated WASM load failure')
    })
    try {
      const sourceInput = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
      if (!sourceInput) throw new Error('Source input is missing.')
      fireEvent.change(sourceInput, {
        target: {
          files: [{
            name: 'replacement.svg',
            type: 'image/svg+xml',
            size: svg.length,
            arrayBuffer: async () => new TextEncoder().encode(svg).buffer,
          }],
        },
      })
      expect(await screen.findByText('Canonical SVG path geometry is unavailable.')).toBeVisible()
      expect(currentSourceSummary()).toHaveTextContent(/Upload.*current.*1 paths/)
      expect(screen.queryByText(/safe SVG uses raster platform fallback/)).not.toBeInTheDocument()
    } finally {
      restorePathKit()
    }
  })

  it('preserves the current source when empty vector replacement conflicts with Trim intent', async () => {
    const { container } = render(<App recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'current')
    const trim = screen.getByLabelText('Trim transparent edges')
    fireEvent.click(trim)
    expect(trim).toBeChecked()

    const sourceInput = container.querySelector<HTMLInputElement>('input[accept^=".svg"]')
    if (!sourceInput) throw new Error('Source input is missing.')
    const emptySvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0L10 10"/></svg>'
    fireEvent.change(sourceInput, {
      target: {
        files: [{
          name: 'empty.svg',
          type: 'image/svg+xml',
          size: emptySvg.length,
          arrayBuffer: async () => new TextEncoder().encode(emptySvg).buffer,
        }],
      },
    })
    expect(await screen.findByText(/Turn off Trim in every customized target/)).toBeVisible()
    expect(currentSourceSummary()).toHaveTextContent(/Upload.*current.*1 paths/)
    expect(trim).toBeChecked()
    expect(trim).toBeEnabled()
  })

  it('reconciles roving focus when a same-attempt failure revision removes the focused entry', async () => {
    const initialManifest = testDeliveryManifest('delivery-attempt-review-revision')
    const failedManifest: DeliveryManifestRevision = {
      ...initialManifest,
      revision: initialManifest.revision + 1,
      isFinal: false,
      targets: [{
        target: 'web',
        status: 'failed',
        failure: { phase: 'render', code: 'test.render-failed' },
      }],
      entries: [],
    }
    let attemptOptions: Parameters<(typeof ExportService)['createAttempt']>[1] | undefined
    const preparing = new Promise<never>(() => {})
    const attempt = {
      attemptId: initialManifest.attemptId,
      projectIdentity: 'project-review-revision',
      dependencies: {},
      manifest: initialManifest,
      ...attemptGalleryCapabilitiesForTest(initialManifest, preparing),
      prepare: vi.fn(() => preparing),
      finalize: vi.fn(),
      cancel: vi.fn(),
      readArtifactBytes: vi.fn(),
    }
    const exporter = {
      createAttempt: vi.fn(async (_project, options) => {
        attemptOptions = options
        return attempt
      }),
      exportProject: vi.fn(),
    } as unknown as typeof ExportService
    const { container } = render(<App exporter={exporter} recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'review-revision')

    await waitFor(() => expect(screen.getByRole('region', { name: 'Generated files' })).toHaveAttribute('data-gallery-phase', 'preparing'))
    fireEvent.click(screen.getByRole('button', { name: 'Review files, then download' }))
    const review = await screen.findByRole('dialog', { name: 'Download Review' })
    expect(review.querySelector('[data-review-phase]')).toHaveAttribute('data-review-phase', 'preparing')
    expect(within(review).queryByRole('button', { name: 'Confirm & Download' })).not.toBeInTheDocument()
    const entry = within(review).getByRole('treeitem', { name: 'web/icons/test-icon.png' })
    entry.focus()
    expect(entry).toHaveAttribute('tabindex', '0')

    act(() => { attemptOptions?.onManifest?.(failedManifest) })

    await waitFor(() => {
      const treeItems = within(review).getAllByRole('treeitem')
      expect(treeItems.filter((item) => item.tabIndex === 0)).toHaveLength(1)
    })
    const failedGroup = within(review).getByRole('treeitem', { name: 'web · Failed · 0 files' })
    expect(failedGroup).toHaveAttribute('tabindex', '0')
    expect(failedGroup).not.toHaveAttribute('aria-expanded')
    expect(failedGroup).toHaveFocus()
  })

  it('implements hierarchical Right and Left Arrow navigation in the Download Review tree', async () => {
    const exporter = attemptExporterForTest(vi.fn(async () => ({
      filename: 'tree-navigation.zip',
      bytes: new Uint8Array([1]),
      report: { status: 'passed', artifacts: [], issues: [] },
    })))
    const { container } = render(<App exporter={exporter} recovery={memoryRecovery().service} />)
    await uploadSvg(container, 'tree-navigation')

    const review = await openPreparedDownloadReview()
    const tree = within(review).getByRole('tree', { name: 'Delivery Manifest files' })
    const group = within(review).getByRole('treeitem', { name: 'web · Ready · 1 files' })
    const entry = within(review).getByRole('treeitem', { name: 'web/icons/test-icon.png' })

    group.focus()
    fireEvent.keyDown(tree, { key: 'ArrowRight' })
    expect(entry).toHaveFocus()
    fireEvent.keyDown(tree, { key: 'ArrowLeft' })
    expect(group).toHaveFocus()
  })

  it('moves focus from an automatically dismissed Review to the critical-update notice', async () => {
    const exportProject = vi.fn((_project, options) => new Promise<never>((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => {
        reject(new DOMException('Critical update.', 'AbortError'))
      }, { once: true })
    }))
    const exporter = attemptExporterForTest(exportProject)
    const { service } = memoryRecovery()
    const clearRuntime = testPwaRuntime()
    const view = render(<App exporter={exporter} recovery={service} pwaRuntime={clearRuntime} />)
    await uploadSvg(view.container, 'critical-review-focus')

    const review = await openPreparedDownloadReview()
    const entry = within(review).getByRole('treeitem', { name: 'web/icons/test-icon.png' })
    entry.focus()
    expect(entry).toHaveFocus()

    view.rerender(<App exporter={exporter} recovery={service} pwaRuntime={criticalUpdateRuntime()} />)

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Download Review' })).not.toBeInTheDocument())
    expect(screen.getByRole('alert', { name: 'Critical update required' })).toHaveFocus()
  })

  it('opens a read-only Manifest review without finalizing before its explicit confirmation', async () => {
    const exportProject = vi.fn(async () => ({
      filename: 'review.zip',
      bytes: new Uint8Array([1, 2, 3]),
      report: { status: 'passed', artifacts: [], issues: [] },
    }))
    const exporter = attemptExporterForTest(exportProject)
    const { container } = render(<App exporter={exporter} />)
    await uploadSvg(container, 'review-source')
    mockZipDownload()

    const review = await openPreparedDownloadReview()
    expect(exporter.createAttempt).toHaveBeenCalledOnce()
    expect(exportProject).not.toHaveBeenCalled()
    expect(within(review).getByRole('button', { name: 'Confirm & Download' })).toBeEnabled()
    expect(within(review).getByRole('tree', { name: 'Delivery Manifest files' })).toHaveTextContent('web')
    expect(within(review).getByRole('treeitem', { name: 'web/icons/test-icon.png' })).toHaveAttribute('aria-selected', 'true')
    expect(within(review).getByText('image/png')).toBeVisible()
    expect(within(review).getByText('4 bytes')).toBeVisible()
    expect(within(review).getByText('b'.repeat(64))).toBeVisible()
    expect(within(review).queryByRole('button', { name: /download.*test-icon/i })).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Download Review' })).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.queryByRole('dialog', { name: 'Download Review' })).not.toBeInTheDocument()
    await waitFor(() => expect(exporter.createAttempt).toHaveBeenCalledTimes(3))
  })

  it('speaks foreground slider values as percentages and explains the shared recipe (#328)', async () => {
    const { container } = render(<App />)
    await uploadSvg(container, 'slider-valuetext')
    expect(screen.getByRole('slider', { name: 'Foreground scale' })).toHaveAttribute('aria-valuetext', '73%')
    expect(screen.getByRole('slider', { name: 'Position X' })).toHaveAttribute('aria-valuetext', '0%')
    const foreground = container.querySelector<HTMLElement>('[data-workbench-section="foreground"]')
    expect(foreground).toHaveTextContent('Shared by all platforms')
    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    expect(foreground).toHaveTextContent('所有平台共用')
  })

  it('explains a rejected Open Project file and points to Upload image (#326)', async () => {
    render(<App />)
    fireEvent.change(projectOpenInput(), {
      target: { files: [{ name: 'app-logo.png', arrayBuffer: async () => new ArrayBuffer(8) }] },
    })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(
      'That file is not an Icon project (.icon-project) · to use an image, choose Upload image',
    ))
    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    expect(screen.getByRole('status')).toHaveTextContent('这不是 Icon 项目文件（.icon-project）· 如需使用图片，请点「上传图像」')
    expect(document.body.textContent).not.toContain('Choose a file with the .icon-project extension.')
  })

  it('explains Icon Doctor in plain language and keeps technical facts collapsed (#323)', async () => {
    const clearIssue = testDoctorIssue({
      issueId: 'ios-clear-info',
      ruleId: 'ios.appicon.clear-system-derived',
      severity: 'error',
      target: 'ios',
      title: 'Clear appearance is system-derived',
    })
    const exporter = attemptExporterForTest(
      vi.fn(async () => {
        throw new IconError('ios.appicon.validation', 'iOS validation failed.', { doctorIssue: clearIssue })
      }),
    )
    const { service } = memoryRecovery()
    const { container } = render(<App exporter={exporter} recovery={service} />)
    await uploadSvg(container, 'doctor-plain')
    const doctor = screen.getByRole('region', { name: 'Icon Doctor' })
    expect(await within(doctor).findByText('No problems found so far · final check runs when you download')).toBeVisible()
    expect(within(doctor).queryByText('Ready to validate')).not.toBeInTheDocument()

    await downloadZip()

    const card = await waitFor(() => {
      const issue = container.querySelector<HTMLElement>('[data-doctor-issue="ios-clear-info"]')
      if (!issue) throw new Error('iOS Clear issue is missing.')
      return issue
    })
    expect(within(card).getByText('Clear appearance is system-derived')).toBeVisible()
    expect(within(card).getByText(/Nothing to fix\. iOS builds the Clear appearance from your icon/)).toBeVisible()
    expect(within(card).getByText('ios · ios.appicon.clear-system-derived')).not.toBeVisible()
    fireEvent.click(within(card).getByText('Technical details'))
    expect(within(card).getByText('ios · ios.appicon.clear-system-derived')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    expect(within(card).getByText('iOS 会自动生成 Clear 外观')).toBeVisible()
  })

  it('reads the empty-state platform status as not checked yet, not as unselected (#319)', () => {
    render(<App />)
    expect(screen.getAllByText('Not checked yet').length).toBeGreaterThanOrEqual(3)
    expect(screen.queryByText('Not checked', { exact: true })).not.toBeInTheDocument()
  })

  it('explains the calibration lines in plain words and keeps a short Doctor label in the dock (#328)', async () => {
    const exporter = attemptExporterForTest(vi.fn(async () => ({})))
    const { container } = render(<App exporter={exporter} />)
    await uploadSvg(container, 'plain-legend')
    expect(screen.getByText('Solid line · what launchers show (72dp)')).toBeVisible()
    expect(screen.getByText('Dashed line · keep your logo inside (66dp)')).toBeVisible()
    const dockDoctor = await screen.findByRole('button', { name: 'Icon Doctor · No problems found so far · final check runs when you download' })
    expect(dockDoctor.querySelector('[data-status]')).toHaveAttribute('data-status', 'No problems so far')
    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    expect(screen.getByText('虚线 · 标志请放在这里面（66dp）')).toBeVisible()
  })

  it('lets Icon Doctor details collapse again and reports a clean pre-check (#328)', async () => {
    const exporter = attemptExporterForTest(vi.fn(async () => ({})))
    const { container } = render(<App exporter={exporter} />)
    await uploadSvg(container, 'doctor-toggle')
    const doctor = screen.getByRole('region', { name: 'Icon Doctor' })
    expect(await within(doctor).findByText('No problems found so far · final check runs when you download')).toBeVisible()
    fireEvent.click(within(doctor).getByRole('button', { name: 'Show details' }))
    const hide = within(doctor).getByRole('button', { name: 'Hide details' })
    expect(hide).toBeEnabled()
    expect(hide).toHaveAttribute('aria-expanded', 'true')
    expect(within(doctor).getByText(/Download checks every platform first/)).toBeVisible()
    fireEvent.click(hide)
    expect(within(doctor).getByRole('button', { name: 'Show details' })).toHaveAttribute('aria-expanded', 'false')
    expect(within(doctor).queryByText(/Download checks every platform first/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    expect(within(screen.getByRole('region', { name: 'Icon 医生' })).getByText('目前未发现问题 · 下载时做最终检查')).toBeVisible()
  })

  it('keeps internal contract jargon off the Workbench surface in English and Chinese (#295)', async () => {
    const { container } = render(<App />)
    await uploadSvg(container, 'plain-copy')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeEnabled())
    await waitFor(() => expect(screen.getByRole('region', { name: 'Quick check' })).toHaveTextContent(/No issues found|issue/i))
    expect(container.textContent).not.toMatch(/snapshot-bound|readiness authority|fixture|attempt|Manifest revision|immutable|canonical/i)
    fireEvent.click(screen.getByRole('button', { name: '中文' }))
    expect(container.textContent).not.toMatch(/权威|编译尝试|不可变|清单修订|fixture/i)
    expect(container.textContent).not.toMatch(/Icon Doctor/)
  })

  it('shows the new-project default targets, disabled, before a source exists (#291)', () => {
    render(<App />)
    const switches = screen.getAllByRole('checkbox', { name: / in Preview and Download$/ })
    expect(switches.map((control) => (control as HTMLInputElement).checked)).toEqual([true, true, true, false, false])
    for (const control of switches) expect(control).toBeDisabled()
  })

  it('keeps Download available while a Text draft is unapplied (#291)', async () => {
    const { container } = render(<App />)
    await uploadSvg(container, 'text-draft-download')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeEnabled())
    fireEvent.click(screen.getByRole('tab', { name: 'Text' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Text' }), { target: { value: 'DRAFT' } })
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
  })

  it('offers a single header Help entry (#291)', () => {
    render(<App />)
    expect(screen.getAllByRole('button', { name: /keyboard shortcuts/i })).toHaveLength(1)
  })

  it('shows Scenario Gallery target chips only for targets that have scenarios (#291)', async () => {
    const { container } = render(<App />)
    await uploadSvg(container, 'scenario-chips')
    const gallery = screen.getByRole('region', { name: 'Scenario preview' })
    const chips = within(within(gallery).getByRole('group', { name: 'Targets' })).getAllByRole('button')
    expect(chips.map((chip) => chip.textContent)).toEqual(['Android', 'iOS', 'Web', 'macOS'])
  })

  it('opens a bilingual modal Help surface, traps focus, and closes explicitly', async () => {
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('Linux x86_64')
    render(<App />)

    const help = screen.getByRole('button', { name: 'Keyboard shortcuts' })
    help.focus()
    fireEvent.click(help)

    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(within(dialog).getByRole('button', { name: 'Close keyboard shortcuts' })).toHaveFocus()
    expect(within(dialog).getByText('Ctrl+S')).toBeVisible()
    expect(within(dialog).getByText('Ctrl+Shift+Z')).toBeVisible()
    expect(within(dialog).getAllByText('Not assigned')).toHaveLength(7)
    fireEvent.click(dialog)
    expect(dialog).toBeVisible()

    fireEvent.keyDown(dialog, { key: 'Tab' })
    expect(within(dialog).getByRole('button', { name: 'Close keyboard shortcuts' })).toHaveFocus()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).not.toBeInTheDocument()
    await waitFor(() => expect(help).toHaveFocus())

    const locale = screen.getByRole('button', { name: '中文' })
    fireEvent.click(locale)
    locale.focus()
    fireEvent.keyDown(window, { key: '?', shiftKey: true })
    const localizedDialog = screen.getByRole('dialog', { name: '键盘快捷键' })
    expect(localizedDialog).toBeVisible()
    expect(screen.getByText('可见控件与键盘快捷键使用同一组受保护的工作台命令。')).toBeVisible()
    expect(localizedDialog.parentElement).not.toBeNull()
    fireEvent.click(localizedDialog.parentElement!)
    expect(screen.queryByRole('dialog', { name: '键盘快捷键' })).not.toBeInTheDocument()
    await waitFor(() => expect(locale).toHaveFocus())
  })

  it('dispatches visible and keyboard project commands once while preserving native text editing', async () => {
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('Linux x86_64')
    // Isolated recovery: the real autosave also calls saveIconProject ~700 ms after the upload,
    // which would race the explicit-save call count asserted below.
    const { container } = render(<App exporter={attemptExporterForTest(vi.fn())} recovery={memoryRecovery().service} />)
    const downloadClick = mockZipDownload()

    const disabledUndo = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true })
    act(() => window.dispatchEvent(disabledUndo))
    expect(disabledUndo.defaultPrevented).toBe(true)
    expect(screen.getByRole('status')).toHaveTextContent('Keyboard command is currently unavailable')

    await uploadSvg(container, 'command-dispatch')
    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))
    const saveIconProject = iconProject.saveIconProject
    let releaseSave!: () => void
    const saveGate = new Promise<void>((resolve) => { releaseSave = resolve })
    vi.spyOn(iconProject, 'saveIconProject').mockImplementationOnce(async (...args) => {
      await saveGate
      return saveIconProject(...args)
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save Project' }))
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Saving project · verifying round trip')
    })
    const busySave = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true })
    await act(async () => {
      window.dispatchEvent(busySave)
    })
    expect(busySave.defaultPrevented).toBe(true)
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Keyboard command blocked while the Workbench is busy')
    })
    expect(iconProject.saveIconProject).toHaveBeenCalledTimes(1)
    await act(async () => { releaseSave() })
    await waitFor(() => expect(downloadClick).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save Project' })).toBeEnabled())

    const saveShortcut = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true })
    window.dispatchEvent(saveShortcut)
    expect(saveShortcut.defaultPrevented).toBe(true)
    await waitFor(() => expect(downloadClick).toHaveBeenCalledTimes(2))

    fireEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }))
    const dialogSave = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true })
    act(() => window.dispatchEvent(dialogSave))
    expect(dialogSave.defaultPrevented).toBe(true)
    expect(screen.getByRole('status')).toHaveTextContent('Keyboard command blocked while a dialog is open')
    expect(downloadClick).toHaveBeenCalledTimes(2)
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Keyboard shortcuts' }), { key: 'Escape' })

    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled())
    const undoShortcut = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true })
    act(() => window.dispatchEvent(undoShortcut))
    expect(undoShortcut.defaultPrevented).toBe(true)
    expect(screen.getByRole('status')).toHaveTextContent('Undid project edit')

    fireEvent.click(screen.getByRole('tab', { name: 'Text' }))
    const text = screen.getByRole('textbox', { name: 'Text' })
    text.focus()
    const nativeUndo = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true, bubbles: true })
    text.dispatchEvent(nativeUndo)
    expect(nativeUndo.defaultPrevented).toBe(false)

    for (const event of [
      new KeyboardEvent('keydown', { key: 's', ctrlKey: true, altKey: true, cancelable: true }),
      new KeyboardEvent('keydown', { key: 's', ctrlKey: true, metaKey: true, cancelable: true }),
      new KeyboardEvent('keydown', { key: '\uFF53', ctrlKey: true, cancelable: true }),
      new KeyboardEvent('keydown', { key: 's', ctrlKey: true, repeat: true, cancelable: true }),
      new KeyboardEvent('keydown', { key: 's', ctrlKey: true, isComposing: true, cancelable: true }),
    ]) {
      window.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(false)
    }
    expect(downloadClick).toHaveBeenCalledTimes(2)
  })

  it('keeps Compare and Preview Context command payloads identical across visible and arrow-key controls', async () => {
    stubDesktopCompareLayout()
    const { container } = render(<App />)
    await uploadSvg(container, 'command-payload-parity')

    fireEvent.click(screen.getByRole('button', { name: 'Compare' }))
    expect(screen.getByRole('button', { name: 'Exit compare' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Update baseline' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Foreground scale'), { target: { value: '0.9' } })
    expect(screen.getByRole('button', { name: 'Update baseline' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Update baseline' }))
    expect(screen.getByRole('button', { name: 'Update baseline' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Exit compare' }))
    expect(screen.getByRole('button', { name: 'Compare' })).toBeVisible()

    const android = screen.getByRole('button', { name: 'Preview Android' })
    const ios = screen.getByRole('button', { name: 'Preview iOS' })
    fireEvent.click(ios)
    expect(ios).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(android)
    android.focus()
    fireEvent.keyDown(android, { key: 'ArrowRight' })
    expect(ios).toHaveAttribute('aria-pressed', 'true')
    expect(ios).toHaveFocus()

    const gallery = screen.getByRole('region', { name: 'Scenario preview' })
    const selector = within(gallery).getByRole('radiogroup', { name: 'Preview scenarios' })
    const adaptive = within(selector).getByRole('radio', { name: /Android · Adaptive/ })
    const maskable = within(selector).getByRole('radio', { name: /Web · maskable PWA/ })
    fireEvent.click(maskable)
    expect(maskable).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(adaptive)
    adaptive.focus()
    fireEvent.keyDown(adaptive, { key: 'End' })
    expect(maskable).toHaveAttribute('aria-checked', 'true')
    expect(maskable).toHaveFocus()
  })

  it('keeps Doctor reveal-only and Download Review reveal-current-only', async () => {
    let releaseAttemptCreation: (() => void) | undefined
    const attemptCreationGate = new Promise<void>((resolve) => { releaseAttemptCreation = resolve })
    const attemptId = 'command-review-attempt'
    const manifest = testDeliveryManifest(attemptId)
    const warning = testDoctorIssue({
      issueId: 'command-warning',
      severity: 'warning',
      title: 'Command warning remains unreviewed',
    })
    const originalConfirmation = warning.confirmation
    const prepare = vi.fn(async () => ({ manifest, issues: [warning] }))
    let reviewDecision: WarningReviewDecision | undefined
    const finalize = vi.fn(async (options = {}) => {
      reviewDecision = await options.reviewWarnings?.([warning])
      throw new DOMException('Test keeps warning review pending.', 'AbortError')
    })
    const attempt: DeliveryCompilationAttempt = {
      attemptId,
      projectIdentity: 'command-project',
      dependencies: {} as DeliveryCompilationAttempt['dependencies'],
      manifest,
      ...attemptGalleryCapabilitiesForTest(manifest),
      prepare,
      finalize,
      cancel: vi.fn(),
      readArtifactBytes: vi.fn(),
    }
    const createAttempt = vi.fn(async (_project: ProjectDocument, options = {}) => {
        await attemptCreationGate
        ;(options as Parameters<(typeof ExportService)['createAttempt']>[1])?.onManifest?.(manifest)
        return attempt
      })
    const exporter = {
      createAttempt,
      exportProject: vi.fn(),
    } as unknown as typeof ExportService
    const { container } = render(<App exporter={exporter} />)

    fireEvent.click(within(screen.getByRole('region', { name: 'Icon Doctor' })).getByRole('button', { name: 'Show details' }))
    expect(screen.getByRole('heading', { name: 'Icon Doctor', level: 2 })).toHaveFocus()
    expect(exporter.createAttempt).not.toHaveBeenCalled()

    await uploadSvg(container, 'command-review')
    await waitFor(() => expect(createAttempt).toHaveBeenCalledOnce())
    const gallery = await screen.findByRole('region', { name: 'Generated files' })
    expect(gallery).toHaveAttribute('data-gallery-phase', 'preparing')
    await act(async () => {
      releaseAttemptCreation?.()
      await attemptCreationGate
    })
    await waitFor(() => expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared'))
    await openPreparedDownloadReview()
    await waitFor(() => expect(prepare).toHaveBeenCalledOnce())
    prepare.mockClear()
    createAttempt.mockClear()

    fireEvent.click(screen.getByRole('button', { name: 'Open Download Review' }))
    expect(screen.getByRole('heading', { name: 'Download Review', level: 2 })).toHaveFocus()
    expect(createAttempt).not.toHaveBeenCalled()
    expect(prepare).not.toHaveBeenCalled()
    expect(finalize).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Download' }))
    await waitFor(() => expect(finalize).toHaveBeenCalledOnce())
    expect(screen.getByRole('button', { name: 'Review warning: Command warning remains unreviewed' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Continue & Download' })).toBeDisabled()
    expect(warning.confirmation).toBe(originalConfirmation)
    expect(warning.confirmation?.acknowledged).toBe(false)
    expect(reviewDecision).toBeUndefined()
  })
})
