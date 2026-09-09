import { createExtrasCompiler, type ExtrasCompileProgress, type ExtrasRequest } from './extras-compiler'
import type { ProjectDocument } from '../model/types'

export const EXTRAS_WORKER_PROTOCOL_VERSION = 1

export type ExtrasWorkerPost = (message: unknown, transfer?: Transferable[]) => void

type ExtrasCompilerLike = ReturnType<typeof createExtrasCompiler>

type CompileMessage = Readonly<{
  protocolVersion?: unknown
  type?: unknown
  attemptToken?: unknown
  project?: unknown
  request?: unknown
}>

function serializeError(error: unknown): Readonly<{ name: string; code?: string; message: string }> {
  if (error && typeof error === 'object') {
    const candidate = error as { name?: unknown; code?: unknown; message?: unknown }
    const name = typeof candidate.name === 'string' ? candidate.name : 'Error'
    const message = typeof candidate.message === 'string' ? candidate.message : 'Extras compilation failed inside the worker.'
    const code = typeof candidate.code === 'string' ? candidate.code : undefined
    return code ? { name, code, message } : { name, message }
  }
  return { name: 'Error', message: 'Extras compilation failed inside the worker.' }
}

function transferableArchiveBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer as ArrayBuffer
    : bytes.slice().buffer as ArrayBuffer
}

/*
 * One Extras compile worker terminal runs exactly one attempt: the runtime
 * validates the versioned COMPILE message, runs the production compiler for
 * the identity phase and the compilation, reports per-asset heartbeats, and
 * transfers only the final verified archive plus the small metadata objects.
 * Any protocol violation or failure reports FAILED; the client owns
 * termination (real CPU stop) on every terminal.
 */
export function createExtrasWorkerRuntime(
  post: ExtrasWorkerPost,
  createCompiler: () => ExtrasCompilerLike = () => createExtrasCompiler(),
): Readonly<{ handle(data: unknown): Promise<void> }> {
  let compileStarted = false
  const failProtocol = (attemptToken: unknown): void => {
    post({
      protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION,
      type: 'FAILED',
      attemptToken,
      error: { name: 'IconError', code: 'extras.worker-protocol', message: 'The Extras compile worker received a message outside its one-attempt protocol.' },
    })
  }

  return Object.freeze({
    async handle(data: unknown): Promise<void> {
      const message = (data ?? {}) as CompileMessage
      const attemptToken = typeof message.attemptToken === 'number' ? message.attemptToken : null
      if (
        compileStarted
        || message.protocolVersion !== EXTRAS_WORKER_PROTOCOL_VERSION
        || message.type !== 'COMPILE'
        || attemptToken === null
        || !message.project
        || !message.request
      ) {
        failProtocol(attemptToken)
        return
      }
      compileStarted = true
      try {
        const compiler = createCompiler()
        const attempt = await compiler.createAttempt(
          message.project as ProjectDocument,
          message.request as ExtrasRequest,
          {
            onProgress: (progress: ExtrasCompileProgress) => {
              post({
                protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION,
                type: 'HEARTBEAT',
                attemptToken,
                completedAssets: progress.completedAssets,
                totalAssets: progress.totalAssets,
              })
            },
          },
        )
        post({
          protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION,
          type: 'ATTEMPT_READY',
          attemptToken,
          attemptId: attempt.attemptId,
          projectIdentity: attempt.projectIdentity,
          requestIdentity: attempt.requestIdentity,
        })
        const bundle = await attempt.compile()
        const bytes = bundle.bytes
        if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
          throw new Error('The Extras compile worker produced an empty archive.')
        }
        const buffer = transferableArchiveBuffer(bytes)
        post({
          protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION,
          type: 'DONE',
          attemptToken,
          filename: bundle.filename,
          bytes: buffer,
          inventory: bundle.inventory,
          provenance: bundle.provenance,
        }, [buffer])
      } catch (error) {
        post({
          protocolVersion: EXTRAS_WORKER_PROTOCOL_VERSION,
          type: 'FAILED',
          attemptToken,
          error: serializeError(error),
        })
      }
    },
  })
}

/*
 * Dedicated-worker registration. The runtime is created once per worker
 * lifetime; main-thread bundles never register because they have a document.
 */
const workerScope: Readonly<{
  onmessage: unknown
  postMessage: (message: unknown, transfer?: Transferable[]) => void
}> | undefined = typeof self !== 'undefined' && typeof document === 'undefined'
  ? (self as unknown as { onmessage: unknown; postMessage: (message: unknown, transfer?: Transferable[]) => void })
  : undefined

if (workerScope) {
  const runtime = createExtrasWorkerRuntime((message, transfer) => workerScope.postMessage(message, transfer))
  ;(workerScope as { onmessage: unknown }).onmessage = (event: MessageEvent) => {
    void runtime.handle((event as MessageEvent).data)
  }
}
