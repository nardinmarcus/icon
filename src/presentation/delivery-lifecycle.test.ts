// @vitest-environment node
import { expect, it, vi } from 'vitest'
import type { ProjectDocument, TargetId } from '../model/types'
import type { DeliveryCompilationAttempt } from '../export/export-project'
import { createDeliveryLifecycle } from './delivery-lifecycle'

function makeProject(enabledTargets: readonly TargetId[]): ProjectDocument {
  return {
    schemaVersion: 11,
    name: 'Attempt binding sample',
    enabledTargets,
    source: {
      kind: 'path-only-svg',
      name: 'Attempt binding sample',
      byteLength: 1,
      viewBox: { minX: 0, minY: 0, width: 1, height: 1 },
      paths: [{
        d: 'M0 0h1v1z',
        fill: { red: 255, green: 255, blue: 255, alpha: 255 },
        fillRule: 'nonzero',
        opacity: 1,
      }],
      filledBounds: { minX: 0, minY: 0, width: 1, height: 1 },
      normalizedSource: '<svg/>',
      sha256: 'a'.repeat(64),
    },
    sourceOrigin: { kind: 'upload' },
    recipe: {
      background: { kind: 'solid', color: { red: 0, green: 0, blue: 0, alpha: 255 } },
      foreground: { scale: 1, positionX: 0, positionY: 0, padding: 0, trim: false, effect: 'none' },
    },
    overrides: {},
  }
}

