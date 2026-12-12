import type { AndroidLegacyShape, ProjectDocument, Target } from '../../model/types'
import type { BackgroundDraft, BackgroundFieldError, TargetDiagnosticState, WorkbenchCopy, WorkbenchStatus } from './workbench-types'
import type { Dispatch, KeyboardEvent, RefObject, SetStateAction } from 'react'
import type { DoctorIssue } from '../../diagnostics/issues'
import type { DoctorState } from '../../presentation/delivery-lifecycle'
import type { IosAppearance, TargetScope } from '../target-recipe-editor'
import type { PendingArtifactGallerySelection } from './pending-state'
import type { WorkbenchCommand } from '../command-registry'
import type { WorkbenchTranslator } from './translators'
import type { useDeliveryLifecycle } from '../../presentation/use-delivery-lifecycle'
import type { useRecipeEditing } from './use-recipe-editing'
import type { useSingleColumnLayout } from './responsive-layout'
import { defaultBackgroundColor, enabledSupportedTargetsFor, targets } from './app-defaults'
import { isSupportedTarget } from '../../platforms/supported-targets'
import { readArtifactGalleryQualificationContext } from '../../performance/metrics'
import { targetRecipeEditor } from './platform-fixtures'
import { type ProjectHistory, commitProject } from '../../history/project-history'
import { workbenchMessage } from '../../presentation/workbench-messages'

type UseTargetControlsDeps = Readonly<{
  activeScope: TargetScope
  activeTarget: Target
  artifactGallerySelectionFramesRef: RefObject<Readonly<{
    first: number
    second?: number
  }> | undefined>
  busy: boolean
  compactEditing: ReturnType<typeof useSingleColumnLayout>['compactEditing']
  customizeOpen: boolean
  delivery: ReturnType<typeof useDeliveryLifecycle>[0]
  dispatchWorkbenchCommandRef: RefObject<(command: WorkbenchCommand, invocation: 'visible' | 'shortcut', eventTarget: EventTarget | null, startedAt?: number) => boolean>
  doctorIssues: readonly DoctorIssue[]
  doctorState: DoctorState
  editProjectRecipe: ReturnType<typeof useRecipeEditing>['editProjectRecipe']
  pendingArtifactGallerySelectionRef: RefObject<PendingArtifactGallerySelection | undefined>
  pendingTargetFocusRef: RefObject<Target | undefined>
  project: ProjectDocument | undefined
  setActiveTarget: Dispatch<SetStateAction<Target>>
  setBackgroundDraft: Dispatch<SetStateAction<BackgroundDraft | undefined>>
  setBackgroundError: Dispatch<SetStateAction<BackgroundFieldError | undefined>>
  setBackgroundImageError: Dispatch<SetStateAction<WorkbenchCopy | undefined>>
  setCustomizeOpen: Dispatch<SetStateAction<boolean>>
  setHistory: Dispatch<SetStateAction<ProjectHistory | undefined>>
  setTargetScopes: Dispatch<SetStateAction<Readonly<Record<Target, TargetScope>>>>
  targetButtonRefsRef: RefObject<Record<Target, HTMLButtonElement | null>>
  targetCustomizeButtonRefsRef: RefObject<Record<Target, HTMLButtonElement | null>>
  targetScopes: Readonly<Record<Target, TargetScope>>
  updateStatus: (value: WorkbenchStatus) => void
  wt: WorkbenchTranslator
}>

