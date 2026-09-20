import { expect, it, vi } from 'vitest'
import { createDefaultProject } from '../model/project'
import type { ImportedText } from '../model/types'
import { createTextDraft } from './draft'
import { textSource as source } from './draft-test-fixtures'

const defaults = { fontId: 'abeezee', letterSpacing: 0 }
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

it('compiles a dirty draft and supplies an eligible Source only after readiness and when not busy', async () => {
  const pending = deferred<ImportedText>()
  const compiler = { compile: vi.fn(() => pending.promise) }
  const draft = createTextDraft({ compiler, defaults })
  expect(draft.getSnapshot().dirty).toBe(false)
  draft.edit({ text: 'ICON' })
  expect(draft.getSnapshot()).toMatchObject({ text: 'ICON', dirty: true, compilation: { state: 'loading' } })
  expect(draft.sourceForApply(false)).toBeUndefined()
  const compiled = source('ICON')
  pending.resolve(compiled)
  await pending.promise
  expect(draft.sourceForApply(true)).toBeUndefined()
  expect(draft.sourceForApply(false)).toBe(compiled)
  expect(compiler.compile).toHaveBeenCalledWith({ text: 'ICON', ...defaults })
})

it('publishes only the newest success or error and invalidates on empty input', async () => {
  const first = deferred<ImportedText>()
  const second = deferred<ImportedText>()
  const third = deferred<ImportedText>()
  const compiler = { compile: vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(third.promise) }
  const draft = createTextDraft({ compiler, defaults })
  draft.edit({ text: 'OLD' })
  draft.edit({ text: 'NEW' })
  const newest = source('NEW')
  second.resolve(newest)
  await second.promise
  first.reject(new Error('old failure'))
  await first.promise.catch(() => {})
  expect(draft.sourceForApply(false)).toBe(newest)
  draft.edit({ text: 'LATE' })
  draft.edit({ text: '' })
  third.resolve(source('LATE'))
  await third.promise
  expect(draft.getSnapshot()).toMatchObject({ dirty: false, compilation: { state: 'idle' } })
})

it('holds intermediate IME text without errors and dedupes the trailing input using same-frame font and spacing', async () => {
  const compiler = { compile: vi.fn(async () => source('ICON', 'other', 0.1)) }
  const draft = createTextDraft({ compiler, defaults })
  draft.beginComposition()
  draft.edit({ text: '👍' })
  draft.edit({ fontId: 'other' })
  draft.edit({ letterSpacing: 0.1 })
  expect(draft.getSnapshot()).toMatchObject({ composing: true, compilation: { state: 'idle' } })
  expect(compiler.compile).not.toHaveBeenCalled()
  draft.endComposition('ICON')
  draft.edit({ text: 'ICON' })
  expect(compiler.compile).toHaveBeenCalledExactlyOnceWith({ text: 'ICON', fontId: 'other', letterSpacing: 0.1 })
  await Promise.resolve()
  expect(draft.getSnapshot()).toMatchObject({ text: 'ICON', composing: false, compilation: { state: 'ready' } })
})

it('reports semantic policy and compile errors without normalizing the editable value', async () => {
  const compiler = { compile: vi.fn(async () => { throw 'unavailable' }) }
  const draft = createTextDraft({ compiler, defaults })
  draft.edit({ text: '👍' })
  expect(draft.getSnapshot().compilation).toEqual({ state: 'error', error: { kind: 'emoji-sequence' } })
  expect(compiler.compile).not.toHaveBeenCalled()
  draft.edit({ text: 'a b' })
  expect(draft.getSnapshot().compilation).toEqual({ state: 'error', error: { kind: 'text-rule' } })
  draft.edit({ text: 'e\u0301' })
  await Promise.resolve()
  expect(draft.getSnapshot().text).toBe('e\u0301')
  expect(draft.getSnapshot().compilation).toEqual({ state: 'error', error: { kind: 'compile', message: undefined } })
})

function project(text: string) { return createDefaultProject(source(text), { kind: 'text' }) }

it('keeps an unchanged idle projection stable when committing a non-Text Source', () => {
  const draft = createTextDraft({ compiler: { compile: vi.fn() }, defaults })
  draft.reset()
  const snapshot = draft.getSnapshot()
  const listener = vi.fn()
  draft.subscribe(listener)
  draft.reconcile(createDefaultProject(source('IMAGE').canonicalAsset, { kind: 'upload' }))
  expect(draft.getSnapshot()).toBe(snapshot)
  expect(listener).not.toHaveBeenCalled()
})

