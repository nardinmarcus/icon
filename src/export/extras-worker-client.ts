import { deepFreeze } from '../core/freeze'
import { IconError } from '../core/IconError'
import type { ProjectDocument } from '../model/types'
import type {
  ExtrasBundle,
  ExtrasCompilationAttempt,
  ExtrasCompileProgress,
  ExtrasInventory,
  ExtrasProvenance,
  ExtrasRequest,
} from './extras-compiler'
import { EXTRAS_WORKER_PROTOCOL_VERSION } from './extras-worker'

export type ExtrasWorkerLike = Readonly<{
  postMessage(message: unknown, transfer?: Transferable[]): void
  terminate(): void
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: AddEventListenerOptions,
  ): void
  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: EventListenerOptions,
  ): void
}>

export type ExtrasWorkerFactory = () => ExtrasWorkerLike

function defaultCreateWorker(): ExtrasWorkerLike {
  return new Worker(new URL('./extras-worker.ts', import.meta.url), { type: 'module' }) as unknown as ExtrasWorkerLike
}

function abortError(reason: unknown): DOMException {
  return new DOMException(typeof reason === 'string' ? reason : 'Extras compilation was cancelled.', 'AbortError')
}

function protocolError(): IconError {
  return new IconError('extras.worker-protocol', 'The Extras compile worker sent a message outside the one-attempt protocol.')
}

function mapWorkerError(error: unknown): unknown {
  const candidate = (error && typeof error === 'object' ? error : {}) as { name?: unknown; code?: unknown; message?: unknown }
  const message = typeof candidate.message === 'string' ? candidate.message : 'The Extras compile worker failed.'
  if (candidate.name === 'AbortError') return abortError(message)
  if (typeof candidate.code === 'string' && candidate.code.length > 0) return new IconError(candidate.code, message)
  return new IconError('extras.worker-failed', message)
}

function plainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

type WorkerAttempt = ExtrasCompilationAttempt & Readonly<{ token: number }>

/*
 * Main-thread proxy for the terminable Extras compile worker. The client owns
 * the worker lifecycle: one worker per attempt, transferred final archive
 * only, cancel settles synchronously (well under the 100 ms budget) with a
 * real worker CPU stop, and every terminal terminates the worker so no
 * compiler-owned buffer, workspace URL, or late progress survives.
 */
