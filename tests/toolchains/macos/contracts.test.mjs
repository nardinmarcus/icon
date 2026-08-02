import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  MACOS_ARTIFACT_HASH,
  MACOS_CANDIDATE_FILES,
  MACOS_SPEC_HASH,
  injectCandidateBytes,
  validateCandidateBinding,
  validateMaterializedCandidate,
} from './contracts.mjs'

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

function candidateFixture() {
  const images = MACOS_CANDIDATE_FILES.filter(({ kind }) => kind === 'png').map((definition) => ({
    filename: path.posix.basename(definition.path),
    idiom: 'mac',
    scale: definition.scale,
    size: definition.size,
  }))
  const files = Object.fromEntries(MACOS_CANDIDATE_FILES.map((definition) => [
    definition.path,
    definition.kind === 'contents'
      ? Buffer.from(JSON.stringify({ images, info: { author: 'icon', version: 1 } }))
      : definition.kind === 'readme'
        ? Buffer.from('This governed candidate is not a Supported Target.')
        : Buffer.from(`fixture:${definition.path}`),
  ]))
  const entries = MACOS_CANDIDATE_FILES.map(({ path: relativePath }) => ({
    target: 'macos',
    path: relativePath,
    byteLength: files[relativePath].byteLength,
    sha256: sha256(files[relativePath]),
  }))
  return {
    files,
    zipEntryPaths: [
      ...MACOS_CANDIDATE_FILES.map(({ path: relativePath }) => `macos/${relativePath}`),
      'icon-doctor.json',
    ],
    report: {
      candidate: {
        target: 'macos',
        status: 'governed-dormant',
        supported: false,
        defaultEnabled: false,
        officialXcodeAcceptance: 'pending',
      },
      fixtures: [{
        target: 'macos',
        profile: 'mvp',
        spec: { id: 'macos-appicon-spec', version: '1.0.0', hash: MACOS_SPEC_HASH },
        contract: { id: 'macos-mvp-artifacts', version: '1.0.0', hash: MACOS_ARTIFACT_HASH },
      }],
      deliveryManifest: {
        identity: 'sha256-manifest',
        isFinal: true,
        targets: [{
          target: 'macos',
          candidate: {
            status: 'governed-dormant',
            supported: false,
            defaultEnabled: false,
            officialXcodeAcceptance: 'pending',
          },
          status: 'ready',
        }],
        entries,
      },
    },
  }
}

test('binding requires the exact source, fixtures, compiler, materializer, Manifest, project, and ZIP identities', () => {
  const binding = validateCandidateBinding({
    sourceCommit: 'f599e0ffe6186d625f277f6a8c6ac294c1ef0a3b',
    sourceTree: '113738cc228ba031a169eb5872a53c6eb336f6a6',
    expectedSourceCommit: 'f599e0ffe6186d625f277f6a8c6ac294c1ef0a3b',
    expectedSourceTree: '113738cc228ba031a169eb5872a53c6eb336f6a6',
    specHash: MACOS_SPEC_HASH,
    artifactHash: MACOS_ARTIFACT_HASH,
    inputSourceSha256: '1'.repeat(64),
    projectIdentity: 'sha256-project',
    compilerIdentity: 'sha256-compiler',
    materializerIdentity: 'sha256-materializer',
    dependencyIdentity: 'sha256-dependencies',
    manifestIdentity: 'sha256-manifest',
    zipSha256: '0'.repeat(64),
  })
  assert.equal(binding.status, 'candidate-bound')
  assert.throws(() => validateCandidateBinding({ ...binding, sourceTree: 'wrong' }), /source tree/i)
  assert.throws(() => validateCandidateBinding({ ...binding, specHash: 'wrong' }), /fixture/i)
  assert.throws(() => validateCandidateBinding({ ...binding, inputSourceSha256: 'wrong' }), /input source/i)
})

test('materialization accepts exactly 12 macOS Manifest files and rejects missing, extra, and hash drift', async () => {
  const fixture = candidateFixture()
  const inspectPng = (_bytes, definition) => ({ width: definition.widthPx, height: definition.heightPx })
  const valid = await validateMaterializedCandidate({ ...fixture, inspectPng })
  assert.equal(valid.files.length, 12)

  const missing = { ...fixture.files }
  delete missing[MACOS_CANDIDATE_FILES[0].path]
  await assert.rejects(validateMaterializedCandidate({ ...fixture, files: missing, inspectPng }), /closed|missing/i)
  await assert.rejects(validateMaterializedCandidate({
    ...fixture,
    files: { ...fixture.files, '.hidden': Buffer.from('forbidden') },
    inspectPng,
  }), /closed|extra/i)
  await assert.rejects(validateMaterializedCandidate({
    ...fixture,
    files: { ...fixture.files, [MACOS_CANDIDATE_FILES[0].path]: Buffer.from('changed') },
    inspectPng,
  }), /hash|length/i)
})

test('injection preserves every AppIcon byte and never copies README into the asset catalog', async () => {
  const fixture = candidateFixture()
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'icon-macos-contract-'))
  try {
    await mkdir(path.join(temporaryRoot, 'MacosToolchain', 'Assets.xcassets'), { recursive: true })
    const result = await injectCandidateBytes({ files: fixture.files, projectRoot: temporaryRoot })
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
