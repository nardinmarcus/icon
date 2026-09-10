import type { Target } from '../model/types'

export const performanceMetricNames = Object.freeze({
  shellReady: 'icon.shell-ready',
  catalogBrowseReady: 'icon.catalog-browse-ready',
  catalogWindowReady: 'icon.catalog-window-ready',
  pathOnlyImport: 'icon.path-only-import',
  previewResponse: 'icon.preview-response',
  defaultExport: 'icon.default-export',
  artifactGalleryActiveTargetPrepare: 'icon.artifact-gallery.active-target-prepare',
  artifactGalleryAllTargetsPrepare: 'icon.artifact-gallery.all-targets-prepare',
  artifactGalleryCompletedPreviewVisible: 'icon.artifact-gallery.completed-preview-visible',
  artifactGallerySelectionPaint: 'icon.artifact-gallery.selection-paint',
  artifactGalleryCancelSettle: 'icon.artifact-gallery.cancel-settle',
})

export function recordPerformanceMeasure(name: string, startedAt: number): void {
  if (typeof performance === 'undefined') return
  performance.clearMeasures(name)
  performance.measure(name, { start: startedAt, end: performance.now() })
}

const supportedTargets = new Set<Target>(['android', 'ios', 'web', 'macos'])

export const artifactGalleryQualificationGlobalNames = Object.freeze({
  config: '__ICON_ARTIFACT_GALLERY_QUALIFICATION__',
  bridge: '__ICON_ARTIFACT_GALLERY_DIAGNOSTICS__',
})

export type ArtifactGalleryQualificationContext = Readonly<{
  schemaVersion: 1
  cohort: string
  sampleIndex: number
}>

export type ArtifactGalleryMeasureDetail = Readonly<{
  projectIdentity: string
  attemptId: string
  generation: number
  target?: Target
  operation?: 'target' | 'artifact'
  artifactIdentity?: string
  leaseId?: string
}>

type ArtifactGalleryMetricName =
  | typeof performanceMetricNames.artifactGalleryActiveTargetPrepare
  | typeof performanceMetricNames.artifactGalleryAllTargetsPrepare
  | typeof performanceMetricNames.artifactGalleryCompletedPreviewVisible
  | typeof performanceMetricNames.artifactGallerySelectionPaint
  | typeof performanceMetricNames.artifactGalleryCancelSettle

const artifactGalleryMetricNameSet = new Set<ArtifactGalleryMetricName>([
  performanceMetricNames.artifactGalleryActiveTargetPrepare,
  performanceMetricNames.artifactGalleryAllTargetsPrepare,
  performanceMetricNames.artifactGalleryCompletedPreviewVisible,
  performanceMetricNames.artifactGallerySelectionPaint,
  performanceMetricNames.artifactGalleryCancelSettle,
])

type QualificationGlobal = typeof globalThis & Record<string, unknown>

function qualificationGlobal(): QualificationGlobal {
  return globalThis as QualificationGlobal
}

export function readArtifactGalleryQualificationContext(): ArtifactGalleryQualificationContext | undefined {
  const value = qualificationGlobal()[artifactGalleryQualificationGlobalNames.config]
  if (!value || typeof value !== 'object') return undefined
  const candidate = value as Partial<ArtifactGalleryQualificationContext>
  const sampleIndex = candidate.sampleIndex
  if (
    candidate.schemaVersion !== 1
    || typeof candidate.cohort !== 'string'
    || candidate.cohort.length === 0
    || typeof sampleIndex !== 'number'
    || !Number.isInteger(sampleIndex)
  ) return undefined
  return Object.freeze({
    schemaVersion: 1,
    cohort: candidate.cohort,
    sampleIndex,
  })
}

function validMeasureDetail(detail: ArtifactGalleryMeasureDetail): boolean {
  return typeof detail.projectIdentity === 'string'
    && detail.projectIdentity.length > 0
    && typeof detail.attemptId === 'string'
    && detail.attemptId.length > 0
    && Number.isSafeInteger(detail.generation)
    && detail.generation > 0
    && (detail.target === undefined || supportedTargets.has(detail.target))
    && (detail.operation === undefined || detail.operation === 'target' || detail.operation === 'artifact')
    && (detail.artifactIdentity === undefined || detail.artifactIdentity.length > 0)
    && (detail.leaseId === undefined || detail.leaseId.length > 0)
}

