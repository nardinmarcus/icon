import type { TransitionProject } from './use-project-transition'
import { triggerDownload } from './trigger-download'
import type { WorkbenchActivity, WorkbenchCopy, WorkbenchError, WorkbenchStatus } from './workbench-types'
import type { ChangeEvent, Dispatch, RefObject, SetStateAction } from 'react'
import type { DoctorState } from '../../presentation/delivery-lifecycle'
import type { ProjectDocument } from '../../model/types'
import type { PwaRuntime } from '../../pwa/runtime'
import type { WorkbenchTranslator } from './translators'
import type { recoveryService } from '../../recovery/recovery'
import type { useDeliveryLifecycle } from '../../presentation/use-delivery-lifecycle'
import type { useSourceImport } from './use-source-import'
import type { useTextDraft } from '../../source-text/use-text-draft'
import { localizedMessage } from '../../presentation/display-locale'
import { type DoctorIssue, serializeDoctorDiagnostics } from '../../diagnostics/issues'
import { createProjectHistory } from '../../history/project-history'
import { type ProjectShareAdapter, shareIconProject } from '../../project-file/project-share'
import { type ReadOnlyProjectOpenResult, openIconProject, saveIconProject } from '../../project-file/icon-project'
import { workbenchMessage } from '../../presentation/workbench-messages'

type UseProjectFileActionsDeps = Readonly<{
  transitionProject: TransitionProject
  busy: boolean
  clearSupersededSourceImport: ReturnType<typeof useSourceImport>['clearSupersededSourceImport']
  delivery: ReturnType<typeof useDeliveryLifecycle>[0]
  discardCompareBaseline: () => void
  doctorIssues: readonly DoctorIssue[]
  doctorState: DoctorState
  project: ProjectDocument | undefined
  projectShareAdapter: ProjectShareAdapter
  pwa: PwaRuntime
  readOnlyProject: ReadOnlyProjectOpenResult | undefined
  recovery: typeof recoveryService
  setActivity: Dispatch<SetStateAction<WorkbenchActivity | undefined>>
  setError: Dispatch<SetStateAction<WorkbenchError | undefined>>
  setSavedProject: Dispatch<SetStateAction<ProjectDocument | undefined>>
  setSelectingExampleId: Dispatch<SetStateAction<string | undefined>>
  setShareReturnFocusRevision: Dispatch<SetStateAction<number>>
  setUpdateError: Dispatch<SetStateAction<WorkbenchCopy | undefined>>
  shareReturnFocusPendingRef: RefObject<boolean>
  sourceImportingRef: RefObject<boolean>
  sourceViewGenerationRef: RefObject<number>
  suppressRecoverySave: (suppressed: boolean) => void
  textDraftDirty: ReturnType<typeof useTextDraft>[1]['dirty']
  updateBlocker: string | undefined
  updateStatus: (value: WorkbenchStatus) => void
  userActionGenerationRef: RefObject<number>
  wt: WorkbenchTranslator
}>

