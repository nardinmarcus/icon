import { canonicalJson } from '../core/canonical-json'
import { IconError } from '../core/IconError'
import { isolateProject } from '../model/project'
import type { ProjectDocument, Target } from '../model/types'
import { validateManifestArtifactGraph } from '../diagnostics/validate-artifacts'
import { createDoctorReport, type DoctorReport } from '../diagnostics/report'
import {
  acknowledgeDoctorWarnings,
  doctorIssueFromError,
  evaluateManifestDoctorIssues,
  type DoctorIssue,
} from '../diagnostics/issues'
import { androidAdapter } from '../platforms/android/adapter'
import { iosAdapter } from '../platforms/ios/adapter'
import { webAdapter } from '../platforms/web/adapter'
import { macosPlatformAdapter } from '../platforms/macos/platform-adapter'
import { verifyFormalMacosFixtureIntegrity } from '../platforms/macos/formal-fixture'
import { windowsWin32PlatformAdapter } from '../platforms/windows-win32/platform-adapter'
import { verifyFormalWindowsWin32FixtureIntegrity } from '../platforms/windows-win32/formal-fixture'
import { fixtureCatalog } from '../platforms/fixtures'
import type { FixtureIntegrityResult } from '../platforms/fixtures'
import { resolveTargetDeliveryPlan, type TargetDeliveryPlan } from '../platforms/delivery-plan'
import {
  isSupportedTarget,
  orderSupportedTargets,
  supportedTargetRegistry,
  supportedTargetRegistryDeclaration,
  supportedTargets,
} from '../platforms/supported-targets'
import { verifyForegroundEffectsFixture } from '../render/effects'
import {
  createDeliveryAttemptDiagnostics,
  resetArtifactGalleryPreviewPaintHandshake,
  type DeliveryAttemptDiagnostics,
  type DeliveryAttemptDiagnosticsSnapshot,
  type DeliveryRenderObservation,
  waitForArtifactGalleryPreviewPaintHandshake,
  waitForArtifactGalleryTargetHold,
} from '../performance/metrics'
import { sourceExampleCatalog } from '../source-examples/catalog'
import {
  artifactArchivePath,
  assertArtifactPath,
  isPlatformArtifact,
  sha256Hex,
  textBytes,
  type CompilerDependencyDeclaration,
  type PlatformAdapter,
  type StagedArtifactNode,
} from './artifact'
import {
  deliveryCompilerDeclaration,
  zipEncoderDeclaration,
} from './compiler-dependencies'
import {
  artifactIdentityForNode,
  createDeliveryDependencySnapshot,
  createDeliveryManifestRevision,
  createDeliveryProjectIdentity,
  deliveryManifestArchivePath,
  verifyDeliveryManifestRevision,
  type DeliveryDependencySnapshot,
  type DeliveryManifestArtifactReader,
  type DeliveryManifestRevision,
  type DeliveryManifestTargetState,
} from './delivery-manifest'
import { createSourceLicenseArtifacts } from './source-license-artifacts'
import { packageZip, unpackZip } from './zip'

export type { DeliveryManifestRevision } from './delivery-manifest'

export type ExportPhase = 'render' | 'validate' | 'review' | 'report' | 'package' | 'verify' | 'complete'

export type WarningReviewDecision = Readonly<
  | { kind: 'confirm'; confirmationKeys: readonly string[] }
  | { kind: 'cancel' }
>

export type ExportResult = Readonly<{
  filename: string
  bytes: Uint8Array
  report: DoctorReport
}>

export type DeliveryAttemptOptions = Readonly<{
  activeTarget?: Target
  signal?: AbortSignal
  onManifest?: (manifest: DeliveryManifestRevision) => void
  onProgress?: (phase: ExportPhase, target?: Target) => void
  onIssues?: (issues: readonly DoctorIssue[]) => void
}>

export type DeliveryFinalizeOptions = Readonly<{
  reviewWarnings?: (warnings: readonly DoctorIssue[]) => Promise<WarningReviewDecision>
}>

export type PreparedDeliveryCompilation = Readonly<{
  manifest: DeliveryManifestRevision
  issues: readonly DoctorIssue[]
}>

export type DeliveryCompilationAttempt = Readonly<{
  attemptId: string
  generation: number
  projectIdentity: string
  dependencies: DeliveryDependencySnapshot
  readonly manifest: DeliveryManifestRevision
  prepare(): Promise<PreparedDeliveryCompilation>
  prepareTarget?: (target: Target) => Promise<DeliveryManifestRevision>
  prioritizeTarget?: (target: Target) => void
  finalize(options?: DeliveryFinalizeOptions): Promise<ExportResult>
  cancel(reason?: unknown): void
  readArtifactBytes(artifactIdentity: string): Uint8Array | undefined
  readDiagnostics(): DeliveryAttemptDiagnosticsSnapshot
}>

