import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyLibwebpEncoderAssets } from './verify-libwebp-encoder.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

async function makeRoot() {
  const root = await mkdtemp(path.join(tmpdir(), 'icon-119-webp-verify-'))
  for (const entry of ['public/codecs/libwebp-1.6.0', 'tools/libwebp', 'fixtures/extras/webp', 'src/export']) {
    await cp(path.join(repoRoot, entry), path.join(root, entry), { recursive: true })
  }
  return root
}

test('verifies the committed repository assets as-is', async () => {
  const report = verifyLibwebpEncoderAssets(repoRoot)
  assert.equal(report.status, 'verified', report.failures?.join('; '))
  await rm(await mkdtemp(path.join(tmpdir(), 'icon-119-unused-')), { recursive: true, force: true })
})

test('rejects a mutated codec asset', async () => {
  const root = await makeRoot()
  const wasm = path.join(root, 'public', 'codecs', 'libwebp-1.6.0', 'webp-encoder.wasm')
  const bytes = await readFile(wasm)
  bytes[bytes.byteLength - 1] ^= 0xff
  await writeFile(wasm, bytes)
  const report = verifyLibwebpEncoderAssets(root)
  assert.equal(report.status, 'failed')
  assert.ok(report.failures.some((failure) => failure.includes('webp-encoder.wasm')))
  await rm(root, { recursive: true, force: true })
})

test('rejects forbidden translation units in the source list', async () => {
  const root = await makeRoot()
  const sourcesPath = path.join(root, 'tools', 'libwebp', 'encoder-sources.json')
  const sources = JSON.parse(await readFile(sourcesPath, 'utf8'))
  sources.translationUnits.push('src/dec/frame_dec.c')
  await writeFile(sourcesPath, JSON.stringify(sources, null, 2))
  const report = verifyLibwebpEncoderAssets(root)
  assert.equal(report.status, 'failed')
  assert.ok(report.failures.some((failure) => failure.includes('src/dec/frame_dec.c')))
  await rm(root, { recursive: true, force: true })
})

test('rejects SIMD translation units in the source list', async () => {
  const root = await makeRoot()
  const sourcesPath = path.join(root, 'tools', 'libwebp', 'encoder-sources.json')
  const sources = JSON.parse(await readFile(sourcesPath, 'utf8'))
  sources.translationUnits.push('src/dsp/enc_sse2.c')
  await writeFile(sourcesPath, JSON.stringify(sources, null, 2))
  const report = verifyLibwebpEncoderAssets(root)
  assert.equal(report.status, 'failed')
  assert.ok(report.failures.some((failure) => failure.includes('src/dsp/enc_sse2.c')))
  await rm(root, { recursive: true, force: true })
})

test('rejects manifest flag drift', async () => {
  const root = await makeRoot()
  const manifestPath = path.join(root, 'public', 'codecs', 'libwebp-1.6.0', 'manifest.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  manifest.build.flags = manifest.build.flags.filter((flag) => flag !== '-sENVIRONMENT=worker')
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2))
  const report = verifyLibwebpEncoderAssets(root)
  assert.equal(report.status, 'failed')
  assert.ok(report.failures.some((failure) => failure.includes('-sENVIRONMENT=worker')))
  await rm(root, { recursive: true, force: true })
})

test('rejects golden files that drift from their committed identity', async () => {
  const root = await makeRoot()
  const goldenPath = path.join(root, 'fixtures', 'extras', 'webp', 'golden-16.webp')
  const bytes = await readFile(goldenPath)
  bytes[0] = 0x58
  await writeFile(goldenPath, bytes)
  const report = verifyLibwebpEncoderAssets(root)
  assert.equal(report.status, 'failed')
  assert.ok(report.failures.some((failure) => failure.includes('golden-16.webp')))
  await rm(root, { recursive: true, force: true })
})
