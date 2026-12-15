import { describe, expect, it } from 'vitest'
import type { ProjectHistory } from '../../history/project-history'
import type { ProjectDocument, Target } from '../../model/types'
import type { ReadOnlyProjectOpenResult } from '../../project-file/icon-project'
import { defaultTargetScopes } from './app-defaults'
import { planProjectTransition } from './project-transition'

// The planner reads only the source identity, origin, and enabled targets of a project.
function project(
  sha: string,
  origin: 'upload' | 'catalog' | 'text' = 'upload',
  enabledTargets: readonly Target[] = ['android', 'ios', 'web'],
): ProjectDocument {
  return {
    source: { kind: 'raster', sha256: sha },
    sourceOrigin: { kind: origin },
    enabledTargets,
  } as unknown as ProjectDocument
}
const historyOf = (present: ProjectDocument) => ({ present }) as unknown as ProjectHistory

const before = project('a')
const context = { previous: before, activeTarget: 'ios' as Target }

describe('Project Transition', () => {
  it('replacing the source shows the producing tab, resets the text draft, and keeps target choices', () => {
    const next = project('b')
    const plan = planProjectTransition({ kind: 'replace-source', history: historyOf(next), sourceView: 'icons' }, context)
    expect(plan.history?.present).toBe(next)
    expect(plan.sourceView).toEqual({ value: 'icons' })
    expect(plan.readOnlyProject).toEqual({ value: undefined })
    expect(plan.savedProject).toEqual({ keep: true })
    expect(plan.activeTarget).toEqual({ keep: true })
    expect(plan.closeCustomize).toBe(false)
    expect(plan.textDraft).toEqual({ kind: 'reset', project: undefined })
    expect(plan.discardCompareBaseline).toBe(true)
  })

  it('applying text accepts the applied draft instead of resetting it', () => {
    const next = project('b', 'text')
    const plan = planProjectTransition({ kind: 'replace-source', history: historyOf(next), sourceView: 'text' }, context)
    expect(plan.textDraft).toEqual({ kind: 'accept-applied', project: next })
  })

  it('keeps the compare baseline when the source identity is unchanged or there was no project', () => {
    const same = project('a')
    expect(planProjectTransition({ kind: 'replace-source', history: historyOf(same), sourceView: 'image' }, context)
      .discardCompareBaseline).toBe(false)
    expect(planProjectTransition({ kind: 'replace-source', history: historyOf(same), sourceView: 'image' }, { ...context, previous: undefined })
      .discardCompareBaseline).toBe(false)
  })

  it('undo within the same source keeps the source view, target, and compare baseline', () => {
    const plan = planProjectTransition({ kind: 'step', history: historyOf(project('a')) }, context)
    expect(plan.sourceView).toEqual({ keep: true })
    expect(plan.activeTarget).toEqual({ keep: true })
    expect(plan.readOnlyProject).toEqual({ keep: true })
    expect(plan.closeCustomize).toBe(false)
    expect(plan.discardCompareBaseline).toBe(false)
    expect(plan.textDraft.kind).toBe('reconcile')
  })

  it('undo across a source change follows the restored source and drops the compare baseline', () => {
    const plan = planProjectTransition({ kind: 'step', history: historyOf(project('b', 'catalog')) }, context)
    expect(plan.sourceView).toEqual({ value: 'icons' })
    expect(plan.discardCompareBaseline).toBe(true)
  })

  it('falls back to the first enabled target and closes Customize when the active target is disabled', () => {
    const next = project('a', 'upload', ['web'])
    const plan = planProjectTransition({ kind: 'step', history: historyOf(next) }, context)
    expect(plan.activeTarget).toEqual({ value: 'web' })
    expect(plan.closeCustomize).toBe(true)
  })

  it('opening an editable project marks it saved and seeds the text draft from it', () => {
    const next = project('c', 'text')
    const plan = planProjectTransition({ kind: 'open', history: historyOf(next) }, context)
    expect(plan.savedProject).toEqual({ value: next })
    expect(plan.sourceView).toEqual({ value: 'text' })
    expect(plan.textDraft).toEqual({ kind: 'reset', project: next })
    expect(plan.readOnlyProject).toEqual({ value: undefined })
  })

  it('opening a read-only project leaves no editable history', () => {
    const readOnly = { mode: 'read-only' } as unknown as ReadOnlyProjectOpenResult
    const plan = planProjectTransition({ kind: 'open-read-only', readOnlyProject: readOnly }, context)
    expect(plan.history).toBeUndefined()
    expect(plan.savedProject).toEqual({ value: undefined })
    expect(plan.readOnlyProject).toEqual({ value: readOnly })
    expect(plan.sourceView).toEqual({ value: 'icons' })
    expect(plan.activeTarget).toEqual({ keep: true })
  })

  it('clearing returns every session choice to its first-run default', () => {
    const plan = planProjectTransition({ kind: 'clear' }, context)
    expect(plan.history).toBeUndefined()
    expect(plan.savedProject).toEqual({ value: undefined })
    expect(plan.readOnlyProject).toEqual({ value: undefined })
    expect(plan.sourceView).toEqual({ value: 'image' })
    expect(plan.activeTarget).toEqual({ value: 'android' })
    expect(plan.targetScopes).toEqual({ value: defaultTargetScopes })
    expect(plan.closeCustomize).toBe(true)
    expect(plan.textDraft).toEqual({ kind: 'reset', project: undefined })
  })
})
