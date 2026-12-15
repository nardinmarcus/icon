import { describe, expect, it } from 'vitest'
import type { DeliveryManifestEntry, DeliveryManifestRevision } from '../export/delivery-manifest'
import type { ProjectDocument } from '../model/types'
import type {
  DeliveryArtifactReader,
  DeliverySnapshot,
  DoctorResult,
} from './delivery-lifecycle'
import { projectDeliveryView, type DeliveryViewInput } from './delivery-view'

const identity = `sha256-${'a'.repeat(64)}`
// The view compares projects by reference only, so opaque stand-ins are enough.
const project = { id: 'current' } as unknown as ProjectDocument
const staleProject = { id: 'stale' } as unknown as ProjectDocument

function entry(artifactIdentity: string, mediaType = 'image/png'): DeliveryManifestEntry {
  return {
    target: 'android',
    artifactIdentity,
    artifactId: artifactIdentity,
    path: `${artifactIdentity}.png`,
    mediaType,
    byteLength: 17,
    sha256: 'b'.repeat(64),
    provenanceRefs: [],
    licenseRefs: [],
    fixtureRefs: [],
    ruleRefs: ['test.rule'],
  }
}

function manifest(entries = [entry('android:launcher')]): DeliveryManifestRevision {
  return {
    schemaVersion: 1,
    attemptId: 'attempt-1',
    revision: 1,
    identity,
    projectIdentity: identity,
    dependencyIdentity: identity,
    isFinal: true,
    targets: [{ target: 'android', status: 'ready' }],
    entries,
  }
}

function reader(attemptId = 'attempt-1'): DeliveryArtifactReader {
  return {
    attemptId,
    generation: 1,
    projectIdentity: identity,
    readArtifactBytes: async () => new Uint8Array(),
    readDiagnostics: async () => [],
  } as unknown as DeliveryArtifactReader
}

function doctor(overrides: Partial<DoctorResult> = {}): DoctorResult {
  return { state: 'passed', project, issues: [], phase: 'complete', ...overrides } as DoctorResult
}

const base: DeliveryViewInput = {
  project,
  activeTarget: 'android',
  selectedArtifactIdentity: undefined,
  observation: undefined,
}

function snapshot(overrides: Partial<DeliverySnapshot> = {}): DeliverySnapshot {
  return { canContinueWarnings: false, downloading: false, prepareTimingRevision: 0, ...overrides }
}