export function recordArtifactGalleryMeasure(
  name: ArtifactGalleryMetricName,
  startedAt: number,
  endedAt: number,
  detail: ArtifactGalleryMeasureDetail,
): boolean {
  const context = readArtifactGalleryQualificationContext()
  if (
    !context
    || typeof performance === 'undefined'
    || !artifactGalleryMetricNameSet.has(name)
    || !Number.isFinite(startedAt)
    || !Number.isFinite(endedAt)
    || startedAt < 0
    || endedAt < startedAt
    || !validMeasureDetail(detail)
  ) return false
  performance.measure(name, {
    start: startedAt,
    end: endedAt,
    detail: Object.freeze({ ...context, ...detail }),
  })
  return true
}

export type ArtifactGalleryOwnerRole = 'read-copy' | 'staging-copy' | 'blob'

export type ArtifactGalleryLeaseIdentity = Readonly<{
  generation: number
  attemptId: string
  artifactIdentity: string
  leaseId: string
}>

export type ArtifactGalleryOwnerIdentity = ArtifactGalleryLeaseIdentity & Readonly<{
  role: ArtifactGalleryOwnerRole
}>

export type ArtifactGalleryOwner = ArtifactGalleryOwnerIdentity & Readonly<{
  byteLength: number
  heapIdentity: string
  acquiredSequence: number
}>

export type ArtifactGalleryOwnershipEvent = ArtifactGalleryLeaseIdentity & Readonly<{
  sequence: number
  action: 'acquire' | 'release' | 'url-publish' | 'url-revoke'
  role?: ArtifactGalleryOwnerRole
  byteLength: number
  ownedBytes: number
  liveObjectUrls: number
}>

export type DeliveryAttemptPayloadOwner = Readonly<{
  artifactIdentity: string
  target?: Target
  byteLength: number
  role: 'adapter-transient' | 'attempt-canonical'
}>

export type DeliveryRasterInvocation = Readonly<{
  sequence: number
  target: Target
  artifactId: string
  variantId?: string
  frame?: string
  width: number
  height: number
  completed: boolean
}>

export type DeliveryAttemptManifestSnapshot = Readonly<{
  revision: number
  isFinal: boolean
  entries: readonly Readonly<{
    artifactIdentity: string
    target: string
    byteLength: number
  }>[]
}>

export type DeliveryAttemptDiagnosticsSnapshot = Readonly<{
  generation: number
  attemptId: string
  projectIdentity: string
  manifest?: DeliveryAttemptManifestSnapshot
  ownership: Readonly<{
    adapterTransientBytes: number
    canonicalBytes: number
    owners: readonly DeliveryAttemptPayloadOwner[]
  }>
  targetCompilations: Readonly<{
    started: number
    settled: number
    inFlight: number
    maxInFlight: number
  }>
  rasters: Readonly<{
    started: number
    completed: number
    inFlight: number
    maxInFlight: number
    invocations: readonly DeliveryRasterInvocation[]
  }>
}>

export type DeliveryRasterObservation = Readonly<{
  begin(width: number, height: number): (completed?: boolean) => void
}>

export type DeliveryRenderObservation = Readonly<{
  raster(metadata: Readonly<{
    target: Target
    artifactId: string
    variantId?: string
    frame?: string
  }>): DeliveryRasterObservation
  /**
   * Attempt-8 (issue #204): optional cooperative main-thread drain awaited by
   * remaining-target render loops between consecutive raster units. Provided
   * only by the scheduler for non-eager targets so no remaining-target render
   * can monopolize the main thread with one unbreakable task (the diagnosed
   * ~1 s macOS compile freeze). Absent for the eager target: pre-anchor
   * behavior is unchanged.
   */
  drainBetweenRasters?: () => Promise<void>
}>

