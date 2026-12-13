import type { DeliveryEvent } from '../../presentation/delivery-lifecycle'
import type { ProjectHistory } from '../../history/project-history'
import type { PwaRuntime } from '../../pwa/runtime'
import type { Target } from '../../model/types'
import type { WorkbenchActivity, WorkbenchError, WorkbenchStatus } from './workbench-types'
import type { exportService } from '../../export/export-project'
import { hasProjectGestureChange } from './app-defaults'
import { targetFileBreakdown } from './format'
import { localizedMessage } from '../../presentation/display-locale'
import { triggerDownload } from './trigger-download'
import { type Dispatch, type RefObject, type SetStateAction, useLayoutEffect } from 'react'
import { useDeliveryLifecycle } from '../../presentation/use-delivery-lifecycle'
import { workbenchMessage } from '../../presentation/workbench-messages'

type UseWorkbenchDeliveryDeps = Readonly<{
  activeTarget: Target
  criticalUpdateNoticeRef: RefObject<HTMLElement | null>
  downloadButtonRef: RefObject<HTMLButtonElement | null>
  exporter: typeof exportService
  history: ProjectHistory | undefined
  historyRef: RefObject<ProjectHistory | undefined>
  otherActivity: WorkbenchActivity | undefined
  pendingArtifactGalleryQualificationEditRef: RefObject<Readonly<{
    startedAt: number
  }> | undefined>
  pendingDoctorFocusRef: RefObject<boolean>
  pendingDownloadReviewFocusRef: RefObject<boolean>
  pwa: PwaRuntime
  setError: Dispatch<SetStateAction<WorkbenchError | undefined>>
  setSelectedArtifactIdentity: Dispatch<SetStateAction<string | undefined>>
  updateStatus: (value: WorkbenchStatus) => void
}>

export function useWorkbenchDelivery({
  activeTarget,
  criticalUpdateNoticeRef,
  downloadButtonRef,
  exporter,
  history,
  historyRef,
  otherActivity,
  pendingArtifactGalleryQualificationEditRef,
  pendingDoctorFocusRef,
  pendingDownloadReviewFocusRef,
  pwa,
  setError,
  setSelectedArtifactIdentity,
  updateStatus,
}: UseWorkbenchDeliveryDeps) {
  function receiveDeliveryEvent(event: DeliveryEvent) {
    switch (event.kind) {
      case 'reset':
      case 'inspection-changed':
        setSelectedArtifactIdentity(undefined)
        break
      case 'preparing':
        pendingArtifactGalleryQualificationEditRef.current = undefined
        setError((current) => current?.surface === 'doctor' ? undefined : current)
        break
      case 'download-started':
        pendingDownloadReviewFocusRef.current = true
        setError(undefined)
        break
      case 'review-dismissed':
        pendingDownloadReviewFocusRef.current = false
        if (event.destination) window.setTimeout(() => {
          const destination = event.destination === 'critical-update' ? criticalUpdateNoticeRef : downloadButtonRef
          destination.current?.focus({ preventScroll: true })
        }, 0)
        break
      case 'failed':
        if (event.downloading) pendingDoctorFocusRef.current = true
        setError({ surface: 'doctor', message: event.error instanceof Error ? event.error.message : workbenchMessage('error.export') })
        updateStatus(workbenchMessage('status.exportStopped'))
        break
      case 'downloaded':
        pendingDoctorFocusRef.current = true
        updateStatus(localizedMessage('status.downloaded', {
          filename: event.filename,
          artifactCount: event.artifactCount,
          breakdown: targetFileBreakdown(event.artifactTargets),
        }))
        break
      case 'warning-review':
        updateStatus(workbenchMessage('status.warningReview', { count: event.count }))
        break
      default: {
        const messages = {
          'review-ready': 'status.downloadReviewReady',
          'review-confirmed': 'status.downloadReviewConfirmed',
          'warning-continued': 'status.warningContinued',
          cancelled: 'status.exportCancelled',
          blocked: 'status.exportBlocked',
        } as const
        updateStatus(workbenchMessage(messages[event.kind]))
      }
    }
  }
  useLayoutEffect(() => {
    historyRef.current = history
  }, [history, historyRef])
  // The lifecycle reads these refs when it syncs, not to render output; kept as-is from the pre-split App.
  // eslint-disable-next-line react-hooks/refs
  const [delivery, deliverySnapshot] = useDeliveryLifecycle({
    project: history?.present,
    target: activeTarget,
    editing: hasProjectGestureChange(history),
    canExport: () => pwa.updatePolicy.state !== 'blocked' && pwa.canExport(),
    // eslint-disable-next-line react-hooks/refs
    qualificationStartedAt: pendingArtifactGalleryQualificationEditRef.current?.startedAt,
  }, {
    exporter,
    handoff: (result) => triggerDownload(result.bytes, result.filename, 'application/zip'),
    onEvent: receiveDeliveryEvent,
    isProjectCurrent: (candidate) => historyRef.current?.present === candidate,
  })
  const { doctor: doctorResult, gallery: artifactGallery, downloadReview, warningReview } = deliverySnapshot
  const activity = deliverySnapshot.downloading ? 'export' : otherActivity

  return {
    activity,
    artifactGallery,
    delivery,
    deliverySnapshot,
    doctorResult,
    downloadReview,
    warningReview,
  }
}
