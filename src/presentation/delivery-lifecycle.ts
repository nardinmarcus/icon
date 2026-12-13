import type { ProjectDocument, Target } from '../model/types'
import type { DeliveryCompilationAttempt, ExportPhase, WarningReviewDecision, ExportResult, createExportService } from '../export/export-project'
import type { DeliveryManifestRevision } from '../export/delivery-manifest'
import { doctorIssueFromError, type DoctorIssue } from '../diagnostics/issues'
import { createArtifactGalleryAttemptBinding, type ArtifactGalleryAttemptBinding } from './artifact-gallery-attempt-binding'
import { projectDownloadReview, type DownloadReviewProjection } from './download-review'
import { armArtifactGalleryPreviewPaintHandshake, recordArtifactGalleryMeasure, recordPerformanceMeasure, performanceMetricNames } from '../performance/metrics'

/** Stable read capability; compiler controls never cross the lifecycle interface. */
export type DeliveryArtifactReader = Readonly<Pick<DeliveryCompilationAttempt,
  'attemptId' | 'generation' | 'projectIdentity' | 'readArtifactBytes' | 'readDiagnostics'
>>

export type DoctorState = 'unvalidated' | 'validating' | 'prepared' | 'reviewing' | 'passed' | 'passed-with-warnings' | 'failed'
export type DoctorResult = Readonly<{
  state: Exclude<DoctorState, 'unvalidated'>
  project: ProjectDocument
  attempt?: DeliveryArtifactReader
  issues: readonly DoctorIssue[]
  phase: ExportPhase
}>
export type WarningReviewState = Readonly<{
  project: ProjectDocument
  attempt: DeliveryArtifactReader
  warnings: readonly DoctorIssue[]
  reviewedConfirmationKeys: readonly string[]
}>
type ActiveDeliveryRun = {
  readonly project: ProjectDocument
  target: Target
  readonly controller: AbortController
  binding?: ArtifactGalleryAttemptBinding
  galleryRequestGeneration: number
  preparation?: Promise<Readonly<{
    attempt: DeliveryCompilationAttempt
    reader: DeliveryArtifactReader
    manifest: DeliveryManifestRevision
    issues: readonly DoctorIssue[]
  }>>
  attempt?: DeliveryCompilationAttempt
  reader?: DeliveryArtifactReader
  manifest?: DeliveryManifestRevision
  issues: readonly DoctorIssue[]
  phase: ExportPhase
  state: 'preparing' | 'prepared' | 'cancelled' | 'failed' | 'complete'
  downloadRequested: boolean
  reviewRequested: boolean
  /** Stopped only because export was ineligible (e.g. update policy still hydrating). */
  stoppedByExportPolicy?: boolean
  qualificationTiming?: {
    readonly startedAt: number
    readonly target: Target
    activeTargetConsumed: boolean
    activeTargetPreparedAt?: number
    allTargetsConsumed: boolean
    previewVisibleConsumed: boolean
  }
}
export type ArtifactGalleryState = Readonly<{
  project: ProjectDocument
  target: Target
  phase: 'editing' | 'out-of-scope' | 'preparing' | 'prepared' | 'cancelled' | 'failed'
  attempt?: DeliveryArtifactReader
  manifest?: DeliveryManifestRevision
}>

function deriveArtifactGalleryPhase(
  run: Pick<ActiveDeliveryRun, 'state' | 'target'>,
  manifest: DeliveryManifestRevision,
): ArtifactGalleryState['phase'] {
  if (run.state === 'failed') return 'failed'
  if (run.state === 'cancelled') return 'cancelled'
  const targetStatus = manifest.targets.find((state) => state.target === run.target)?.status
  if (targetStatus === 'failed') return 'failed'
  return targetStatus === 'ready' ? 'prepared' : 'preparing'
}