it('cancels a late-created attempt without publishing after replacement', async () => {
  let complete!: (attempt: DeliveryCompilationAttempt) => void
  const createAttempt = vi.fn(() => new Promise<DeliveryCompilationAttempt>((resolve) => { complete = resolve }))
  const lifecycle = createDeliveryLifecycle({ exporter: { createAttempt }, handoff: vi.fn() })
  const project = makeProject(['android', 'web'])
  lifecycle.sync({ project, target: 'android', editing: false, canExport: () => true })
  lifecycle.sync({ project: undefined, target: 'android', editing: false, canExport: () => true })
  const snapshot = lifecycle.getSnapshot()
  const attempt = { cancel: vi.fn(), prepareTarget: vi.fn(), prioritizeTarget: vi.fn() } as unknown as DeliveryCompilationAttempt
  complete(attempt)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(attempt.cancel).toHaveBeenCalledOnce()
  expect(lifecycle.getSnapshot()).toBe(snapshot)
  expect(lifecycle.observe()).toBeUndefined()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

function setup(overrides: Partial<Parameters<typeof createDeliveryLifecycle>[0]> = {}) {
  const project = makeProject(['android', 'web'])
  const pending = deferred<Awaited<ReturnType<DeliveryCompilationAttempt['prepare']>>>()
  const final = deferred<Awaited<ReturnType<DeliveryCompilationAttempt['finalize']>>>()
  const android = deferred<DeliveryCompilationAttempt['manifest']>()
  const web = deferred<DeliveryCompilationAttempt['manifest']>()
  let manifest: DeliveryCompilationAttempt['manifest'] = Object.freeze({
    schemaVersion: 1, attemptId: 'test', revision: 1, identity: 'sha256-a',
    projectIdentity: 'sha256-a', dependencyIdentity: 'sha256-b', isFinal: false,
    targets: [{ target: 'android', status: 'pending' }, { target: 'web', status: 'pending' }] as const, entries: [],
  })
  const ready: DeliveryCompilationAttempt['manifest'] = { ...manifest, revision: 2, isFinal: true,
    targets: [{ target: 'android', status: 'ready' }, { target: 'web', status: 'ready' }] }
  const attempt: DeliveryCompilationAttempt = {
    attemptId: 'test', generation: 1, projectIdentity: 'sha256-a',
    dependencies: {} as DeliveryCompilationAttempt['dependencies'],
    get manifest() { return manifest },
    prepare: vi.fn(() => pending.promise),
    prepareTarget: vi.fn((target) => target === 'android' ? android.promise : web.promise),
    prioritizeTarget: vi.fn(), cancel: vi.fn(), finalize: vi.fn(() => final.promise), readArtifactBytes: vi.fn(),
    readDiagnostics: vi.fn(),
  }
  let options: import('../export/export-project').DeliveryAttemptOptions = {}
  const createAttempt = vi.fn(async (_project: ProjectDocument, value: typeof options = {}) => { options = value; return attempt })
  const handoff = vi.fn()
  const onEvent = vi.fn()
  const lifecycle = createDeliveryLifecycle({ exporter: { createAttempt }, handoff, onEvent, ...overrides })
  const input = { project, target: 'android' as const, editing: false, canExport: () => true }
  const publishManifest = (value: typeof manifest) => { manifest = value; options.onManifest?.(value) }
  const prepare = async () => {
    publishManifest(ready)
    pending.resolve({ manifest: ready, issues: [] })
    await tick()
  }
  const result = { bytes: new Uint8Array([1]), filename: 'test.zip', report: { status: 'passed', issues: [], artifacts: [] } } as unknown as Awaited<ReturnType<DeliveryCompilationAttempt['finalize']>>
  return { lifecycle, input, attempt, createAttempt, pending, final, android, web, ready, prepare, publishManifest, handoff, onEvent, result }
}

it('reuses one attempt while reprioritizing targets and reviewing then finalizing', async () => {
  const h = setup()
  h.lifecycle.sync(h.input)
  await tick()
  h.lifecycle.sync({ ...h.input, target: 'web' })
  expect(h.attempt.prioritizeTarget).toHaveBeenLastCalledWith('web')
  await h.prepare()
  const download = h.lifecycle.download({ review: true })
  await tick()
  expect(h.lifecycle.getSnapshot().downloadReview?.phase).toBe('reviewing')
  h.lifecycle.confirmReview()
  await tick()
  h.final.resolve(h.result)
  await download
  expect(h.createAttempt).toHaveBeenCalledOnce()
  expect(h.attempt.prepare).toHaveBeenCalledOnce()
  expect(h.attempt.finalize).toHaveBeenCalledOnce()
  expect(h.handoff).toHaveBeenCalledWith(h.result)
  expect(h.lifecycle.getSnapshot().doctor?.state).toBe('passed')
  expect(h.lifecycle.getSnapshot().downloadReview?.phase).toBe('complete')
})

it('dismisses a review without cancelling the attempt and permits Download again', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick(); await h.prepare()
  const first = h.lifecycle.download({ review: true }); await tick()
  h.lifecycle.closeReview(); await first
  expect(h.attempt.cancel).not.toHaveBeenCalled()
  expect(h.lifecycle.getSnapshot().downloadReview).toBeUndefined()
  const second = h.lifecycle.download({ review: true }); await tick()
  h.lifecycle.confirmReview(); await tick(); h.final.resolve(h.result); await second
  expect(h.handoff).toHaveBeenCalledOnce()
  expect(h.createAttempt).toHaveBeenCalledOnce()
})

it('suppresses late preparation and target success after cancel, then permits Prepare again', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick()
  h.lifecycle.cancel()
  const snapshot = h.lifecycle.getSnapshot()
  h.android.resolve(h.ready); h.pending.resolve({ manifest: h.ready, issues: [] }); await tick()
  expect(h.lifecycle.getSnapshot()).toBe(snapshot)
  expect(snapshot.gallery?.phase).toBe('cancelled')
  h.lifecycle.prepareAgain(); await tick()
  expect(h.createAttempt).toHaveBeenCalledTimes(2)
  expect(h.lifecycle.getSnapshot().gallery?.phase).toBe('prepared')
})

it('keeps target readiness distinct from a terminal whole-attempt failure', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick()
  const partial = { ...h.ready, isFinal: false, targets: [{ target: 'android' as const, status: 'ready' as const }, { target: 'web' as const, status: 'pending' as const }] }
  h.publishManifest(partial); h.android.resolve(partial); await tick()
  expect(h.lifecycle.getSnapshot().gallery?.phase).toBe('prepared')
  expect(h.lifecycle.getSnapshot().doctor?.state).toBe('validating')
  h.pending.reject(new Error('web failed')); await tick()
  expect(h.lifecycle.getSnapshot().gallery?.phase).toBe('failed')
  expect(h.lifecycle.getSnapshot().doctor?.state).toBe('failed')
})