export type DeliveryAttemptDiagnostics = Readonly<{
  acquireAdapterTransient(owner: Omit<DeliveryAttemptPayloadOwner, 'role'>): void
  transitionToCanonical(owner: Omit<DeliveryAttemptPayloadOwner, 'role'>): void
  replaceCanonical(owners: readonly Omit<DeliveryAttemptPayloadOwner, 'role'>[]): void
  publishManifest(manifest: DeliveryAttemptManifestSnapshot): void
  releaseAll(): void
  beginTargetCompilation(target: Target): () => void
  raster(metadata: Readonly<{
    target: Target
    artifactId: string
    variantId?: string
    frame?: string
  }>): DeliveryRasterObservation
  snapshot(): DeliveryAttemptDiagnosticsSnapshot
}>

export type ArtifactGalleryQualificationSnapshot = Readonly<{
  schemaVersion: 1
  sequence: number
  gallery: Readonly<{
    ownedBytes: number
    maxOwnedBytes: number
    liveObjectUrls: number
    maxLiveObjectUrls: number
    owners: readonly ArtifactGalleryOwner[]
    events: readonly ArtifactGalleryOwnershipEvent[]
  }>
  attempts: readonly DeliveryAttemptDiagnosticsSnapshot[]
  hold: Readonly<{
    armedTarget?: Target
    engagedTarget?: Target
  }>
}>

type MutableQualificationState = {
  sequence: number
  leaseSequence: number
  galleryOwners: Map<string, Readonly<{
    heapIdentity: string
    payload: object
    metadata: ArtifactGalleryOwner
  }>>
  galleryEvents: ArtifactGalleryOwnershipEvent[]
  galleryOwnedBytes: number
  galleryMaxOwnedBytes: number
  liveUrlLeases: Set<string>
  maxLiveObjectUrls: number
  attempts: Map<number, DeliveryAttemptDiagnosticsSnapshot>
  hold: {
    armedTarget?: Target
    engagedTarget?: Target
    release?: () => void
    reject?: (reason: unknown) => void
  }
  unmountApp?: () => void
}

function createQualificationState(): MutableQualificationState {
  return {
    sequence: 0,
    leaseSequence: 0,
    galleryOwners: new Map(),
    galleryEvents: [],
    galleryOwnedBytes: 0,
    galleryMaxOwnedBytes: 0,
    liveUrlLeases: new Set(),
    maxLiveObjectUrls: 0,
    attempts: new Map(),
    hold: {},
  }
}

let qualificationState = createQualificationState()

function nextSequence(): number {
  qualificationState.sequence += 1
  return qualificationState.sequence
}

function ownerKey(owner: ArtifactGalleryOwnerIdentity): string {
  return [
    owner.generation,
    owner.attemptId,
    owner.artifactIdentity,
    owner.leaseId,
    owner.role,
  ].join('\u0000')
}

function leaseKey(owner: ArtifactGalleryLeaseIdentity): string {
  return [owner.generation, owner.attemptId, owner.artifactIdentity, owner.leaseId].join('\u0000')
}

function validLeaseIdentity(owner: ArtifactGalleryLeaseIdentity): boolean {
  return Number.isSafeInteger(owner.generation)
    && owner.generation > 0
    && owner.attemptId.length > 0
    && owner.artifactIdentity.length > 0
    && owner.leaseId.length > 0
}

function recordOwnershipEvent(
  owner: ArtifactGalleryLeaseIdentity,
  action: ArtifactGalleryOwnershipEvent['action'],
  options: Readonly<{ role?: ArtifactGalleryOwnerRole; byteLength?: number }> = {},
): void {
  const event = Object.freeze({
    generation: owner.generation,
    attemptId: owner.attemptId,
    artifactIdentity: owner.artifactIdentity,
    leaseId: owner.leaseId,
    sequence: nextSequence(),
    action,
    ...(options.role ? { role: options.role } : {}),
    byteLength: options.byteLength ?? 0,
    ownedBytes: qualificationState.galleryOwnedBytes,
    liveObjectUrls: qualificationState.liveUrlLeases.size,
  })
  qualificationState.galleryEvents.push(event)
  if (typeof performance !== 'undefined' && typeof performance.mark === 'function') {
    performance.mark('icon.artifact-gallery.ownership', { detail: event })
  }
}

