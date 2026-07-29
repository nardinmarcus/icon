import assert from 'node:assert/strict'
import { test } from 'node:test'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { loadFixtureCatalog } from './fixture-catalog.mjs'

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)))

async function withNodeEnv(value, operation) {
  const original = process.env.NODE_ENV
  try {
    if (value === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = value
    await operation()
  } finally {
    if (original === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = original
  }
}

test('fixture SSR loading restores an initially absent NODE_ENV', async () => {
  await withNodeEnv(undefined, async () => {
    await loadFixtureCatalog(root)
    assert.equal(process.env.NODE_ENV, undefined)
  })
})

test('fixture SSR loading preserves a caller-owned production NODE_ENV', async () => {
  await withNodeEnv('production', async () => {
    await loadFixtureCatalog(root)
    assert.equal(process.env.NODE_ENV, 'production')
  })
})

test('fixture SSR loading exposes the governed dormant macOS candidate', async () => {
  const catalog = await loadFixtureCatalog(root)
  const bundle = catalog.get('macos')

  assert.deepEqual(catalog.list().map(({ platform }) => platform), ['android', 'ios', 'web', 'macos'])
  assert.equal(bundle.spec.fixtureId, 'macos-appicon-spec')
  assert.equal(bundle.spec.spec.candidateStatus, 'governed-dormant')
  assert.equal(bundle.spec.spec.defaultEnabled, false)
  assert.equal(bundle.spec.spec.officialXcodeAcceptance, 'pending')
  assert.equal(bundle.spec.spec.assetCatalog.slots.length, 10)
  assert.equal(bundle.spec.spec.layeredIconComposer.output, 'excluded')
})
