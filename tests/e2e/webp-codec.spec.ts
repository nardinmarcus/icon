import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'

test.use({ serviceWorkers: 'block' })

/*
 * Issue #119 browser evidence: the committed, pinned libwebp 1.6.0 encoder worker
 * runs in the real browser engine and reproduces the committed lossless goldens
 * byte-for-byte from the canonical integer-only RGBA fixture. The production
 * artifact is exercised exactly as shipped: module worker, same-origin adjacent
 * glue/WASM, versioned message protocol.
 */
// Realigned with the #261 re-pin of the committed libwebp encoder WASM
// (identity authority: public/codecs/libwebp-1.6.0/manifest.json).
const COMMITTED_WASM_SHA256 = '42ddc9605cf91ae55dd214aad782ba8f1ac7dad4fcfe471a200f0973fc343762'
const goldenRoot = fileURLToPath(new URL('../../fixtures/extras/webp', import.meta.url))

const goldens = [16, 64, 256].map((size) => ({
  size,
  bytes: Array.from(new Uint8Array(readFileSync(path.join(goldenRoot, `golden-${size}.webp`)))),
}))

test('the repo-owned WebP encoder worker reproduces committed goldens byte-for-byte', async ({ page }) => {
  await page.goto('/')

  const report = await page.evaluate(async (expected) => {
    const codecRoot = '/codecs/libwebp-1.6.0'
    const manifest = await (await fetch(`${codecRoot}/manifest.json`)).json()

    // Versioned integer-only fixture algorithm shared with
    // scripts/build-libwebp-encoder.mjs and src/export/webp.test.ts.
    const fixtureRgba = (size: number): Uint8Array => {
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

    const hex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

    const worker = new Worker(`${codecRoot}/webp-worker.js`, { type: 'module' })
    const ready = await new Promise<{ type: string; libwebpVersion: number }>((resolve, reject) => {
      worker.addEventListener('message', (event: MessageEvent) => resolve(event.data), { once: true })
      worker.addEventListener('error', () => reject(new Error('worker error')), { once: true })
    })
    if (ready.type !== 'READY' || ready.libwebpVersion !== 0x010600) {
      throw new Error(`unexpected worker READY: ${JSON.stringify(ready)}`)
    }

    const encode = (size: number, jobId: number) => new Promise<ArrayBuffer>((resolve, reject) => {
      const onMessage = (event: MessageEvent) => {
        const message = event.data as { type?: string; jobId?: number; bytes?: ArrayBuffer }
        if (message.type === 'ENCODE_STARTED' && message.jobId === jobId) return
        if (message.type === 'ENCODED' && message.jobId === jobId) {
          worker.removeEventListener('message', onMessage)
          resolve(message.bytes!)
          return
        }
        worker.removeEventListener('message', onMessage)
        reject(new Error(`unexpected worker message: ${JSON.stringify(message)}`))
      }
      worker.addEventListener('message', onMessage)
      const pixels = fixtureRgba(size)
      worker.postMessage(
        { type: 'ENCODE', protocolVersion: 1, attemptId: 'webp-codec-spec', jobId, width: size, height: size, pixels: pixels.buffer },
        [pixels.buffer],
      )
    })

    const results: Array<{ size: number; byteLength: number; sha256: string; matchesGolden: boolean }> = []
    let jobId = 0
    for (const entry of expected) {
      jobId += 1
      const encoded = new Uint8Array(await encode(entry.size, jobId))
      results.push({
        size: entry.size,
        byteLength: encoded.byteLength,
        sha256: hex(encoded),
        matchesGolden: encoded.byteLength === entry.bytes.length && encoded.every((byte, index) => byte === entry.bytes[index]),
      })
    }
    worker.terminate()
    return { manifestWasmSha256: manifest.assets['webp-encoder.wasm'].sha256 as string, results }
  }, goldens)

  expect(report.manifestWasmSha256).toBe(COMMITTED_WASM_SHA256)
  expect(report.results).toEqual(goldens.map(({ size, bytes }) => ({
    size,
    byteLength: bytes.length,
    sha256: expect.any(String),
    matchesGolden: true,
  })))
})
