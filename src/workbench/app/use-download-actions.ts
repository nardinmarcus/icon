import { triggerDownload } from './trigger-download'
import type { createExtrasService } from '../../export/extras-service'
import type { PwaRuntime } from '../../pwa/runtime'
import type { Dispatch, MouseEvent as ReactMouseEvent, RefObject, SetStateAction } from 'react'
import type { ExtrasBundleState, ExtrasProgressFacts, WorkbenchError, WorkbenchStatus } from './workbench-types'
import type { ProjectDocument } from '../../model/types'
import type { ProjectHistory } from '../../history/project-history'
import type { useDeliveryLifecycle } from '../../presentation/use-delivery-lifecycle'
import { IconError } from '../../core/IconError'
import { presentExtrasRequestError, workbenchMessage } from '../../presentation/workbench-messages'

type UseDownloadActionsDeps = Readonly<{
  activeExtrasBundleState: ExtrasBundleState | undefined
  busy: boolean
  delivery: ReturnType<typeof useDeliveryLifecycle>[0]
  extrasGenerateButtonRef: RefObject<HTMLButtonElement | null>
  extrasPngEnabled: boolean
  extrasService: ReturnType<typeof createExtrasService>
  extrasSizeDraft: string
  extrasSvgEnabled: boolean
  extrasWebpEnabled: boolean
  historyRef: RefObject<ProjectHistory | undefined>
  project: ProjectDocument | undefined
  pwa: PwaRuntime
  setError: Dispatch<SetStateAction<WorkbenchError | undefined>>
  setExtrasBundleState: Dispatch<SetStateAction<ExtrasBundleState | undefined>>
  setExtrasHeartbeat: Dispatch<SetStateAction<number>>
  setExtrasProgress: Dispatch<SetStateAction<ExtrasProgressFacts | undefined>>
  updateStatus: (value: WorkbenchStatus) => void
}>

export function useDownloadActions({
  activeExtrasBundleState,
  busy,
  delivery,
  extrasGenerateButtonRef,
  extrasPngEnabled,
  extrasService,
  extrasSizeDraft,
  extrasSvgEnabled,
  extrasWebpEnabled,
  historyRef,
  project,
  pwa,
  setError,
  setExtrasBundleState,
  setExtrasHeartbeat,
  setExtrasProgress,
  updateStatus,
}: UseDownloadActionsDeps) {
  async function handleGenerateExtras() {
    if (!project) return
    const snapshotProject = project
    const requestedFormats: Array<'png' | 'webp' | 'svg'> = []
    if (extrasPngEnabled) requestedFormats.push('png')
    if (extrasWebpEnabled) requestedFormats.push('webp')
    if (extrasSvgEnabled) requestedFormats.push('svg')
    if (requestedFormats.length === 0) return
    setExtrasBundleState({ state: 'pending', project: snapshotProject })
    setExtrasProgress(undefined)
    setExtrasHeartbeat(0)
    try {
      const bundle = await extrasService.start(snapshotProject, extrasSizeDraft, requestedFormats, {
        onProgress: (progress) => { setExtrasProgress(progress) },
      })
      if (historyRef.current?.present !== snapshotProject) return
      setExtrasBundleState({ state: 'ready', project: snapshotProject, bundle })
    } catch (caught) {
      if (
        historyRef.current?.present !== snapshotProject
        || (caught instanceof DOMException && caught.name === 'AbortError')
      ) return
      setExtrasBundleState({
        state: 'error',
        project: snapshotProject,
        message: caught instanceof IconError
          ? presentExtrasRequestError(caught.code) ?? workbenchMessage('extras.error')
          : workbenchMessage('extras.error'),
      })
    } finally {
      setExtrasProgress(undefined)
    }
  }

  function handleCancelExtras() {
    extrasService.cancel('extras-user-cancelled')
    setExtrasBundleState(undefined)
    setExtrasProgress(undefined)
    window.setTimeout(() => {
      extrasGenerateButtonRef.current?.focus({ preventScroll: true })
    }, 0)
  }

  function handleDownloadExtras() {
    if (activeExtrasBundleState?.state !== 'ready') return
    triggerDownload(activeExtrasBundleState.bundle.bytes, activeExtrasBundleState.bundle.filename, 'application/zip')
  }

  function handleDownload() {
    if (!project || busy || !pwa.canExport()) return
    setError(undefined)
    void delivery.download()
  }

  function handleReviewDownload() {
    if (!project || busy || !pwa.canExport()) return
    setError(undefined)
    void delivery.download({ review: true })
  }

  function handleCancelExport(event: ReactMouseEvent<HTMLButtonElement>) {
    event.currentTarget.focus()
    updateStatus(workbenchMessage('status.exportCancelling'))
    delivery.cancel('user-cancelled')
  }

  function handlePrepareAgain() { delivery.prepareAgain() }
  function handleCloseDownloadReview() { delivery.closeReview() }
  function handleConfirmDownloadReview() { delivery.confirmReview() }
  function handleDownloadReviewTreeFocus(treeItemId: string, artifactIdentity?: string) {
    delivery.focusReview(treeItemId, artifactIdentity)
  }
  function handleReviewWarning(confirmationKey: string) { delivery.reviewWarning(confirmationKey) }
  function handleContinueWarningReview() { delivery.continueWarnings() }

  return {
    handleCancelExport,
    handleCancelExtras,
    handleCloseDownloadReview,
    handleConfirmDownloadReview,
    handleContinueWarningReview,
    handleDownload,
    handleDownloadExtras,
    handleDownloadReviewTreeFocus,
    handleGenerateExtras,
    handlePrepareAgain,
    handleReviewDownload,
    handleReviewWarning,
  }
}