it('rechecks eligibility after finalization resolves', async () => {
  const h = setup(); let eligible = true
  h.lifecycle.sync({ ...h.input, canExport: () => eligible }); await tick(); await h.prepare()
  const download = h.lifecycle.download({ review: true }); await tick(); h.lifecycle.confirmReview(); await tick()
  eligible = false; h.final.resolve(h.result); await download
  expect(h.handoff).not.toHaveBeenCalled()
  expect(h.attempt.cancel).toHaveBeenCalledWith('critical-update')
})

it('restarts preparation when export eligibility returns after a policy-only stop', async () => {
  const h = setup(); let eligible = false
  h.lifecycle.sync({ ...h.input, canExport: () => eligible }); await tick()
  expect(h.lifecycle.getSnapshot().gallery?.phase).toBe('failed')
  eligible = true
  h.lifecycle.sync({ ...h.input, canExport: () => eligible }); await tick()
  expect(h.createAttempt).toHaveBeenCalledTimes(2)
  await h.prepare()
  expect(h.lifecycle.getSnapshot().gallery?.phase).toBe('prepared')
  h.lifecycle.sync({ ...h.input, canExport: () => eligible }); await tick()
  expect(h.createAttempt).toHaveBeenCalledTimes(2)
})

it('does not restart a run that failed for a reason other than export policy', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick()
  h.pending.reject(new Error('compile failed')); await tick()
  expect(h.lifecycle.getSnapshot().gallery?.phase).toBe('failed')
  h.lifecycle.sync(h.input); await tick()
  expect(h.createAttempt).toHaveBeenCalledOnce()
})

it('does not finalize when a synchronous subscriber cancels on review publication', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick(); await h.prepare()
  h.lifecycle.subscribe(() => {
    if (h.lifecycle.getSnapshot().downloadReview?.phase === 'reviewing') h.lifecycle.cancel()
  })
  await h.lifecycle.download({ review: true })
  expect(h.attempt.finalize).not.toHaveBeenCalled()
  expect(h.lifecycle.getSnapshot().downloading).toBe(false)
})

it('accepts synchronous confirmation because the resolver precedes publication', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick(); await h.prepare()
  h.lifecycle.subscribe(() => {
    if (h.lifecycle.getSnapshot().downloadReview?.phase === 'reviewing') h.lifecycle.confirmReview()
  })
  const download = h.lifecycle.download({ review: true }); await tick(); h.final.resolve(h.result); await download
  expect(h.handoff).toHaveBeenCalledOnce()
})

it('does not start preparation when a subscriber replaces the newly bound attempt', async () => {
  const h = setup()
  h.lifecycle.subscribe(() => {
    if (h.lifecycle.getSnapshot().gallery?.attempt) h.lifecycle.sync({ ...h.input, project: undefined })
  })
  h.lifecycle.sync(h.input); await tick()
  expect(h.attempt.prepare).not.toHaveBeenCalled()
  expect(h.attempt.cancel).toHaveBeenCalledOnce()
  expect(h.lifecycle.getSnapshot().gallery).toBeUndefined()
})

it('suppresses old finalization after project replacement and after disposal', async () => {
  for (const action of ['replace', 'dispose'] as const) {
    const h = setup(); h.lifecycle.sync(h.input); await tick(); await h.prepare()
    const download = h.lifecycle.download({ review: true }); await tick(); h.lifecycle.confirmReview(); await tick()
    if (action === 'replace') h.lifecycle.sync({ ...h.input, project: undefined })
    else h.lifecycle.dispose()
    const snapshot = h.lifecycle.getSnapshot()
    h.final.resolve(h.result); await download
    expect(h.handoff).not.toHaveBeenCalled()
    expect(h.lifecycle.getSnapshot()).toBe(snapshot)
  }
})

it('freezes observations without exposing run mutations and rejects stale target completions', async () => {
  const h = setup(); h.lifecycle.sync({ ...h.input, qualificationStartedAt: 1 }); await tick()
  const observation = h.lifecycle.observe()!
  expect(Object.isFrozen(observation)).toBe(true)
  expect(Object.isFrozen(observation.qualificationTiming)).toBe(true)
  h.lifecycle.sync({ ...h.input, target: 'web' })
  h.android.resolve(h.ready); await tick()
  expect(h.lifecycle.getSnapshot().gallery?.target).toBe('web')
  expect(h.lifecycle.getSnapshot().gallery?.phase).toBe('preparing')
  expect(observation.target).toBe('android')
  expect(h.lifecycle.getSnapshot().gallery?.attempt?.attemptId).toBe(h.attempt.attemptId)
  expect(h.lifecycle.getSnapshot().gallery?.attempt).toBe(h.lifecycle.observe()?.attempt)
})