export function nextArtifactGalleryLeaseId(): string {
  qualificationState.leaseSequence += 1
  return `gallery-lease-${qualificationState.leaseSequence}`
}

export function acquireArtifactGalleryOwner(
  input: ArtifactGalleryOwnerIdentity & Readonly<{ byteLength: number; payload: object }>,
): boolean {
  if (
    !readArtifactGalleryQualificationContext()
    || !validLeaseIdentity(input)
    || !Number.isSafeInteger(input.byteLength)
    || input.byteLength < 0
  ) return false
  ensureQualificationBridge()
  const key = ownerKey(input)
  if (qualificationState.galleryOwners.has(key)) return false
  const acquiredSequence = qualificationState.sequence + 1
  const heapIdentity = [
    'IconArtifactGalleryOwner/v1',
    input.generation,
    input.attemptId,
    input.artifactIdentity,
    input.leaseId,
    input.role,
  ].join('|')
  const owner: ArtifactGalleryOwner = Object.freeze({
    generation: input.generation,
    attemptId: input.attemptId,
    artifactIdentity: input.artifactIdentity,
    leaseId: input.leaseId,
    role: input.role,
    byteLength: input.byteLength,
    acquiredSequence,
    heapIdentity,
  })
  qualificationState.galleryOwners.set(key, Object.freeze({
    heapIdentity,
    payload: input.payload,
    metadata: owner,
  }))
  qualificationState.galleryOwnedBytes += owner.byteLength
  qualificationState.galleryMaxOwnedBytes = Math.max(
    qualificationState.galleryMaxOwnedBytes,
    qualificationState.galleryOwnedBytes,
  )
  recordOwnershipEvent(input, 'acquire', { role: input.role, byteLength: input.byteLength })
  return true
}

export function releaseArtifactGalleryOwner(input: ArtifactGalleryOwnerIdentity): boolean {
  const key = ownerKey(input)
  const retainedOwner = qualificationState.galleryOwners.get(key)
  if (!retainedOwner) return false
  const owner = retainedOwner.metadata
  qualificationState.galleryOwners.delete(key)
  qualificationState.galleryOwnedBytes -= owner.byteLength
  recordOwnershipEvent(input, 'release', { role: input.role, byteLength: owner.byteLength })
  return true
}

export function recordArtifactGalleryObjectUrl(
  owner: ArtifactGalleryLeaseIdentity,
  action: 'publish' | 'revoke',
): boolean {
  if (!readArtifactGalleryQualificationContext() || !validLeaseIdentity(owner)) return false
  ensureQualificationBridge()
  const key = leaseKey(owner)
  if (action === 'publish') {
    if (qualificationState.liveUrlLeases.has(key)) return false
    qualificationState.liveUrlLeases.add(key)
    qualificationState.maxLiveObjectUrls = Math.max(
      qualificationState.maxLiveObjectUrls,
      qualificationState.liveUrlLeases.size,
    )
    recordOwnershipEvent(owner, 'url-publish')
    return true
  }
  if (!qualificationState.liveUrlLeases.delete(key)) return false
  recordOwnershipEvent(owner, 'url-revoke')
  return true
}

function cloneAttemptSnapshot(snapshot: DeliveryAttemptDiagnosticsSnapshot): DeliveryAttemptDiagnosticsSnapshot {
  return Object.freeze({
    ...snapshot,
    ...(snapshot.manifest ? {
      manifest: Object.freeze({
        ...snapshot.manifest,
        entries: Object.freeze(snapshot.manifest.entries.map((entry) => Object.freeze({ ...entry }))),
      }),
    } : {}),
    ownership: Object.freeze({
      ...snapshot.ownership,
      owners: Object.freeze(snapshot.ownership.owners.map((owner) => Object.freeze({ ...owner }))),
    }),
    targetCompilations: Object.freeze({ ...snapshot.targetCompilations }),
    rasters: Object.freeze({
      ...snapshot.rasters,
      invocations: Object.freeze(snapshot.rasters.invocations.map((invocation) => Object.freeze({ ...invocation }))),
    }),
  })
}

