import { readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { webpEncoderDeclaration } from './compiler-dependencies'
import {
  createWebpEncoderSession,
  inspectWebp,
  WEBP_ENCODER_VERSION,
  WEBP_PROTOCOL_VERSION,
  webpEncoderWorkerUrl,
  type WebpWorkerLike,
} from './webp'
import { webpCodecManifest } from './webp-codec-manifest'

const repoRoot = path.resolve(__dirname, '..', '..')
const codecRoot = path.join(repoRoot, 'public', 'codecs', 'libwebp-1.6.0')
const goldenRoot = path.join(repoRoot, 'fixtures', 'extras', 'webp')

type GoldensFile = Readonly<{
  generator: string
  declarationId: string
  declarationVersion: string
  upstreamCommit: string
  wasmSha256: string
  goldens: readonly Readonly<{
    size: number
    filename: string
    byteLength: number
    sha256: string
    inputSha256: string
  }>[]
}>

const goldensFile = JSON.parse(readFileSync(path.join(goldenRoot, 'goldens.json'), 'utf8')) as GoldensFile

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes.slice().buffer)
  return `sha256-${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

// The versioned integer-only fixture algorithm shared with scripts/build-libwebp-encoder.mjs.
function fixtureRgba(size: number): Uint8Array {
  const rgba = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const offset = (y * size + x) * 4
      const border = x === 0 || y === 0 || x === size - 1 || y === size - 1
      rgba[offset] = (x * 7 + 12) % 256
      rgba[offset + 1] = (y * 11 + 34) % 256
      rgba[offset + 2] = ((x + y) * 13 + 56) % 256
      rgba[offset + 3] = border ? 255 : 0
    }
  }
  return rgba
}

describe('committed libwebp encoder artifact closure', () => {
  it('keeps the committed codec assets byte-identical to the generated manifest identities', async () => {
    const manifest = JSON.parse(readFileSync(path.join(codecRoot, 'manifest.json'), 'utf8')) as {
      declaration: { id: string; version: string; contract: string }
      assets: Record<string, { byteLength: number; sha256: string }>
    }
    expect(Object.keys(manifest.assets).sort()).toEqual([
      'COPYING',
      'PATENTS',
      'webp-encoder.js',
      'webp-encoder.wasm',
      'webp-worker.js',
    ])
    for (const [filename, identity] of Object.entries(manifest.assets)) {
      const bytes = readFileSync(path.join(codecRoot, filename))
      expect(bytes.byteLength, filename).toBe(identity.byteLength)
      expect(await sha256Hex(new Uint8Array(bytes)), filename).toBe(`sha256-${identity.sha256}`)
    }
    expect(manifest.assets['webp-encoder.js'].byteLength).toBe(webpCodecManifest.jsByteLength)
    expect(manifest.assets['webp-encoder.js'].sha256).toBe(webpCodecManifest.jsSha256)
    expect(manifest.assets['webp-encoder.wasm'].byteLength).toBe(webpCodecManifest.wasmByteLength)
    expect(manifest.assets['webp-encoder.wasm'].sha256).toBe(webpCodecManifest.wasmSha256)
    expect(manifest.assets['webp-worker.js'].sha256).toBe(webpCodecManifest.workerSha256)
  })

  it('binds the production encoder declaration to the verified manifest contract', () => {
    expect(webpEncoderDeclaration).toEqual({
      id: webpCodecManifest.declarationId,
      version: webpCodecManifest.declarationVersion,
      contract: webpCodecManifest.declarationContract,
    })
    expect(webpCodecManifest.declarationContract).toContain(`wasm-sha256-${webpCodecManifest.wasmSha256}`)
    expect(webpCodecManifest.declarationContract).toContain(`upstream-${webpCodecManifest.upstreamCommit}`)
  })

  it('keeps the goldens bound to the committed upstream identity and artifact hashes', async () => {
    expect(goldensFile.declarationId).toBe(webpCodecManifest.declarationId)
    expect(goldensFile.upstreamCommit).toBe(webpCodecManifest.upstreamCommit)
    expect(goldensFile.wasmSha256).toBe(webpCodecManifest.wasmSha256)
    expect(goldensFile.goldens.map(({ size }) => size)).toEqual([16, 64, 256])
    for (const golden of goldensFile.goldens) {
      const bytes = new Uint8Array(readFileSync(path.join(goldenRoot, golden.filename)))
      expect(bytes.byteLength).toBe(golden.byteLength)
      expect(await sha256Hex(bytes)).toBe(`sha256-${golden.sha256}`)
      const input = fixtureRgba(golden.size)
      expect(await sha256Hex(input)).toBe(golden.inputSha256)
    }
  })

  it('loads the same-origin adjacent encoder from the committed worker', () => {
    const worker = readFileSync(path.join(codecRoot, 'webp-worker.js'), 'utf8')
    expect(worker).toContain("import createIconLibwebpEncoder from './webp-encoder.js'")
    expect(worker).not.toMatch(/https?:\/\//)
    expect(webpEncoderWorkerUrl).toBe('/codecs/libwebp-1.6.0/webp-worker.js')
  })
})

function mutate(bytes: Uint8Array, index: number, value: number): Uint8Array {
  const copy = bytes.slice()
  copy[index] = value
  return copy
}

describe('lossless RIFF/WEBP/VP8L inspector', () => {
  const golden64 = new Uint8Array(readFileSync(path.join(goldenRoot, 'golden-64.webp')))

  it('accepts the committed lossless golden with exact dimensions', () => {
    expect(inspectWebp(golden64, 64, 64)).toEqual({ width: 64, height: 64, format: 'lossless-vp8l' })
  })

  it.each([
    ['RIFF FourCC', (bytes: Uint8Array) => mutate(bytes, 0, 0x58)],
    ['WEBP FourCC', (bytes: Uint8Array) => mutate(bytes, 8, 0x58)],
    ['chunk FourCC', (bytes: Uint8Array) => mutate(bytes, 12, 0x58)],
    ['truncated bytes', (bytes: Uint8Array) => bytes.slice(0, bytes.byteLength - 1)],
    ['trailing bytes', (bytes: Uint8Array) => { const copy = new Uint8Array(bytes.byteLength + 1); copy.set(bytes); return copy }],
    ['short input', () => new Uint8Array(20)],
    ['chunk length drift', (bytes: Uint8Array) => mutate(bytes, 16, (bytes[16] + 2) % 256)],
    ['VP8L signature', (bytes: Uint8Array) => mutate(bytes, 20, 0x2e)],
    ['nonzero version bits', (bytes: Uint8Array) => mutate(bytes, 24, bytes[24] | 0x20)],
    ['wrong declared width', (bytes: Uint8Array) => mutate(bytes, 21, (bytes[21] + 1) % 256)],
  ])('rejects $0', (_label, mutation) => {
    expect(() => inspectWebp(mutation(golden64), 64, 64)).toThrowError(/WebP/)
  })

  it('rejects dimension mismatches and odd-chunk padding violations', () => {
    expect(() => inspectWebp(golden64, 32, 64)).toThrowError(/dimensions/i)
    expect(() => inspectWebp(golden64, 64, 32)).toThrowError(/dimensions/i)
    const chunkSize = golden64[16] | (golden64[17] << 8) | (golden64[18] << 16) | (golden64[19] << 24)
    if (chunkSize % 2 === 1) {
      const brokenPadding = mutate(golden64, 20 + chunkSize, 1)
      expect(() => inspectWebp(brokenPadding, 64, 64)).toThrowError(/padding/i)
    }
  })
})

type SentMessage = Readonly<{ message: Record<string, unknown>; transfer: readonly Transferable[] }>

class FakeWebpWorker extends EventTarget implements WebpWorkerLike {
  readonly sent: SentMessage[] = []
  terminated = 0
  removed = 0

  constructor(private readonly handler?: (message: Record<string, unknown>, worker: FakeWebpWorker) => void) {
    super()
  }

  postMessage(message: unknown, transfer: Transferable[] = []): void {
    const record = { message: message as Record<string, unknown>, transfer }
    this.sent.push(record)
    this.handler?.(record.message, this)
  }

  terminate(): void {
    this.terminated += 1
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: EventListenerOptions): void {
    super.removeEventListener(type, listener, options)
    this.removed += 1
  }

  receive(message: unknown): void {
    this.dispatchEvent(new MessageEvent('message', { data: message }))
  }

  receiveError(): void {
    this.dispatchEvent(new Event('error'))
  }

  receiveMessageError(): void {
    this.dispatchEvent(new Event('messageerror'))
  }
}

const GOLDEN_16 = new Uint8Array(readFileSync(path.join(goldenRoot, 'golden-16.webp')))

function readyMessage() {
  return { type: 'READY', protocolVersion: WEBP_PROTOCOL_VERSION, libwebpVersion: WEBP_ENCODER_VERSION }
}

function encodedMessage(jobId: number, bytes: Uint8Array) {
  return { type: 'ENCODED', protocolVersion: WEBP_PROTOCOL_VERSION, attemptId: 'attempt-1', jobId, bytes: bytes.slice().buffer }
}

describe('WebP encoder worker session protocol', () => {
  it('round-trips one encode through READY/ENCODE_STARTED/ENCODED and validates the lossless result', async () => {
    const worker = new FakeWebpWorker((message, self) => {
      if (message.type === 'ENCODE') {
        self.receive({ type: 'ENCODE_STARTED', protocolVersion: WEBP_PROTOCOL_VERSION, attemptId: 'attempt-1', jobId: message.jobId })
        self.receive(encodedMessage(message.jobId as number, GOLDEN_16))
      }
    })
    const session = createWebpEncoderSession({ attemptId: 'attempt-1', createWorker: () => worker })
    worker.receive(readyMessage())
    const pixels = new Uint8ClampedArray(16 * 16 * 4)
    const bytes = await session.encode(16, 16, pixels)

    expect(bytes).toEqual(GOLDEN_16)
    expect(worker.terminated).toBe(0)
    const encode = worker.sent.find(({ message }) => message.type === 'ENCODE')
    expect(encode?.message.attemptId).toBe('attempt-1')
    expect(encode?.transfer).toHaveLength(1)
    session.close()
    expect(worker.terminated).toBe(1)
  })

  it('transfers a defensive copy so later caller mutations never reach the codec', async () => {
    let receivedPixels: Uint8Array | undefined
    const worker = new FakeWebpWorker((message, self) => {
      if (message.type === 'ENCODE') {
        receivedPixels = new Uint8Array(message.bytes as ArrayBuffer)
        self.receive(encodedMessage(message.jobId as number, GOLDEN_16))
      }
    })
    const session = createWebpEncoderSession({ attemptId: 'attempt-1', createWorker: () => worker })
    worker.receive(readyMessage())
    const pixels = new Uint8ClampedArray(16 * 16 * 4)
    pixels.fill(9)
    const encoding = session.encode(16, 16, pixels)
    pixels.fill(0)
    await encoding
    expect(receivedPixels?.every((value) => value === 9)).toBe(true)
    session.close()
  })

  it('rejects invalid inputs before any encode work is dispatched', async () => {
    const worker = new FakeWebpWorker()
    const session = createWebpEncoderSession({ attemptId: 'attempt-1', createWorker: () => worker })
    worker.receive(readyMessage())
    const pixels = new Uint8ClampedArray(16 * 16 * 4)
    await expect(session.encode(15, 15, pixels)).rejects.toMatchObject({ code: 'webp.invalid-input' })
    await expect(session.encode(16, 32, pixels)).rejects.toMatchObject({ code: 'webp.invalid-input' })
    await expect(session.encode(16, 16, new Uint8ClampedArray(8))).rejects.toMatchObject({ code: 'webp.invalid-input' })
    await expect(session.encode(16.5, 16.5, pixels)).rejects.toMatchObject({ code: 'webp.invalid-input' })
    expect(worker.sent.filter(({ message }) => message.type === 'ENCODE')).toHaveLength(0)
    session.close()
  })

  it('fails closed on READY with an unexpected codec version', async () => {
    const worker = new FakeWebpWorker()
    const session = createWebpEncoderSession({ attemptId: 'attempt-1', createWorker: () => worker })
    const encoding = session.encode(16, 16, new Uint8ClampedArray(16 * 16 * 4))
    worker.receive({ type: 'READY', protocolVersion: WEBP_PROTOCOL_VERSION, libwebpVersion: 0x010002 })
    await expect(encoding).rejects.toMatchObject({ code: 'webp.worker-version' })
    expect(worker.terminated).toBe(1)
  })

  it.each([
    ['stale attempt', (worker: FakeWebpWorker) => worker.receive({ type: 'ENCODED', protocolVersion: WEBP_PROTOCOL_VERSION, attemptId: 'other', jobId: 1, bytes: GOLDEN_16.slice().buffer })],
    ['unknown type', (worker: FakeWebpWorker) => worker.receive({ type: 'MYSTERY', protocolVersion: WEBP_PROTOCOL_VERSION })],
    ['protocol version drift', (worker: FakeWebpWorker) => worker.receive({ type: 'READY', protocolVersion: 99, libwebpVersion: WEBP_ENCODER_VERSION })],
    ['malformed payload', (worker: FakeWebpWorker) => worker.receive('garbage')],
    ['worker error event', (worker: FakeWebpWorker) => worker.receiveError()],
    ['messageerror event', (worker: FakeWebpWorker) => worker.receiveMessageError()],
    ['lossless contract violation', (worker: FakeWebpWorker) => worker.receive(encodedMessage(1, new Uint8Array(64).fill(7)))],
  ])('terminates the worker and rejects on $0', async (_label, inject) => {
    const worker = new FakeWebpWorker()
    const session = createWebpEncoderSession({ attemptId: 'attempt-1', createWorker: () => worker })
    worker.receive(readyMessage())
    const encoding = session.encode(16, 16, new Uint8ClampedArray(16 * 16 * 4))
    await vi.waitFor(() => expect(worker.sent.some(({ message }) => message.type === 'ENCODE')).toBe(true))
    inject(worker)
    await expect(encoding).rejects.toMatchObject({ code: expect.stringMatching(/^webp\./) })
    expect(worker.terminated).toBe(1)
    await expect(session.encode(16, 16, new Uint8ClampedArray(16 * 16 * 4))).rejects.toMatchObject({ code: 'webp.encoder-closed' })
  })

  it('creates no worker and rejects AbortError when the signal is already aborted', async () => {
    const factory = vi.fn(() => new FakeWebpWorker())
    const controller = new AbortController()
    controller.abort('no work needed')
    const session = createWebpEncoderSession({ attemptId: 'attempt-1', signal: controller.signal, createWorker: factory })
    await expect(session.encode(16, 16, new Uint8ClampedArray(16 * 16 * 4))).rejects.toMatchObject({ name: 'AbortError' })
    expect(factory).not.toHaveBeenCalled()
  })

  it('terminates exactly once when aborted while waiting for READY', async () => {
    const worker = new FakeWebpWorker()
    const controller = new AbortController()
    const session = createWebpEncoderSession({ attemptId: 'attempt-1', signal: controller.signal, createWorker: () => worker })
    const encoding = session.encode(16, 16, new Uint8ClampedArray(16 * 16 * 4))
    controller.abort('cancelled while loading')
    await expect(encoding).rejects.toMatchObject({ name: 'AbortError' })
    expect(worker.terminated).toBe(1)
    worker.receive(readyMessage())
    session.close()
    expect(worker.terminated).toBe(1)
  })

  it('terminates exactly once when aborted during an encode and ignores the late result', async () => {
    const worker = new FakeWebpWorker()
    const session = createWebpEncoderSession({ attemptId: 'attempt-1', createWorker: () => worker })
    worker.receive(readyMessage())
    const encoding = session.encode(16, 16, new Uint8ClampedArray(16 * 16 * 4))
    session.close()
    await expect(encoding).rejects.toMatchObject({ code: 'webp.encoder-closed' })
    worker.receive(encodedMessage(1, GOLDEN_16))
    worker.receive(readyMessage())
    expect(worker.terminated).toBe(1)
  })

  it('enforces one in-flight encode maximum', async () => {
    const worker = new FakeWebpWorker()
    const session = createWebpEncoderSession({ attemptId: 'attempt-1', createWorker: () => worker })
    worker.receive(readyMessage())
    const first = session.encode(16, 16, new Uint8ClampedArray(16 * 16 * 4))
    await expect(session.encode(16, 16, new Uint8ClampedArray(16 * 16 * 4))).rejects.toMatchObject({ code: 'webp.encoder-busy' })
    await expect(first).rejects.toMatchObject({ code: 'webp.encoder-busy' })
    expect(worker.terminated).toBe(1)
  })
})

describe('real committed codec execution', () => {
  async function loadEncoder() {
    const realFetch = globalThis.fetch
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url
      if (url.startsWith('file://')) {
        return new Response(readFileSync(new URL(url)), { headers: { 'Content-Type': 'application/wasm' } })
      }
      return realFetch(input)
    }) as typeof fetch
    try {
      const module = await import(/* @vite-ignore */ pathToFileURL(path.join(codecRoot, 'webp-encoder.js')).href)
      const encoder = await module.default({
        noInitialRun: true,
        locateFile: (file: string) => pathToFileURL(path.join(codecRoot, file)).href,
      })
      return encoder
    } finally {
      globalThis.fetch = realFetch
    }
  }

  it('reports the pinned libwebp 1.6.0 encoder version', async () => {
    const encoder = await loadEncoder()
    expect(encoder._icon_webp_encoder_version()).toBe(WEBP_ENCODER_VERSION)
  })

  it.each([16, 64, 256])('reproduces the committed %dpx golden byte-for-byte from canonical pixels', async (size) => {
    const encoder = await loadEncoder()
    const golden = goldensFile.goldens.find((entry) => entry.size === size)
    if (!golden) throw new Error(`missing golden for ${size}`)
    const expected = new Uint8Array(readFileSync(path.join(goldenRoot, golden.filename)))
    const rgba = fixtureRgba(size)
    const pointer = encoder._malloc(rgba.byteLength)
    try {
      encoder.HEAPU8.set(rgba, pointer)
      expect(encoder._icon_webp_encode(pointer, size, size)).toBe(1)
      const resultPointer = encoder._icon_webp_result_ptr()
      const resultSize = encoder._icon_webp_result_size()
      const bytes = encoder.HEAPU8.slice(resultPointer, resultPointer + resultSize)
      encoder._icon_webp_result_clear()
      expect(bytes).toEqual(expected)
      expect(inspectWebp(bytes, size, size)).toEqual({ width: size, height: size, format: 'lossless-vp8l' })

      encoder.HEAPU8.set(rgba, pointer)
      expect(encoder._icon_webp_encode(pointer, size, size)).toBe(1)
      const repeat = encoder.HEAPU8.slice(
        encoder._icon_webp_result_ptr(),
        encoder._icon_webp_result_ptr() + encoder._icon_webp_result_size(),
      )
      encoder._icon_webp_result_clear()
      expect(repeat).toEqual(expected)
    } finally {
      encoder._free(pointer)
    }
  })
})
