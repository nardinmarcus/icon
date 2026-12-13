import type { ProjectDocument, Target } from '../../model/types'
import type { ReadOnlyProjectOpenResult } from '../../project-file/icon-project'
import type { SourceView } from './source-catalog'
import type { WorkbenchStatus } from './workbench-types'
import type { recoveryService } from '../../recovery/recovery'
import type { useTextDraft } from '../../source-text/use-text-draft'
import { firstEnabledSupportedTarget, sourceViewForProject } from './app-defaults'
import { localizedMessage } from '../../presentation/display-locale'
import { presentRecoveryWarning, workbenchMessage } from '../../presentation/workbench-messages'
import { type Dispatch, type RefObject, type SetStateAction, useEffect, useState } from 'react'
import { type ProjectHistory, createProjectHistory, sameProjectDocument } from '../../history/project-history'

type UseRecoveryPersistenceDeps = Readonly<{
  /** Uncommitted editor input (Text draft, background hex) that recovery never captures. */
  hasUncommittedDraft: boolean
  /** The project differs from the last formal Open/Save baseline. */
  projectDirty: boolean
  project: ProjectDocument | undefined
  recipeNumericEditing: RefObject<boolean>
  recovery: typeof recoveryService
  recoverySaveEpochRef: RefObject<number>
  recoverySaveRevision: number
  recoverySaveSuppressedRef: RefObject<boolean>
  setActiveTarget: Dispatch<SetStateAction<Target>>
  setCustomizeOpen: Dispatch<SetStateAction<boolean>>
  setHistory: Dispatch<SetStateAction<ProjectHistory | undefined>>
  setReadOnlyProject: Dispatch<SetStateAction<ReadOnlyProjectOpenResult | undefined>>
  setRecoverySaveRevision: Dispatch<SetStateAction<number>>
  setSavedProject: Dispatch<SetStateAction<ProjectDocument | undefined>>
  setSourceView: Dispatch<SetStateAction<SourceView>>
  skipRecipeRecoveryProjectRef: RefObject<ProjectDocument | undefined>
  sourceViewGeneration: RefObject<number>
  statusGeneration: RefObject<number>
  textDraftLifecycle: ReturnType<typeof useTextDraft>[0]
  updateStatus: (value: WorkbenchStatus) => void
  userActionGeneration: RefObject<number>
}>

export function useRecoveryPersistence({
  hasUncommittedDraft,
  projectDirty,
  project,
  recipeNumericEditing,
  recovery,
  recoverySaveEpochRef,
  recoverySaveRevision,
  recoverySaveSuppressedRef,
  setActiveTarget,
  setCustomizeOpen,
  setHistory,
  setReadOnlyProject,
  setRecoverySaveRevision,
  setSavedProject,
  setSourceView,
  skipRecipeRecoveryProjectRef,
  sourceViewGeneration,
  statusGeneration,
  textDraftLifecycle,
  updateStatus,
  userActionGeneration,
}: UseRecoveryPersistenceDeps) {
  // The project snapshot last confirmed in persistent (IndexedDB) recovery.
  // A refresh restores it, so it does not need a leave-page warning.
  const [persistedProject, setPersistedProject] = useState<ProjectDocument>()

  const suppressRecoverySave = (suppressed: boolean) => {
    // Suppression precedes clearing recovery storage: stop trusting the old checkpoint.
    if (suppressed) setPersistedProject(undefined)
    recoverySaveEpochRef.current += 1
    recoverySaveSuppressedRef.current = suppressed
    setRecoverySaveRevision(recoverySaveEpochRef.current)
  }

  useEffect(() => {
    let active = true
    const generation = userActionGeneration.current
    const viewGeneration = sourceViewGeneration.current
    const completeTextRestoration = textDraftLifecycle.beginRestoration()
    void recovery.load().then((outcome) => {
      if (!active || userActionGeneration.current !== generation || !outcome.project) {
        if (active && userActionGeneration.current === generation && outcome.warning) {
          updateStatus(presentRecoveryWarning(outcome.warning))
        }
        return
      }
      if (outcome.project.mode === 'editable') {
        const restoredHistory = createProjectHistory(outcome.project.project)
        // The snapshot was just read from recovery storage: saving it again is redundant
        // and would replace the "restored" status with "auto-saved" moments later.
        skipRecipeRecoveryProjectRef.current = restoredHistory.present
        if (outcome.mode === 'indexeddb') setPersistedProject(restoredHistory.present)
        setHistory(restoredHistory)
        setSavedProject(undefined)
        setActiveTarget(firstEnabledSupportedTarget(outcome.project.project))
        setCustomizeOpen(false)
        if (sourceViewGeneration.current === viewGeneration) setSourceView(sourceViewForProject(outcome.project.project))
        completeTextRestoration(outcome.project.project)
        updateStatus(workbenchMessage('status.recoveryRestored'))
      } else {
        setSavedProject(undefined)
        setReadOnlyProject(outcome.project)
        updateStatus(workbenchMessage('status.recoveryRestoredReadOnly', { name: outcome.project.name, schema: outcome.project.schemaVersion }))
      }
    })
    return () => { active = false }
  }, [recovery, textDraftLifecycle, updateStatus, skipRecipeRecoveryProjectRef, setActiveTarget, setCustomizeOpen, setHistory, setReadOnlyProject, setSavedProject, setSourceView, sourceViewGeneration, userActionGeneration])

  // Warn only when a refresh would actually lose work: an uncommitted draft, or project
  // changes not yet confirmed in persistent recovery (debounce pending, recovery failed,
  // or memory-only fallback). Recovered work still reads as unsaved in the UI until a
  // formal project Save, but leaving the page no longer loses it.
  const refreshWouldLoseWork = hasUncommittedDraft || Boolean(
    projectDirty && project && !(persistedProject && sameProjectDocument(persistedProject, project)),
  )

  useEffect(() => {
    if (!refreshWouldLoseWork) return
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [refreshWouldLoseWork])

  useEffect(() => {
    if (!project || recoverySaveSuppressedRef.current) return
    if (skipRecipeRecoveryProjectRef.current === project) {
      skipRecipeRecoveryProjectRef.current = undefined
      return
    }
    if (recipeNumericEditing.current) return
    const generation = statusGeneration.current
    const epoch = recoverySaveEpochRef.current
    const timer = window.setTimeout(() => {
      if (recoverySaveSuppressedRef.current || recoverySaveEpochRef.current !== epoch) return
      void recovery.save(project).then((outcome) => {
        if (outcome.mode === 'indexeddb' && recoverySaveEpochRef.current === epoch) setPersistedProject(project)
        if (statusGeneration.current === generation) {
          updateStatus(outcome.warning
            ? presentRecoveryWarning(outcome.warning)
            : localizedMessage('status.recoverySaved'))
        }
      }).catch(() => {
        if (statusGeneration.current === generation) updateStatus(workbenchMessage('status.recoveryFailed'))
      })
    }, 700)
    return () => window.clearTimeout(timer)
  }, [project, recovery, recoverySaveRevision, updateStatus, recipeNumericEditing, recoverySaveEpochRef, recoverySaveSuppressedRef, skipRecipeRecoveryProjectRef, statusGeneration])

  return {
    suppressRecoverySave,
  }
}
