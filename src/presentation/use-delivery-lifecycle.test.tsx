import { StrictMode, useEffect, useLayoutEffect } from 'react'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { DeliveryCompilationAttempt, ExportResult } from '../export/export-project'
import type { ProjectDocument } from '../model/types'
import type { DeliveryInput, DeliveryLifecycle } from './delivery-lifecycle'
import { useDeliveryLifecycle } from './use-delivery-lifecycle'

afterEach(cleanup)

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((yes) => { resolve = yes })
  return { promise, resolve }
}
function fixture() {
  // The lifecycle only reads enabled targets; the fake compiler does not inspect source bytes.
  const project = { enabledTargets: ['android'] } as unknown as ProjectDocument
  const final = deferred<ExportResult>()
  const manifest: DeliveryCompilationAttempt['manifest'] = {
    schemaVersion: 1, attemptId: 'hook-test', revision: 1, identity: 'sha256-a', projectIdentity: 'sha256-a',
    dependencyIdentity: 'sha256-b', isFinal: true, targets: [{ target: 'android', status: 'ready' }], entries: [],
  }
  const attempt: DeliveryCompilationAttempt = {
    attemptId: manifest.attemptId, generation: 1, projectIdentity: manifest.projectIdentity,
    dependencies: {} as DeliveryCompilationAttempt['dependencies'], manifest,
    prepare: vi.fn(async () => ({ manifest, issues: [] })), prepareTarget: vi.fn(async () => manifest),
    prioritizeTarget: vi.fn(), cancel: vi.fn(), finalize: vi.fn(() => final.promise), readArtifactBytes: vi.fn(), readDiagnostics: vi.fn(),
  }
  const exporter = { createAttempt: vi.fn(async () => attempt) }
  const handoff = vi.fn()
  const input: DeliveryInput = { project, target: 'android', editing: false, canExport: () => true }
  const result = { bytes: new Uint8Array([1]), filename: 'test.zip', report: { status: 'passed', issues: [], artifacts: [] } } as unknown as ExportResult
  return { attempt, exporter, handoff, input, final, result }
}

it('replays setup/cleanup in StrictMode and cancels a late-created abandoned attempt', async () => {
  const h = fixture()
  const abandoned = deferred<DeliveryCompilationAttempt>()
  const old = { ...h.attempt, cancel: vi.fn(), prepare: vi.fn() }
  h.exporter.createAttempt.mockImplementationOnce(() => abandoned.promise)
  let lifecycle!: DeliveryLifecycle
  function Harness() {
    const [controller, snapshot] = useDeliveryLifecycle(h.input, h)
    useLayoutEffect(() => { lifecycle = controller })
    return <output>{snapshot.gallery?.phase}</output>
  }
  const view = render(<StrictMode><Harness /></StrictMode>)
  await waitFor(() => expect(view.getByText('prepared')).toBeInTheDocument())
  expect(h.exporter.createAttempt).toHaveBeenCalledTimes(2)
  await act(async () => { abandoned.resolve(old) })
  expect(old.cancel).toHaveBeenCalledOnce()
  expect(old.prepare).not.toHaveBeenCalled()
  expect(lifecycle.observe()?.attempt?.attemptId).toBe(h.attempt.attemptId)
  expect(lifecycle.observe()?.attempt).toBe(lifecycle.getSnapshot().gallery?.attempt)
  view.unmount()
  expect(h.attempt.cancel).toHaveBeenCalledWith('workbench-unmounted')
})

it('suppresses finalization after unmount without publishing or handing off bytes', async () => {
  const h = fixture()
  let lifecycle!: DeliveryLifecycle
  function Harness() {
    const [controller] = useDeliveryLifecycle(h.input, h)
    useLayoutEffect(() => { lifecycle = controller })
    return null
  }
  const view = render(<Harness />)
  await waitFor(() => expect(lifecycle.getSnapshot().gallery?.phase).toBe('prepared'))
  let download!: Promise<void>
  await act(async () => { download = lifecycle.download() })
  await act(async () => { lifecycle.confirmReview() })
  expect(h.attempt.finalize).toHaveBeenCalledOnce()
  view.unmount()
  const snapshot = lifecycle.getSnapshot()
  await act(async () => { h.final.resolve(h.result); await download })
  expect(h.handoff).not.toHaveBeenCalled()
  expect(lifecycle.getSnapshot()).toBe(snapshot)
})

it('commits a changed project before passive effects and a queued final result', async () => {
  const h = fixture()
  let lifecycle!: DeliveryLifecycle
  const passive = vi.fn()
  function Harness({ input }: { input: DeliveryInput }) {
    const [controller] = useDeliveryLifecycle(input, h)
    useLayoutEffect(() => {
      lifecycle = controller
      if (!input.project) h.final.resolve(h.result)
    })
    useEffect(() => { if (!input.project) passive(vi.mocked(h.attempt.cancel).mock.calls) }, [input.project])
    return null
  }
  const view = render(<Harness input={h.input} />)
  await waitFor(() => expect(lifecycle.getSnapshot().gallery?.phase).toBe('prepared'))
  let download!: Promise<void>
  await act(async () => { download = lifecycle.download() })
  await act(async () => { lifecycle.confirmReview() })
  await act(async () => { view.rerender(<Harness input={{ ...h.input, project: undefined }} />); await Promise.resolve() })
  await download
  expect(passive).toHaveBeenCalledWith([['delivery-revision-superseded']])
  expect(h.handoff).not.toHaveBeenCalled()
})

it('uses the latest handoff eligibility on a same-project rerender', async () => {
  const h = fixture()
  let lifecycle!: DeliveryLifecycle
  function Harness({ eligible }: { eligible: boolean }) {
    const [controller] = useDeliveryLifecycle({ ...h.input, canExport: () => eligible }, h)
    useLayoutEffect(() => { lifecycle = controller })
    return null
  }
  const view = render(<Harness eligible />)
  await waitFor(() => expect(lifecycle.getSnapshot().gallery?.phase).toBe('prepared'))
  let download!: Promise<void>
  await act(async () => { download = lifecycle.download() })
  await act(async () => { lifecycle.confirmReview() })
  view.rerender(<Harness eligible={false} />)
  await act(async () => { h.final.resolve(h.result); await download })
  expect(h.handoff).not.toHaveBeenCalled()
  expect(h.attempt.cancel).toHaveBeenCalledWith('critical-update')
})
