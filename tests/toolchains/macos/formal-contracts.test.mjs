import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  FORMAL_MACOS_ARTIFACT_HASH,
  FORMAL_MACOS_FILES,
  FORMAL_MACOS_SPEC_HASH,
  injectFormalMacosBytes,
  resolveFormalPreparedPaths,
  validateFormalMacosBinding,
  validateFormalMacosDelivery,
  validateFormalPreparedReceipt,
} from './formal-contracts.mjs'

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

function formalFixture() {
  const images = FORMAL_MACOS_FILES.filter(({ kind }) => kind === 'png').map((definition) => ({
    filename: path.posix.basename(definition.path),
    idiom: 'mac',
    scale: definition.scale,
    size: definition.size,
  }))
  const files = Object.fromEntries(FORMAL_MACOS_FILES.map((definition) => [
    definition.path,
    definition.kind === 'contents'
      ? Buffer.from(JSON.stringify({ images, info: { author: 'icon', version: 1 } }))
      : definition.kind === 'readme'
        ? Buffer.from('# macOS AppIcon integration\nCopy `Assets.xcassets/AppIcon.appiconset` into the app asset catalog.\n')
        : Buffer.from(`formal:${definition.path}`),
  ]))
  const entries = FORMAL_MACOS_FILES.map(({ path: relativePath }) => ({
    target: 'macos',
    path: relativePath,
    byteLength: files[relativePath].byteLength,
    sha256: sha256(files[relativePath]),
    fixtureRefs: [
      { kind: 'platform-spec', id: 'macos-appicon-delivery', version: '1.0.0', hash: FORMAL_MACOS_SPEC_HASH, profile: 'mvp' },
      { kind: 'artifact-contract', id: 'macos-delivery-mvp-artifacts', version: '1.0.0', hash: FORMAL_MACOS_ARTIFACT_HASH, profile: 'mvp' },
    ],
  }))
  const manifest = {
    attemptId: 'delivery-attempt-formal',
    projectIdentity: 'sha256-formal-project',
    identity: 'sha256-formal-manifest',
    dependencyIdentity: 'sha256-formal-dependencies',
    isFinal: true,
    targets: [{ target: 'macos', status: 'ready' }],
    entries,
  }
  const report = {
    project: { sourceSha256: '1'.repeat(64) },
    fixtures: [{
      target: 'macos',
      profile: 'mvp',
      spec: { id: 'macos-appicon-delivery', version: '1.0.0', hash: FORMAL_MACOS_SPEC_HASH },
      contract: { id: 'macos-delivery-mvp-artifacts', version: '1.0.0', hash: FORMAL_MACOS_ARTIFACT_HASH },
    }],
    deliveryManifest: manifest,
  }
  return {
    files,
    zipFiles: Object.fromEntries(FORMAL_MACOS_FILES.map(({ path: relativePath }) => [
      `macos/${relativePath}`,
      files[relativePath],
    ])),
    zipEntryPaths: [...FORMAL_MACOS_FILES.map(({ path: relativePath }) => `macos/${relativePath}`), 'icon-doctor.json'],
    report,
  }
}

test('formal binding requires exact source, fixtures, attempt, Manifest, project, dependency, Doctor, and ZIP identities', () => {
  const binding = validateFormalMacosBinding({
    sourceCommit: 'a'.repeat(40),
    sourceTree: 'b'.repeat(40),
    expectedSourceCommit: 'a'.repeat(40),
    expectedSourceTree: 'b'.repeat(40),
    specHash: FORMAL_MACOS_SPEC_HASH,
    artifactHash: FORMAL_MACOS_ARTIFACT_HASH,
    inputSourceSha256: '1'.repeat(64),
    projectIdentity: 'sha256-formal-project',
    attemptId: 'delivery-attempt-formal',
    dependencyIdentity: 'sha256-formal-dependencies',
    manifestIdentity: 'sha256-formal-manifest',
    zipSha256: '2'.repeat(64),
    doctorSha256: '3'.repeat(64),
  })
  assert.equal(binding.status, 'formal-product-bound')
  assert.throws(() => validateFormalMacosBinding({ ...binding, sourceTree: 'wrong' }), /source tree/i)
  assert.throws(() => validateFormalMacosBinding({ ...binding, specHash: 'wrong' }), /fixture/i)
  assert.throws(() => validateFormalMacosBinding({ ...binding, attemptId: '' }), /attempt/i)
})

