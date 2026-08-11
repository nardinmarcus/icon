import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { inspectPng as inspectPngFile } from '../png.mjs'

export const FORMAL_MACOS_SPEC_HASH = 'sha256-d4bf5f15e7bfa863a421cd86a0fb034002177e60a552d0fc1fe794029091e6fb'
export const FORMAL_MACOS_ARTIFACT_HASH = 'sha256-b5fb9ee0c8e7c3b0a804040663db68faec3e7061efa4047d752d20ed1881c609'

const slot = (size, scale) => Object.freeze({
  path: `Assets.xcassets/AppIcon.appiconset/AppIcon-${size}x${size}@${scale}x.png`,
  kind: 'png',
  size: `${size}x${size}`,
  scale: `${scale}x`,
  widthPx: size * scale,
  heightPx: size * scale,
})

export const FORMAL_MACOS_FILES = Object.freeze([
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

export const FORMAL_MACOS_ARCHIVE_FILES = Object.freeze([
  ...FORMAL_MACOS_FILES.map(({ path: relativePath }) => `macos/${relativePath}`),
  'icon-doctor.json',
].sort())

export const FORMAL_MACOS_PROJECT_FILES = Object.freeze(FORMAL_MACOS_FILES
  .filter(({ kind }) => kind !== 'readme')
  .map(({ path: relativePath }) => `MacosToolchain/${relativePath}`))

function fail(message) {
  throw new Error(`macos.formal-native.NON_PASS: ${message}`)
}

export function formalSha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function requiredIdentity(value, label) {
  if (typeof value !== 'string' || !value.trim()) fail(`${label} identity is missing.`)
  return value
}

function requiredSha256(value, label) {
  if (!/^[a-f0-9]{64}$/.test(value ?? '')) fail(`${label} SHA-256 is malformed.`)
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

export function validateFormalPreparedReceipt({ bytes, expected }) {
  const receiptBytes = Buffer.from(bytes)
  if (!/^[a-f0-9]{64}$/.test(expected?.sha256 ?? '') || formalSha256(receiptBytes) !== expected.sha256) {
    fail('prepared receipt SHA-256 digest differs from the independent reservation.')
  }
  let prepared
  try {
    prepared = JSON.parse(receiptBytes.toString('utf8'))
  } catch {
    fail('prepared receipt is not valid JSON.')
  }
  if (!receiptBytes.equals(Buffer.from(`${JSON.stringify(prepared, null, 2)}\n`))) {
    fail('prepared receipt bytes are not canonical JSON.')
  }
  if (
    prepared.schemaVersion !== 1
    || prepared.status !== 'prepared-formal-product'
    || !sameJson(prepared.source, expected.source)
    || !sameJson(prepared.binding, expected.binding)
  ) fail('prepared identity differs from the independent reservation.')
  return prepared
}

export async function resolveFormalPreparedPaths({ root, prepared, fsOps = { lstat, realpath } }) {
  const relativePaths = {
    prepared: 'formal-prepared.json',
    project: prepared?.project?.root,
    materialized: prepared?.materialized?.root,
    delivery: prepared?.delivery?.path,
    doctor: prepared?.delivery?.doctorPath,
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

export function validateFormalMacosBinding(input) {
  if (input.sourceCommit !== input.expectedSourceCommit) fail('source commit differs from the reserved base.')
  if (input.sourceTree !== input.expectedSourceTree) fail('source tree differs from the reserved base.')
  if (input.specHash !== FORMAL_MACOS_SPEC_HASH || input.artifactHash !== FORMAL_MACOS_ARTIFACT_HASH) {
    fail('macOS fixture identity differs from the formal product contract.')
  }
  requiredSha256(input.inputSourceSha256, 'input source')
  requiredSha256(input.zipSha256, 'ZIP')
  requiredSha256(input.doctorSha256, 'Doctor')
  for (const label of ['projectIdentity', 'attemptId', 'dependencyIdentity', 'manifestIdentity']) {
    requiredIdentity(input[label], label)
  }
  return Object.freeze({ ...input, status: 'formal-product-bound' })
}

export async function validateFormalMacosDelivery({
  files,
  report,
  binding,
  zipFiles,
  zipEntryPaths,
  doctorBytes,
  inspectPng = inspectPngFile,
}) {
  const expectedPaths = FORMAL_MACOS_FILES.map(({ path: relativePath }) => relativePath)
  if (!sameValues(Object.keys(files), expectedPaths)) {
    fail('materialized file set is not closed; a file is missing or extra.')
  }
  const manifest = report?.deliveryManifest
  const target = manifest?.targets?.[0]
  if (
    manifest?.isFinal !== true
    || manifest.targets?.length !== 1
    || target?.target !== 'macos'
    || target?.status !== 'ready'
    || 'candidate' in target
    || manifest.entries?.length !== FORMAL_MACOS_FILES.length
    || manifest.entries.some((entry) => entry.target !== 'macos')
  ) fail('Doctor or Manifest target closure is not the formal macOS Supported Target.')
  if (binding && (
    report.project?.sourceSha256 !== binding.inputSourceSha256
    || manifest.projectIdentity !== binding.projectIdentity
    || manifest.attemptId !== binding.attemptId
    || manifest.identity !== binding.manifestIdentity
    || manifest.dependencyIdentity !== binding.dependencyIdentity
  )) fail('Doctor project, attempt, or Manifest identity differs from the formal binding.')
  if (!sameValues(manifest.entries.map(({ path: relativePath }) => relativePath), expectedPaths)) {
    fail('Manifest file set is not the exact twelve-file formal macOS contract.')
  }
  const fixture = report.fixtures?.find((candidate) => candidate.target === 'macos')
  if (
    report.fixtures?.length !== 1
    || fixture?.spec?.id !== 'macos-appicon-delivery'
    || fixture.spec.version !== '1.0.0'
    || fixture.spec.hash !== FORMAL_MACOS_SPEC_HASH
    || fixture?.contract?.id !== 'macos-delivery-mvp-artifacts'
    || fixture.contract.version !== '1.0.0'
    || fixture.contract.hash !== FORMAL_MACOS_ARTIFACT_HASH
  ) fail('Doctor fixture identity differs from the formal macOS fixtures.')
  for (const entry of manifest.entries) {
    const refs = new Set(entry.fixtureRefs?.map(({ id }) => id) ?? [])
    if (!refs.has('macos-appicon-delivery') || !refs.has('macos-delivery-mvp-artifacts')) {
      fail(`Manifest fixture references differ for ${entry.path}.`)
    }
  }
  if (zipEntryPaths && !sameValues(zipEntryPaths, FORMAL_MACOS_ARCHIVE_FILES)) {
    fail('formal ZIP closure differs from twelve Manifest files plus icon-doctor.json.')
  }
  if (zipFiles) {
    const expectedZipPaths = FORMAL_MACOS_FILES.map(({ path: relativePath }) => `macos/${relativePath}`)
    if (!sameValues(Object.keys(zipFiles), expectedZipPaths)) {
      fail('formal ZIP product file closure differs from the Manifest contract.')
    }
    for (const definition of FORMAL_MACOS_FILES) {
      if (!Buffer.from(zipFiles[`macos/${definition.path}`]).equals(Buffer.from(files[definition.path]))) {
        fail(`ZIP bytes differ from the retained formal Artifact for ${definition.path}.`)
      }
    }
  }
  if (doctorBytes) {
    const canonicalDoctor = Buffer.from(`${JSON.stringify(report, null, 2)}\n`)
    if (!Buffer.from(doctorBytes).equals(canonicalDoctor)) fail('icon-doctor.json is not the canonical fixed envelope.')
  }

  const verified = []
  for (const definition of FORMAL_MACOS_FILES) {
    const bytes = Buffer.from(files[definition.path])
    const entry = manifest.entries.find((candidate) => candidate.path === definition.path)
    if (!entry || entry.byteLength !== bytes.byteLength || entry.sha256 !== formalSha256(bytes)) {
      fail(`Manifest length or hash differs for ${definition.path}.`)
    }
    if (definition.kind === 'png') {
      const png = inspectPng(bytes, definition)
      if (png.width !== definition.widthPx || png.height !== definition.heightPx) {
        fail(`PNG dimensions differ for ${definition.path}.`)
      }
    }
    verified.push(Object.freeze({ path: definition.path, byteLength: bytes.byteLength, sha256: formalSha256(bytes) }))
  }

  let contents
  try {
    contents = JSON.parse(Buffer.from(files['Assets.xcassets/AppIcon.appiconset/Contents.json']).toString('utf8'))
  } catch {
    fail('Contents.json is invalid JSON.')
  }
  const expectedImages = FORMAL_MACOS_FILES.filter(({ kind }) => kind === 'png').map((definition) => ({
    filename: path.posix.basename(definition.path),
    idiom: 'mac',
    scale: definition.scale,
    size: definition.size,
  }))
  const readme = Buffer.from(files['README.md']).toString('utf8')
  if (
    JSON.stringify(contents) !== JSON.stringify({ images: expectedImages, info: { author: 'icon', version: 1 } })
    || !readme.includes('AppIcon')
    || /candidate|dormant|pending/i.test(readme)
  ) fail('Contents.json selectors or formal README differ from the product contract.')
  return Object.freeze({ files: Object.freeze(verified), manifestIdentity: manifest.identity })
}

export async function injectFormalMacosBytes({ files, projectRoot }) {
  const catalogRoot = path.join(projectRoot, 'MacosToolchain', 'Assets.xcassets', 'AppIcon.appiconset')
  try {
    await lstat(catalogRoot)
    fail('disposable sample already contains an AppIcon.appiconset.')
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  await mkdir(catalogRoot, { recursive: false })
  const injectedFiles = []
  for (const definition of FORMAL_MACOS_FILES.filter(({ kind }) => kind !== 'readme')) {
    const bytes = Buffer.from(files[definition.path])
    const destination = path.join(catalogRoot, path.posix.basename(definition.path))
    await writeFile(destination, bytes, { flag: 'wx' })
    const written = await readFile(destination)
    const before = formalSha256(bytes)
    const after = formalSha256(written)
    if (before !== after) fail(`injected bytes changed for ${definition.path}.`)
    injectedFiles.push(Object.freeze({
      path: `Assets.xcassets/AppIcon.appiconset/${path.basename(destination)}`,
      byteLength: written.byteLength,
      sha256: after,
    }))
  }
  const actual = (await readdir(catalogRoot)).sort()
  const expected = FORMAL_MACOS_FILES.filter(({ kind }) => kind !== 'readme')
    .map(({ path: relativePath }) => path.posix.basename(relativePath)).sort()
  if (!sameValues(actual, expected)) fail('injected AppIcon catalog contains a hidden or extra file.')
  return Object.freeze({ injectedFiles: Object.freeze(injectedFiles) })
}