it('reuses clean canonical Text, preserves recipe-only history and raw Apply intent, resets on changed Source or explicit Open/Clear', async () => {
  const compiler = { compile: vi.fn(async () => source('é')) }
  const opened = project('OPEN')
  const draft = createTextDraft({ compiler, defaults }, opened)
  expect(draft.getSnapshot()).toMatchObject({ text: 'OPEN', dirty: false, compilation: { state: 'ready', source: opened.source } })
  draft.edit({ text: 'OPEN' })
  expect(compiler.compile).not.toHaveBeenCalled()
  draft.edit({ text: 'e\u0301' })
  await Promise.resolve()
  const eligible = draft.sourceForApply(false)!
  draft.reconcile({ ...opened, name: 'recipe-only' })
  expect(draft.getSnapshot().text).toBe('e\u0301')
  draft.acceptApplied(createDefaultProject(eligible, { kind: 'text' }))
  expect(draft.getSnapshot()).toMatchObject({ text: 'e\u0301', dirty: true })
  draft.reconcile(project('OTHER'))
  expect(draft.getSnapshot()).toMatchObject({ text: 'OTHER', dirty: false })
  draft.edit({ text: 'DIRTY' })
  draft.reset(project('OTHER'))
  expect(draft.getSnapshot()).toMatchObject({ text: 'OTHER', dirty: false })
  draft.reset()
  expect(draft.getSnapshot()).toMatchObject({ text: '', ...defaults, dirty: false, compilation: { state: 'idle' } })
})

it.each(['before', 'after', 'returned'] as const)('preserves edits when recovery begins %s editing, including a return to the previous value', (timing) => {
  const compiler = { compile: vi.fn(() => new Promise<ImportedText>(() => {})) }
  const draft = createTextDraft({ compiler, defaults }, project('OLD'))
  if (timing === 'after') draft.edit({ text: 'EDIT' })
  const restore = draft.beginRestoration()
  if (timing !== 'after') draft.edit({ text: 'EDIT' })
  if (timing === 'returned') draft.edit({ text: 'OLD' })
  const restored = project('RESTORED')
  restore(restored)
  draft.reconcile(restored)
  expect(draft.getSnapshot()).toMatchObject({ text: timing === 'returned' ? 'OLD' : 'EDIT', dirty: true })
})

it('restores an untouched draft against the PRE-restore Source and ignores an already completed restoration', () => {
  const draft = createTextDraft({ compiler: { compile: vi.fn() }, defaults }, project('OLD'))
  const restore = draft.beginRestoration()
  restore(project('RESTORED'))
  expect(draft.getSnapshot()).toMatchObject({ text: 'RESTORED', dirty: false })
  restore(project('WRONG'))
  expect(draft.getSnapshot().text).toBe('RESTORED')
})

it.each(['reset', 'clear', 'dispose'] as const)('invalidates pending success and error on %s without claiming compiler cancellation', async (operation) => {
  for (const failed of [false, true]) {
    const pending = deferred<ImportedText>()
    const onCompiled = vi.fn()
    const draft = createTextDraft({ compiler: { compile: () => pending.promise }, defaults, onCompiled })
    const listener = vi.fn()
    draft.subscribe(listener)
    draft.edit({ text: 'LATE' })
    const restore = draft.beginRestoration()
    if (operation === 'dispose') draft.dispose()
    else draft.reset(operation === 'reset' ? project('OPEN') : undefined)
    const snapshot = draft.getSnapshot()
    listener.mockClear()
    if (failed) pending.reject(new Error('late failure'))
    else pending.resolve(source('LATE'))
    await pending.promise.catch(() => {})
    restore(project('RECOVERY'))
    expect(draft.getSnapshot()).toBe(snapshot)
    expect(listener).not.toHaveBeenCalled()
    expect(onCompiled).not.toHaveBeenCalled()
    if (operation === 'dispose') {
      draft.edit({ text: 'DEAD' })
      draft.reset(project('DEAD'))
      expect(draft.sourceForApply(false)).toBeUndefined()
      expect(draft.getSnapshot()).toBe(snapshot)
    }
  }
})

it('suppresses a stale success even if no newer compile completes', async () => {
  const pending = deferred<ImportedText>()
  const draft = createTextDraft({ compiler: { compile: () => pending.promise }, defaults })
  draft.edit({ text: 'LATE' })
  draft.beginComposition()
  pending.resolve(source('LATE'))
  await pending.promise
  expect(draft.getSnapshot().compilation).toEqual({ state: 'idle' })
})

