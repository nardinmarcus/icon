import type { ProjectHistory } from '../../history/project-history'
import type { ProjectDocument, Target } from '../../model/types'
import { sourceIdentityKey } from '../../model/source-identity'
import type { ReadOnlyProjectOpenResult } from '../../project-file/icon-project'
import type { TargetScope } from '../../workbench/target-recipe-editor'
import { defaultTargetScopes, firstEnabledSupportedTarget, sourceViewForProject } from './app-defaults'
import type { SourceView } from './source-catalog'

/**
 * A change of the Workbench's current project: everything other than editing the recipe of
 * the project that is already open.
 */
export type ProjectTransition =
  /** A new source replaces the current one; `sourceView` is the tab that produced it. */
  | Readonly<{ kind: 'replace-source'; history: ProjectHistory; sourceView: SourceView }>
  /** Undo or redo moved the history to another snapshot. */
  | Readonly<{ kind: 'step'; history: ProjectHistory }>
  /** An editable `.icon-project` was opened. */
  | Readonly<{ kind: 'open'; history: ProjectHistory }>
  /** A newer-schema `.icon-project` was opened for inspection only. */
  | Readonly<{ kind: 'open-read-only'; readOnlyProject: ReadOnlyProjectOpenResult }>
  /** The Workbench returns to its empty first-run state. */
  | Readonly<{ kind: 'clear' }>

export type ProjectTransitionContext = Readonly<{
  previous: ProjectDocument | undefined
  activeTarget: Target
}>

type Keep = Readonly<{ keep: true }>
const keep: Keep = Object.freeze({ keep: true })
type Change<T> = Keep | Readonly<{ keep?: false; value: T }>
const set = <T>(value: T): Change<T> => ({ value })

export type ProjectTransitionPlan = Readonly<{
  history: ProjectHistory | undefined
  savedProject: Change<ProjectDocument | undefined>
  readOnlyProject: Change<ReadOnlyProjectOpenResult | undefined>
  sourceView: Change<SourceView>
  activeTarget: Change<Target>
  targetScopes: Change<Readonly<Record<Target, TargetScope>>>
  closeCustomize: boolean
  textDraft:
    | Readonly<{ kind: 'reset'; project: ProjectDocument | undefined }>
    | Readonly<{ kind: 'reconcile' | 'accept-applied'; project: ProjectDocument }>
  discardCompareBaseline: boolean
}>

function sourceChanged(previous: ProjectDocument | undefined, next: ProjectDocument): boolean {
  return previous !== undefined && sourceIdentityKey(previous) !== sourceIdentityKey(next)
}

/** Keeps the active target when the next project still enables it; otherwise falls back. */
function targetFor(next: ProjectDocument, activeTarget: Target) {
  return next.enabledTargets.includes(activeTarget)
    ? { activeTarget: keep, closeCustomize: false }
    : { activeTarget: set(firstEnabledSupportedTarget(next)), closeCustomize: true }
}

/**
 * Decides how the Workbench's session state follows a project transition. Pure: the caller
 * applies the plan (see `useProjectTransition`). Every transition also clears the background
 * draft and its errors, which belong to the project being left.
 */
export function planProjectTransition(
  transition: ProjectTransition,
  { previous, activeTarget }: ProjectTransitionContext,
): ProjectTransitionPlan {
  switch (transition.kind) {
    case 'replace-source': {
      const next = transition.history.present
      return {
        history: transition.history,
        savedProject: keep,
        readOnlyProject: set(undefined),
        sourceView: set(transition.sourceView),
        activeTarget: keep,
        targetScopes: keep,
        closeCustomize: false,
        textDraft: transition.sourceView === 'text'
          ? { kind: 'accept-applied', project: next }
          : { kind: 'reset', project: undefined },
        discardCompareBaseline: sourceChanged(previous, next),
      }
    }
    case 'step': {
      const next = transition.history.present
      const changed = sourceChanged(previous, next)
      return {
        history: transition.history,
        savedProject: keep,
        readOnlyProject: keep,
        sourceView: changed ? set(sourceViewForProject(next)) : keep,
        ...targetFor(next, activeTarget),
        targetScopes: keep,
        textDraft: { kind: 'reconcile', project: next },
        discardCompareBaseline: changed,
      }
    }
    case 'open': {
      const next = transition.history.present
      return {
        history: transition.history,
        savedProject: set(next),
        readOnlyProject: set(undefined),
        sourceView: set(sourceViewForProject(next)),
        ...targetFor(next, activeTarget),
        targetScopes: keep,
        textDraft: { kind: 'reset', project: next },
        discardCompareBaseline: true,
      }
    }
    case 'open-read-only':
      return {
        history: undefined,
        savedProject: set(undefined),
        readOnlyProject: set(transition.readOnlyProject),
        sourceView: set('icons'),
        activeTarget: keep,
        targetScopes: keep,
        closeCustomize: false,
        textDraft: { kind: 'reset', project: undefined },
        discardCompareBaseline: true,
      }
    case 'clear':
      return {
        history: undefined,
        savedProject: set(undefined),
        readOnlyProject: set(undefined),
        sourceView: set('image'),
        activeTarget: set('android'),
        targetScopes: set(defaultTargetScopes),
        closeCustomize: true,
        textDraft: { kind: 'reset', project: undefined },
        discardCompareBaseline: true,
      }
  }
}
