import { StrictMode, useLayoutEffect } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createDefaultProject } from '../model/project'
import type { ImportedText, ProjectDocument } from '../model/types'
import type { TextDraft, TextDraftDependencies } from './draft'
import { textSource } from './draft-test-fixtures'
import { useTextDraft } from './use-text-draft'

afterEach(cleanup)
const defaults = { fontId: 'abeezee', letterSpacing: 0 }
function deferred() {
  let resolve!: (source: ImportedText) => void
  const promise = new Promise<ImportedText>((yes) => { resolve = yes })
  return { promise, resolve }
}

it('recreates the StrictMode lifetime without reviving its pending compile or restoration', async () => {
  const old = deferred()
  const compiler = { compile: vi.fn().mockReturnValueOnce(old.promise).mockResolvedValue(textSource('NEW')) }
  const onCompiled = vi.fn()
  let draft!: TextDraft
  let restore!: ReturnType<TextDraft['beginRestoration']>
  let setups = 0
  function Harness() {
    const [controller, snapshot] = useTextDraft(undefined, { compiler, defaults, onCompiled })
    useLayoutEffect(() => {
      draft = controller
      if (++setups === 1) restore = controller.beginRestoration()
      controller.edit({ text: setups === 1 ? 'OLD' : 'NEW' })
    }, [controller])
    return <output>{snapshot.text}:{snapshot.compilation.state}</output>
  }
  const view = render(<StrictMode><Harness /></StrictMode>)
  await act(async () => {})
  expect(view.getByText('NEW:ready')).toBeInTheDocument()
  await act(async () => {
    old.resolve(textSource('OLD'))
    restore(createDefaultProject(textSource('RESTORED'), { kind: 'text' }))
  })
  expect(draft.getSnapshot().text).toBe('NEW')
  expect(onCompiled).toHaveBeenCalledOnce()
})

it('invalidates results on unmount and refuses subsequent actions', async () => {
  const pending = deferred()
  const compiler = { compile: vi.fn(() => pending.promise) }
  const onCompiled = vi.fn()
  let draft!: TextDraft
  function Harness() {
    const [controller] = useTextDraft(undefined, { compiler, defaults, onCompiled })
    useLayoutEffect(() => { draft = controller; controller.edit({ text: 'LATE' }) }, [controller])
    return null
  }
  const view = render(<Harness />)
  view.unmount()
  const snapshot = draft.getSnapshot()
  await act(async () => { pending.resolve(textSource('LATE')) })
  draft.edit({ text: 'DEAD' })
  expect(draft.getSnapshot()).toBe(snapshot)
  expect(onCompiled).not.toHaveBeenCalled()
})

it('reconciles committed project input before downstream layout effects and pending completion', async () => {
  const pending = deferred()
  const compiler = { compile: vi.fn(() => pending.promise) }
  let draft!: TextDraft
  const opened = createDefaultProject(textSource('OPEN'), { kind: 'text' })
  const seen: string[] = []
  function Harness({ project }: { project?: ProjectDocument }) {
    const [controller, snapshot] = useTextDraft(project, { compiler, defaults })
    useLayoutEffect(() => {
      draft = controller
      seen.push(controller.getSnapshot().text)
      if (project) pending.resolve(textSource('LATE'))
    }, [controller, project])
    return <output>{snapshot.text}:{snapshot.compilation.state}</output>
  }
  const view = render(<Harness />)
  act(() => { draft.edit({ text: 'LATE' }) })
  view.rerender(<Harness project={opened} />)
  await act(async () => {})
  expect(seen).toEqual(['', 'OPEN'])
  expect(view.getByText('OPEN:ready')).toBeInTheDocument()
  act(() => { draft.edit({ text: 'DRAFT' }) })
  view.rerender(<Harness project={{ ...opened, name: 'recipe-only' }} />)
  expect(draft.getSnapshot().text).toBe('DRAFT')
})

it('preserves input and pending work when the injected compiler changes, then uses the committed replacement', async () => {
  const pending = deferred()
  const first = { compile: vi.fn(() => pending.promise) }
  const second = { compile: vi.fn(async () => textSource('NEXT')) }
  let draft!: TextDraft
  function Harness({ compiler }: { compiler: TextDraftDependencies['compiler'] }) {
    const [controller, snapshot] = useTextDraft(undefined, { compiler, defaults })
    useLayoutEffect(() => { draft = controller })
    return <output>{snapshot.text}:{snapshot.compilation.state}</output>
  }
  const view = render(<Harness compiler={first} />)
  act(() => { draft.edit({ text: 'DRAFT' }) })
  view.rerender(<Harness compiler={second} />)
  expect(view.getByText('DRAFT:loading')).toBeInTheDocument()
  await act(async () => { pending.resolve(textSource('DRAFT')) })
  expect(view.getByText('DRAFT:ready')).toBeInTheDocument()
  await act(async () => { draft.edit({ text: 'NEXT' }) })
  expect(view.getByText('NEXT:ready')).toBeInTheDocument()
  expect(first.compile).toHaveBeenCalledOnce()
  expect(second.compile).toHaveBeenCalledExactlyOnceWith({ text: 'NEXT', ...defaults })
})
