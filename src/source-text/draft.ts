import { IconError } from '../core/IconError'
import { deepFreeze } from '../core/freeze'
import { sourceIdentityKey } from '../model/source-identity'
import type { ImportedText, ProjectDocument } from '../model/types'
import type { SourceTextCompileInput } from './compiler'
import { normalizeGraphemePolicyText } from './graphemes'

export type TextDraftValues = Readonly<{ text: string; fontId: string; letterSpacing: number }>
export type TextDraftError = Readonly<{ kind: 'text-rule' | 'emoji-sequence' }> | Readonly<{ kind: 'compile'; message?: string }>
export type TextDraftCompilation = Readonly<
  | { state: 'idle' | 'loading' }
  | { state: 'ready'; source: ImportedText }
  | { state: 'error'; error: TextDraftError }
>
export type TextDraftSnapshot = TextDraftValues & Readonly<{
  composing: boolean
  dirty: boolean
  compilation: TextDraftCompilation
}>
export type TextDraftDependencies = Readonly<{
  compiler: { compile(input: SourceTextCompileInput): Promise<ImportedText> }
  defaults: Omit<TextDraftValues, 'text'>
  onCompiled?: () => void
}>

function policyError(text: string): TextDraftError | undefined {
  try { normalizeGraphemePolicyText(text) } catch (caught) {
    if (caught instanceof IconError) {
      const codePoint = Number.parseInt(String(caught.details?.codePoint ?? '').replace(/^U\+/, ''), 16)
      if (caught.code === 'source-text.multiscalar-grapheme'
        || (caught.code === 'source-text.unsupported-script' && (
          (codePoint >= 0x1f000 && codePoint <= 0x1faff) || (codePoint >= 0x2600 && codePoint <= 0x27bf)
          || (codePoint >= 0x1f3fb && codePoint <= 0x1f3ff) || codePoint === 0xfe0f || codePoint === 0x200d
        ))) return { kind: 'emoji-sequence' }
    }
    return { kind: 'text-rule' }
  }
}

