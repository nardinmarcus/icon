import { afterEach, describe, expect, it, vi } from 'vitest'
import { IconError } from '../core/IconError'
import type { ProjectDocument } from '../model/types'
import {
  type ExtrasBundle,
  type ExtrasCompilationAttempt,
  type ExtrasRequest,
} from './extras-compiler'
import { createExtrasService } from './extras-service'

function project(): ProjectDocument {
  return {
    schemaVersion: 11,
    name: 'Extras service fixture',
    enabledTargets: ['android', 'ios', 'web'],
    source: {
      kind: 'raster',
      name: 'source.png',
      byteLength: 4,
      originalMediaType: 'image/png',
      width: 1,
      height: 1,
      rgba: new Uint8ClampedArray([12, 34, 56, 255]),
      alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
      normalizedPng: new Uint8Array([1, 2, 3, 4]),
      sha256: `sha256-${'a'.repeat(64)}`,
    },
    sourceOrigin: { kind: 'upload' },
    recipe: {
      background: { kind: 'solid', color: { red: 1, green: 2, blue: 3, alpha: 255 } },
      foreground: { scale: 1, positionX: 0, positionY: 0, padding: 0, trim: false, effect: 'none' },
    },
    overrides: {},
  }
}

function bundle(filename: string): ExtrasBundle {
  return {
    filename,
    bytes: new Uint8Array([1, 2, 3]),
    inventory: {} as ExtrasBundle['inventory'],
    provenance: {} as ExtrasBundle['provenance'],
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => { resolve = settle })
  return { promise, resolve }
}

function attempt(
  compile: ExtrasCompilationAttempt['compile'],
  cancel = vi.fn<ExtrasCompilationAttempt['cancel']>(),
): ExtrasCompilationAttempt {
  return {
    attemptId: 'extras-attempt-test',
    projectIdentity: 'project-test',
    requestIdentity: 'request-test',
    compile,
    cancel,
  }
}

afterEach(() => vi.restoreAllMocks())

describe('Extras service', () => {
  it('maps the size draft to square PNG outputs and leaves validation to the compiler', async () => {
    const expected = bundle('mapped.zip')
    let receivedRequest: ExtrasRequest | undefined
    const createAttempt = vi.fn(async (_project: ProjectDocument, request: ExtrasRequest) => {
      receivedRequest = request
      return attempt(async () => expected)
    })
    const service = createExtrasService({ createAttempt })

    await expect(service.start(project(), '32, 32 4097\nnope')).resolves.toBe(expected)
    expect(receivedRequest).toEqual({
      outputs: [
        { format: 'png', width: 32, height: 32 },
        { format: 'png', width: 32, height: 32 },
        { format: 'png', width: 4097, height: 4097 },
        { format: 'png', width: Number.NaN, height: Number.NaN },
      ],
      svg: false,
    })
  })

  it('maps the requested format selection onto every size, png before webp, with svg as a sizeless flag', async () => {
    const expected = bundle('formats.zip')
    const receivedRequests: ExtrasRequest[] = []
    const createAttempt = vi.fn(async (_project: ProjectDocument, request: ExtrasRequest) => {
      receivedRequests.push(request)
      return attempt(async () => expected)
    })
    const service = createExtrasService({ createAttempt })

    await expect(service.start(project(), '64, 32', ['webp', 'png'])).resolves.toBe(expected)
    await expect(service.start(project(), '64', ['webp'])).resolves.toBe(expected)
    await expect(service.start(project(), '64', ['png', 'svg'])).resolves.toBe(expected)
    await expect(service.start(project(), '   ', ['svg'])).resolves.toBe(expected)

    expect(receivedRequests[0]).toEqual({
      outputs: [
        { format: 'png', width: 64, height: 64 },
        { format: 'webp', width: 64, height: 64 },
        { format: 'png', width: 32, height: 32 },
        { format: 'webp', width: 32, height: 32 },
      ],
      svg: false,
    })
    expect(receivedRequests[1]).toEqual({ outputs: [{ format: 'webp', width: 64, height: 64 }], svg: false })
    expect(receivedRequests[2]).toEqual({ outputs: [{ format: 'png', width: 64, height: 64 }], svg: true })
    expect(receivedRequests[3]).toEqual({ outputs: [], svg: true })
  })

  it('supersedes the previous run once and rejects its late bundle', async () => {
    const oldCompilation = deferred<ExtrasBundle>()
    const oldCancel = vi.fn<ExtrasCompilationAttempt['cancel']>()
    const currentBundle = bundle('current.zip')
    const signals: AbortSignal[] = []
    const createAttempt = vi.fn(async (
      _project: ProjectDocument,
      _request: ExtrasRequest,
      options?: Readonly<{ signal?: AbortSignal }>,
    ) => {
      if (options?.signal) signals.push(options.signal)
      return createAttempt.mock.calls.length === 1
        ? attempt(() => oldCompilation.promise, oldCancel)
        : attempt(async () => currentBundle)
    })
    const abort = vi.spyOn(AbortController.prototype, 'abort')
    const service = createExtrasService({ createAttempt })
    const oldRun = service.start(project(), '16')
    const oldRejection = expect(oldRun).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(createAttempt).toHaveBeenCalledOnce())

    const currentRun = service.start(project(), '32')
    oldCompilation.resolve(bundle('stale.zip'))

    await oldRejection
    await expect(currentRun).resolves.toBe(currentBundle)
    expect(signals[0]?.aborted).toBe(true)
    expect(abort).toHaveBeenCalledOnce()
    expect(oldCancel).toHaveBeenCalledOnce()
  })

  it('explicit cancel aborts and cancels once, never returning a late bundle', async () => {
    const compilation = deferred<ExtrasBundle>()
    const cancelAttempt = vi.fn<ExtrasCompilationAttempt['cancel']>()
    const createAttempt = vi.fn(async () => attempt(() => compilation.promise, cancelAttempt))
    const abort = vi.spyOn(AbortController.prototype, 'abort')
    const service = createExtrasService({ createAttempt })
    const running = service.start(project(), '16')
    const rejection = expect(running).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(createAttempt).toHaveBeenCalledOnce())

    service.cancel('user-cancelled')
    service.cancel('duplicate-cancel')
    compilation.resolve(bundle('cancelled-late.zip'))

    await rejection
    expect(abort).toHaveBeenCalledOnce()
    expect(cancelAttempt).toHaveBeenCalledOnce()
  })

  it('cancels an attempt that arrives after its controller was aborted without compiling it', async () => {
    const createdAttempt = deferred<ExtrasCompilationAttempt>()
    const compile = vi.fn(async () => bundle('must-not-compile.zip'))
    const cancelAttempt = vi.fn<ExtrasCompilationAttempt['cancel']>()
    const service = createExtrasService({ createAttempt: async () => createdAttempt.promise })
    const running = service.start(project(), '16')
    const rejection = expect(running).rejects.toMatchObject({ name: 'AbortError' })

    service.cancel('user-cancelled-before-attempt')
    createdAttempt.resolve(attempt(compile, cancelAttempt))

    await rejection
    expect(cancelAttempt).toHaveBeenCalledOnce()
    expect(compile).not.toHaveBeenCalled()
  })

  it('preserves the compiler IconError and its code', async () => {
    const error = new IconError('extras.request-duplicate', 'Duplicate size.')
    const service = createExtrasService({
      createAttempt: async () => attempt(async () => { throw error }),
    })

    await expect(service.start(project(), '32,32')).rejects.toBe(error)
    await expect(service.start(project(), '32,32')).rejects.toMatchObject({
      code: 'extras.request-duplicate',
    })
  })
})