test('formal delivery accepts exactly the final twelve-file macOS product contract and rejects candidate state or byte drift', async () => {
  const fixture = formalFixture()
  const binding = validateFormalMacosBinding({
    sourceCommit: 'a'.repeat(40), sourceTree: 'b'.repeat(40), expectedSourceCommit: 'a'.repeat(40), expectedSourceTree: 'b'.repeat(40),
    specHash: FORMAL_MACOS_SPEC_HASH, artifactHash: FORMAL_MACOS_ARTIFACT_HASH,
    inputSourceSha256: '1'.repeat(64), projectIdentity: 'sha256-formal-project', attemptId: 'delivery-attempt-formal',
    dependencyIdentity: 'sha256-formal-dependencies', manifestIdentity: 'sha256-formal-manifest',
    zipSha256: '2'.repeat(64), doctorSha256: '3'.repeat(64),
  })
  const inspectPng = (_bytes, definition) => ({ width: definition.widthPx, height: definition.heightPx })
  const valid = await validateFormalMacosDelivery({ ...fixture, binding, inspectPng })
  assert.equal(valid.files.length, 12)

  await assert.rejects(validateFormalMacosDelivery({
    ...fixture,
    report: {
      ...fixture.report,
      deliveryManifest: { ...fixture.report.deliveryManifest, targets: [{ target: 'macos', status: 'ready', candidate: {} }] },
    },
    binding,
    inspectPng,
  }), /formal macOS Supported Target/i)

  await assert.rejects(validateFormalMacosDelivery({
    ...fixture,
    files: { ...fixture.files, [FORMAL_MACOS_FILES[0].path]: Buffer.from('changed') },
    zipFiles: {
      ...fixture.zipFiles,
      [`macos/${FORMAL_MACOS_FILES[0].path}`]: Buffer.from('changed'),
    },
    binding,
    inspectPng,
  }), /hash|length/i)

  await assert.rejects(validateFormalMacosDelivery({
    ...fixture,
    zipFiles: {
      ...fixture.zipFiles,
      [`macos/${FORMAL_MACOS_FILES[0].path}`]: Buffer.from('changed in ZIP only'),
    },
    binding,
    inspectPng,
  }), /ZIP bytes differ/i)
})

test('formal injection copies only the ten PNGs and Contents.json without rerendering or copying README', async () => {
  const fixture = formalFixture()
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'icon-macos-formal-contract-'))
  try {
    await mkdir(path.join(temporaryRoot, 'MacosToolchain', 'Assets.xcassets'), { recursive: true })
    const result = await injectFormalMacosBytes({ files: fixture.files, projectRoot: temporaryRoot })
    assert.equal(result.injectedFiles.length, 11)
    assert.equal(result.injectedFiles.some(({ path: relativePath }) => relativePath === 'README.md'), false)
    for (const item of result.injectedFiles) {
      const bytes = await readFile(path.join(temporaryRoot, 'MacosToolchain', item.path))
      assert.equal(sha256(bytes), item.sha256)
    }
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true })
  }
})

test('formal prepared receipt is canonical, independently hash-bound, and resolves only real descendants', async () => {
  const source = { commit: 'a'.repeat(40), tree: 'b'.repeat(40) }
  const binding = { status: 'formal-product-bound', manifestIdentity: 'sha256-formal-manifest' }
  const prepared = {
    schemaVersion: 1,
    status: 'prepared-formal-product',
    source,
    binding,
    delivery: { path: 'formal-delivery.zip', doctorPath: 'formal-doctor.json' },
    materialized: { root: 'materialized' },
    project: { root: 'project' },
  }
  const bytes = Buffer.from(`${JSON.stringify(prepared, null, 2)}\n`)
  assert.deepEqual(validateFormalPreparedReceipt({
    bytes,
    expected: { sha256: sha256(bytes), source, binding },
  }), prepared)
  assert.throws(() => validateFormalPreparedReceipt({
    bytes,
    expected: { sha256: '0'.repeat(64), source, binding },
  }), /digest/i)

  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'icon-formal-prepared-contract-')))
  try {
    await mkdir(path.join(root, 'materialized'))
    await mkdir(path.join(root, 'project'))
    await writeFile(path.join(root, 'formal-prepared.json'), bytes)
    await writeFile(path.join(root, 'formal-delivery.zip'), 'zip')
    await writeFile(path.join(root, 'formal-doctor.json'), '{}')
    const resolved = await resolveFormalPreparedPaths({ root, prepared })
    assert.equal(resolved.project, path.join(root, 'project'))
    await assert.rejects(resolveFormalPreparedPaths({
      root,
      prepared: { ...prepared, delivery: { ...prepared.delivery, path: '../escape.zip' } },
    }), /descendant|escape/i)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
