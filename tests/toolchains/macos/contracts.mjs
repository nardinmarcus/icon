import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { inspectPng as inspectPngFile } from '../png.mjs'

export const MACOS_SPEC_HASH = 'sha256-bd1cdbf059c4df7fab5dedacb75fad47e50de9e40015671289e382086dc5bba6'
export const MACOS_ARTIFACT_HASH = 'sha256-aacbf40a2ce51423753c22b3dbe585a053179c7c2e1eb42835472a0ea5c1a4f4'

const slot = (size, scale) => Object.freeze({
  path: `Assets.xcassets/AppIcon.appiconset/AppIcon-${size}x${size}@${scale}x.png`,
  kind: 'png',
  size: `${size}x${size}`,
  scale: `${scale}x`,
  widthPx: size * scale,
  heightPx: size * scale,
})

export const MACOS_CANDIDATE_FILES = Object.freeze([
  slot(16, 1),
  slot(16, 2),
  slot(32, 1),
  slot(32, 2),
  slot(128, 1),
  slot(128, 2),
  slot(256, 1),
  slot(256, 2),
  slot(512, 1),
  slot(512, 2),
  Object.freeze({ path: 'Assets.xcassets/AppIcon.appiconset/Contents.json', kind: 'contents' }),
  Object.freeze({ path: 'README.md', kind: 'readme' }),
])

export const MACOS_ARCHIVE_FILES = Object.freeze([
  ...MACOS_CANDIDATE_FILES.map(({ path: relativePath }) => `macos/${relativePath}`),
  'icon-doctor.json',
].sort())

function fail(message) {
  throw new Error(`macos.phase-a.NON_PASS: ${message}`)
}

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function requiredIdentity(value, label) {
  if (typeof value !== 'string' || !value.trim()) fail(`${label} identity is missing.`)
  return value
}

function sameValues(actual, expected) {
  return JSON.stringify([...actual].sort()) === JSON.stringify([...expected].sort())
}

function canonicalJson(value) {
  if (Array.isArray(value)) return value.map(canonicalJson)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalJson(value[key])]))
  }
  return value
}

function sameJson(actual, expected) {
  return JSON.stringify(canonicalJson(actual)) === JSON.stringify(canonicalJson(expected))
}

export function validatePreparedReceipt({ bytes, expected }) {
  const receiptBytes = Buffer.from(bytes)
  if (!/^[a-f0-9]{64}$/.test(expected?.sha256 ?? '') || sha256(receiptBytes) !== expected.sha256) {
    fail('prepared receipt SHA-256 digest differs from the independent reservation.')
  }
  let prepared
  try {
    prepared = JSON.parse(receiptBytes.toString('utf8'))
  } catch {
    fail('prepared receipt is not valid JSON.')
  }
  const canonicalBytes = Buffer.from(`${JSON.stringify(prepared, null, 2)}\n`)
  if (!receiptBytes.equals(canonicalBytes)) fail('prepared receipt bytes are not canonical JSON.')
  if (!sameJson(prepared.source, expected.source) || !sameJson(prepared.binding, expected.binding)) {
    fail('prepared identity differs from the independent reservation.')
  }
  return prepared
}