export function readArtifactGalleryQualificationSnapshot(): ArtifactGalleryQualificationSnapshot {
  return Object.freeze({
    schemaVersion: 1,
    sequence: qualificationState.sequence,
    gallery: Object.freeze({
      ownedBytes: qualificationState.galleryOwnedBytes,
      maxOwnedBytes: qualificationState.galleryMaxOwnedBytes,
      liveObjectUrls: qualificationState.liveUrlLeases.size,
      maxLiveObjectUrls: qualificationState.maxLiveObjectUrls,
      owners: Object.freeze([...qualificationState.galleryOwners.values()]
        .map(({ metadata }) => Object.freeze({ ...metadata }))),
      events: Object.freeze(qualificationState.galleryEvents.map((event) => Object.freeze({ ...event }))),
    }),
    attempts: Object.freeze([...qualificationState.attempts.values()]
      .sort((left, right) => left.generation - right.generation)
      .map(cloneAttemptSnapshot)),
    hold: Object.freeze({
      ...(qualificationState.hold.armedTarget ? { armedTarget: qualificationState.hold.armedTarget } : {}),
      ...(qualificationState.hold.engagedTarget ? { engagedTarget: qualificationState.hold.engagedTarget } : {}),
    }),
  })
}

function publishAttemptSnapshot(snapshot: DeliveryAttemptDiagnosticsSnapshot): void {
  if (!readArtifactGalleryQualificationContext()) return
  ensureQualificationBridge()
  qualificationState.attempts.set(snapshot.generation, cloneAttemptSnapshot(snapshot))
}

function createNoopDeliveryAttemptDiagnostics(
  identity: Readonly<{ generation: number; attemptId: string; projectIdentity: string }>,
): DeliveryAttemptDiagnostics {
  const snapshot: DeliveryAttemptDiagnosticsSnapshot = Object.freeze({
    ...identity,
    ownership: Object.freeze({
      adapterTransientBytes: 0,
      canonicalBytes: 0,
      owners: Object.freeze([]),
    }),
    targetCompilations: Object.freeze({ started: 0, settled: 0, inFlight: 0, maxInFlight: 0 }),
    rasters: Object.freeze({
      started: 0,
      completed: 0,
      inFlight: 0,
      maxInFlight: 0,
      invocations: Object.freeze([]),
    }),
  })
  const settle = () => {}
  return Object.freeze({
    acquireAdapterTransient() {},
    transitionToCanonical() {},
    replaceCanonical() {},
    publishManifest() {},
    releaseAll() {},
    beginTargetCompilation: () => settle,
    raster: () => Object.freeze({ begin: () => settle }),
    snapshot: () => snapshot,
  })
}

