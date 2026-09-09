import { describe, expect, it, vi } from 'vitest'
import type { ProjectDocument } from '../model/types'
import { createExtrasCompiler, type ExtrasRequest } from './extras-compiler'
import { packageZip, unpackZip } from './zip'
import { EXTRAS_WORKER_PROTOCOL_VERSION, createExtrasWorkerRuntime, type ExtrasWorkerPost } from './extras-worker'
import { createExtrasWorkerCompilerClient, type ExtrasWorkerLike } from './extras-worker-client'

function project(name = 'Extras worker fixture'): ProjectDocument {
  return {
    schemaVersion: 10,
    name,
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

function request(...sizes: number[]): ExtrasRequest {
  return { outputs: sizes.map((size) => ({ format: 'png', width: size, height: size })) }
}

class FakeExtrasWorker implements ExtrasWorkerLike {
  messageListener: EventListenerOrEventListenerObject | null = null
  errorListener: EventListenerOrEventListenerObject | null = null
  sent: Readonly<{ message: unknown; transfer?: Transferable[] }>[] = []
  terminated = 0

  postMessage(message: unknown, transfer?: Transferable[]): void {
    this.sent.push({ message, transfer })
  }

  terminate(): void {
    this.terminated += 1
  }

  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null): void {
    if (type === 'message') this.messageListener = listener
    if (type === 'error') this.errorListener = listener
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null): void {
    if (type === 'message' && this.messageListener === listener) this.messageListener = null
    if (type === 'error' && this.errorListener === listener) this.errorListener = null
  }

  emit(data: unknown): void {
    (this.messageListener as ((event: Event) => void) | null)?.({ data } as MessageEvent)
  }

  emitError(): void {
    (this.errorListener as ((event: Event) => void) | null)?.(new Event('error'))
  }
}

function workerFactory(workers: FakeExtrasWorker[]): () => FakeExtrasWorker {
  return () => {
    const worker = new FakeExtrasWorker()
    workers.push(worker)
    return worker
  }
}

function readyAttempt(worker: FakeExtrasWorker, attemptId = 'extras-attempt-abc', attemptToken = 1): void {
  worker.emit({
    protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION,
    type: 'ATTEMPT_READY',
    attemptToken,
    attemptId,
    projectIdentity: 'sha256-project',
    requestIdentity: 'sha256-request',
  })
}

function donePayload(bytes: Uint8Array): unknown {
  return {
    protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION,
    type: 'DONE',
    attemptToken: 1,
    filename: 'icon-extras.zip',
    bytes: bytes.buffer,
    inventory: { schemaVersion: 2, entries: [], identity: 'sha256-inventory' },
    provenance: { schemaVersion: 2, identity: 'sha256-provenance' },
  }
}

function settleWithin<T>(promise: Promise<T>, milliseconds = 100): Promise<Readonly<{
  status: 'fulfilled'
  value: T
} | {
  status: 'rejected'
  reason: unknown
} | {
  status: 'timeout'
}>> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ status: 'timeout' }), milliseconds)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve({ status: 'fulfilled', value })
      },
      (reason: unknown) => {
        clearTimeout(timer)
        resolve({ status: 'rejected', reason })
      },
    )
  })
}