it('does not emit review-ready after a reentrant confirmation has advanced to finalizing', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick(); await h.prepare()
  h.lifecycle.subscribe(() => {
    if (h.lifecycle.getSnapshot().downloadReview?.phase === 'reviewing') h.lifecycle.confirmReview()
  })
  const download = h.lifecycle.download({ review: true }); await tick()
  expect(h.onEvent.mock.calls.map(([event]) => event.kind)).not.toContain('review-ready')
  h.lifecycle.cancel(); h.final.resolve(h.result); await download
})

it('closing a preparing review cannot reopen it when preparation later settles', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick()
  const download = h.lifecycle.download({ review: true })
  h.lifecycle.closeReview()
  expect(h.lifecycle.getSnapshot().downloading).toBe(false)
  await h.prepare(); await download
  expect(h.lifecycle.getSnapshot().downloadReview).toBeUndefined()
  expect(h.attempt.cancel).not.toHaveBeenCalled()
})

it('settles warning review with exact keys, ignoring unrecognized or incomplete confirmation', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick(); await h.prepare()
  const warning = { severity: 'warning', confirmation: { key: 'exact-key' } } as import('../diagnostics/issues').DoctorIssue
  const decision = vi.fn()
  vi.mocked(h.attempt.finalize).mockImplementation(async (options) => {
    decision(await options!.reviewWarnings!([warning]))
    return h.result
  })
  const download = h.lifecycle.download({ review: true }); await tick(); h.lifecycle.confirmReview(); await tick()
  h.lifecycle.reviewWarning('wrong-key'); h.lifecycle.continueWarnings(); await tick()
  expect(decision).not.toHaveBeenCalled()
  h.lifecycle.reviewWarning('exact-key'); h.lifecycle.continueWarnings(); await download
  expect(decision).toHaveBeenCalledWith({ kind: 'confirm', confirmationKeys: ['exact-key'] })
  expect(h.handoff).toHaveBeenCalledOnce()
})

it('settles reentrantly cancelled warning review and suppresses an exporter ignoring cancellation', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick(); await h.prepare()
  const warning = { severity: 'warning', confirmation: { key: 'exact-key' } } as import('../diagnostics/issues').DoctorIssue
  const decision = vi.fn()
  vi.mocked(h.attempt.finalize).mockImplementation(async (options) => {
    decision(await options!.reviewWarnings!([warning]))
    return h.result
  })
  h.lifecycle.subscribe(() => {
    if (h.lifecycle.getSnapshot().warningReview) h.lifecycle.cancel()
  })
  const download = h.lifecycle.download({ review: true }); await tick(); h.lifecycle.confirmReview(); await download
  expect(decision).toHaveBeenCalledWith({ kind: 'cancel' })
  expect(h.handoff).not.toHaveBeenCalled()
  expect(h.lifecycle.getSnapshot().warningReview).toBeUndefined()
})

it('does not overwrite a replacement requested synchronously by an abort listener', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick()
  const next = makeProject(['web'])
  const newest = makeProject(['android'])
  // Exporter-owned cancellation is an external call too, just like subscription publication.
  vi.mocked(h.attempt.cancel).mockImplementationOnce(() => {
    h.lifecycle.sync({ ...h.input, project: newest })
  })
  h.lifecycle.sync({ ...h.input, project: next })
  await tick()
  expect(h.lifecycle.getSnapshot().gallery?.project).toBe(newest)
})

it('does not let a closed download continuation replace a later review on the same attempt', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick()
  const first = h.lifecycle.download({ review: true })
  h.lifecycle.closeReview()
  const second = h.lifecycle.download({ review: true })
  await h.prepare(); await first
  expect(h.lifecycle.getSnapshot().downloading).toBe(true)
  expect(h.lifecycle.getSnapshot().downloadReview?.phase).toBe('reviewing')
  h.lifecycle.confirmReview(); await tick(); h.final.resolve(h.result); await second
  expect(h.handoff).toHaveBeenCalledOnce()
})