type DeliveryCompilerDependencies = Readonly<{
  adapters: readonly PlatformAdapter[]
  validate: (
    project: ProjectDocument,
    manifest: DeliveryManifestRevision,
    readArtifact: DeliveryManifestArtifactReader,
    plans: readonly TargetDeliveryPlan[],
  ) => Promise<void>
  package: typeof packageZip
  unpack: typeof unpackZip
  verifyFixtures: (project: ProjectDocument) => Promise<readonly FixtureIntegrityResult[]>
  diagnose: (
    project: ProjectDocument,
    manifest: DeliveryManifestRevision,
    readArtifact: DeliveryManifestArtifactReader,
    plans: readonly TargetDeliveryPlan[],
  ) => Promise<readonly DoctorIssue[]>
  compiler: CompilerDependencyDeclaration
  packageEncoder: CompilerDependencyDeclaration
}>

export type DeliveryCompilerOverrides = Partial<DeliveryCompilerDependencies>

async function verifyActiveSourceExample(project: ProjectDocument): Promise<readonly FixtureIntegrityResult[]> {
  const origin = project.sourceOrigin
  if (origin.kind !== 'sample') return []
  const currentFixture = sourceExampleCatalog.fixture
  if (
    origin.registryId !== currentFixture.fixtureId
    || origin.registryVersion !== currentFixture.fixtureVersion
    || origin.registryHash !== currentFixture.fixtureHash
  ) {
    return []
  }
  const integrity = await sourceExampleCatalog.verifyIntegrity()
  const sample = sourceExampleCatalog.list().find((candidate) => candidate.id === origin.sampleId)
  const identityMatches = Boolean(
    sample
    && sample.name === origin.sampleName
    && sample.normalizedSha256 === origin.assetSha256
    && sample.license === origin.license,
  )
  return [{
    fixtureId: integrity.fixtureId,
    expectedHash: integrity.expectedHash,
    actualHash: integrity.actualHash,
    valid: integrity.valid && identityMatches,
  }]
}

// Attempt-8 (issue #204, browser-side diagnosis in
// .scratch/decisions/j-diagnosis.md): the Attempt-7 rAF yield was structurally
// unable to let the completed preview paint — it resolved INSIDE the rAF
// callback, so each remaining-target compilation resumed within that same
// task (the diagnosed 1 s macOS compile ran as one unbreakable
// FireAnimationFrame). Two changes:
//
// 1. Preview-first handoff: the interleave yield is a REAL event-loop drain —
//    a frame callback followed by a setTimeout(0) continuation, so the next
//    compilation starts in a fresh task AFTER the frame's rendering steps and
//    queued tasks (the preview's blob fetch / load dispatch) can run — plus a
//    bounded handshake that holds the train until the App reports the
//    completed preview's load + two rAFs consumed a painted frame.
// 2. Inter-raster drains: non-eager targets render with an observation whose
//    drainBetweenRasters hook the adapter render loops await between raster
//    units, so no remaining-target render can monopolize the main thread with
//    one unbreakable task.
const PREVIEW_PAINT_HANDSHAKE_BOUNDED_MS = 250

const interRasterEventLoopDrain = (): Promise<void> => new Promise<void>((resolve) => {
  setTimeout(resolve, 0)
})

const frameTaskDrain = (): Promise<void> => new Promise<void>((resolve) => {
  let settled = false
  const settle = (): void => {
    if (settled) return
    settled = true
    resolve()
  }
  // Background/hidden pages never fire rAF; the guard bounds the drain.
  const guard = setTimeout(settle, PREVIEW_PAINT_HANDSHAKE_BOUNDED_MS)
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      clearTimeout(guard)
      // setTimeout(0) continuation = a fresh task that runs after this frame's
      // rendering steps: a painted frame plus an event-loop turn.
      setTimeout(settle, 0)
    })
    return
  }
  clearTimeout(guard)
  setTimeout(settle, 0)
})

const previewPaintHandoff = async (): Promise<void> => {
  await frameTaskDrain()
  await waitForArtifactGalleryPreviewPaintHandshake(PREVIEW_PAINT_HANDSHAKE_BOUNDED_MS)
}

const defaultAdapterByTarget: Readonly<Record<Target, PlatformAdapter>> = Object.freeze({
  android: androidAdapter,
  ios: iosAdapter,
  web: webAdapter,
  macos: macosPlatformAdapter as unknown as PlatformAdapter,
  'windows-win32': windowsWin32PlatformAdapter as unknown as PlatformAdapter,
})

const defaults: DeliveryCompilerDependencies = {
  adapters: supportedTargets.map((target) => defaultAdapterByTarget[target.id]),
  validate: validateManifestArtifactGraph,
  package: packageZip,
  unpack: unpackZip,
  verifyFixtures: async (project) => [
    ...(await fixtureCatalog.verifyIntegrity()),
    {
      fixtureId: 'macos-formal-delivery',
      expectedHash: 'formal-macos-fixture-pair',
      actualHash: 'formal-macos-fixture-pair',
      valid: (await verifyFormalMacosFixtureIntegrity()).valid,
    },
    {
      fixtureId: 'windows-win32-formal-delivery',
      expectedHash: 'formal-windows-win32-fixture-pair',
      actualHash: 'formal-windows-win32-fixture-pair',
      valid: (await verifyFormalWindowsWin32FixtureIntegrity()).valid,
    },
    await verifyForegroundEffectsFixture(),
    ...(await verifyActiveSourceExample(project)),
  ],
  diagnose: evaluateManifestDoctorIssues,
  compiler: deliveryCompilerDeclaration,
  packageEncoder: zipEncoderDeclaration,
}

