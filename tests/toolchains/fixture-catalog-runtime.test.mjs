import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdir } from 'node:fs/promises'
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

  assert.deepEqual(catalog.list().map(({ platform }) => platform), [
    'android',
    'ios',
    'web',
    'macos',
    'windows-win32',
  ])
  assert.equal(bundle.spec.fixtureId, 'macos-appicon-spec')
  assert.equal(bundle.spec.spec.candidateStatus, 'governed-dormant')
  assert.equal(bundle.spec.spec.defaultEnabled, false)
  assert.equal(bundle.spec.spec.officialXcodeAcceptance, 'pending')
  assert.equal(bundle.spec.spec.assetCatalog.slots.length, 10)
  assert.equal(bundle.spec.spec.layeredIconComposer.output, 'excluded')
})

test('fixture SSR loading exposes the governed dormant Windows Win32 candidate', async () => {
  const catalog = await loadFixtureCatalog(root)
  const bundle = catalog.get('windows-win32')

  assert.equal(bundle.spec.fixtureId, 'windows-win32-ico-spec')
  assert.equal(bundle.spec.spec.candidateStatus, 'governed-dormant')
  assert.equal(bundle.spec.spec.defaultEnabled, false)
  assert.equal(bundle.spec.spec.officialWindowsToolchainAcceptance, 'pending')
  assert.deepEqual(bundle.spec.spec.ico.entries.map(({ widthPx }) => widthPx), [16, 24, 32, 48, 256])
  assert.equal(bundle.artifacts.artifacts.some(({ pathTemplate }) => /msix|winui/i.test(pathTemplate)), false)
})

test('fixture hash authority covers every governed platform document', async () => {
  const output = execFileSync(process.execPath, ['scripts/print-fixture-hashes.mjs'], {
    cwd: root,
    encoding: 'utf8',
  })
  const outputByPath = new Map(output.trim().split('\n').map((line) => {
    const [fixturePath, hash] = line.split('\t')
    return [fixturePath, hash]
  }))
  const governedFixturePaths = (
    await Promise.all(['platform-specs', 'artifact-contracts'].map(async (directory) => (
      (await readdir(path.join(root, 'fixtures', directory)))
        .filter((filename) => filename.endsWith('.json'))
        .map((filename) => `fixtures/${directory}/${filename}`)
    )))
  ).flat()

  for (const fixturePath of governedFixturePaths) assert.equal(outputByPath.has(fixturePath), true, fixturePath)
  assert.equal(
    outputByPath.get('fixtures/platform-specs/windows-win32-ico.v1.json'),
    'sha256-f5cffa4f461d2118701ae0e3f99192a5115af37b224ce79c7065500dae2b8c8a',
  )
  assert.equal(
    outputByPath.get('fixtures/artifact-contracts/windows-win32-mvp.v1.json'),
    'sha256-c525f176f1505e210b0b072f214be0d3305d26e294bfafd18022f720738199c8',
  )
})