/** Owns draft intent and publication validity; never cancels font/raster work or commits history. */
export function createTextDraft({ compiler, defaults, onCompiled }: TextDraftDependencies, initialProject?: ProjectDocument) {
  let snapshot: TextDraftSnapshot = deepFreeze({ text: '', ...defaults, dirty: false, composing: false, compilation: { state: 'idle' } })
  let committed = initialProject
  let revision = 0
  let editRevision = 0
  let restorationRevision = 0
  let disposed = false
  let compositionCommit: string | undefined
  const listeners = new Set<() => void>()

  function dirty(values: TextDraftValues): boolean {
    const intent = committed?.source.kind === 'text' ? committed.source.intent : undefined
    // Deliberately compare raw input, not the compiler's NFC-normalized intent.
    return intent ? values.text !== intent.text || values.fontId !== intent.font.id || values.letterSpacing !== intent.letterSpacing : values.text.length > 0
  }
  function publish(next: TextDraftSnapshot) {
    // Source replacement can reset first and commit its project in layout later.
    // Do not force a second React flush when that idle draft has not changed.
    if (snapshot.compilation.state === 'idle' && next.compilation.state === 'idle'
      && snapshot.text === next.text && snapshot.fontId === next.fontId
      && snapshot.letterSpacing === next.letterSpacing && snapshot.composing === next.composing
      && snapshot.dirty === next.dirty) return
    snapshot = deepFreeze(next)
    for (const listener of [...listeners]) {
      if (disposed || snapshot !== next) break
      listener()
    }
  }
  function current(request: number) { return !disposed && revision === request }
  function reset(project?: ProjectDocument) {
    if (disposed) return
    ++revision
    ++restorationRevision
    committed = project
    compositionCommit = undefined
    const source = project?.source.kind === 'text' ? project.source : undefined
    publish({
      ...(source ? { text: source.intent.text, fontId: source.intent.font.id, letterSpacing: source.intent.letterSpacing } : { text: '', ...defaults }),
      composing: false, dirty: false, compilation: source ? { state: 'ready', source } : { state: 'idle' },
    })
  }
  function compile(values: TextDraftValues & { composing: boolean }) {
    const request = ++revision
    const { text, fontId, letterSpacing } = values
    const isDirty = dirty(values)
    const error = text && !values.composing ? policyError(text) : undefined
    const canonical = !isDirty && committed?.source.kind === 'text' ? committed.source : undefined
    const compilation: TextDraftCompilation = !text || values.composing ? { state: 'idle' }
      : canonical ? { state: 'ready', source: canonical }
        : error ? { state: 'error', error } : { state: 'loading' }
    publish({ ...values, dirty: isDirty, compilation })
    // Subscriptions are synchronous and may reset, edit, or dispose during publication.
    if (!current(request) || compilation.state !== 'loading') return
    const fail = (caught: unknown) => {
      if (!current(request)) return
      publish({ ...snapshot, compilation: { state: 'error', error: { kind: 'compile', message: caught instanceof Error ? caught.message : undefined } } })
    }
    try {
      void compiler.compile({ text, fontId, letterSpacing }).then((source) => {
        if (!current(request)) return
        publish({ ...snapshot, compilation: { state: 'ready', source } })
        if (current(request)) onCompiled?.()
      }, fail)
    } catch (caught) { fail(caught) }
  }
  function edit(change: Partial<TextDraftValues>) {
    if (disposed) return
    ++editRevision
    // Only a text-bearing input consumes the pending composition commit; font
    // and spacing changes never did in the Workbench handlers, so a later
    // trailing input still dedupes against the committed composition text.
    if (change.text === undefined) return compile({ ...snapshot, ...change })
    const trailingComposition = compositionCommit === change.text
      && (change.fontId === undefined || change.fontId === snapshot.fontId)
      && (change.letterSpacing === undefined || change.letterSpacing === snapshot.letterSpacing)
    compositionCommit = undefined
    if (!trailingComposition) compile({ ...snapshot, ...change })
  }
  function acceptApplied(project: ProjectDocument) {
    if (disposed) return
    committed = project
    const nextDirty = dirty(snapshot)
    if (snapshot.dirty !== nextDirty) publish({ ...snapshot, dirty: nextDirty })
  }

  reset(initialProject)
  return Object.freeze({
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      if (!disposed) listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    edit,
    beginComposition() {
      if (disposed) return
      ++editRevision
      ++revision
      compositionCommit = undefined
      publish({ ...snapshot, composing: true, compilation: { state: 'idle' } })
    },
    endComposition(text: string) {
      if (disposed) return
      ++editRevision
      compositionCommit = text
      compile({ ...snapshot, text, composing: false })
    },
    reset,
    reconcile(project?: ProjectDocument) {
      if (disposed || project === committed) return
      const changed = (project && sourceIdentityKey(project)) !== (committed && sourceIdentityKey(committed))
      if (changed) reset(project)
      else if (project) acceptApplied(project)
      else committed = project
    },
    // History snapshots copy Source objects. Explicit acknowledgement preserves raw
    // draft input after Apply without mistaking a later Open/Undo for that Apply.
    acceptApplied,
    beginRestoration() {
      const edits = editRevision
      const scope = ++restorationRevision
      const alreadyDirty = dirty(snapshot)
      let completed = false
      return (project: ProjectDocument) => {
        if (disposed || completed || scope !== restorationRevision) return
        completed = true
        // Compare against PRE-restore intent, including edits that returned to it.
        if (alreadyDirty || edits !== editRevision || dirty(snapshot)) acceptApplied(project)
        else reset(project)
      }
    },
    sourceForApply: (busy: boolean) => !disposed && !busy && !snapshot.composing && snapshot.dirty && snapshot.compilation.state === 'ready' ? snapshot.compilation.source : undefined,
    dispose() {
      disposed = true
      ++revision
      ++restorationRevision
      listeners.clear()
    },
  })
}

export type TextDraft = ReturnType<typeof createTextDraft>