type DiagnosticStage = Exclude<ExportPhase, 'complete'>

function nextActionFor(stage: DiagnosticStage): string {
  if (stage === 'render') return 'Review the source and target recipe, then retry the export.'
  if (stage === 'validate') return 'Review the reported rule and fix the blocking artifact or fixture mismatch.'
  return 'Retry the export; if the failure repeats, copy diagnostics before changing the project.'
}

function isAbortError(caught: unknown): boolean {
  return (
    (caught instanceof DOMException && caught.name === 'AbortError')
    || (caught instanceof Error && caught.name === 'AbortError')
  )
}

function abortError(reason: unknown, fallback: string): DOMException {
  if (reason instanceof DOMException && reason.name === 'AbortError') return reason
  const message = typeof reason === 'string'
    ? reason
    : reason instanceof Error
      ? reason.message
      : fallback
  return new DOMException(message, 'AbortError')
}

function diagnosticError(
  caught: unknown,
  stage: DiagnosticStage,
  target?: Target,
  plans?: readonly TargetDeliveryPlan[],
): Error {
  if (isAbortError(caught)) return caught as Error
  const source = caught instanceof IconError ? caught : undefined
  const details = source?.details ?? {}
  const detailsTarget = details.target
  const resolvedTarget = target ?? (isSupportedTarget(detailsTarget) ? detailsTarget : undefined)
  const code = source?.code ?? `export.${stage}-failed`
  const ruleId = typeof details.ruleId === 'string' ? details.ruleId : code
  const message = caught instanceof Error ? caught.message : 'Unknown export failure.'
  const scope = resolvedTarget ? `${resolvedTarget} · ${stage}` : stage
  const doctorIssue = doctorIssueFromError(caught, { stage, target: resolvedTarget, plans })
  return new IconError(code, `[${scope}] ${message}`, {
    ...details,
    ...(resolvedTarget ? { target: resolvedTarget } : {}),
    stage,
    ruleId,
    nextAction: nextActionFor(stage),
    doctorIssue,
  })
}

async function runStage<T>(
  stage: DiagnosticStage,
  target: Target | undefined,
  plans: readonly TargetDeliveryPlan[],
  operation: () => T | Promise<T>,
): Promise<T> {
  try {
    return await operation()
  } catch (caught) {
    throw diagnosticError(caught, stage, target, plans)
  }
}

function safeFilename(name: string): string {
  const normalized = name
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  return `${normalized || 'icon-project'}.zip`
}

async function waitForReview<T>(review: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted()
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError(signal.reason, 'Export cancelled during warning review.'))
    signal.addEventListener('abort', onAbort, { once: true })
    review.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (caught) => {
        signal.removeEventListener('abort', onAbort)
        reject(caught)
      },
    )
  })
}

function snapshotAdapter(adapter: PlatformAdapter): PlatformAdapter {
  const render = adapter.render
  return Object.freeze({
    target: adapter.target,
    renderer: Object.freeze({ ...adapter.renderer }),
    encoders: Object.freeze(adapter.encoders.map((encoder) => Object.freeze({ ...encoder }))),
    render: (plan, signal, observation) => render(plan as never, signal, observation),
  })
}

function payloadOwner(node: StagedArtifactNode) {
  return {
    artifactIdentity: artifactIdentityForNode(node),
    ...(isPlatformArtifact(node) ? { target: node.target } : {}),
    byteLength: node.byteLength,
  }
}

async function ownNode(
  node: StagedArtifactNode,
  diagnostics: DeliveryAttemptDiagnostics,
  ensureCurrent: () => void,
): Promise<StagedArtifactNode> {
  assertArtifactPath(node.relativePath)
  const bytes = node.bytes.slice()
  const actualSha256 = await sha256Hex(bytes)
  ensureCurrent()
  if (node.byteLength !== bytes.byteLength || node.sha256 !== actualSha256) {
    throw new IconError(
      'artifact.compiled-integrity',
      `Artifact metadata disagrees with compiled bytes: ${artifactArchivePath(node)}.`,
      {
        ...(isPlatformArtifact(node) ? { target: node.target } : { scope: node.scope }),
        path: node.relativePath,
        artifactId: node.artifactId,
      },
    )
  }
  const common = {
    artifactId: node.artifactId,
    relativePath: node.relativePath,
    mediaType: node.mediaType,
    bytes,
    byteLength: node.byteLength,
    sha256: node.sha256,
    sourceRuleIds: Object.freeze([...node.sourceRuleIds]),
    fixture: Object.freeze({ ...node.fixture }),
  }
  const owned = Object.freeze(isPlatformArtifact(node)
    ? {
        ...common,
        target: node.target,
        ...(node.variantId ? { variantId: node.variantId } : {}),
      }
    : { ...common, scope: node.scope }) as StagedArtifactNode
  diagnostics.transitionToCanonical(payloadOwner(owned))
  return owned
}

