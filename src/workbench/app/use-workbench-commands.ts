import type { DownloadReviewState } from '../../presentation/delivery-lifecycle'
import type { ProjectDocument } from '../../model/types'
import type { ProjectHistory } from '../../history/project-history'
import type { ScenarioGalleryItem } from '../../presentation/scenario-gallery'
import type { WorkbenchStatus } from './workbench-types'
import type { useProjectFileActions } from './use-project-file-actions'
import type { useRecipeEditing } from './use-recipe-editing'
import type { useTargetControls } from './use-target-controls'
import type { useTextDraft } from '../../source-text/use-text-draft'
import { isEditableControl } from '../../import/source-transfer'
import { isSupportedTarget } from '../../platforms/supported-targets'
import { scenarioGalleryScenarios } from './scenario-catalog'
import { type Dispatch, type RefObject, type SetStateAction } from 'react'
import { type WorkbenchCommand, type WorkbenchCommandBlockedReason, blockedReasonForWorkbenchCommand } from '../command-registry'
import { workbenchMessage } from '../../presentation/workbench-messages'

type UseWorkbenchCommandsDeps = Readonly<{
  activateGalleryScenario: (scenario: ScenarioGalleryItem, focus?: boolean) => void
  activateTarget: ReturnType<typeof useTargetControls>['activateTarget']
  activeDownloadReview: DownloadReviewState | undefined
  activeTextUnready: boolean
  busy: boolean
  compareAvailable: boolean
  compareBaseline: ProjectDocument | undefined
  compareMatchesCurrent: boolean
  doctorHeadingRef: RefObject<HTMLHeadingElement | null>
  downloadReviewHeadingRef: RefObject<HTMLHeadingElement | null>
  handleExitCompare: () => void
  handleRedo: ReturnType<typeof useRecipeEditing>['handleRedo']
  handleSaveProject: ReturnType<typeof useProjectFileActions>['handleSaveProject']
  handleStartCompare: () => void
  handleUndo: ReturnType<typeof useRecipeEditing>['handleUndo']
  handleUpdateCompareBaseline: () => void
  helpButtonRef: RefObject<HTMLButtonElement | null>
  helpOpen: boolean
  helpReturnFocusRef: RefObject<HTMLElement | null>
  history: ProjectHistory | undefined
  project: ProjectDocument | undefined
  projectOpenInputRef: RefObject<HTMLInputElement | null>
  setDoctorExpanded: Dispatch<SetStateAction<boolean>>
  setHelpOpen: Dispatch<SetStateAction<boolean>>
  textDraftDirty: ReturnType<typeof useTextDraft>[1]['dirty']
  updateStatus: (value: WorkbenchStatus) => void
}>

export function useWorkbenchCommands({
  activateGalleryScenario,
  activateTarget,
  activeDownloadReview,
  activeTextUnready,
  busy,
  compareAvailable,
  compareBaseline,
  compareMatchesCurrent,
  doctorHeadingRef,
  downloadReviewHeadingRef,
  handleExitCompare,
  handleRedo,
  handleSaveProject,
  handleStartCompare,
  handleUndo,
  handleUpdateCompareBaseline,
  helpButtonRef,
  helpOpen,
  helpReturnFocusRef,
  history,
  project,
  projectOpenInputRef,
  setDoctorExpanded,
  setHelpOpen,
  textDraftDirty,
  updateStatus,
}: UseWorkbenchCommandsDeps) {
  function workbenchCommandDisabled(command: WorkbenchCommand): boolean {
    switch (command.id) {
      case 'project.save':
        return !project || busy || textDraftDirty || activeTextUnready
      case 'project.open':
        return busy
      case 'history.undo':
        return busy || Boolean(history?.gestureStart) || !history?.past.length
      case 'history.redo':
        return busy || Boolean(history?.gestureStart) || !history?.future.length
      case 'comparison.start':
        return !compareAvailable
      case 'comparison.update-baseline':
        return !project || !compareBaseline || compareMatchesCurrent || busy
      case 'comparison.exit':
        return !compareBaseline
      case 'preview.target.select':
        return !isSupportedTarget(command.payload.targetId)
          || !project?.enabledTargets.includes(command.payload.targetId)
      case 'preview.scenario.select': {
        const scenario = scenarioGalleryScenarios.find(({ id }) => id === command.payload.scenarioId)
        return busy || !scenario || !project?.enabledTargets.includes(scenario.target)
      }
      case 'download-review.open':
        return !activeDownloadReview
      case 'help.open':
        return helpOpen
      case 'doctor.open':
        return false
    }
  }

  function announceBlockedWorkbenchCommand(reason: WorkbenchCommandBlockedReason): void {
    if (reason === 'dialog-open') updateStatus(workbenchMessage('commands.blocked.dialog'))
    if (reason === 'busy') updateStatus(workbenchMessage('commands.blocked.busy'))
    if (reason === 'disabled') updateStatus(workbenchMessage('commands.blocked.disabled'))
  }

  function openWorkbenchHelp(): void {
    if (helpOpen) return
    helpReturnFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : helpButtonRef.current
    setHelpOpen(true)
  }

  function closeWorkbenchHelp(): void {
    const returnFocus = helpReturnFocusRef.current
    setHelpOpen(false)
    window.setTimeout(() => returnFocus?.focus({ preventScroll: true }), 0)
  }

  function dispatchWorkbenchCommand(
    command: WorkbenchCommand,
    invocation: 'visible' | 'shortcut',
    eventTarget: EventTarget | null,
    startedAt?: number,
  ): boolean {
    const dialogOpen = helpOpen || Boolean(activeDownloadReview)
    const blockedReason = blockedReasonForWorkbenchCommand(command, {
      invocation,
      textEntry: isEditableControl(eventTarget),
      dialogOpen: invocation === 'shortcut' && dialogOpen,
      busy,
      disabled: workbenchCommandDisabled(command),
    })
    if (blockedReason) {
      announceBlockedWorkbenchCommand(blockedReason)
      return false
    }

    switch (command.id) {
      case 'project.save':
        void handleSaveProject()
        break
      case 'project.open':
        projectOpenInputRef.current?.click()
        break
      case 'history.undo':
        handleUndo()
        break
      case 'history.redo':
        handleRedo()
        break
      case 'comparison.start':
        handleStartCompare()
        break
      case 'comparison.update-baseline':
        handleUpdateCompareBaseline()
        break
      case 'comparison.exit':
        handleExitCompare()
        break
      case 'preview.target.select':
        if (!isSupportedTarget(command.payload.targetId)) return false
        activateTarget(command.payload.targetId, false, startedAt)
        break
      case 'preview.scenario.select': {
        const scenario = scenarioGalleryScenarios.find(({ id }) => id === command.payload.scenarioId)
        if (!scenario) return false
        activateGalleryScenario(scenario)
        break
      }
      case 'doctor.open':
        setDoctorExpanded(true)
        doctorHeadingRef.current?.focus({ preventScroll: true })
        break
      case 'download-review.open':
        downloadReviewHeadingRef.current?.focus({ preventScroll: true })
        break
      case 'help.open':
        openWorkbenchHelp()
        break
    }
    return true
  }

  return {
    closeWorkbenchHelp,
    dispatchWorkbenchCommand,
  }
}