export function createDeliveryAttemptDiagnostics(
  identity: Readonly<{ generation: number; attemptId: string; projectIdentity: string }>,
): DeliveryAttemptDiagnostics {
  if (!readArtifactGalleryQualificationContext()) {
    return createNoopDeliveryAttemptDiagnostics(identity)
  }
  const transientOwners = new Map<string, Omit<DeliveryAttemptPayloadOwner, 'role'>>()
  const canonicalOwners = new Map<string, Omit<DeliveryAttemptPayloadOwner, 'role'>>()
  let manifestSnapshot: DeliveryAttemptManifestSnapshot | undefined
  const targetCompilations = { started: 0, settled: 0, inFlight: 0, maxInFlight: 0 }
  const rasters = {
    started: 0,
    completed: 0,
    inFlight: 0,
    maxInFlight: 0,
    invocations: [] as Array<DeliveryRasterInvocation>,
  }

  const snapshot = (): DeliveryAttemptDiagnosticsSnapshot => Object.freeze({
    generation: identity.generation,
    attemptId: identity.attemptId,
    projectIdentity: identity.projectIdentity,
    ...(manifestSnapshot ? { manifest: manifestSnapshot } : {}),
    ownership: Object.freeze({
      adapterTransientBytes: [...transientOwners.values()].reduce((sum, owner) => sum + owner.byteLength, 0),
      canonicalBytes: [...canonicalOwners.values()].reduce((sum, owner) => sum + owner.byteLength, 0),
      owners: Object.freeze([
        ...[...transientOwners.values()].map((owner) => Object.freeze({ ...owner, role: 'adapter-transient' as const })),
        ...[...canonicalOwners.values()].map((owner) => Object.freeze({ ...owner, role: 'attempt-canonical' as const })),
      ]),
    }),
    targetCompilations: Object.freeze({ ...targetCompilations }),
    rasters: Object.freeze({
      started: rasters.started,
      completed: rasters.completed,
      inFlight: rasters.inFlight,
      maxInFlight: rasters.maxInFlight,
      invocations: Object.freeze(rasters.invocations.map((invocation) => Object.freeze({ ...invocation }))),
    }),
  })

  const publish = () => publishAttemptSnapshot(snapshot())

  const diagnostics: DeliveryAttemptDiagnostics = Object.freeze({
    acquireAdapterTransient(owner) {
      transientOwners.set(owner.artifactIdentity, Object.freeze({ ...owner }))
      publish()
    },
    transitionToCanonical(owner) {
      transientOwners.delete(owner.artifactIdentity)
      canonicalOwners.set(owner.artifactIdentity, Object.freeze({ ...owner }))
      publish()
    },
    replaceCanonical(owners) {
      transientOwners.clear()
      canonicalOwners.clear()
      for (const owner of owners) canonicalOwners.set(owner.artifactIdentity, Object.freeze({ ...owner }))
      publish()
    },
    publishManifest(manifest) {
      manifestSnapshot = Object.freeze({
        revision: manifest.revision,
        isFinal: manifest.isFinal,
        entries: Object.freeze(manifest.entries.map(({ artifactIdentity, target, byteLength }) => Object.freeze({
          artifactIdentity,
          target,
          byteLength,
        }))),
      })
      publish()
    },
    releaseAll() {
      transientOwners.clear()
      canonicalOwners.clear()
      publish()
    },
    beginTargetCompilation() {
      targetCompilations.started += 1
      targetCompilations.inFlight += 1
      targetCompilations.maxInFlight = Math.max(
        targetCompilations.maxInFlight,
        targetCompilations.inFlight,
      )
      publish()
      let settled = false
      return () => {
        if (settled) return
        settled = true
        targetCompilations.settled += 1
        targetCompilations.inFlight -= 1
        publish()
      }
    },
    raster(metadata) {
      return Object.freeze({
        begin(width: number, height: number) {
          const invocationIndex = rasters.invocations.length
          const invocation = Object.freeze({
            ...metadata,
            sequence: nextSequence(),
            width,
            height,
            completed: false,
          })
          rasters.invocations.push(invocation)
          rasters.started += 1
          rasters.inFlight += 1
          rasters.maxInFlight = Math.max(rasters.maxInFlight, rasters.inFlight)
          publish()
          let settled = false
          return (completed = true) => {
            if (settled) return
            settled = true
            rasters.inFlight -= 1
            if (completed) rasters.completed += 1
            rasters.invocations[invocationIndex] = Object.freeze({ ...invocation, completed })
            publish()
          }
        },
      })
    },
    snapshot,
  })
  publish()
  return diagnostics
}

type ArtifactGalleryQualificationBridge = Readonly<{
  snapshot(): ArtifactGalleryQualificationSnapshot
  armTargetHold(target: Target): boolean
  releaseTargetHold(): boolean
  unmountApp(): boolean
}>

function releaseTargetHold(): boolean {
  const release = qualificationState.hold.release
  if (!release) return false
  release()
  return true
}

function ensureQualificationBridge(): void {
  if (!readArtifactGalleryQualificationContext()) return
  const root = qualificationGlobal()
  if (root[artifactGalleryQualificationGlobalNames.bridge]) return
  const bridge: ArtifactGalleryQualificationBridge = Object.freeze({
    snapshot: readArtifactGalleryQualificationSnapshot,
    armTargetHold(target) {
      if (!supportedTargets.has(target) || qualificationState.hold.engagedTarget) return false
      qualificationState.hold.armedTarget = target
      return true
    },
    releaseTargetHold,
    unmountApp() {
      const unmount = qualificationState.unmountApp
      if (!unmount) return false
      qualificationState.unmountApp = undefined
      unmount()
      return true
    },
  })
  Object.defineProperty(root, artifactGalleryQualificationGlobalNames.bridge, {
    value: bridge,
    configurable: true,
  })
}