export function useTargetControls({
  activeScope,
  activeTarget,
  artifactGallerySelectionFramesRef,
  busy,
  compactEditing,
  customizeOpen,
  delivery,
  dispatchWorkbenchCommandRef,
  doctorIssues,
  doctorState,
  editProjectRecipe,
  pendingArtifactGallerySelectionRef,
  pendingTargetFocusRef,
  project,
  setActiveTarget,
  setBackgroundDraft,
  setBackgroundError,
  setBackgroundImageError,
  setCustomizeOpen,
  setHistory,
  setTargetScopes,
  targetButtonRefsRef,
  targetCustomizeButtonRefsRef,
  targetScopes,
  updateStatus,
  wt,
}: UseTargetControlsDeps) {
  function beginArtifactGallerySelection(
    operation: 'target' | 'artifact',
    target: Target,
    startedAt: number | undefined,
    artifactIdentity?: string,
  ): void {
    if (startedAt === undefined || !readArtifactGalleryQualificationContext()) return
    const run = delivery.observe()
    const attempt = run?.attempt
    if (!run || !attempt || run.state !== 'prepared') return
    const pendingFrames = artifactGallerySelectionFramesRef.current
    if (pendingFrames) {
      window.cancelAnimationFrame(pendingFrames.first)
      if (pendingFrames.second !== undefined) window.cancelAnimationFrame(pendingFrames.second)
      artifactGallerySelectionFramesRef.current = undefined
    }
    pendingArtifactGallerySelectionRef.current = Object.freeze({
      startedAt,
      operation,
      projectIdentity: attempt.projectIdentity,
      attemptId: attempt.attemptId,
      generation: attempt.generation,
      target,
      ...(artifactIdentity ? { artifactIdentity } : {}),
    })
  }

  function activateTarget(target: Target, focus = false, startedAt?: number) {
    if (!project?.enabledTargets.includes(target)) return
    if (target !== activeTarget) beginArtifactGallerySelection('target', target, startedAt)
    if (target !== activeTarget) setCustomizeOpen(false)
    if (focus) {
      if (target === activeTarget) targetButtonRefsRef.current[target]?.focus()
      else pendingTargetFocusRef.current = target
    }
    setActiveTarget(target)
  }

  function handleTargetPreviewKeyDown(event: KeyboardEvent<HTMLButtonElement>, target: Target) {
    if (!project) return
    const enabled = targets.map((candidate) => candidate.id).filter((candidate) => project.enabledTargets.includes(candidate))
    const index = enabled.indexOf(target)
    let nextIndex: number | undefined
    if (event.key === 'ArrowLeft') nextIndex = (index - 1 + enabled.length) % enabled.length
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % enabled.length
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = enabled.length - 1
    if (nextIndex === undefined) return
    event.preventDefault()
    const nextTarget = enabled[nextIndex]
    const accepted = dispatchWorkbenchCommandRef.current(
      { id: 'preview.target.select', payload: { targetId: nextTarget } },
      'visible',
      event.currentTarget,
      event.nativeEvent.timeStamp,
    )
    if (!accepted) return
    if (nextTarget === activeTarget) targetButtonRefsRef.current[nextTarget]?.focus()
    else pendingTargetFocusRef.current = nextTarget
  }

  function handleTargetEnabled(target: Target, enabled: boolean) {
    if (!project || busy) return
    const currentTargets = project.enabledTargets
    const currentSupportedTargets = enabledSupportedTargetsFor(project)
    if (!enabled && currentSupportedTargets.length === 1) return
    const nextSupportedTargets = targets
      .map((candidate) => candidate.id)
      .filter((candidate) => candidate === target ? enabled : currentTargets.includes(candidate))
    const nextTargets = [
      ...nextSupportedTargets,
      ...currentTargets.filter((candidate) => !isSupportedTarget(candidate)),
    ]
    setHistory((current) => current
      ? commitProject(current, { ...current.present, enabledTargets: nextTargets })
      : current)
    if (!enabled && target === activeTarget) {
      const currentIndex = targets.findIndex((candidate) => candidate.id === target)
      const nextTarget = Array.from({ length: targets.length - 1 }, (_, offset) => (
        targets[(currentIndex + offset + 1) % targets.length].id
      )).find((candidate) => nextTargets.includes(candidate))
      if (nextTarget) {
        pendingTargetFocusRef.current = nextTarget
        setActiveTarget(nextTarget)
        setCustomizeOpen(false)
      }
    }
    updateStatus(workbenchMessage('status.targetEnabled', {
      target: targets.find((candidate) => candidate.id === target)?.name ?? target,
      enabled,
    }))
  }

  function handleCustomizeTarget(target: Target) {
    if (!project?.enabledTargets.includes(target) || compactEditing) return
    const opening = target !== activeTarget || !customizeOpen
    setActiveTarget(target)
    setCustomizeOpen(opening)
  }

  function handleTargetScope(target: Target, scope: TargetScope) {
    if (!project?.enabledTargets.includes(target)) return
    setActiveTarget(target)
    setTargetScopes((current) => ({ ...current, [target]: scope }))
    setCustomizeOpen(true)
  }

  function handleIosAppearanceEnabled(appearance: IosAppearance, enabled: boolean) {
    setHistory((current) => current
      ? commitProject(current, targetRecipeEditor.update(current.present, {
          type: 'set-ios-appearance',
          appearance,
          enabled,
        }))
      : current)
    updateStatus(workbenchMessage('status.iosAppearance', {
      scope: appearance,
      state: enabled ? 'Enabled for delivery' : 'Disabled; saved recipe preserved',
    }))
  }

  function handleDarkTransparentBackground() {
    if (activeTarget !== 'ios' || activeScope !== 'dark') return
    setHistory((current) => {
      if (!current) return current
      return commitProject(current, editProjectRecipe(current.present, (recipe) => {
        const active = recipe.background
        const sourceColor = active.kind === 'solid'
          ? active.color
          : active.kind === 'linear-gradient'
            ? active.startColor
            : defaultBackgroundColor
        return {
          ...recipe,
          background: {
            kind: 'solid',
            color: { ...sourceColor, alpha: 0 },
          },
        }
      }))
    })
    setBackgroundDraft(undefined)
    setBackgroundError(undefined)
    setBackgroundImageError(undefined)
    updateStatus(workbenchMessage('status.iosDarkTransparent'))
  }

  function handleLegacyShapeChange(shape: AndroidLegacyShape) {
    setHistory((current) => current
      ? commitProject(current, targetRecipeEditor.update(current.present, {
          type: 'set-android-legacy-shape',
          shape,
        }))
      : current)
    updateStatus(workbenchMessage('status.androidLegacyShape', { shape: `${shape[0].toUpperCase()}${shape.slice(1)}` }))
  }

  function handleResetTargetScope(target: Target) {
    if (!project || busy) return
    setHistory((current) => current
      ? commitProject(current, targetRecipeEditor.update(current.present, {
          type: 'reset-scope',
          target,
          scope: targetScopes[target],
        }))
      : current)
    targetCustomizeButtonRefsRef.current[target]?.focus()
    updateStatus(workbenchMessage('status.targetScopeReset', {
      target: targets.find((candidate) => candidate.id === target)?.name ?? target,
      scope: targetScopes[target],
    }))
  }

  function handleResetTarget(target: Target) {
    if (!project || busy) return
    setHistory((current) => current
      ? commitProject(current, targetRecipeEditor.update(current.present, {
          type: 'reset-target',
          target,
        }))
      : current)
    targetCustomizeButtonRefsRef.current[target]?.focus()
    updateStatus(workbenchMessage('status.targetReset', { target: targets.find((candidate) => candidate.id === target)?.name ?? target }))
  }

  function targetDiagnosticState(target: Target): TargetDiagnosticState {
    if (!project) return 'not-checked'
    if (!project.enabledTargets.includes(target)) return 'excluded'
    const targetHasWarning = doctorIssues.some((issue) => issue.severity === 'warning' && issue.target === target)
    const targetHasError = doctorIssues.some((issue) => issue.severity === 'error' && issue.target === target)
    if (doctorState === 'validating') return 'validating'
    if (doctorState === 'reviewing') return targetHasWarning ? 'review' : 'checked'
    if (doctorState === 'passed') return 'passed'
    if (doctorState === 'passed-with-warnings') return targetHasWarning ? 'confirmed-warning' : 'passed'
    if (doctorState === 'failed') return targetHasError ? 'error' : 'stopped'
    return 'ready'
  }

  function targetDiagnosticLabel(target: Target): string {
    const state = targetDiagnosticState(target)
    return wt({
      'not-checked': 'targets.state.notChecked',
      excluded: 'targets.state.excluded',
      validating: 'targets.state.validating',
      review: 'targets.state.review',
      checked: 'targets.state.checked',
      passed: 'targets.state.passed',
      'confirmed-warning': 'targets.state.confirmedWarning',
      error: 'targets.state.error',
      stopped: 'targets.state.stopped',
      ready: 'targets.state.ready',
    }[state] as Parameters<typeof wt>[0])
  }

  return {
    activateTarget,
    beginArtifactGallerySelection,
    handleCustomizeTarget,
    handleDarkTransparentBackground,
    handleIosAppearanceEnabled,
    handleLegacyShapeChange,
    handleResetTarget,
    handleResetTargetScope,
    handleTargetEnabled,
    handleTargetPreviewKeyDown,
    handleTargetScope,
    targetDiagnosticLabel,
    targetDiagnosticState,
  }
}
