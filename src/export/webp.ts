import { IconError } from '../core/IconError'
import { webpCodecManifest } from './webp-codec-manifest'

export const WEBP_PROTOCOL_VERSION = 1
export const WEBP_ENCODER_VERSION = 0x010600
export const webpEncoderWorkerUrl = '/codecs/libwebp-1.6.0/webp-worker.js'
export const webpEncoderAssetIdentity = webpCodecManifest

export type WebpInspection = Readonly<{
  width: number
  height: number
  format: 'lossless-vp8l'
}>

/*
 * Accepts only a lossless RIFF/WEBP file containing exactly one terminal VP8L chunk
 * with valid even padding, the 0x2f VP8L signature, zero version bits, the exact
 * requested dimensions, and no trailing bytes (issue #119 output contract).
 */
export function inspectWebp(
  bytes: Uint8Array,
  expectedWidth: number,
  expectedHeight: number,
): WebpInspection {
  if (bytes.byteLength < 30) {
    throw new IconError('webp.truncated', 'WebP output is too short for a lossless RIFF/WEBP/VP8L closure.')
  }
  const ascii = (offset: number, length: number) => String.fromCharCode(...bytes.subarray(offset, offset + length))
  if (ascii(0, 4) !== 'RIFF') throw new IconError('webp.signature', 'WebP output must begin with the RIFF signature.')
  if (ascii(8, 4) !== 'WEBP') throw new IconError('webp.signature', 'WebP output must declare the WEBP form type.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(4, true) !== bytes.byteLength - 8) {
    throw new IconError('webp.size', 'WebP RIFF size does not close against the byte length.')
  }
  if (ascii(12, 4) !== 'VP8L') throw new IconError('webp.format', 'WebP output must contain exactly one VP8L chunk.')
  const chunkSize = view.getUint32(16, true)
  if (chunkSize < 5) throw new IconError('webp.truncated', 'WebP VP8L chunk header is truncated.')
  const paddedLength = chunkSize + (chunkSize % 2)
  if (20 + paddedLength !== bytes.byteLength) {
    throw new IconError('webp.truncated', 'WebP VP8L chunk does not close the output exactly without trailing bytes.')
  }
  if (chunkSize % 2 === 1 && bytes[20 + chunkSize] !== 0) {
    throw new IconError('webp.padding', 'WebP VP8L odd-chunk padding byte must be zero.')
  }
  if (bytes[20] !== 0x2f) throw new IconError('webp.format', 'WebP VP8L payload must begin with the 0x2f signature.')
  const header = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24)
  if (header >>> 29 !== 0) throw new IconError('webp.format', 'WebP VP8L version bits must be zero.')
  const width = (header & 0x3fff) + 1
  const height = ((header >>> 14) & 0x3fff) + 1
  if (width !== expectedWidth || height !== expectedHeight) {
    throw new IconError(
      'webp.dimensions',
      `WebP dimensions ${width}x${height} do not match the requested ${expectedWidth}x${expectedHeight} output.`,
    )
  }
  return Object.freeze({ width, height, format: 'lossless-vp8l' as const })
}