export type DownloadReviewState = Readonly<{
  project: ProjectDocument
  manifest: DeliveryManifestRevision
  selectedArtifactIdentity?: string
  focusedTreeItemId?: string
  reviewConfirmed?: boolean
  phase: 'preparing' | 'reviewing' | 'finalizing' | 'complete' | 'failed'
}>
function downloadReviewTreeItemIds(
  projection: DownloadReviewProjection,
  includeDoctor: boolean,
): readonly string[] {
  return [
    ...projection.groups.flatMap((group) => [
      `group:${group.target}`,
      ...group.entries.map(({ entry }) => `entry:${entry.artifactIdentity}`),
    ]),
    ...(includeDoctor ? ['doctor'] : []),
  ]
}

export function reconcileDownloadReviewTreeItemId(
  projection: DownloadReviewProjection,
  currentTreeItemId: string | undefined,
  includeDoctor: boolean,
): string | undefined {
  const treeItemIds = downloadReviewTreeItemIds(projection, includeDoctor)
  if (currentTreeItemId && treeItemIds.includes(currentTreeItemId)) return currentTreeItemId
  if (projection.selected) return `entry:${projection.selected.entry.artifactIdentity}`
  return treeItemIds[0]
}
export type DeliveryInput = Readonly<{
  project: ProjectDocument | undefined
  target: Target
  editing: boolean
  canExport: () => boolean
  qualificationStartedAt?: number
}>
export type DeliveryEvent =
  | Readonly<{ kind: 'reset' | 'inspection-changed' | 'preparing' | 'download-started' | 'review-ready' | 'review-confirmed' | 'warning-continued' | 'cancelled' | 'blocked' }>
  | Readonly<{ kind: 'warning-review'; count: number }>
  | Readonly<{ kind: 'failed'; error: unknown; downloading: boolean }>
  | Readonly<{ kind: 'downloaded'; filename: string; artifactCount: number; artifactTargets: readonly string[] }>
  | Readonly<{ kind: 'review-dismissed'; destination?: 'download' | 'critical-update' }>
export type DeliverySnapshot = Readonly<{
  gallery?: ArtifactGalleryState
  doctor?: DoctorResult
  downloadReview?: DownloadReviewState
  warningReview?: WarningReviewState
  canContinueWarnings: boolean
  downloading: boolean
  prepareTimingRevision: number
}>
export type DeliveryObservation = Readonly<{
  project: ProjectDocument
  target: Target
  state: ActiveDeliveryRun['state']
  attempt?: DeliveryArtifactReader
  qualificationTiming?: Readonly<NonNullable<ActiveDeliveryRun['qualificationTiming']>>
}>

function reviewedWarningKeys(value: WarningReviewState | undefined): readonly string[] | undefined {
  if (!value) return undefined
  const keys = value.warnings.flatMap((issue) => issue.confirmation ? [issue.confirmation.key] : [])
  return keys.length === value.warnings.length && keys.every((key) => value.reviewedConfirmationKeys.includes(key))
    ? keys : undefined
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}