it('ignores late failure and progress after cancellation', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick()
  h.lifecycle.cancel()
  const snapshot = h.lifecycle.getSnapshot()
  h.publishManifest(h.ready)
  h.pending.reject(new Error('late failure')); h.android.reject(new Error('late target failure')); await tick()
  expect(h.lifecycle.getSnapshot()).toBe(snapshot)
  expect(h.onEvent.mock.calls.map(([event]) => event.kind)).not.toContain('failed')
})

it('defers creation during a gesture or excluded inspection context', async () => {
  const h = setup()
  h.lifecycle.sync({ ...h.input, editing: true })
  expect(h.lifecycle.getSnapshot().gallery?.phase).toBe('editing')
  h.lifecycle.sync({ ...h.input, target: 'ios' })
  expect(h.lifecycle.getSnapshot().gallery?.phase).toBe('out-of-scope')
  expect(h.createAttempt).not.toHaveBeenCalled()
  h.lifecycle.sync(h.input); await tick()
  expect(h.createAttempt).toHaveBeenCalledOnce()
})

it('can be disposed synchronously during the empty-project reset publication', () => {
  const h = setup()
  h.lifecycle.subscribe(() => h.lifecycle.dispose())
  expect(() => h.lifecycle.sync({ ...h.input, project: undefined })).not.toThrow()
  expect(h.createAttempt).not.toHaveBeenCalled()
})

it('does not emit a stale download-started event when publication synchronously closes it', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick(); await h.prepare()
  h.lifecycle.subscribe(() => {
    if (h.lifecycle.getSnapshot().downloading) h.lifecycle.closeReview()
  })
  await h.lifecycle.download({ review: true })
  expect(h.onEvent.mock.calls.map(([event]) => event.kind)).not.toContain('download-started')
  expect(h.lifecycle.getSnapshot().downloading).toBe(false)
})

it('exposes stable artifact readers without compiler control capabilities', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick(); await h.prepare()
  const reader = h.lifecycle.observe()?.attempt
  expect(reader).toBe(h.lifecycle.getSnapshot().gallery?.attempt)
  expect(reader).toBe(h.lifecycle.getSnapshot().doctor?.attempt)
  expect(Object.isFrozen(reader)).toBe(true)
  for (const method of ['cancel', 'prepare', 'prepareTarget', 'prioritizeTarget', 'finalize']) {
    expect(reader).not.toHaveProperty(method)
  }
  reader?.readArtifactBytes('android:first')
  expect(h.attempt.readArtifactBytes).toHaveBeenCalledWith('android:first')
})

it('does not cancel a replacement created inside an eligibility callback', async () => {
  const h = setup()
  const next = { ...h.input, project: makeProject(['web']), target: 'web' as const }
  h.lifecycle.sync({ ...h.input, canExport: () => { h.lifecycle.sync(next); return false } })
  await tick()
  expect(h.attempt.cancel).not.toHaveBeenCalledWith('critical-update')
  expect(h.lifecycle.getSnapshot().gallery?.project).toBe(next.project)
  expect(h.lifecycle.getSnapshot().gallery?.phase).toBe('preparing')
})

it('does not cancel a replacement created by the final eligibility check', async () => {
  const h = setup()
  const next = { ...h.input, project: makeProject(['web']), target: 'web' as const }
  let replace = false
  h.lifecycle.sync({ ...h.input, canExport: () => {
    if (replace) { replace = false; h.lifecycle.sync(next); return false }
    return true
  } })
  await tick(); await h.prepare()
  const download = h.lifecycle.download({ review: true }); await tick(); h.lifecycle.confirmReview(); await tick()
  replace = true; h.final.resolve(h.result); await download; await tick()
  expect(h.handoff).not.toHaveBeenCalled()
  expect(h.attempt.cancel).not.toHaveBeenCalledWith('critical-update')
  expect(h.lifecycle.getSnapshot().gallery?.project).toBe(next.project)
  expect(h.lifecycle.getSnapshot().gallery?.phase).toBe('prepared')
})