async function verifyPackage(
  bytes: Uint8Array,
  manifest: DeliveryManifestRevision,
  nodes: ReadonlyMap<string, StagedArtifactNode>,
  report: DoctorReport,
  expectedReportBytes: Uint8Array,
  unpack: typeof unpackZip,
): Promise<void> {
  await verifyDeliveryManifestRevision(manifest)
  const entries = unpack(bytes)
  const expectedPaths = [...manifest.entries.map(deliveryManifestArchivePath), 'icon-doctor.json'].sort()
  const actualPaths = Object.keys(entries).sort()
  if (JSON.stringify(actualPaths) !== JSON.stringify(expectedPaths)) {
    throw new IconError('zip.entry-set', 'ZIP entry set does not match the final Delivery Manifest.')
  }
  for (const entry of manifest.entries) {
    const archivePath = deliveryManifestArchivePath(entry)
    const packagedBytes = entries[archivePath]
    const node = nodes.get(entry.artifactIdentity)
    if (
      !packagedBytes
      || !node
      || artifactArchivePath(node) !== archivePath
      || packagedBytes.byteLength !== entry.byteLength
      || (await sha256Hex(packagedBytes)) !== entry.sha256
      || node.byteLength !== entry.byteLength
      || node.sha256 !== entry.sha256
    ) {
      throw new IconError('zip.artifact-integrity', `ZIP artifact changed: ${archivePath}.`)
    }
  }
  const packagedReportBytes = entries['icon-doctor.json']
  if (!packagedReportBytes) throw new IconError('zip.report-integrity', 'ZIP is missing its Doctor envelope.')
  const [expectedReportSha256, packagedReportSha256] = await Promise.all([
    sha256Hex(expectedReportBytes),
    sha256Hex(packagedReportBytes),
  ])
  if (
    packagedReportBytes.byteLength !== expectedReportBytes.byteLength
    || packagedReportSha256 !== expectedReportSha256
    || !packagedReportBytes.every((value, index) => value === expectedReportBytes[index])
  ) {
    throw new IconError('zip.report-integrity', 'Doctor envelope bytes changed after canonical serialization.')
  }
  const packagedReport = JSON.parse(new TextDecoder().decode(packagedReportBytes)) as DoctorReport
  if (JSON.stringify(packagedReport) !== JSON.stringify(report)) {
    throw new IconError('zip.report-integrity', 'Packaged Doctor report differs from the validated report.')
  }
  if (packagedReport.deliveryManifest?.identity !== manifest.identity) {
    throw new IconError('zip.manifest-integrity', 'Packaged Doctor report references a different Delivery Manifest.')
  }
}

function failureTarget(error: Error, fallback?: Target): Target | undefined {
  if (error instanceof IconError) {
    const target = error.details?.target
    if (isSupportedTarget(target)) return target
  }
  return fallback
}