it('guards publication and follow-up notifications against synchronous subscribers invalidating or editing', async () => {
  const pending = deferred<ImportedText>()
  const compiler = { compile: vi.fn(() => pending.promise) }
  const onCompiled = vi.fn()
  const draft = createTextDraft({ compiler, defaults, onCompiled })
  let resetOnLoading = true
  draft.subscribe(() => {
    if (draft.getSnapshot().compilation.state === 'loading' && resetOnLoading) draft.reset()
    if (draft.getSnapshot().compilation.state === 'ready') draft.reset()
  })
  draft.edit({ text: 'CANCEL' })
  expect(compiler.compile).not.toHaveBeenCalled()
  resetOnLoading = false
  draft.edit({ text: 'NEXT' })
  pending.resolve(source('NEXT'))
  await pending.promise
  expect(draft.getSnapshot().compilation).toEqual({ state: 'idle' })
  expect(onCompiled).not.toHaveBeenCalled()
})

it('keeps composition dedupe scoped when a synchronous subscriber starts another edit', async () => {
  const compiler = { compile: vi.fn(async ({ text }) => source(text)) }
  const draft = createTextDraft({ compiler, defaults })
  draft.subscribe(() => {
    if (draft.getSnapshot().text === 'IME' && !draft.getSnapshot().composing) draft.edit({ text: 'NEW' })
  })
  draft.beginComposition()
  draft.endComposition('IME')
  expect(compiler.compile).toHaveBeenCalledExactlyOnceWith({ text: 'NEW', ...defaults })
  await Promise.resolve()
  draft.edit({ text: 'IME' })
  expect(draft.getSnapshot().text).toBe('NEW')
})

it.each([{ fontId: 'other' }, { letterSpacing: 0.1 }] as const)('still dedupes the trailing IME input after a non-text edit %j', (change) => {
  const compiler = { compile: vi.fn(() => new Promise<ImportedText>(() => {})) }
  const draft = createTextDraft({ compiler, defaults })
  draft.beginComposition()
  draft.edit({ text: 'IME' })
  draft.endComposition('IME')
  draft.edit(change)
  draft.edit({ text: 'IME' })
  // endComposition and the non-text edit compile; the trailing input dedupes,
  // matching the Workbench handler that never consumed the commit on font or
  // spacing changes.
  expect(compiler.compile).toHaveBeenCalledTimes(2)
})

it('exposes frozen snapshots and operations, supports unsubscribe, and reports accepted compile completion', async () => {
  const onCompiled = vi.fn()
  const draft = createTextDraft({ compiler: { compile: async () => source('ICON') }, defaults, onCompiled })
  const listener = vi.fn()
  const unsubscribe = draft.subscribe(listener)
  expect(Object.isFrozen(draft)).toBe(true)
  expect(Object.isFrozen(draft.getSnapshot())).toBe(true)
  expect(() => Object.assign(draft.getSnapshot(), { text: 'MUTATE' })).toThrow()
  draft.edit({ text: 'ICON' })
  await Promise.resolve()
  expect(onCompiled).toHaveBeenCalledOnce()
  expect(Object.isFrozen(draft.getSnapshot().compilation)).toBe(true)
  unsubscribe()
  listener.mockClear()
  draft.edit({ text: '' })
  expect(listener).not.toHaveBeenCalled()
})

it('ignores an older success after the newest compile fails and retains its semantic error', async () => {
  const old = deferred<ImportedText>()
  const newest = deferred<ImportedText>()
  const compiler = { compile: vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(newest.promise) }
  const draft = createTextDraft({ compiler, defaults })
  draft.edit({ text: 'OLD' })
  draft.edit({ text: 'NEW' })
  newest.reject(new Error('Font unavailable'))
  await newest.promise.catch(() => {})
  old.resolve(source('OLD'))
  await old.promise
  expect(draft.getSnapshot().compilation).toEqual({ state: 'error', error: { kind: 'compile', message: 'Font unavailable' } })
  expect(draft.sourceForApply(false)).toBeUndefined()
})

it('invalidates a pending compile even when synchronous compiler code resets the draft', async () => {
  const pending = deferred<ImportedText>()
  const compiler = { compile: () => { draft.reset(project('OPEN')); return pending.promise } }
  const draft = createTextDraft({ compiler, defaults })
  draft.edit({ text: 'LATE' })
  pending.resolve(source('LATE'))
  await pending.promise
  expect(draft.getSnapshot()).toMatchObject({ text: 'OPEN', dirty: false })
})