/** The only Workbench owner of a snapshot-bound compiler attempt and its reviews. */
export function createDeliveryLifecycle(dependencies: Readonly<{
  exporter: Pick<ReturnType<typeof createExportService>, 'createAttempt'>
  handoff: (result: ExportResult) => void
  onEvent?: (event: DeliveryEvent) => void
  isProjectCurrent?: (project: ProjectDocument) => boolean
}>) {
  let input: DeliveryInput | undefined
  let active: ActiveDeliveryRun | undefined
  let snapshot: DeliverySnapshot = Object.freeze({ downloading: false, canContinueWarnings: false, prepareTimingRevision: 0 })
  const listeners = new Set<() => void>()
  let downloadGeneration = 0
  let downloadResolver: { run: ActiveDeliveryRun; resolve: (confirmed: boolean) => void } | undefined
  let warningResolver: { run: ActiveDeliveryRun; resolve: (decision: WarningReviewDecision) => void } | undefined

  const owns = (run: ActiveDeliveryRun) => {
    if (active !== run || input?.project !== run.project) return false
    const projectCurrent = dependencies.isProjectCurrent?.(run.project) ?? true
    return projectCurrent && active === run && input?.project === run.project
  }
  const current = (run: ActiveDeliveryRun) => {
    const generation = downloadGeneration
    return owns(run) && !run.controller.signal.aborted && downloadGeneration === generation
  }
  function publish(patch: Partial<DeliverySnapshot>) {
    const next = { ...snapshot, ...patch }
    snapshot = Object.freeze({ ...next, canContinueWarnings: reviewedWarningKeys(next.warningReview) !== undefined })
    const published = snapshot
    const owner = active
    for (const listener of [...listeners]) {
      if (snapshot !== published || active !== owner) break
      listener()
    }
  }
  function event(value: DeliveryEvent, run?: ActiveDeliveryRun) {
    if (!run || current(run)) dependencies.onEvent?.(value)
  }
  function settleReviews(run: ActiveDeliveryRun) {
    if (downloadResolver?.run === run) {
      const resolver = downloadResolver
      downloadResolver = undefined
      resolver.resolve(false)
    }
    if (warningResolver?.run === run) {
      const resolver = warningResolver
      warningResolver = undefined
      resolver.resolve({ kind: 'cancel' })
    }
  }
  function invalidate(reason: unknown) {
    const run = active
    active = undefined
    downloadGeneration += 1
    if (!run) return
    settleReviews(run)
    run.controller.abort(reason)
    run.attempt?.cancel(reason)
  }
  function gallery(run: ActiveDeliveryRun, manifest = run.attempt?.manifest ?? run.manifest): ArtifactGalleryState {
    return Object.freeze({
      project: run.project, target: run.target,
      phase: !run.project.enabledTargets.includes(run.target) ? 'out-of-scope'
        : manifest ? deriveArtifactGalleryPhase(run, manifest)
          : run.state === 'failed' || run.state === 'cancelled' ? run.state : 'preparing',
      attempt: run.reader, ...(manifest ? { manifest } : {}),
    })
  }
  function review(run: ActiveDeliveryRun, manifest: DeliveryManifestRevision, requestedPhase?: DownloadReviewState['phase']) {
    if (!current(run)) return
    const previous = snapshot.downloadReview
    const sameAttempt = previous?.project === run.project && previous.manifest.attemptId === manifest.attemptId
    const reviewConfirmed = sameAttempt ? previous.reviewConfirmed : false
    const phase = requestedPhase ?? (reviewConfirmed ? 'finalizing' : 'preparing')
    const projection = projectDownloadReview(manifest, sameAttempt ? previous.selectedArtifactIdentity : undefined)
    publish({ downloadReview: Object.freeze({
      project: run.project, manifest, selectedArtifactIdentity: projection.selected?.entry.artifactIdentity,
      focusedTreeItemId: reconcileDownloadReviewTreeItemId(projection, sameAttempt ? previous.focusedTreeItemId : undefined, phase === 'complete'),
      reviewConfirmed, phase,
    }) })
  }
  function fail(run: ActiveDeliveryRun, error: unknown) {
    if (!current(run)) return
    run.state = 'failed'
    const issue = doctorIssueFromError(error)
    run.issues = [...run.issues.filter(({ issueId }) => issueId !== issue.issueId), issue]
    publish({ gallery: gallery(run), doctor: Object.freeze({
      state: 'failed', project: run.project, attempt: run.reader, issues: run.issues, phase: run.phase,
    }) })
    if (!current(run)) return
    if (run.downloadRequested && run.reviewRequested && run.attempt) review(run, run.attempt.manifest, 'failed')
    event({ kind: 'failed', error, downloading: run.downloadRequested }, run)
  }
  function requestTarget(run: ActiveDeliveryRun, target: Target) {
    if (!current(run)) return
    const changed = run.target !== target
    run.target = target
    if (changed) event({ kind: 'inspection-changed' }, run)
    if (!current(run) || run.target !== target) return
    const generation = ++run.galleryRequestGeneration
    const binding = run.binding
    if (!binding) { publish({ gallery: gallery(run) }); return }
    const request = binding.coordinator.request(target)
    if (!current(run) || run.galleryRequestGeneration !== generation) return
    publish({ gallery: gallery(run) })
    if (request.kind === 'out-of-scope') return
    const settle = (prepared?: DeliveryManifestRevision) => {
      if (!current(run) || run.target !== target || run.galleryRequestGeneration !== generation) return
      let prepareTimingRevision = snapshot.prepareTimingRevision
      if (prepared?.attemptId === binding.attempt.attemptId && prepared.targets.some((state) => state.target === target && state.status === 'ready')) {
        armArtifactGalleryPreviewPaintHandshake()
        const timing = run.qualificationTiming
        if (timing && !timing.activeTargetConsumed && timing.target === target) {
          timing.activeTargetConsumed = true
          timing.activeTargetPreparedAt = performance.now()
          prepareTimingRevision += 1
          recordArtifactGalleryMeasure(performanceMetricNames.artifactGalleryActiveTargetPrepare, timing.startedAt, timing.activeTargetPreparedAt, {
            projectIdentity: binding.attempt.projectIdentity, attemptId: binding.attempt.attemptId, generation: binding.attempt.generation, target,
          })
        }
      }
      run.manifest = binding.attempt.manifest
      const projection = gallery(run)
      publish({ prepareTimingRevision, gallery: prepared && projection.phase === 'preparing'
        ? Object.freeze({ ...projection, phase: 'prepared' }) : projection })
    }
    void request.preparation.then((prepared) => settle(prepared), () => settle())
  }
  function start() {
    if (!input) return
    const revision = input
    const { project, target, editing, qualificationStartedAt } = revision
    invalidate('delivery-revision-superseded')
    if (input !== revision) return
    // Assign ownership before publishing: subscribers may synchronously replace it.
    const run: ActiveDeliveryRun | undefined = project && !editing && project.enabledTargets.includes(target) ? {
      project, target, controller: new AbortController(), galleryRequestGeneration: 0,
      issues: [], phase: 'validate', state: 'preparing', downloadRequested: false, reviewRequested: false,
      ...(qualificationStartedAt === undefined ? {} : { qualificationTiming: {
        startedAt: qualificationStartedAt, target, activeTargetConsumed: false, allTargetsConsumed: false, previewVisibleConsumed: false,
      } }),
    } : undefined
    active = run
    publish({
      downloading: false, warningReview: undefined, downloadReview: undefined,
      gallery: project ? Object.freeze({ project, target, phase: editing ? 'editing' : run ? 'preparing' : 'out-of-scope' }) : undefined,
      doctor: run ? Object.freeze({ state: 'validating', project: run.project, issues: [], phase: 'validate' }) : undefined,
    })
    if (!input || active !== run || input.project !== project) return
    event({ kind: 'reset' }, run)
    if (!run || !current(run)) return
    event({ kind: 'preparing' }, run)
    if (!current(run)) return
    run.preparation = prepare(run)
    void run.preparation.catch(() => {})
  }
  async function prepare(run: ActiveDeliveryRun) {
    try {
      const binding = await createArtifactGalleryAttemptBinding(dependencies.exporter, run.project, {
        activeTarget: run.target, signal: run.controller.signal,
        onProgress: (phase) => {
          if (!current(run)) return
          run.phase = phase
          const doctor = snapshot.doctor
          if (doctor?.project === run.project && (!doctor.attempt || doctor.attempt === run.reader)) {
            publish({ doctor: Object.freeze({ ...doctor, phase }) })
          }
        },
        onIssues: (issues) => {
          if (!current(run) || !run.attempt) return
          run.issues = issues
          if (issues.some((issue) => issue.severity === 'warning' && !issue.confirmation?.acknowledged)) {
            publish({ doctor: Object.freeze({ state: 'reviewing', project: run.project, attempt: run.reader, issues, phase: run.phase }) })
          }
        },
        onManifest: (manifest) => {
          if (!current(run)) return
          run.manifest = manifest
          publish({ gallery: gallery(run, manifest) })
          if (current(run) && run.downloadRequested && run.reviewRequested) review(run, manifest)
        },
      })
      const { attempt } = binding
      if (!current(run)) {
        attempt.cancel('delivery-revision-superseded')
        throw new DOMException('Delivery Compilation Attempt was superseded.', 'AbortError')
      }
      run.binding = binding
      run.attempt = attempt
      run.reader = Object.freeze({
        attemptId: attempt.attemptId, generation: attempt.generation, projectIdentity: attempt.projectIdentity,
        readArtifactBytes: (identity: string) => attempt.readArtifactBytes(identity),
        readDiagnostics: () => attempt.readDiagnostics(),
      })
      run.manifest = attempt.manifest
      publish({ gallery: gallery(run) })
      if (!current(run)) throw new DOMException('Delivery preparation was superseded.', 'AbortError')
      if (run.downloadRequested && run.reviewRequested) review(run, attempt.manifest)
      if (!current(run)) throw new DOMException('Delivery preparation was superseded.', 'AbortError')
      // Keep whole-attempt and target readiness independent. Queue target inspection
      // after prepare has started, matching the existing Workbench effect handoff.
      const preparation = attempt.prepare()
      queueMicrotask(() => requestTarget(run, run.target))
      const prepared = await preparation
      if (!current(run)) throw new DOMException('Delivery preparation was superseded.', 'AbortError')
      const timing = run.qualificationTiming
      if (timing && !timing.allTargetsConsumed) {
        timing.allTargetsConsumed = true
        if (prepared.manifest.attemptId === attempt.attemptId && prepared.manifest.isFinal
          && run.project.enabledTargets.every((target) => prepared.manifest.targets.some((state) => state.target === target && state.status === 'ready'))) {
          recordArtifactGalleryMeasure(performanceMetricNames.artifactGalleryAllTargetsPrepare, timing.startedAt, performance.now(), {
            projectIdentity: attempt.projectIdentity, attemptId: attempt.attemptId, generation: attempt.generation,
          })
        }
      }
      run.state = 'prepared'
      run.manifest = prepared.manifest
      run.issues = prepared.issues
      publish({ gallery: gallery(run, prepared.manifest), doctor: Object.freeze({
        state: prepared.issues.some((issue) => issue.severity === 'warning' && !issue.confirmation?.acknowledged) ? 'reviewing' : 'prepared',
        project: run.project, attempt: run.reader, issues: prepared.issues, phase: run.phase,
      }) })
      if (current(run) && run.downloadRequested && run.reviewRequested) review(run, prepared.manifest, 'reviewing')
      return { attempt, reader: run.reader, manifest: prepared.manifest, issues: prepared.issues }
    } catch (error) {
      if (!(isAbortError(error))) fail(run, error)
      throw error
    }
  }
  function cancel(reason: unknown = 'user-cancelled') {
    const run = active
    if (!run || run.controller.signal.aborted) return
    // Abort first; no late continuation (including finally) owns UI publication.
    const downloading = snapshot.downloading
    downloadGeneration += 1
    run.controller.abort(reason)
    settleReviews(run)
    run.attempt?.cancel(reason)
    if (!owns(run)) return
    run.state = reason === 'user-cancelled' ? 'cancelled' : 'failed'
    publish({ downloading: false, warningReview: undefined, downloadReview: undefined, gallery: gallery(run) })
    if (!owns(run)) return
    if (downloading) dependencies.onEvent?.({ kind: 'review-dismissed', destination: reason === 'critical-update' ? 'critical-update' : undefined })
    if (owns(run) && reason === 'critical-update') dependencies.onEvent?.({ kind: 'blocked' })
    else if (owns(run) && downloading) dependencies.onEvent?.({ kind: 'cancelled' })
  }
  // One-click Download finalizes the prepared attempt directly. `review: true`
  // keeps the optional Manifest review: the attempt pauses until confirmReview.
  // Blocking Doctor errors and unreviewed warnings still stop either path.
  async function download(options: Readonly<{ review?: boolean }> = {}) {
    const reviewing = options.review === true
    const run = active
    if (!run || !current(run) || !input?.canExport() || snapshot.downloading
      || run.state === 'failed' || run.state === 'cancelled' || !run.preparation || !current(run)) return
    const generation = ++downloadGeneration
    const isDownloading = () => current(run) && downloadGeneration === generation
    const startedAt = performance.now()
    run.downloadRequested = true
    run.reviewRequested = reviewing
    publish({ downloading: true, warningReview: undefined, downloadReview: undefined })
    if (!isDownloading()) return
    event({ kind: 'download-started' }, run)
    if (!isDownloading()) return
    try {
      if (reviewing && run.manifest) review(run, run.manifest)
      const prepared = await run.preparation
      if (!isDownloading()) return
      const { attempt, reader } = prepared
      if (reviewing) {
        // Install resolvers before publication, so synchronous actions can settle them.
        const confirmation = new Promise<boolean>((resolve) => { downloadResolver = { run, resolve } })
        review(run, prepared.manifest, 'reviewing')
        if (isDownloading() && downloadResolver?.run === run) event({ kind: 'review-ready' }, run)
        const confirmed = await confirmation
        if (!isDownloading()) return
        if (!confirmed) { event({ kind: 'cancelled' }, run); return }
      }
      const result = await attempt.finalize({ reviewWarnings: (warnings) => {
        if (!isDownloading()) return Promise.resolve({ kind: 'cancel' })
        return new Promise<WarningReviewDecision>((resolve) => {
          warningResolver = { run, resolve }
          run.phase = 'review'
          publish({ warningReview: Object.freeze({ project: run.project, attempt: reader, warnings, reviewedConfirmationKeys: Object.freeze([]) }),
            doctor: Object.freeze({ state: 'reviewing', project: run.project, attempt: run.reader, issues: run.issues, phase: 'review' }) })
          if (isDownloading() && warningResolver?.run === run) event({ kind: 'warning-review', count: warnings.length }, run)
        })
      } })
      if (!isDownloading()) return
      const eligibilityInput = input
      const eligible = eligibilityInput?.canExport() ?? false
      if (!isDownloading() || input !== eligibilityInput) return
      if (!eligible) { cancel('critical-update'); return }
      dependencies.handoff(result)
      if (!isDownloading()) return
      run.state = 'complete'
      run.manifest = attempt.manifest
      run.issues = result.report.issues
      recordPerformanceMeasure(performanceMetricNames.defaultExport, startedAt)
      publish({ doctor: Object.freeze({ state: result.report.status, project: run.project, attempt: run.reader, issues: result.report.issues, phase: 'complete' }), gallery: Object.freeze({ ...gallery(run), phase: 'prepared' }) })
      if (!isDownloading()) return
      if (reviewing) review(run, attempt.manifest, 'complete')
      if (!isDownloading()) return
      event({ kind: 'downloaded', filename: result.filename, artifactCount: result.report.artifacts.length, artifactTargets: result.report.artifacts.map((artifact) => artifact.target) }, run)
    } catch (error) {
      if (!isDownloading()) return
      if (isAbortError(error)) cancel('finalization-cancelled')
      else fail(run, error)
    } finally {
      if (isDownloading()) {
        settleReviews(run)
        run.downloadRequested = false
        publish({ downloading: false, warningReview: undefined })
      }
    }
  }
  return Object.freeze({
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    sync(next: DeliveryInput) {
      const previous = input
      input = next
      if (!previous || previous.project !== next.project || previous.editing !== next.editing) start()
      else if (active && active.target !== next.target) requestTarget(active, next.target)
      else if (!active && next.project && !next.editing && next.project.enabledTargets.includes(next.target)) start()
      // A run stopped only by export policy (e.g. the update policy was still
      // hydrating when the project loaded) restarts once export is eligible.
      else if (active?.stoppedByExportPolicy && next.canExport()) start()
      const run = active
      if (input === next && run) {
        const eligible = next.canExport()
        if (!eligible && active === run && input === next && !run.controller.signal.aborted) {
          run.stoppedByExportPolicy = true
          cancel('critical-update')
        }
      }
    },
    dispose(reason: unknown = 'workbench-unmounted') { input = undefined; invalidate(reason) },
    cancel,
    prepareAgain() { if (active?.state === 'cancelled') start() },
    download,
    closeReview() {
      const run = active
      if (!run || !current(run)) return
      // Closing a review abandons only this Download invocation, even during prepare.
      const generation = ++downloadGeneration
      run.downloadRequested = false
      settleReviews(run)
      publish({ downloadReview: undefined, warningReview: undefined, downloading: false })
      if (downloadGeneration !== generation) return
      event({ kind: 'review-dismissed', destination: 'download' }, run)
      if (downloadGeneration === generation) event({ kind: 'cancelled' }, run)
    },
    confirmReview() {
      const resolver = downloadResolver
      const value = snapshot.downloadReview
      const generation = downloadGeneration
      if (!resolver || !current(resolver.run) || downloadResolver !== resolver || snapshot.downloadReview !== value
        || !value || !projectDownloadReview(value.manifest).isComplete
        || resolver.run.attempt?.attemptId !== value.manifest.attemptId) return
      downloadResolver = undefined
      resolver.resolve(true)
      publish({ downloadReview: Object.freeze({ ...value, reviewConfirmed: true, phase: 'finalizing' }) })
      if (downloadGeneration === generation) event({ kind: 'review-confirmed' }, resolver.run)
    },
    focusReview(treeItemId: string, artifactIdentity?: string) {
      const value = snapshot.downloadReview
      if (value) publish({ downloadReview: Object.freeze({ ...value, focusedTreeItemId: treeItemId, selectedArtifactIdentity: artifactIdentity ?? value.selectedArtifactIdentity }) })
    },
    reviewWarning(key: string) {
      const value = snapshot.warningReview
      if (!value || value.reviewedConfirmationKeys.includes(key) || !value.warnings.some((issue) => issue.confirmation?.key === key)) return
      publish({ warningReview: Object.freeze({ ...value, reviewedConfirmationKeys: Object.freeze([...value.reviewedConfirmationKeys, key]) }) })
    },
    continueWarnings() {
      const resolver = warningResolver
      const value = snapshot.warningReview
      const generation = downloadGeneration
      if (!resolver || !current(resolver.run) || warningResolver !== resolver || snapshot.warningReview !== value || !value) return
      const keys = reviewedWarningKeys(value)
      if (!keys) return
      warningResolver = undefined
      resolver.resolve({ kind: 'confirm', confirmationKeys: keys })
      publish({ warningReview: undefined })
      if (downloadGeneration === generation) event({ kind: 'warning-continued' }, resolver.run)
    },
    observe(): DeliveryObservation | undefined {
      const run = active
      if (!run || !owns(run)) return undefined
      return Object.freeze({ project: run.project, target: run.target, state: run.state, attempt: run.reader,
        ...(run.qualificationTiming ? { qualificationTiming: Object.freeze({ ...run.qualificationTiming }) } : {}),
      })
    },
    consumePreviewVisible(attempt: DeliveryArtifactReader): boolean {
      const run = active
      const timing = run?.qualificationTiming
      if (!run || !current(run) || run.reader !== attempt || !timing || timing.previewVisibleConsumed) return false
      timing.previewVisibleConsumed = true
      return true
    },
    clear() {
      const run = active
      const startedAt = performance.now()
      if (run?.attempt && run.preparation) {
        const { attempt, target } = run
        void run.preparation.catch((error: unknown) => {
          if (isAbortError(error)) recordArtifactGalleryMeasure(
            performanceMetricNames.artifactGalleryCancelSettle, startedAt, performance.now(),
            { projectIdentity: attempt.projectIdentity, attemptId: attempt.attemptId, generation: attempt.generation, target },
          )
        })
      }
      input = undefined
      invalidate('project-cleared')
      if (input || active) return
      publish({ gallery: undefined, doctor: undefined, warningReview: undefined, downloadReview: undefined, downloading: false })
    },
  })
}
export type DeliveryLifecycle = ReturnType<typeof createDeliveryLifecycle>