export async function resolvePreparedPaths({ root, prepared, fsOps = { lstat, realpath } }) {
  const relativePaths = {
    prepared: 'phase-a-prepared.json',
    project: prepared?.project?.root,
    materialized: prepared?.materialized?.root,
    candidate: prepared?.candidate?.path,
    doctor: prepared?.candidate?.doctorPath,
  }
  const resolvedPaths = {}
  for (const [label, relativePath] of Object.entries(relativePaths)) {
    if (
      typeof relativePath !== 'string'
      || !relativePath
      || path.isAbsolute(relativePath)
      || path.normalize(relativePath) !== relativePath
      || relativePath === '..'
      || relativePath.startsWith(`..${path.sep}`)
    ) fail(`${label} path is not a normalized relative descendant.`)
    const candidatePath = path.join(root, relativePath)
    const relativeCandidate = path.relative(root, candidatePath)
    if (!relativeCandidate || relativeCandidate.startsWith(`..${path.sep}`) || path.isAbsolute(relativeCandidate)) {
      fail(`${label} path escapes the reserved root.`)
    }
    const stats = await fsOps.lstat(candidatePath)
    if (stats.isSymbolicLink()) fail(`${label} path is a symlink.`)
    const resolved = await fsOps.realpath(candidatePath)
    const relativeResolved = path.relative(root, resolved)
    if (!relativeResolved || relativeResolved.startsWith(`..${path.sep}`) || path.isAbsolute(relativeResolved)) {
      fail(`${label} realpath escapes the reserved root.`)
    }
    resolvedPaths[label] = resolved
  }
  return Object.freeze(resolvedPaths)
}

export function validateCandidateBinding(input) {
  if (input.sourceCommit !== input.expectedSourceCommit) fail('source commit differs from the reserved base.')
  if (input.sourceTree !== input.expectedSourceTree) fail('source tree differs from the reserved base.')
  if (input.specHash !== MACOS_SPEC_HASH || input.artifactHash !== MACOS_ARTIFACT_HASH) {
    fail('macOS fixture identity differs from the governed candidate.')
  }
  for (const label of [
    'projectIdentity',
    'inputSourceSha256',
    'compilerIdentity',
    'materializerIdentity',
    'dependencyIdentity',
    'manifestIdentity',
    'zipSha256',
  ]) requiredIdentity(input[label], label)
  if (!/^[a-f0-9]{64}$/.test(input.inputSourceSha256)) fail('input source SHA-256 is malformed.')
  if (!/^[a-f0-9]{64}$/.test(input.zipSha256)) fail('ZIP SHA-256 is malformed.')
  return Object.freeze({ ...input, status: 'candidate-bound' })
}