export function createExtrasWorkerCompilerClient(input: Readonly<{
  createWorker?: ExtrasWorkerFactory
}> = {}): Readonly<{
  createAttempt(
    project: ProjectDocument,
    request: ExtrasRequest,
    options?: Readonly<{ signal?: AbortSignal; onProgress?: (progress: ExtrasCompileProgress) => void }>,
  ): Promise<ExtrasCompilationAttempt>
}> {
  const createWorker = input.createWorker ?? defaultCreateWorker
  let nextAttemptToken = 1
  let active: WorkerAttempt | undefined

  return Object.freeze({
    createAttempt(project, request, options = {}): Promise<ExtrasCompilationAttempt> {
      const token = nextAttemptToken
      nextAttemptToken += 1
      active?.cancel('extras-worker-superseded')
      active = undefined
      const signal = options.signal
      const onProgress = options.onProgress
      if (signal?.aborted) return Promise.reject(abortError(signal.reason))

      return new Promise<ExtrasCompilationAttempt>((resolveAttempt, rejectAttempt) => {
        const worker = createWorker()
        let phase: 'pending-ready' | 'ready' | 'terminal' = 'pending-ready'
        let terminal = false
        let terminalError: unknown
        let compilation: Promise<ExtrasBundle> | undefined
        let resolveCompile: ((bundle: ExtrasBundle) => void) | undefined
        let rejectCompile: ((error: unknown) => void) | undefined
        const attempt: { token: number; attemptId: string; projectIdentity: string; requestIdentity: string; compile(): Promise<ExtrasBundle>; cancel(reason?: unknown): void } = {
          token,
          attemptId: '',
          projectIdentity: '',
          requestIdentity: '',
          compile() {
            if (terminal) {
              compilation ??= Promise.reject(terminalError)
              return compilation
            }
            compilation ??= new Promise<ExtrasBundle>((resolve, reject) => {
              resolveCompile = resolve
              rejectCompile = reject
            })
            return compilation
          },
          cancel(reason?: unknown) {
            if (terminal) return
            failClosed(abortError(reason))
          },
        }

        const detach = (): void => {
          worker.removeEventListener('message', onMessage)
          worker.removeEventListener('error', onError)
          worker.removeEventListener('messageerror', onError)
          signal?.removeEventListener('abort', onAbort)
        }

        const failClosed = (error: unknown): void => {
          if (terminal) return
          terminal = true
          phase = 'terminal'
          terminalError = error
          if (active?.token === token) active = undefined
          detach()
          worker.terminate()
          rejectAttempt(error)
          rejectCompile?.(error)
        }

        function onAbort(): void {
          if (terminal) return
          failClosed(abortError(signal?.reason))
        }

        function onError(): void {
          if (terminal) return
          failClosed(new IconError('extras.worker-failed', 'The Extras compile worker reported an error.'))
        }

        function onMessage(event: Event): void {
          if (terminal) return
          const data = (event as MessageEvent).data
          if (!plainObject(data) || data.protocolVersion !== EXTRAS_WORKER_PROTOCOL_VERSION || data.attemptToken !== token) {
            return failClosed(protocolError())
          }
          if (data.type === 'ATTEMPT_READY') {
            if (
              phase !== 'pending-ready'
              || typeof data.attemptId !== 'string'
              || typeof data.projectIdentity !== 'string'
              || typeof data.requestIdentity !== 'string'
            ) {
              return failClosed(protocolError())
            }
            phase = 'ready'
            attempt.attemptId = data.attemptId
            attempt.projectIdentity = data.projectIdentity
            attempt.requestIdentity = data.requestIdentity
            active = attempt
            resolveAttempt(attempt)
            return
          }
          if (data.type === 'HEARTBEAT') {
            if (phase !== 'ready' || !Number.isSafeInteger(data.completedAssets) || !Number.isSafeInteger(data.totalAssets)) {
              return failClosed(protocolError())
            }
            onProgress?.({ completedAssets: data.completedAssets as number, totalAssets: data.totalAssets as number })
            return
          }
          if (data.type === 'DONE') {
            if (phase !== 'ready' || !resolveCompile) {
              return failClosed(protocolError())
            }
            if (
              !(data.bytes instanceof ArrayBuffer)
              || typeof data.filename !== 'string'
              || !plainObject(data.inventory)
              || !plainObject(data.provenance)
            ) {
              return failClosed(protocolError())
            }
            terminal = true
            phase = 'terminal'
            if (active?.token === token) active = undefined
            detach()
            worker.terminate()
            const resolve = resolveCompile
            resolveCompile = undefined
            rejectCompile = undefined
            resolve(deepFreeze({
              filename: data.filename,
              bytes: new Uint8Array(data.bytes),
              inventory: deepFreeze(data.inventory as unknown as ExtrasInventory),
              provenance: deepFreeze(data.provenance as unknown as ExtrasProvenance),
            }) as ExtrasBundle)
            return
          }
          if (data.type === 'FAILED') {
            return failClosed(mapWorkerError(data.error))
          }
          return failClosed(protocolError())
        }

        if (signal?.aborted) {
          failClosed(abortError(signal.reason))
          return
        }
        worker.addEventListener('message', onMessage)
        worker.addEventListener('error', onError)
        worker.addEventListener('messageerror', onError)
        signal?.addEventListener('abort', onAbort, { once: true })
        worker.postMessage({
          protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION,
          type: 'COMPILE',
          attemptToken: token,
          project,
          request,
        })
      })
    },
  })
}
