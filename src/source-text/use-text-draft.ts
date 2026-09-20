import { useLayoutEffect, useMemo, useState } from 'react'
import type { ProjectDocument } from '../model/types'
import { createTextDraft, type TextDraft, type TextDraftDependencies, type TextDraftSnapshot } from './draft'

function createAdapter(defaults: TextDraftDependencies['defaults']) {
  let project: ProjectDocument | undefined
  let compiler: TextDraftDependencies['compiler'] | undefined
  let onCompiled: TextDraftDependencies['onCompiled']
  const create = () => createTextDraft({
    compiler: { compile(input) {
      if (!compiler) throw new Error('Text draft is not mounted.')
      return compiler.compile(input)
    } },
    defaults, onCompiled: () => onCompiled?.(),
  }, project)
  let current = create()
  // Stable event operations forward to the mounted lifetime. Scoped restoration
  // completions remain bound to their original module and cannot revive on replay.
  const draft: TextDraft = Object.freeze({
    getSnapshot: () => current.getSnapshot(),
    subscribe: (listener) => current.subscribe(listener),
    edit: (change) => current.edit(change),
    beginComposition: () => current.beginComposition(),
    endComposition: (text) => current.endComposition(text),
    reset: (next) => current.reset(next),
    reconcile: (next) => current.reconcile(next),
    acceptApplied: (next) => current.acceptApplied(next),
    beginRestoration: () => current.beginRestoration(),
    sourceForApply: (busy) => current.sourceForApply(busy),
    dispose: () => current.dispose(),
  })
  return {
    draft,
    update(next: ProjectDocument | undefined, dependencies: Pick<TextDraftDependencies, 'compiler' | 'onCompiled'>) {
      project = next
      compiler = dependencies.compiler
      onCompiled = dependencies.onCompiled
      current.reconcile(project)
    },
    mount(publish: (snapshot: TextDraftSnapshot) => void) {
      current.dispose()
      const mounted = create()
      current = mounted
      const unsubscribe = mounted.subscribe(() => publish(mounted.getSnapshot()))
      publish(mounted.getSnapshot())
      return () => { unsubscribe(); mounted.dispose() }
    },
  }
}

/** Subscribed useState preserves React batching; layout owns committed input currentness. */
export function useTextDraft(project: ProjectDocument | undefined, { compiler, defaults, onCompiled }: TextDraftDependencies) {
  const { fontId, letterSpacing } = defaults
  const adapter = useMemo(() => createAdapter({ fontId, letterSpacing }), [fontId, letterSpacing])
  const [snapshot, setSnapshot] = useState(adapter.draft.getSnapshot)
  useLayoutEffect(() => { adapter.update(project, { compiler, onCompiled }) })
  useLayoutEffect(() => adapter.mount(setSnapshot), [adapter])
  return [adapter.draft, snapshot] as const
}