export async function validateMaterializedCandidate({
  files,
  report,
  binding,
  zipEntryPaths,
  doctorBytes,
  inspectPng = inspectPngFile,
}) {
  const expectedPaths = MACOS_CANDIDATE_FILES.map(({ path: relativePath }) => relativePath)
  const actualPaths = Object.keys(files)
  if (!sameValues(actualPaths, expectedPaths)) fail('materialized file set is not closed; a file is missing or extra.')
  const manifest = report?.deliveryManifest
  if (
    report?.candidate?.target !== 'macos'
    || report.candidate.status !== 'governed-dormant'
    || report.candidate.supported !== false
    || report.candidate.defaultEnabled !== false
    || report.candidate.officialXcodeAcceptance !== 'pending'
    || manifest?.isFinal !== true
    || manifest.targets?.length !== 1
    || manifest.targets[0]?.target !== 'macos'
    || manifest.targets[0]?.status !== 'ready'
    || manifest.entries?.length !== MACOS_CANDIDATE_FILES.length
    || manifest.entries.some((entry) => entry.target !== 'macos')
  ) fail('Doctor or Manifest target closure is not the governed-dormant macOS candidate.')
  if (binding && (
    report.project?.identity !== binding.projectIdentity
    || report.project?.sourceSha256 !== binding.inputSourceSha256
    || manifest.identity !== binding.manifestIdentity
    || manifest.dependencyIdentity !== binding.dependencyIdentity
  )) fail('Doctor project or Manifest identity differs from the candidate binding.')
  if (!sameValues(manifest.entries.map(({ path: relativePath }) => relativePath), expectedPaths)) {
    fail('Manifest file set is not the exact 12-file macOS contract.')
  }
  const fixture = report.fixtures?.find((candidate) => candidate.target === 'macos')
  if (
    report.fixtures?.length !== 1
    || fixture?.spec?.id !== 'macos-appicon-spec'
    || fixture.spec.version !== '1.0.0'
    || fixture.spec.hash !== MACOS_SPEC_HASH
    || fixture?.contract?.id !== 'macos-mvp-artifacts'
    || fixture.contract.version !== '1.0.0'
    || fixture.contract.hash !== MACOS_ARTIFACT_HASH
  ) fail('Doctor fixture identity differs from the governed macOS fixtures.')
  if (zipEntryPaths && !sameValues(zipEntryPaths, MACOS_ARCHIVE_FILES)) {
    fail('candidate ZIP closure differs from 12 Manifest files plus icon-doctor.json.')
  }
  if (doctorBytes) {
    const canonicalDoctor = Buffer.from(`${JSON.stringify(report, null, 2)}\n`)
    if (!Buffer.from(doctorBytes).equals(canonicalDoctor)) fail('icon-doctor.json is not the canonical fixed envelope.')
  }

  const verified = []
  for (const definition of MACOS_CANDIDATE_FILES) {
    const bytes = Buffer.from(files[definition.path])
    const entry = manifest.entries.find((candidate) => candidate.path === definition.path)
    if (!entry || entry.byteLength !== bytes.byteLength || entry.sha256 !== sha256(bytes)) {
      fail(`Manifest length or hash differs for ${definition.path}.`)
    }
    if (definition.kind === 'png') {
      const png = inspectPng(bytes, definition)
      if (png.width !== definition.widthPx || png.height !== definition.heightPx) {
        fail(`PNG dimensions differ for ${definition.path}.`)
      }
    }
    verified.push(Object.freeze({ path: definition.path, byteLength: bytes.byteLength, sha256: sha256(bytes) }))
  }

  const contentsBytes = Buffer.from(files['Assets.xcassets/AppIcon.appiconset/Contents.json'])
  let contents
  try {
    contents = JSON.parse(contentsBytes.toString('utf8'))
  } catch {
    fail('Contents.json is invalid JSON.')
  }
  const expectedImages = MACOS_CANDIDATE_FILES.filter(({ kind }) => kind === 'png').map((definition) => ({
    filename: path.posix.basename(definition.path),
    idiom: 'mac',
    scale: definition.scale,
    size: definition.size,
  }))
  if (
    JSON.stringify(contents) !== JSON.stringify({ images: expectedImages, info: { author: 'icon', version: 1 } })
    || !Buffer.from(files['README.md']).toString('utf8').includes('not a Supported Target')
  ) fail('Contents.json selectors or governed README differ from the candidate contract.')
  return Object.freeze({ files: Object.freeze(verified), manifestIdentity: manifest.identity })
}

export async function injectCandidateBytes({ files, projectRoot }) {
  const catalogRoot = path.join(projectRoot, 'MacosToolchain', 'Assets.xcassets', 'AppIcon.appiconset')
  try {
    await lstat(catalogRoot)
    fail('disposable sample already contains an AppIcon.appiconset.')
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  await mkdir(catalogRoot, { recursive: false })
  const injectedFiles = []
  for (const definition of MACOS_CANDIDATE_FILES.filter(({ kind }) => kind !== 'readme')) {
    const bytes = Buffer.from(files[definition.path])
    const destination = path.join(catalogRoot, path.posix.basename(definition.path))
    await writeFile(destination, bytes, { flag: 'wx' })
    const written = await readFile(destination)
    const before = sha256(bytes)
    const after = sha256(written)
    if (before !== after) fail(`injected bytes changed for ${definition.path}.`)
    injectedFiles.push(Object.freeze({
      path: `Assets.xcassets/AppIcon.appiconset/${path.basename(destination)}`,
      byteLength: written.byteLength,
      sha256: after,
    }))
  }
  const actual = (await readdir(catalogRoot)).sort()
  const expected = MACOS_CANDIDATE_FILES.filter(({ kind }) => kind !== 'readme')
    .map(({ path: relativePath }) => path.posix.basename(relativePath)).sort()
  if (!sameValues(actual, expected)) fail('injected AppIcon catalog contains a hidden or extra file.')
  return Object.freeze({ injectedFiles: Object.freeze(injectedFiles) })
}
