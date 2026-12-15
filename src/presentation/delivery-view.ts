import type { ProjectDocument, Target } from '../model/types'
import {
  isBrowserDisplayableArtifact,
  projectArtifactGallery,
  type ArtifactGalleryProjection,
} from './artifact-gallery'
import type { ArtifactPreviewInput } from './artifact-preview'
import {
  reconcileDownloadReviewTreeItemId,
  type ArtifactGalleryState,
  type DeliveryObservation,
  type DeliverySnapshot,
  type DoctorResult,
  type DoctorState,
  type DownloadReviewState,
  type WarningReviewState,
} from './delivery-lifecycle'
import { projectDownloadReview, type DownloadReviewProjection } from './download-review'

export type DeliveryViewInput = Readonly<{
  /** The project currently shown by the Workbench (`history.present`). */
  project: ProjectDocument | undefined
  activeTarget: Target
  selectedArtifactIdentity: string | undefined
  /** The delivery lifecycle's current run, from `delivery.observe()`. */
  observation: DeliveryObservation | undefined
}>

export type DeliveryView = Readonly<{
  doctorState: DoctorState
  activeDoctorResult: DoctorResult | undefined
  doctorIssues: DoctorResult['issues']
  activeArtifactGallery: ArtifactGalleryState | undefined
  artifactGalleryProjection: ArtifactGalleryProjection | undefined
  artifactGalleryDoctorResult: DoctorResult | undefined
  artifactGalleryDoctorState: DoctorResult['state'] | 'pending'
  /** Present only when the selected artifact is prepared and browser-displayable. */
  artifactPreviewRequest: ArtifactPreviewInput | undefined
  activeDownloadReview: DownloadReviewState | undefined
  downloadReviewProjection: DownloadReviewProjection | undefined
  downloadReviewTreeFocusId: string | undefined
  activeWarningReview: WarningReviewState | undefined
  warningReviewReady: boolean
}>

const noIssues: DoctorResult['issues'] = []

/**
 * Projects the delivery lifecycle snapshot onto what the Workbench may show right now.
 *
 * Every delivery result is bound to the project (and, where relevant, the target and attempt)
 * it was produced for. A result for any other project is stale and must not surface. This
 * module owns those staleness rules so the shell only renders the returned view.
 */
export function projectDeliveryView(
  snapshot: DeliverySnapshot,
  { project, activeTarget, selectedArtifactIdentity, observation }: DeliveryViewInput,
): DeliveryView {
  const { doctor, gallery, downloadReview, warningReview } = snapshot

  const activeDoctorResult = doctor && doctor.project === project ? doctor : undefined
  const doctorState: DoctorState = activeDoctorResult?.state ?? 'unvalidated'

  const activeArtifactGallery = gallery && gallery.project === project
    ? gallery.phase === 'editing'
      ? { ...gallery, target: activeTarget }
      : gallery.target === activeTarget ? gallery : undefined
    : undefined
  const artifactGalleryProjection = activeArtifactGallery?.manifest
    ? projectArtifactGallery(activeArtifactGallery.manifest, activeTarget, selectedArtifactIdentity)
    : undefined
  const attempt = activeArtifactGallery?.attempt
  const artifactGalleryDoctorResult = activeArtifactGallery?.phase !== 'cancelled'
    && attempt
    && activeDoctorResult?.attempt === attempt
    ? activeDoctorResult
    : undefined

  const selectedEntry = artifactGalleryProjection?.selected?.entry
  const observedSameAttempt = observation?.attempt?.attemptId === attempt?.attemptId
    && observation?.attempt?.generation === attempt?.generation
    && observation?.attempt?.projectIdentity === attempt?.projectIdentity
    && observation?.target === activeTarget
  const artifactPreviewRequest: ArtifactPreviewInput | undefined = activeArtifactGallery?.phase === 'prepared'
    && attempt
    && selectedEntry
    && isBrowserDisplayableArtifact(selectedEntry)
    ? {
        reader: attempt,
        target: activeTarget,
        artifactIdentity: selectedEntry.artifactIdentity,
        mediaType: selectedEntry.mediaType,
        byteLength: selectedEntry.byteLength,
        visibleStartedAt: observedSameAttempt
          ? observation?.qualificationTiming?.activeTargetPreparedAt
          : undefined,
      }
    : undefined

  const activeDownloadReview = downloadReview && downloadReview.project === project ? downloadReview : undefined
  const downloadReviewProjection = activeDownloadReview
    ? projectDownloadReview(activeDownloadReview.manifest, activeDownloadReview.selectedArtifactIdentity)
    : undefined
  const downloadReviewTreeFocusId = activeDownloadReview && downloadReviewProjection
    ? reconcileDownloadReviewTreeItemId(
        downloadReviewProjection,
        activeDownloadReview.focusedTreeItemId,
        activeDownloadReview.phase === 'complete',
      )
    : undefined

  const activeWarningReview = warningReview
    && warningReview.project === project
    && observation?.attempt === warningReview.attempt
    ? warningReview
    : undefined

  return {
    doctorState,
    activeDoctorResult,
    doctorIssues: activeDoctorResult?.issues ?? noIssues,
    activeArtifactGallery,
    artifactGalleryProjection,
    artifactGalleryDoctorResult,
    artifactGalleryDoctorState: artifactGalleryDoctorResult?.state ?? 'pending',
    artifactPreviewRequest,
    activeDownloadReview,
    downloadReviewProjection,
    downloadReviewTreeFocusId,
    activeWarningReview,
    warningReviewReady: Boolean(activeWarningReview && snapshot.canContinueWarnings),
  }
}