describe('Delivery view', () => {
  it('shows nothing and an unvalidated Doctor before any delivery run', () => {
    const view = projectDeliveryView(snapshot(), base)
    expect(view.doctorState).toBe('unvalidated')
    expect(view.doctorIssues).toEqual([])
    expect(view.activeArtifactGallery).toBeUndefined()
    expect(view.artifactPreviewRequest).toBeUndefined()
    expect(view.activeDownloadReview).toBeUndefined()
    expect(view.activeWarningReview).toBeUndefined()
    expect(view.artifactGalleryDoctorState).toBe('pending')
  })

  it('hides every result produced for a different project', () => {
    const attempt = reader()
    const view = projectDeliveryView(snapshot({
      doctor: doctor({ project: staleProject, issues: [{ id: 'x' } as never] }),
      gallery: { project: staleProject, target: 'android', phase: 'prepared', attempt, manifest: manifest() },
      downloadReview: { project: staleProject, manifest: manifest(), phase: 'reviewing' },
      warningReview: { project: staleProject, attempt, warnings: [], reviewedConfirmationKeys: [] },
      canContinueWarnings: true,
    }), { ...base, observation: { project: staleProject, target: 'android', state: 'prepared', attempt } })
    expect(view.doctorState).toBe('unvalidated')
    expect(view.doctorIssues).toEqual([])
    expect(view.activeArtifactGallery).toBeUndefined()
    expect(view.activeDownloadReview).toBeUndefined()
    expect(view.activeWarningReview).toBeUndefined()
    expect(view.warningReviewReady).toBe(false)
  })

  it('follows the active target while editing but hides a prepared gallery for another target', () => {
    const editing = projectDeliveryView(snapshot({
      gallery: { project, target: 'web', phase: 'editing' },
    }), base)
    expect(editing.activeArtifactGallery?.target).toBe('android')

    const otherTarget = projectDeliveryView(snapshot({
      gallery: { project, target: 'web', phase: 'prepared', attempt: reader(), manifest: manifest() },
    }), base)
    expect(otherTarget.activeArtifactGallery).toBeUndefined()
  })

  it('requests a preview only for a prepared, browser-displayable selection', () => {
    const attempt = reader()
    const gallery = { project, target: 'android' as const, phase: 'prepared' as const, attempt, manifest: manifest() }
    const observation = {
      project,
      target: 'android' as const,
      state: 'prepared' as const,
      attempt,
      qualificationTiming: {
        startedAt: 1,
        target: 'android' as const,
        activeTargetConsumed: true,
        activeTargetPreparedAt: 42,
        allTargetsConsumed: false,
        previewVisibleConsumed: false,
      },
    }
    const view = projectDeliveryView(snapshot({ gallery }), { ...base, observation })
    expect(view.artifactPreviewRequest).toEqual({
      reader: attempt,
      target: 'android',
      artifactIdentity: 'android:launcher',
      mediaType: 'image/png',
      byteLength: 17,
      visibleStartedAt: 42,
    })

    const otherRun = projectDeliveryView(snapshot({ gallery }), {
      ...base,
      observation: { ...observation, attempt: reader('attempt-2') },
    })
    expect(otherRun.artifactPreviewRequest?.visibleStartedAt).toBeUndefined()

    const preparing = projectDeliveryView(snapshot({ gallery: { ...gallery, phase: 'preparing' } }), base)
    expect(preparing.artifactPreviewRequest).toBeUndefined()

    const text = projectDeliveryView(snapshot({
      gallery: { ...gallery, manifest: manifest([entry('android:notes', 'text/plain')]) },
    }), base)
    expect(text.artifactGalleryProjection?.selected).toBeDefined()
    expect(text.artifactPreviewRequest).toBeUndefined()
  })

  it('binds the gallery Doctor result to the same attempt and drops it once cancelled', () => {
    const attempt = reader()
    const gallery = { project, target: 'android' as const, phase: 'prepared' as const, attempt, manifest: manifest() }
    const bound = projectDeliveryView(snapshot({ gallery, doctor: doctor({ attempt }) }), base)
    expect(bound.artifactGalleryDoctorState).toBe('passed')

    const otherAttempt = projectDeliveryView(snapshot({ gallery, doctor: doctor({ attempt: reader('attempt-2') }) }), base)
    expect(otherAttempt.artifactGalleryDoctorState).toBe('pending')
    expect(otherAttempt.doctorState).toBe('passed')

    const cancelled = projectDeliveryView(snapshot({
      gallery: { ...gallery, phase: 'cancelled' },
      doctor: doctor({ attempt }),
    }), base)
    expect(cancelled.artifactGalleryDoctorResult).toBeUndefined()
  })

  it('opens the warning review only for the observed attempt and gates continue on the lifecycle', () => {
    const attempt = reader()
    const warningReview = { project, attempt, warnings: [], reviewedConfirmationKeys: [] }
    const observation = { project, target: 'android' as const, state: 'prepared' as const, attempt }
    const ready = projectDeliveryView(snapshot({ warningReview, canContinueWarnings: true }), { ...base, observation })
    expect(ready.activeWarningReview).toBe(warningReview)
    expect(ready.warningReviewReady).toBe(true)

    const notReady = projectDeliveryView(snapshot({ warningReview }), { ...base, observation })
    expect(notReady.warningReviewReady).toBe(false)

    const superseded = projectDeliveryView(snapshot({ warningReview, canContinueWarnings: true }), {
      ...base,
      observation: { ...observation, attempt: reader('attempt-2') },
    })
    expect(superseded.activeWarningReview).toBeUndefined()
  })

  it('reconciles the Download Review tree focus, adding the Doctor row once complete', () => {
    const reviewing = projectDeliveryView(snapshot({
      downloadReview: { project, manifest: manifest(), phase: 'reviewing', focusedTreeItemId: 'doctor' },
    }), base)
    expect(reviewing.downloadReviewProjection).toBeDefined()
    expect(reviewing.downloadReviewTreeFocusId).not.toBe('doctor')

    const complete = projectDeliveryView(snapshot({
      downloadReview: { project, manifest: manifest(), phase: 'complete', focusedTreeItemId: 'doctor' },
    }), base)
    expect(complete.downloadReviewTreeFocusId).toBe('doctor')
  })
})