describe('Extras worker client', () => {
  it('creates one worker per attempt and round-trips identities, progress, and the final archive', async () => {
    const workers: FakeExtrasWorker[] = []
    const client = createExtrasWorkerCompilerClient({ createWorker: workerFactory(workers) })
    const onProgress = vi.fn()
    const attemptPromise = client.createAttempt(project(), request(16, 32), { onProgress })

    expect(workers).toHaveLength(1)
    const compileRequest = workers[0]!.sent[0]?.message as Readonly<{ type?: string; project?: ProjectDocument; request?: ExtrasRequest; protocolVersion?: number }>
    expect(compileRequest.type).toBe('COMPILE')
    expect(compileRequest.protocolVersion).toBe(EXTRAS_WORKER_PROTOCOL_VERSION)
    expect(compileRequest.project?.name).toBe('Extras worker fixture')
    expect(compileRequest.request?.outputs).toHaveLength(2)

    readyAttempt(workers[0]!)
    const attempt = await attemptPromise
    expect(attempt.attemptId).toBe('extras-attempt-abc')
    expect(attempt.projectIdentity).toBe('sha256-project')
    expect(attempt.requestIdentity).toBe('sha256-request')

    const archive = new Uint8Array([1, 2, 3, 4])
    const compiling = attempt.compile()
    workers[0]!.emit({
      protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION,
      type: 'HEARTBEAT',
      attemptToken: 1,
      completedAssets: 1,
      totalAssets: 2,
    })
    expect(onProgress).toHaveBeenCalledWith({ completedAssets: 1, totalAssets: 2 })

    workers[0]!.emit(donePayload(archive))
    const bundle = await compiling

    expect(bundle.filename).toBe('icon-extras.zip')
    expect([...bundle.bytes]).toEqual([1, 2, 3, 4])
    expect(bundle.inventory).toMatchObject({ identity: 'sha256-inventory' })
    expect(bundle.provenance).toMatchObject({ identity: 'sha256-provenance' })
    expect(Object.isFrozen(bundle.inventory)).toBe(true)
    expect(workers[0]!.terminated).toBe(1)
  })

  it('settles cancellation within 100ms, terminates the worker, and drops late worker messages', async () => {
    const workers: FakeExtrasWorker[] = []
    const client = createExtrasWorkerCompilerClient({ createWorker: workerFactory(workers) })
    const attempt = await (async () => {
      const attemptPromise = client.createAttempt(project(), request(16))
      readyAttempt(workers[0]!)
      return attemptPromise
    })()
    const compiling = attempt.compile()

    attempt.cancel('user cancelled')

    expect(await settleWithin(compiling)).toMatchObject({
      status: 'rejected',
      reason: { name: 'AbortError' },
    })
    expect(workers[0]!.terminated).toBe(1)

    workers[0]!.emit(donePayload(new Uint8Array([9])))
    await expect(attempt.compile()).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('terminates the worker when the external signal aborts during the identity phase', async () => {
    const workers: FakeExtrasWorker[] = []
    const external = new AbortController()
    const client = createExtrasWorkerCompilerClient({ createWorker: workerFactory(workers) })
    const attemptPromise = client.createAttempt(project(), request(16), { signal: external.signal })
    attemptPromise.catch(() => undefined)

    external.abort('external abort')

    expect(await settleWithin(attemptPromise as unknown as Promise<never>)).toMatchObject({
      status: 'rejected',
      reason: { name: 'AbortError' },
    })
    expect(workers[0]!.terminated).toBe(1)
  })

  it('supersedes the active attempt when a newer attempt starts', async () => {
    const workers: FakeExtrasWorker[] = []
    const client = createExtrasWorkerCompilerClient({ createWorker: workerFactory(workers) })
    const firstPromise = client.createAttempt(project('first'), request(16))
    readyAttempt(workers[0]!, 'extras-attempt-first')
    const first = await firstPromise
    const firstCompiling = first.compile()

    const secondPromise = client.createAttempt(project('second'), request(16))

    expect(await settleWithin(firstCompiling)).toMatchObject({
      status: 'rejected',
      reason: { name: 'AbortError' },
    })
    expect(workers[0]!.terminated).toBe(1)
    expect(workers).toHaveLength(2)

    readyAttempt(workers[1]!, 'extras-attempt-second', 2)
    const second = await secondPromise
    expect(second.attemptId).toBe('extras-attempt-second')
  })

  it('fails closed with a protocol error when the worker violates the attempt token contract', async () => {
    const workers: FakeExtrasWorker[] = []
    const client = createExtrasWorkerCompilerClient({ createWorker: workerFactory(workers) })
    const attempt = await (async () => {
      const attemptPromise = client.createAttempt(project(), request(16))
      readyAttempt(workers[0]!)
      return attemptPromise
    })()
    const compiling = attempt.compile()

    workers[0]!.emit({ protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION, type: 'DONE', attemptToken: 99, bytes: new ArrayBuffer(2) })

    await expect(compiling).rejects.toMatchObject({ code: 'extras.worker-protocol' })
    expect(workers[0]!.terminated).toBe(1)
  })

  it('maps typed worker failures onto IconError codes', async () => {
    const workers: FakeExtrasWorker[] = []
    const client = createExtrasWorkerCompilerClient({ createWorker: workerFactory(workers) })
    const attempt = await (async () => {
      const attemptPromise = client.createAttempt(project(), request(16))
      readyAttempt(workers[0]!)
      return attemptPromise
    })()
    const compiling = attempt.compile()

    workers[0]!.emit({
      protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION,
      type: 'FAILED',
      attemptToken: 1,
      error: { name: 'IconError', code: 'extras.archive-capacity', message: 'capacity exceeded' },
    })

    await expect(compiling).rejects.toMatchObject({ code: 'extras.archive-capacity' })
    expect(workers[0]!.terminated).toBe(1)
  })

  it('maps worker-reported cancellation onto an AbortError', async () => {
    const workers: FakeExtrasWorker[] = []
    const client = createExtrasWorkerCompilerClient({ createWorker: workerFactory(workers) })
    const attempt = await (async () => {
      const attemptPromise = client.createAttempt(project(), request(16))
      readyAttempt(workers[0]!)
      return attemptPromise
    })()
    const compiling = attempt.compile()

    workers[0]!.emit({
      protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION,
      type: 'FAILED',
      attemptToken: 1,
      error: { name: 'AbortError', message: 'Extras compilation was cancelled.' },
    })

    await expect(compiling).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('fails the attempt when the worker reports an error event', async () => {
    const workers: FakeExtrasWorker[] = []
    const client = createExtrasWorkerCompilerClient({ createWorker: workerFactory(workers) })
    const attempt = await (async () => {
      const attemptPromise = client.createAttempt(project(), request(16))
      readyAttempt(workers[0]!)
      return attemptPromise
    })()
    const compiling = attempt.compile()

    workers[0]!.emitError()

    await expect(compiling).rejects.toMatchObject({ code: 'extras.worker-failed' })
    expect(workers[0]!.terminated).toBe(1)
  })

  it('rejects DONE payloads without a transferable archive buffer', async () => {
    const workers: FakeExtrasWorker[] = []
    const client = createExtrasWorkerCompilerClient({ createWorker: workerFactory(workers) })
    const attempt = await (async () => {
      const attemptPromise = client.createAttempt(project(), request(16))
      readyAttempt(workers[0]!)
      return attemptPromise
    })()
    const compiling = attempt.compile()

    workers[0]!.emit({
      protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION,
      type: 'DONE',
      attemptToken: 1,
      filename: 'icon-extras.zip',
      bytes: 'not-a-buffer',
      inventory: {},
      provenance: {},
    })

    await expect(compiling).rejects.toMatchObject({ code: 'extras.worker-protocol' })
    expect(workers[0]!.terminated).toBe(1)
  })
})

describe('Extras worker runtime', () => {
  function postRecorder(): { post: ExtrasWorkerPost; messages: unknown[] } {
    const messages: unknown[] = []
    return {
      messages,
      post: (message, transfer) => {
        messages.push(transfer ? { message, transfer } : message)
      },
    }
  }

  function boundedCompilerOverrides() {
    const renderer = { declaration: { id: 'test-renderer', version: '1.0.0', contract: 'test' }, renderPixels: async () => new Uint8ClampedArray([0, 0, 0, 255]) }
    const png = {
      declaration: { id: 'test-png', version: '1.0.0', contract: 'test' },
      encode: async (width: number) => new Uint8Array([width >>> 8, width & 0xff, 0x50, 0x4e, 0x47]),
      inspect: (bytes: Uint8Array) => {
        const size = (bytes[0]! << 8) | bytes[1]!
        return { width: size, height: size, bitDepth: 8, colorType: 6, chunks: ['IHDR', 'sRGB', 'IDAT', 'IEND'] }
      },
    }
    const zip = {
      declaration: { id: 'test-zip', version: '1.0.0', contract: 'test' },
      package: (entries: Readonly<Record<string, Uint8Array>>) => packageZip(entries),
      unpack: (bytes: Uint8Array) => unpackZip(bytes),
    }
    return { dependencies: { renderer, png, zip } }
  }

  it('fails closed with a FAILED message when the compile request is malformed', async () => {
    const { post, messages } = postRecorder()
    const runtime = createExtrasWorkerRuntime(post)

    await runtime.handle({ protocolVersion: 0, type: 'COMPILE' })

    expect(messages[0]).toMatchObject({
      protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION,
      type: 'FAILED',
      error: { code: 'extras.worker-protocol' },
    })
  })

  it('runs one compile per worker and reports identities, progress, and a transferred archive', async () => {
    const { post, messages } = postRecorder()
    const runtime = createExtrasWorkerRuntime(post, () => createExtrasCompiler(boundedCompilerOverrides()))

    await runtime.handle(
      { protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION, type: 'COMPILE', attemptToken: 7, project: project(), request: request(16) },
    )

    const ready = messages[0] as Readonly<{ type?: string; attemptId?: string }>
    expect(ready.type).toBe('ATTEMPT_READY')
    expect(ready.attemptId).toMatch(/^extras-attempt-[a-f0-9]{64}$/)
    expect(messages[1]).toMatchObject({ type: 'HEARTBEAT', completedAssets: 1, totalAssets: 1 })
    const done = messages[2] as Readonly<{ message?: Readonly<{ type?: string; bytes?: unknown; filename?: string }>; transfer?: Transferable[] }>
    const doneMessage = (done.message ?? done) as Readonly<{ type?: string; bytes?: unknown; filename?: string }>
    expect(doneMessage.type).toBe('DONE')
    expect(doneMessage.bytes).toBeInstanceOf(ArrayBuffer)
    expect(doneMessage.filename).toContain('-extras.zip')
    expect(messages).toHaveLength(3)
  })

  it('refuses a second compile on the same worker terminal', async () => {
    const { post, messages } = postRecorder()
    const runtime = createExtrasWorkerRuntime(post, () => createExtrasCompiler(boundedCompilerOverrides()))
    const compileMessage = { protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION, type: 'COMPILE', attemptToken: 1, project: project(), request: request(16) }
    await runtime.handle(compileMessage)
    const countAfterFirst = messages.length

    await runtime.handle(compileMessage)

    expect(countAfterFirst).toBeGreaterThan(0)
    expect(messages[countAfterFirst]).toMatchObject({
      protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION,
      type: 'FAILED',
      error: { code: 'extras.worker-protocol' },
    })
    expect(messages).toHaveLength(countAfterFirst + 1)
  })
})