it('returns no observation when the currentness callback disposes its owner', async () => {
  let dispose = false
  const h = setup({ isProjectCurrent: () => {
    if (dispose) { dispose = false; h.lifecycle.dispose() }
    return true
  } })
  h.lifecycle.sync(h.input); await tick()
  dispose = true
  expect(h.lifecycle.observe()).toBeUndefined()
})

it.each(['confirm', 'event'] as const)('does not reopen a review closed by currentness during %s', async (stage) => {
  let close = false
  const h = setup({ isProjectCurrent: () => {
    if (close) { close = false; h.lifecycle.closeReview() }
    return true
  } })
  h.lifecycle.sync(h.input); await tick(); await h.prepare()
  const download = h.lifecycle.download({ review: true }); await tick()
  if (stage === 'confirm') close = true
  else h.lifecycle.subscribe(() => {
    if (h.lifecycle.getSnapshot().downloadReview?.phase === 'finalizing') close = true
  })
  h.lifecycle.confirmReview(); await download
  expect(h.lifecycle.getSnapshot().downloadReview).toBeUndefined()
  expect(h.attempt.finalize).not.toHaveBeenCalled()
  expect(h.onEvent.mock.calls.map(([event]) => event.kind)).not.toContain('review-confirmed')
})

it('does not continue warnings after currentness synchronously closes their review', async () => {
  let close = false
  const h = setup({ isProjectCurrent: () => {
    if (close) { close = false; h.lifecycle.closeReview() }
    return true
  } })
  h.lifecycle.sync(h.input); await tick(); await h.prepare()
  const decision = vi.fn()
  const warning = { severity: 'warning', confirmation: { key: 'key' } } as import('../diagnostics/issues').DoctorIssue
  vi.mocked(h.attempt.finalize).mockImplementation(async (options) => {
    decision(await options!.reviewWarnings!([warning]))
    return h.result
  })
  const download = h.lifecycle.download({ review: true }); await tick(); h.lifecycle.confirmReview(); await tick()
  h.lifecycle.reviewWarning('key')
  expect(h.lifecycle.getSnapshot().canContinueWarnings).toBe(true)
  close = true; h.lifecycle.continueWarnings(); await download
  expect(decision).toHaveBeenCalledWith({ kind: 'cancel' })
  expect(h.lifecycle.getSnapshot().canContinueWarnings).toBe(false)
  expect(h.handoff).not.toHaveBeenCalled()
  expect(h.onEvent.mock.calls.map(([event]) => event.kind)).not.toContain('warning-continued')
})

it('delivers on one Download without publishing a Manifest review gate (#286)', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick()
  const published: Array<ReturnType<typeof h.lifecycle.getSnapshot>['downloadReview']> = []
  h.lifecycle.subscribe(() => { published.push(h.lifecycle.getSnapshot().downloadReview) })
  const download = h.lifecycle.download()
  await h.prepare()
  h.final.resolve(h.result)
  await download
  expect(h.attempt.finalize).toHaveBeenCalledOnce()
  expect(h.handoff).toHaveBeenCalledWith(h.result)
  expect(published.every((review) => review === undefined)).toBe(true)
  expect(h.onEvent).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'review-ready' }))
  expect(h.onEvent).toHaveBeenCalledWith(expect.objectContaining({ kind: 'downloaded' }))
  expect(h.lifecycle.getSnapshot().downloading).toBe(false)
})

it('still stops one-click delivery on unreviewed warnings until they are continued (#286)', async () => {
  const h = setup(); h.lifecycle.sync(h.input); await tick(); await h.prepare()
  const warning = { severity: 'warning', confirmation: { key: 'w1' } }
  let decision: Promise<unknown> | undefined
  vi.mocked(h.attempt.finalize).mockImplementationOnce(async (options) => {
    decision = options?.reviewWarnings?.([warning] as never)
    await decision
    return h.result
  })
  const download = h.lifecycle.download(); await tick(); await tick()
  expect(h.lifecycle.getSnapshot().warningReview?.warnings).toHaveLength(1)
  expect(h.handoff).not.toHaveBeenCalled()
  h.lifecycle.reviewWarning('w1'); h.lifecycle.continueWarnings()
  await download
  expect(h.handoff).toHaveBeenCalledOnce()
})