export function createDeliveryCompiler(overrides: DeliveryCompilerOverrides = {}) {
  const dependencies: DeliveryCompilerDependencies = { ...defaults, ...overrides }
  let generation = 0
  let activeController: AbortController | undefined

  return Object.freeze({
    async createAttempt(
      project: ProjectDocument,
      options: DeliveryAttemptOptions = {},
    ): Promise<DeliveryCompilationAttempt> {
      const attemptGeneration = generation + 1
      generation = attemptGeneration
      activeController?.abort(abortError('project-superseded', 'A newer Icon Project superseded this attempt.'))
      const controller = new AbortController()
      activeController = controller
      const onExternalAbort = () => controller.abort(abortError(
        options.signal?.reason,
        'Delivery compilation was cancelled.',
      ))
      if (options.signal?.aborted) onExternalAbort()
      else options.signal?.addEventListener('abort', onExternalAbort, { once: true })

      const cleanupExternalSignal = () => options.signal?.removeEventListener('abort', onExternalAbort)
      const ensureCurrent = () => {
        if (attemptGeneration !== generation) {
          throw abortError('project-superseded', 'A newer Icon Project superseded this attempt.')
        }
        if (controller.signal.aborted) {
          throw abortError(controller.signal.reason, 'Delivery compilation was cancelled.')
        }
      }

      try {
        ensureCurrent()
        const attemptAdapters = Object.freeze(dependencies.adapters.map(snapshotAdapter))
        const snapshot = isolateProject(project)
        const unsupportedTarget = snapshot.enabledTargets.find((target) => !isSupportedTarget(target))
        if (unsupportedTarget) {
          const definition = supportedTargetRegistry.find((target) => target.id === unsupportedTarget)
          throw new IconError(
            'export.target-unsupported',
            `${definition?.name ?? unsupportedTarget} is governed but does not have a complete Supported Target delivery contract.`,
            { target: unsupportedTarget, status: definition?.status ?? 'unknown' },
          )
        }
        const enabledTargets = orderSupportedTargets(snapshot.enabledTargets.filter(isSupportedTarget))
        const plans: readonly TargetDeliveryPlan[] = supportedTargets.filter((target) => (
          target.defaultEnabled || snapshot.enabledTargets.includes(target.id)
        )).map((target) => (
          resolveTargetDeliveryPlan(snapshot, target.id)
        ))
        const [projectIdentity, dependencySnapshot] = await Promise.all([
          createDeliveryProjectIdentity(snapshot),
          createDeliveryDependencySnapshot({
            project: snapshot,
            plans,
            adapters: attemptAdapters,
            compiler: dependencies.compiler,
            packageEncoder: dependencies.packageEncoder,
            targetRegistry: supportedTargetRegistryDeclaration,
          }),
        ])
        ensureCurrent()
        const attemptId = `delivery-attempt-${await sha256Hex(textBytes(canonicalJson({
          projectIdentity,
          dependencyIdentity: dependencySnapshot.identity,
        })))}`
        ensureCurrent()

        const attemptDiagnostics = createDeliveryAttemptDiagnostics({
          generation: attemptGeneration,
          attemptId,
          projectIdentity,
        })
        // Attempt-8 (issue #204): a fresh attempt must not inherit a stale
        // preview-paint handshake from a superseded attempt.
        resetArtifactGalleryPreviewPaintHandshake()

        const statusByTarget = new Map<Target, DeliveryManifestTargetState>(
          enabledTargets.map((target) => [target, Object.freeze({ target, status: 'pending' })]),
        )
        let staged: StagedArtifactNode[] = []
        let nodeByIdentity = new Map<string, StagedArtifactNode>()
        controller.signal.addEventListener('abort', () => {
          staged = []
          nodeByIdentity = new Map()
          attemptDiagnostics.releaseAll()
        }, { once: true })
        let revision = 0
        let manifest = await createDeliveryManifestRevision({
          attemptId,
          revision,
          projectIdentity,
          dependencyIdentity: dependencySnapshot.identity,
          project: snapshot,
          isFinal: false,
          targets: enabledTargets.map((target) => statusByTarget.get(target) as DeliveryManifestTargetState),
          nodes: staged,
        })
        ensureCurrent()
        attemptDiagnostics.publishManifest(manifest)
        options.onManifest?.(manifest)
        ensureCurrent()

        let lifecycle: 'preparing' | 'prepared' | 'finalizing' | 'complete' | 'failed' = 'preparing'
        let preparePromise: Promise<PreparedDeliveryCompilation> | undefined
        let finalizePromise: Promise<ExportResult> | undefined

        const publishManifest = async (isFinal: boolean): Promise<DeliveryManifestRevision> => {
          ensureCurrent()
          const candidate = await createDeliveryManifestRevision({
            attemptId,
            revision: revision + 1,
            projectIdentity,
            dependencyIdentity: dependencySnapshot.identity,
            project: snapshot,
            isFinal,
            targets: enabledTargets.map((target) => statusByTarget.get(target) as DeliveryManifestTargetState),
            nodes: staged,
          })
          ensureCurrent()
          revision += 1
          manifest = candidate
          attemptDiagnostics.publishManifest(manifest)
          options.onManifest?.(manifest)
          ensureCurrent()
          return manifest
        }

        const reportProgress = (phase: ExportPhase, target?: Target) => {
          ensureCurrent()
          options.onProgress?.(phase, target)
          ensureCurrent()
        }

        const rebuildNodeIndex = () => {
          nodeByIdentity = new Map(staged.map((node) => [artifactIdentityForNode(node), node]))
          attemptDiagnostics.replaceCanonical(staged.map(payloadOwner))
        }

        const readArtifact: DeliveryManifestArtifactReader = (artifactIdentity) => {
          const node = nodeByIdentity.get(artifactIdentity)
          return node ? Object.freeze({ ...node, bytes: node.bytes.slice() }) as StagedArtifactNode : undefined
        }

        const publishFailure = async (
          error: Error,
          stage: DiagnosticStage,
          fallbackTarget?: Target,
        ) => {
          ensureCurrent()
          const target = failureTarget(error, fallbackTarget)
          const failedTargets = target ? [target] : enabledTargets
          if (failedTargets.length === 0) return
          for (const failedTarget of failedTargets) {
            statusByTarget.set(failedTarget, Object.freeze({
              target: failedTarget,
              status: 'failed',
              failure: Object.freeze({
                phase: error instanceof IconError && typeof error.details?.stage === 'string'
                  ? error.details.stage
                  : stage,
                code: error instanceof IconError ? error.code : `export.${stage}-failed`,
              }),
            }))
          }
          staged = staged.filter((node) => (
            !isPlatformArtifact(node) || !failedTargets.includes(node.target)
          ))
          rebuildNodeIndex()
          await publishManifest(false)
        }

        type TargetJob = {
          promise: Promise<DeliveryManifestRevision>
          resolve: (manifest: DeliveryManifestRevision) => void
          reject: (error: unknown) => void
          started: boolean
          settled: boolean
        }

        const createTargetJob = (): TargetJob => {
          let resolve: TargetJob['resolve'] = () => {}
          let reject: TargetJob['reject'] = () => {}
          const promise = new Promise<DeliveryManifestRevision>((resolvePromise, rejectPromise) => {
            resolve = resolvePromise
            reject = rejectPromise
          })
          promise.catch(() => {})
          return { promise, resolve, reject, started: false, settled: false }
        }

        const targetJobs = new Map(enabledTargets.map((target) => [target, createTargetJob()]))
        const eagerTarget = enabledTargets.find((target) => target === options.activeTarget) ?? enabledTargets[0]
        const queuedTargets: Target[] = eagerTarget
          ? [eagerTarget, ...enabledTargets.filter((target) => target !== eagerTarget)]
          : []
        let schedulerPromise: Promise<void> | undefined
        let eagerTargetStarted = false
        let firstTargetFailure: Error | undefined
        let failurePublished = false
        let schedulerStage: DiagnosticStage = 'validate'
        let schedulerTarget: Target | undefined
        let currentTarget: Target | undefined

        const rejectUnsettledTargetJobs = (error: unknown) => {
          for (const job of targetJobs.values()) {
            if (job.settled) continue
            job.settled = true
            job.reject(error)
          }
        }

        const compileTarget = async (target: Target): Promise<void> => {
          const job = targetJobs.get(target)
          if (!job || job.started) return
          job.started = true
          if (target === eagerTarget) eagerTargetStarted = true
          schedulerStage = 'render'
          schedulerTarget = target
          currentTarget = target
          const settleTargetCompilation = attemptDiagnostics.beginTargetCompilation(target)
          try {
            reportProgress('render', target)
            const adapter = attemptAdapters.find((candidate) => candidate.target === target)
            if (!adapter) throw diagnosticError(
              new IconError('export.adapter-missing', `No adapter is registered for ${target}.`),
              'render',
              target,
              plans,
            )
            const deliveryPlan = plans.find((candidate) => candidate.target === target)
            if (!deliveryPlan) throw diagnosticError(
              new IconError('export.delivery-plan-missing', `No delivery plan is available for ${target}.`),
              'render',
              target,
              plans,
            )
            const rendered = await runStage(
              'render',
              target,
              plans,
              async () => {
                await waitForArtifactGalleryTargetHold(target, controller.signal)
                ensureCurrent()
                // Attempt-8 (issue #204): non-eager targets render with an
                // inter-raster drain so their render loops cannot build one
                // unbreakable main-thread task (diagnosed 1 s macOS compile).
                // The eager target keeps the bare diagnostics observation:
                // pre-anchor behavior is unchanged.
                const renderObservation: DeliveryRenderObservation = target === eagerTarget
                  ? attemptDiagnostics
                  : Object.freeze({
                      raster: (metadata: Parameters<DeliveryRenderObservation['raster']>[0]) => attemptDiagnostics.raster(metadata),
                      drainBetweenRasters: interRasterEventLoopDrain,
                    })
                return adapter.render(deliveryPlan, controller.signal, renderObservation)
              },
            )
            ensureCurrent()
            if (rendered.some((node) => !isPlatformArtifact(node) || node.target !== target)) {
              throw diagnosticError(
                new IconError('export.adapter-target', `The ${target} adapter returned another target's Artifact.`),
                'render',
                target,
                plans,
              )
            }
            for (const node of rendered) attemptDiagnostics.acquireAdapterTransient(payloadOwner(node))
            staged.push(...(await Promise.all(rendered.map((node) => ownNode(
              node,
              attemptDiagnostics,
              ensureCurrent,
            )))))
            rebuildNodeIndex()
            statusByTarget.set(target, Object.freeze({ target, status: 'ready' }))
            const published = await publishManifest(false)
            job.settled = true
            job.resolve(published)
          } catch (caught) {
            if (isAbortError(caught) || controller.signal.aborted || attemptGeneration !== generation) throw caught
            const error = caught instanceof IconError && typeof caught.details?.stage === 'string'
              ? caught
              : diagnosticError(caught, 'render', target, plans)
            await publishFailure(error, 'render', target)
            failurePublished = true
            firstTargetFailure ??= error
            job.settled = true
            job.reject(error)
          } finally {
            settleTargetCompilation()
            currentTarget = undefined
            schedulerTarget = undefined
          }
        }

        const runScheduler = async (): Promise<void> => {
          try {
            schedulerStage = 'validate'
            schedulerTarget = undefined
            reportProgress('validate')
            await runStage('validate', undefined, plans, async () => {
              const results = await dependencies.verifyFixtures(snapshot)
              ensureCurrent()
              const invalid = results.filter((result) => !result.valid)
              if (invalid.length > 0) {
                throw new IconError('fixture.integrity', 'One or more platform fixtures failed their current content hash.', {
                  fixtureIds: invalid.map((result) => result.fixtureId),
                })
              }
            })

            while (queuedTargets.length > 0) {
              ensureCurrent()
              const target = queuedTargets.shift() as Target
              if (eagerTargetStarted) {
                // Attempt-8 (maintainer-authorized scheduling fix on issue
                // #204): preview-first handoff — a real event-loop drain plus a
                // bounded hold until the completed preview consumed a painted
                // frame. Work, order, and the one-in-flight envelope are
                // unchanged.
                await previewPaintHandoff()
                ensureCurrent()
              }
              await compileTarget(target)
            }
          } catch (caught) {
            if (isAbortError(caught) || controller.signal.aborted || attemptGeneration !== generation) {
              rejectUnsettledTargetJobs(caught)
              throw caught
            }
            const error = caught instanceof IconError && typeof caught.details?.stage === 'string'
              ? caught
              : diagnosticError(caught, schedulerStage, schedulerTarget, plans)
            await publishFailure(error, schedulerStage, schedulerTarget)
            failurePublished = true
            rejectUnsettledTargetJobs(error)
            throw error
          } finally {
            currentTarget = undefined
            schedulerTarget = undefined
          }
        }

        const startScheduler = (): Promise<void> => {
          schedulerPromise ??= runScheduler()
          schedulerPromise.catch(() => {})
          return schedulerPromise
        }

        const prepareTarget = (target: Target): Promise<DeliveryManifestRevision> => {
          const job = targetJobs.get(target)
          if (!job) {
            return Promise.reject(new IconError(
              'export.target-disabled',
              `The ${target} target is not enabled in this Delivery Compilation Attempt.`,
              { target },
            ))
          }
          if (attemptGeneration !== generation || controller.signal.aborted) {
            return Promise.reject(abortError(
              controller.signal.reason,
              'Delivery compilation was cancelled or superseded.',
            ))
          }
          startScheduler()
          return job.promise
        }

        const prioritizeTarget = (target: Target): void => {
          if (
            attemptGeneration !== generation
            || controller.signal.aborted
            || lifecycle === 'complete'
            || lifecycle === 'failed'
            || !targetJobs.has(target)
          ) return
          const job = targetJobs.get(target)
          if (!job || job.started) return
          const index = queuedTargets.indexOf(target)
          if (index < 0) return
          queuedTargets.splice(index, 1)
          if (!eagerTargetStarted && eagerTarget && target !== eagerTarget) {
            const eagerIndex = queuedTargets.indexOf(eagerTarget)
            queuedTargets.splice(eagerIndex < 0 ? 0 : eagerIndex + 1, 0, target)
          } else {
            queuedTargets.unshift(target)
          }
        }

        const waitForTargetJobs = async (): Promise<void> => {
          const failures: unknown[] = []
          await Promise.all([...targetJobs.values()].map((job) => job.promise.catch((error: unknown) => {
            failures.push(error)
          })))
          if (failures.length > 0) throw failures[0]
        }

        const prepareImplementation = async (): Promise<PreparedDeliveryCompilation> => {
          let currentStage: DiagnosticStage = 'validate'
          try {
            await startScheduler()
            await waitForTargetJobs()
            if (firstTargetFailure) throw firstTargetFailure

            currentStage = 'render'
            currentTarget = undefined
            const auxiliary = await runStage(
              'render',
              undefined,
              plans,
              () => createSourceLicenseArtifacts(snapshot),
            )
            ensureCurrent()
            if (auxiliary.length > 0) {
              staged.push(...(await Promise.all(auxiliary.map((node) => ownNode(
                node,
                attemptDiagnostics,
                ensureCurrent,
              )))))
              rebuildNodeIndex()
              await publishManifest(false)
            }

            for (const target of enabledTargets) {
              statusByTarget.set(target, Object.freeze({ target, status: 'ready' }))
            }
            const finalManifest = await publishManifest(true)

            currentStage = 'validate'
            reportProgress('validate')
            await runStage(
              'validate',
              undefined,
              plans,
              () => dependencies.validate(snapshot, finalManifest, readArtifact, plans),
            )
            ensureCurrent()

            currentStage = 'review'
            reportProgress('review')
            const issues = Object.freeze([...(await runStage(
              'review',
              undefined,
              plans,
              () => dependencies.diagnose(snapshot, finalManifest, readArtifact, plans),
            ))])
            ensureCurrent()
            await runStage('review', undefined, plans, () => options.onIssues?.(issues))
            ensureCurrent()
            lifecycle = 'prepared'
            return Object.freeze({ manifest: finalManifest, issues })
          } catch (caught) {
            if (isAbortError(caught) || controller.signal.aborted || attemptGeneration !== generation) {
              lifecycle = 'failed'
              cleanupExternalSignal()
              throw abortError(
                controller.signal.reason ?? caught,
                'Delivery compilation was cancelled or superseded.',
              )
            }
            const error = caught instanceof IconError && typeof caught.details?.stage === 'string'
              ? caught
              : diagnosticError(caught, currentStage, currentTarget, plans)
            if (!failurePublished) {
              await publishFailure(error, currentStage, currentTarget)
              failurePublished = true
            }
            lifecycle = 'failed'
            cleanupExternalSignal()
            throw error
          }
        }

        const prepare = () => {
          preparePromise ??= prepareImplementation()
          return preparePromise
        }

        const finalizeImplementation = async (
          finalizeOptions: DeliveryFinalizeOptions,
        ): Promise<ExportResult> => {
          const prepared = await prepare()
          ensureCurrent()
          lifecycle = 'finalizing'
          let currentStage: DiagnosticStage = 'review'
          try {
            let issues = prepared.issues
            const warnings = issues.filter((issue) => issue.severity === 'warning')
            if (warnings.length > 0) {
              if (!finalizeOptions.reviewWarnings) {
                throw diagnosticError(
                  new IconError(
                    'doctor.warning-confirmation-required',
                    'The current Delivery Compilation Attempt has warnings that require explicit review.',
                  ),
                  'review',
                  undefined,
                  plans,
                )
              }
              const decision = await runStage('review', undefined, plans, () => waitForReview(
                finalizeOptions.reviewWarnings?.(Object.freeze(warnings))
                  ?? Promise.resolve({ kind: 'cancel' as const }),
                controller.signal,
              ))
              ensureCurrent()
              if (decision.kind === 'cancel') {
                throw abortError('warning-review-cancelled', 'Export cancelled during warning review.')
              }
              issues = await runStage('review', undefined, plans, () => (
                acknowledgeDoctorWarnings(issues, decision.confirmationKeys)
              ))
              ensureCurrent()
              await runStage('review', undefined, plans, () => options.onIssues?.(issues))
              ensureCurrent()
            }

            currentStage = 'report'
            reportProgress('report')
            const report = await runStage(
              'report',
              undefined,
              plans,
              () => createDoctorReport(snapshot, prepared.manifest, plans, issues),
            )
            ensureCurrent()
            const reportBytes = textBytes(`${JSON.stringify(report, null, 2)}\n`)

            currentStage = 'package'
            reportProgress('package')
            const packageEntries: Record<string, Uint8Array> = {}
            for (const entry of prepared.manifest.entries) {
              const node = nodeByIdentity.get(entry.artifactIdentity)
              if (!node) {
                throw new IconError(
                  'delivery.manifest-byte-reference',
                  `Delivery Manifest Artifact bytes are unavailable: ${entry.artifactIdentity}.`,
                )
              }
              packageEntries[deliveryManifestArchivePath(entry)] = node.bytes.slice()
            }
            packageEntries['icon-doctor.json'] = reportBytes
            const zip = await runStage('package', undefined, plans, () => dependencies.package(packageEntries))
            ensureCurrent()

            currentStage = 'verify'
            reportProgress('verify')
            await runStage(
              'verify',
              undefined,
              plans,
              () => verifyPackage(
                zip,
                prepared.manifest,
                nodeByIdentity,
                report,
                reportBytes,
                dependencies.unpack,
              ),
            )
            ensureCurrent()
            reportProgress('complete')
            lifecycle = 'complete'
            cleanupExternalSignal()
            return Object.freeze({ filename: safeFilename(snapshot.name), bytes: zip, report })
          } catch (caught) {
            lifecycle = 'failed'
            cleanupExternalSignal()
            if (isAbortError(caught) || controller.signal.aborted || attemptGeneration !== generation) {
              throw abortError(
                controller.signal.reason ?? caught,
                'Delivery finalization was cancelled or superseded.',
              )
            }
            if (caught instanceof IconError && typeof caught.details?.stage === 'string') throw caught
            throw diagnosticError(caught, currentStage, undefined, plans)
          }
        }

        const attempt: DeliveryCompilationAttempt = Object.freeze({
          attemptId,
          generation: attemptGeneration,
          projectIdentity,
          dependencies: dependencySnapshot,
          get manifest() {
            return manifest
          },
          prepare,
          prepareTarget,
          prioritizeTarget,
          finalize(finalizeOptions: DeliveryFinalizeOptions = {}) {
            finalizePromise ??= finalizeImplementation(finalizeOptions)
            return finalizePromise
          },
          cancel(reason?: unknown) {
            if (attemptGeneration !== generation || lifecycle === 'complete' || controller.signal.aborted) return
            controller.abort(abortError(reason, 'Delivery compilation was cancelled.'))
            cleanupExternalSignal()
          },
          readArtifactBytes(artifactIdentity: string) {
            if (
              attemptGeneration !== generation
              || controller.signal.aborted
              || !manifest.entries.some((entry) => entry.artifactIdentity === artifactIdentity)
            ) return undefined
            return nodeByIdentity.get(artifactIdentity)?.bytes.slice()
          },
          readDiagnostics: attemptDiagnostics.snapshot,
        })
        return attempt
      } catch (caught) {
        cleanupExternalSignal()
        if (isAbortError(caught) || controller.signal.aborted || attemptGeneration !== generation) {
          throw abortError(
            controller.signal.reason ?? caught,
            'Delivery Compilation Attempt creation was cancelled or superseded.',
          )
        }
        throw caught
      }
    },
  })
}

export const deliveryCompiler = createDeliveryCompiler()