export function useProjectFileActions({
  busy,
  clearSupersededSourceImport,
  delivery,
  discardCompareBaseline,
  doctorIssues,
  doctorState,
  project,
  projectShareAdapter,
  pwa,
  readOnlyProject,
  recovery,
  setActivity,
  setError,
  setSavedProject,
  setSelectingExampleId,
  setShareReturnFocusRevision,
  setUpdateError,
  shareReturnFocusPendingRef,
  sourceImportingRef,
  sourceViewGenerationRef,
  suppressRecoverySave,
  textDraftDirty,
  updateBlocker,
  updateStatus,
  userActionGenerationRef,
  wt,
  transitionProject,
}: UseProjectFileActionsDeps) {
  async function handleCopyDiagnostics() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable.')
      await navigator.clipboard.writeText(serializeDoctorDiagnostics(doctorState, doctorIssues))
      updateStatus(localizedMessage('status.diagnosticsCopied'))
    } catch {
      updateStatus(localizedMessage('status.diagnosticsCopyFailed'))
    }
  }

  async function handleSaveProject() {
    if (!project || busy) return
    setActivity('save')
    setError(undefined)
    updateStatus(localizedMessage('status.projectSaving'))
    try {
      const result = await saveIconProject(project)
      triggerDownload(result.bytes, result.filename, 'application/vnd.icon-project+zip')
      setSavedProject(project)
      updateStatus(localizedMessage('status.projectSaved', { filename: result.filename }))
    } catch (caught) {
      setError({
        surface: 'project',
        projectControl: 'save',
        message: caught instanceof Error ? caught.message : workbenchMessage('error.projectSave'),
      })
      updateStatus(workbenchMessage('status.projectSaveStopped'))
    } finally {
      setActivity(undefined)
    }
  }

  async function handleShareProject() {
    if (!project || busy) return
    const stopShare = () => {
      setError({
        surface: 'project',
        projectControl: 'share',
        message: workbenchMessage('error.projectShare'),
      })
      updateStatus(workbenchMessage('status.projectShareStopped'))
      shareReturnFocusPendingRef.current = true
      setShareReturnFocusRevision((revision) => revision + 1)
    }
    setActivity('share')
    setError(undefined)
    updateStatus(localizedMessage('status.projectSharing'))
    try {
      const result = await shareIconProject(project, { adapter: projectShareAdapter })
      if (result.kind === 'shared') {
        updateStatus(localizedMessage('status.projectShared'))
      } else if (result.kind === 'unavailable') {
        triggerDownload(result.fallback.bytes, result.fallback.filename, 'application/vnd.icon-project+zip')
        setSavedProject(project)
        updateStatus(localizedMessage('status.projectShareFallback', { filename: result.fallback.filename }))
      } else if (result.kind === 'rejected') {
        updateStatus(workbenchMessage('status.projectShareRejected'))
      } else if (result.kind === 'cancelled') {
        updateStatus(workbenchMessage('status.projectShareCancelled'))
      } else {
        stopShare()
      }
      if (result.kind === 'rejected' || result.kind === 'cancelled') {
        shareReturnFocusPendingRef.current = true
        setShareReturnFocusRevision((revision) => revision + 1)
      }
    } catch {
      stopShare()
    } finally {
      setActivity(undefined)
    }
  }

  async function handleOpenProject(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || busy) return
    discardCompareBaseline()
    const generation = userActionGenerationRef.current + 1
    userActionGenerationRef.current = generation
    clearSupersededSourceImport()
    setSelectingExampleId(undefined)
    setActivity('open')
    setError(undefined)
    updateStatus(workbenchMessage('status.projectOpening'))
    try {
      if (!file.name.toLowerCase().endsWith('.icon-project')) {
        setError({ surface: 'project', projectControl: 'open', message: workbenchMessage('error.projectExtension') })
        updateStatus(workbenchMessage('status.projectOpenNotProject'))
        return
      }
      const opened = await openIconProject(new Uint8Array(await file.arrayBuffer()))
      if (userActionGenerationRef.current !== generation) return
      if (opened.mode === 'read-only') {
        suppressRecoverySave(true)
        transitionProject({ kind: 'open-read-only', readOnlyProject: opened })
        try {
          await recovery.clear()
          updateStatus(workbenchMessage('status.projectOpenedReadOnly', { name: opened.name, schema: opened.schemaVersion }))
        } catch {
          updateStatus(workbenchMessage('status.projectOpenedReadOnlyCache', { name: opened.name }))
        } finally {
          suppressRecoverySave(false)
        }
      } else {
        transitionProject({ kind: 'open', history: createProjectHistory(opened.project) })
        updateStatus(
          opened.fixtureDifferences.length === 0
            ? workbenchMessage('status.projectOpened', { name: file.name })
            : workbenchMessage('status.projectOpenedFixtures', { name: file.name, count: opened.fixtureDifferences.length }),
        )
      }
    } catch (caught) {
      if (userActionGenerationRef.current !== generation) return
      setError({
        surface: 'project',
        projectControl: 'open',
        message: caught instanceof Error ? caught.message : workbenchMessage('error.projectOpen'),
      })
      updateStatus(workbenchMessage('status.projectOpenStopped'))
    } finally {
      if (userActionGenerationRef.current === generation) setActivity(undefined)
    }
  }

  async function handleClearProject() {
    if ((!project && !readOnlyProject && !textDraftDirty) || busy) return
    if (!window.confirm(wt('project.confirmClear'))) return

    discardCompareBaseline()
    userActionGenerationRef.current += 1
    sourceViewGenerationRef.current += 1
    suppressRecoverySave(true)
    clearSupersededSourceImport()
    setSelectingExampleId(undefined)
    setActivity('clear')
    setError(undefined)
    updateStatus(workbenchMessage('status.projectClearing'))
    try {
      await recovery.clear()
      delivery.clear()
      transitionProject({ kind: 'clear' })
      updateStatus(workbenchMessage('status.projectCleared'))
    } catch (caught) {
      setError({
        surface: 'project',
        projectControl: 'clear',
        message: caught instanceof Error ? caught.message : workbenchMessage('error.projectClear'),
      })
      updateStatus(workbenchMessage('status.projectClearStopped'))
    } finally {
      suppressRecoverySave(false)
      setActivity(undefined)
    }
  }

  async function handleApplyUpdate() {
    if (
      (!pwa.updateAvailable && !pwa.reloadRequired)
      || busy
      || updateBlocker
      || sourceImportingRef.current
    ) return

    const checkpointProject = project
    setActivity('update')
    setUpdateError(undefined)
    updateStatus(workbenchMessage(checkpointProject ? 'status.updateSecuring' : 'status.updateApplying'))

    try {
      if (checkpointProject) {
        const checkpoint = await recovery.checkpoint(checkpointProject)
        if (!checkpoint.ok) {
          setUpdateError(workbenchMessage('error.updateCheckpoint', { detail: checkpoint.message }))
          updateStatus(workbenchMessage('status.updatePausedHistory'))
          setActivity(undefined)
          return
        }
      }
      await pwa.activateUpdate()
      updateStatus(workbenchMessage('status.updateActivated'))
    } catch (caught) {
      setUpdateError(caught instanceof Error
        ? workbenchMessage('error.updateActivation', { detail: caught.message })
        : workbenchMessage('error.updateActivationUnknown'))
      updateStatus(workbenchMessage('status.updatePausedProject'))
      setActivity(undefined)
    }
  }

  return {
    handleApplyUpdate,
    handleClearProject,
    handleCopyDiagnostics,
    handleOpenProject,
    handleSaveProject,
    handleShareProject,
  }
}