export type WebpWorkerLike = Readonly<{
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

export type WebpWorkerFactory = (url: string) => WebpWorkerLike

export type WebpEncoderSession = Readonly<{
  encode(width: number, height: number, pixels: Uint8Array | Uint8ClampedArray): Promise<Uint8Array>
  close(): void
}>

const defaultWorkerFactory: WebpWorkerFactory = (url) =>
  new Worker(url, { type: 'module' }) as unknown as WebpWorkerLike

const MINIMUM_SIZE = 16
const MAXIMUM_SIZE = 4096

type PendingEncode = Readonly<{
  jobId: number
  width: number
  height: number
  resolve(value: Uint8Array): void
  reject(error: unknown): void
}>

export function createWebpEncoderSession(input: Readonly<{
  attemptId: string
  signal?: AbortSignal
  createWorker?: WebpWorkerFactory
}>): WebpEncoderSession {
  const createWorker = input.createWorker ?? defaultWorkerFactory
  const signal = input.signal
  let worker: WebpWorkerLike | undefined
  let closed = false
  let ready = false
  let busy = false
  let nextJobId = 1
  let pending: PendingEncode | undefined
  let readyGate: Promise<void> = Promise.resolve()
  let settleReadyGate: Readonly<{ resolve(): void; reject(error: unknown): void }> | undefined

  function cancelError(reason: unknown): DOMException {
    return new DOMException(
      typeof reason === 'string' ? reason : 'WebP encoding was cancelled.',
      'AbortError',
    )
  }

  function detach(): void {
    if (!worker) return
    worker.removeEventListener('message', handleMessage)
    worker.removeEventListener('error', handleWorkerError)
    worker.removeEventListener('messageerror', handleWorkerError)
    signal?.removeEventListener('abort', handleAbort)
  }

  function failClosed(error: unknown): void {
    if (closed) return
    closed = true
    settleReadyGate?.reject(error)
    settleReadyGate = undefined
    const outstanding = pending
    pending = undefined
    outstanding?.reject(error)
    detach()
    worker?.terminate()
  }

  function handleAbort(): void {
    failClosed(cancelError(signal?.reason))
  }

  function protocolError(code: string, message: string): void {
    failClosed(new IconError(code, message))
  }

  function handleMessage(event: Event): void {
    if (closed) return
    const data = (event as MessageEvent).data
    if (
      !data
      || typeof data !== 'object'
      || (data as { protocolVersion?: unknown }).protocolVersion !== WEBP_PROTOCOL_VERSION
    ) {
      return protocolError('webp.worker-protocol', 'The WebP encoder worker sent a malformed protocol message.')
    }
    const message = data as Readonly<{
      type?: unknown
      attemptId?: unknown
      jobId?: unknown
      libwebpVersion?: unknown
      bytes?: unknown
      code?: unknown
    }>
    if (message.type === 'READY') {
      if (ready || message.libwebpVersion !== WEBP_ENCODER_VERSION) {
        return protocolError('webp.worker-version', 'The WebP encoder worker reported an unexpected codec version.')
      }
      settleReadyGate?.resolve()
      settleReadyGate = undefined
      ready = true
      return
    }
    if (message.type === 'ENCODE_STARTED') {
      if (message.attemptId !== input.attemptId || message.jobId !== pending?.jobId) {
        return protocolError('webp.worker-protocol', 'The WebP encoder worker reported a stale encode start.')
      }
      return
    }
    if (message.type === 'ENCODED') {
      if (!pending || message.attemptId !== input.attemptId || message.jobId !== pending.jobId) {
        return protocolError('webp.worker-protocol', 'The WebP encoder worker reported a stale encode result.')
      }
      if (!(message.bytes instanceof ArrayBuffer)) {
        return protocolError('webp.worker-protocol', 'The WebP encoder worker returned a malformed payload.')
      }
      const outcome = pending
      pending = undefined
      busy = false
      const bytes = new Uint8Array(message.bytes)
      try {
        inspectWebp(bytes, outcome.width, outcome.height)
      } catch (error) {
        failClosed(error)
        outcome.reject(error)
        return
      }
      outcome.resolve(bytes.slice())
      return
    }
    if (message.type === 'FAILED') {
      const code = typeof message.code === 'string' && message.code.startsWith('webp.')
        ? message.code
        : 'webp.encode-failed'
      return protocolError(code, `The WebP encoder worker failed: ${code}.`)
    }
    protocolError('webp.worker-protocol', 'The WebP encoder worker sent an unknown protocol message.')
  }

  function handleWorkerError(): void {
    if (closed) return
    protocolError('webp.worker-failed', 'The WebP encoder worker reported an error.')
  }

  function ensureWorker(): WebpWorkerLike {
    if (worker) return worker
    const created = createWorker(webpEncoderWorkerUrl)
    created.addEventListener('message', handleMessage)
    created.addEventListener('error', handleWorkerError)
    created.addEventListener('messageerror', handleWorkerError)
    signal?.addEventListener('abort', handleAbort, { once: true })
    worker = created
    readyGate = new Promise<void>((resolve, reject) => {
      settleReadyGate = { resolve, reject }
    })
    return created
  }

  // The worker session is created eagerly (one fresh worker per attempt) unless the
  // caller's signal is already aborted; in that case no worker may ever be created.
  if (!signal?.aborted) ensureWorker()

  function rejectInvalid(): never {
    throw new IconError(
      'webp.invalid-input',
      'WebP outputs require square integer sizes from 16 through 4096 and exact RGBA8 pixel counts.',
    )
  }

  return Object.freeze({
    async encode(width, height, pixels) {
      if (
        !Number.isInteger(width) || !Number.isInteger(height)
        || width !== height || width < MINIMUM_SIZE || width > MAXIMUM_SIZE
        || pixels.byteLength !== width * height * 4
      ) {
        rejectInvalid()
      }
      if (closed) throw new IconError('webp.encoder-closed', 'The WebP encoder session is closed.')
      if (busy) {
        const busyError = new IconError('webp.encoder-busy', 'The WebP encoder session already has one encode in flight.')
        failClosed(busyError)
        throw busyError
      }
      if (signal?.aborted) throw cancelError(signal.reason)
      const created = ensureWorker()
      if (signal?.aborted) throw cancelError(signal.reason)
      if (!ready) await readyGate
      if (closed) throw new IconError('webp.encoder-closed', 'The WebP encoder session closed before encoding.')
      busy = true
      const jobId = nextJobId
      nextJobId += 1
      const copy = new Uint8Array(width * height * 4)
      copy.set(pixels)
      const job = new Promise<Uint8Array>((resolve, reject) => {
        pending = Object.freeze({ jobId, width, height, resolve, reject })
      })
      created.postMessage(
        {
          type: 'ENCODE',
          protocolVersion: WEBP_PROTOCOL_VERSION,
          attemptId: input.attemptId,
          jobId,
          width,
          height,
          pixels: copy.buffer,
        },
        [copy.buffer],
      )
      try {
        return await job
      } finally {
        if (pending?.jobId === jobId) pending = undefined
        busy = false
      }
    },
    close() {
      if (closed) return
      failClosed(new IconError('webp.encoder-closed', 'The WebP encoder session was closed.'))
    },
  })
}