export function registerArtifactGalleryQualificationUnmount(unmount: () => void): void {
  if (!readArtifactGalleryQualificationContext()) return
  qualificationState.unmountApp = unmount
  ensureQualificationBridge()
}

export async function waitForArtifactGalleryTargetHold(target: Target, signal: AbortSignal): Promise<void> {
  if (
    !readArtifactGalleryQualificationContext()
    || qualificationState.hold.armedTarget !== target
  ) return
  ensureQualificationBridge()
  qualificationState.hold.armedTarget = undefined
  qualificationState.hold.engagedTarget = target
  await new Promise<void>((resolve, reject) => {
    let settled = false
    const settle = (outcome: 'resolve' | 'reject', reason?: unknown) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onAbort)
      qualificationState.hold = {}
      if (outcome === 'resolve') resolve()
      else reject(reason)
    }
    const onAbort = () => settle(
      'reject',
      new DOMException('Held Delivery Compilation Attempt was cancelled.', 'AbortError'),
    )
    qualificationState.hold.release = () => settle('resolve')
    qualificationState.hold.reject = (reason) => settle('reject', reason)
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
  })
}

export function resetArtifactGalleryQualificationState(): void {
  qualificationState.hold.release?.()
  qualificationState = createQualificationState()
  resetArtifactGalleryPreviewPaintHandshake()
}

// --- Attempt-8 (issue #204) preview-paint handshake -------------------------
// The delivery scheduler must hold the remaining-target train until the
// completed Artifact Gallery preview has actually painted (its load event
// dispatched plus the two rAF confirmation frames), with a bounded guard for
// environments where no preview will ever paint. The App arms the handshake
// when a qualifying prepare settles, and consumes it from the second rAF of
// the preview's load confirmation. Browser-side diagnosis:
// .scratch/decisions/j-diagnosis.md.

export type ArtifactGalleryPreviewPaintHandshakeState = 'idle' | 'pending' | 'consumed'

let previewPaintHandshakeState: ArtifactGalleryPreviewPaintHandshakeState = 'idle'
const previewPaintHandshakeWaiters = new Set<(consumed: boolean) => void>()

function settlePreviewPaintHandshake(consumed: boolean): void {
  previewPaintHandshakeState = consumed ? 'consumed' : 'idle'
  const waiters = [...previewPaintHandshakeWaiters]
  previewPaintHandshakeWaiters.clear()
  for (const waiter of waiters) waiter(consumed)
}

export function resetArtifactGalleryPreviewPaintHandshake(): void {
  settlePreviewPaintHandshake(false)
}

export function armArtifactGalleryPreviewPaintHandshake(): void {
  if (previewPaintHandshakeState === 'consumed') return
  previewPaintHandshakeState = 'pending'
}

export function notifyArtifactGalleryPreviewPaintConsumed(): void {
  previewPaintHandshakeState = 'consumed'
  const waiters = [...previewPaintHandshakeWaiters]
  previewPaintHandshakeWaiters.clear()
  for (const waiter of waiters) waiter(true)
}

export function readArtifactGalleryPreviewPaintHandshake(): ArtifactGalleryPreviewPaintHandshakeState {
  return previewPaintHandshakeState
}

/**
 * Resolves true when the completed preview consumed a painted frame before
 * `boundedMs`; resolves false on timeout, reset, or when no preview is pending
 * (nothing to wait for).
 */
export function waitForArtifactGalleryPreviewPaintHandshake(boundedMs: number): Promise<boolean> {
  if (previewPaintHandshakeState !== 'pending') return Promise.resolve(false)
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      previewPaintHandshakeWaiters.delete(waiter)
      resolve(false)
    }, boundedMs)
    // Invoked only after registration below, so `timer` is always initialized.
    const waiter = (consumed: boolean) => {
      clearTimeout(timer)
      resolve(consumed)
    }
    previewPaintHandshakeWaiters.add(waiter)
  })
}

ensureQualificationBridge()
