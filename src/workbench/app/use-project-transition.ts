import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { ProjectHistory } from '../../history/project-history'
import type { ProjectDocument, Target } from '../../model/types'
import type { ReadOnlyProjectOpenResult } from '../../project-file/icon-project'
import type { useTextDraft } from '../../source-text/use-text-draft'
import type { TargetScope } from '../target-recipe-editor'
import { planProjectTransition, type ProjectTransition } from './project-transition'
import type { SourceView } from './source-catalog'
import type { BackgroundDraft, BackgroundFieldError, WorkbenchCopy } from './workbench-types'

type UseProjectTransitionDeps = Readonly<{
  activeTarget: Target
  discardCompareBaseline: () => void
  historyRef: RefObject<ProjectHistory | undefined>
  setActiveTarget: Dispatch<SetStateAction<Target>>
  setBackgroundDraft: Dispatch<SetStateAction<BackgroundDraft | undefined>>
  setBackgroundError: Dispatch<SetStateAction<BackgroundFieldError | undefined>>
  setBackgroundImageError: Dispatch<SetStateAction<WorkbenchCopy | undefined>>
  setCustomizeOpen: Dispatch<SetStateAction<boolean>>
  setHistory: Dispatch<SetStateAction<ProjectHistory | undefined>>
  setReadOnlyProject: Dispatch<SetStateAction<ReadOnlyProjectOpenResult | undefined>>
  setSavedProject: Dispatch<SetStateAction<ProjectDocument | undefined>>
  setSourceView: Dispatch<SetStateAction<SourceView>>
  setTargetScopes: Dispatch<SetStateAction<Readonly<Record<Target, TargetScope>>>>
  textDraftLifecycle: ReturnType<typeof useTextDraft>[0]
}>

export type TransitionProject = (transition: ProjectTransition) => void

/** Applies `planProjectTransition` to the Workbench's session state. */
export function useProjectTransition(deps: UseProjectTransitionDeps): TransitionProject {
  return (transition) => {
    const plan = planProjectTransition(transition, {
      previous: deps.historyRef.current?.present,
      activeTarget: deps.activeTarget,
    })
    const { textDraft } = plan
    if (textDraft.kind === 'reconcile') deps.textDraftLifecycle.reconcile(textDraft.project)
    else if (textDraft.kind === 'accept-applied') deps.textDraftLifecycle.acceptApplied(textDraft.project)
    if (plan.discardCompareBaseline) deps.discardCompareBaseline()
    deps.historyRef.current = plan.history
    deps.setHistory(plan.history)
    if (!plan.savedProject.keep) deps.setSavedProject(plan.savedProject.value)
    if (!plan.readOnlyProject.keep) deps.setReadOnlyProject(plan.readOnlyProject.value)
    if (!plan.sourceView.keep) deps.setSourceView(plan.sourceView.value)
    if (textDraft.kind === 'reset') deps.textDraftLifecycle.reset(textDraft.project)
    if (!plan.activeTarget.keep) deps.setActiveTarget(plan.activeTarget.value)
    if (!plan.targetScopes.keep) deps.setTargetScopes(plan.targetScopes.value)
    if (plan.closeCustomize) deps.setCustomizeOpen(false)
    deps.setBackgroundDraft(undefined)
    deps.setBackgroundError(undefined)
    deps.setBackgroundImageError(undefined)
  }
}
