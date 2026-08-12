#!/usr/bin/env node

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import {
  lstat,
  open,
  readdir,
  readFile,
  readlink,
  realpath,
} from 'node:fs/promises'
import path from 'node:path'

const SPEC_FORMAT = 'icon-deployment-provenance-spec-v1'
const MANIFEST_FORMAT = 'icon-deployment-provenance-manifest-v1'
const ROLES = new Set([
  'wrangler-config-target-v1',
  'wrangler-executable-closure-v1',
  'wrangler-command-dotenv-v1',
  'wrangler-mutation-absence-v1',
])

class ProvenanceBlocked extends Error {}

const blocked = () => {
  throw new ProvenanceBlocked('BLOCKED')
}

const exactKeys = (value, expected) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) blocked()
  const actual = Object.keys(value).sort()
  try {
    assert.deepEqual(actual, [...expected].sort())
  } catch {
    blocked()
  }
}

const safeInteger = (value) => {
  if (!Number.isSafeInteger(value) || value < 0) blocked()
  return value
}

const safeRelativePath = (value) => {
  if (
    typeof value !== 'string'
    || value.length === 0
    || value.length > 4096
    || path.isAbsolute(value)
    || path.normalize(value) !== value
    || value === '.'
    || value.split(path.sep).some((component) => (
      component === ''
      || component === '..'
      || component.normalize('NFC') !== component
      || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(component)
    ))
  ) blocked()
  return value
}

const safeCollectionPath = (value) => (
  value === '.' ? value : safeRelativePath(value)
)

const safeComponent = (value) => {
  if (
    typeof value !== 'string'
    || value.length === 0
    || value === '.'
    || value === '..'
    || value.includes('/')
    || value.includes('\\')
    || value.normalize('NFC') !== value
    || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value)
  ) blocked()
  return value
}

const sortUtf8 = (values) => values.sort((first, second) => (
  Buffer.compare(Buffer.from(first), Buffer.from(second))
))

const TREE_LIMIT_MAXIMUMS = Object.freeze({
  maxDepth: 64,
  maxDirectories: 100_000,
  maxEntries: 250_000,
  maxFileBytes: 1024 * 1024 * 1024,
  maxFiles: 250_000,
  maxTotalBytes: 4 * 1024 * 1024 * 1024,
})

const validateTreeLimits = (value) => {
  exactKeys(value, Object.keys(TREE_LIMIT_MAXIMUMS))
  const limits = {}
  for (const [name, maximum] of Object.entries(TREE_LIMIT_MAXIMUMS)) {
    if (!Number.isSafeInteger(value[name]) || value[name] <= 0 || value[name] > maximum) blocked()
    limits[name] = value[name]
  }
  return limits
}

const requirePhysicalDirectory = async (value) => {
  if (typeof value !== 'string' || !path.isAbsolute(value) || path.normalize(value) !== value) {
    blocked()
  }
  const physical = await realpath(value).catch(blocked)
  if (physical !== value) blocked()
  const metadata = await lstat(value, { bigint: true }).catch(blocked)
  if (!metadata.isDirectory() || metadata.isSymbolicLink()) blocked()
  return metadata
}

const statIdentity = (metadata) => ({
  ctimeNs: metadata.ctimeNs.toString(),
  device: metadata.dev.toString(),
  gid: safeInteger(Number(metadata.gid)),
  inode: metadata.ino.toString(),
  mode: safeInteger(Number(metadata.mode & 0o777n)),
  mtimeNs: metadata.mtimeNs.toString(),
  nlink: safeInteger(Number(metadata.nlink)),
  size: safeInteger(Number(metadata.size)),
  uid: safeInteger(Number(metadata.uid)),
})

const rootDirectoryIdentity = (metadata) => ({
  device: metadata.dev.toString(),
  gid: safeInteger(Number(metadata.gid)),
  inode: metadata.ino.toString(),
  mode: safeInteger(Number(metadata.mode & 0o777n)),
  uid: safeInteger(Number(metadata.uid)),
})

const sameIdentity = (first, second) => {
  try {
    assert.deepEqual(statIdentity(first), statIdentity(second))
    return true
  } catch {
    return false
  }
}

const matchesObservedIdentity = (observed, metadata) => {
  const current = statIdentity(metadata)
  const recorded = Object.fromEntries(
    Object.keys(current).map((key) => [key, observed[key]]),
  )
  try {
    assert.deepEqual(current, recorded)
    return true
  } catch {
    return false
  }
}

const digestFileHandle = async (handle) => {
  const digest = createHash('sha256')
  const buffer = Buffer.allocUnsafe(1024 * 1024)
  let position = 0
  while (true) {
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, position)
    if (bytesRead === 0) break
    digest.update(buffer.subarray(0, bytesRead))
    position += bytesRead
  }
  return digest.digest('hex')
}

const observeFile = async (root, record, { allowHardlinks = false } = {}) => {
  exactKeys(record, ['kind', 'path'])
  if (record.kind !== 'file') blocked()
  const relativePath = safeRelativePath(record.path)
  const absolutePath = path.join(root, relativePath)
  const physicalPath = await realpath(absolutePath).catch(blocked)
  if (physicalPath !== absolutePath) blocked()
  const beforePath = await lstat(absolutePath, { bigint: true }).catch(blocked)
  if (
    !beforePath.isFile()
    || beforePath.isSymbolicLink()
    || (!allowHardlinks && beforePath.nlink !== 1n)
  ) blocked()
  const handle = await open(absolutePath, constants.O_RDONLY | constants.O_NOFOLLOW).catch(blocked)
  try {
    const beforeHandle = await handle.stat({ bigint: true })
    if (!sameIdentity(beforePath, beforeHandle)) blocked()
    const sha256 = await digestFileHandle(handle)
    const afterHandle = await handle.stat({ bigint: true })
    const afterPath = await lstat(absolutePath, { bigint: true }).catch(blocked)
    if (!sameIdentity(beforeHandle, afterHandle) || !sameIdentity(beforeHandle, afterPath)) blocked()
    return {
      kind: 'file',
      path: relativePath,
      ...statIdentity(beforeHandle),
      sha256,
    }
  } finally {
    await handle.close()
  }
}

const observeSymlink = async (root, record) => {
  exactKeys(record, ['kind', 'path', 'target'])
  if (record.kind !== 'symlink' || typeof record.target !== 'string' || path.isAbsolute(record.target)) {
    blocked()
  }
  const relativePath = safeRelativePath(record.path)
  if (path.normalize(record.target) !== record.target || record.target.length > 4096) blocked()
  const absolutePath = path.join(root, relativePath)
  const metadata = await lstat(absolutePath, { bigint: true }).catch(blocked)
  if (!metadata.isSymbolicLink() || metadata.nlink !== 1n) blocked()
  const target = await readlink(absolutePath, 'utf8').catch(blocked)
  if (target !== record.target) blocked()
  const resolvedTarget = path.resolve(path.dirname(absolutePath), target)
  if (resolvedTarget !== root && !resolvedTarget.startsWith(`${root}${path.sep}`)) blocked()
  const physicalTarget = await realpath(resolvedTarget).catch(blocked)
  if (physicalTarget !== resolvedTarget) blocked()
  const after = await lstat(absolutePath, { bigint: true }).catch(blocked)
  if (!sameIdentity(metadata, after)) blocked()
  return {
    kind: 'symlink',
    path: relativePath,
    target,
    ...statIdentity(metadata),
  }
}

const observeAbsent = async (root, record) => {
  exactKeys(record, ['kind', 'path'])
  if (record.kind !== 'absent') blocked()
  const relativePath = safeRelativePath(record.path)
  const absolutePath = path.join(root, relativePath)
  const parent = path.dirname(absolutePath)
  const physicalParent = await realpath(parent).catch(blocked)
  if (physicalParent !== parent) blocked()
  try {
    await lstat(absolutePath)
  } catch (error) {
    if (error?.code === 'ENOENT') return { kind: 'absent', path: relativePath }
    blocked()
  }
  blocked()
}

const collectionMatches = (selector, name) => {
  if (selector === 'dotenv') {
    return /^\.env(?:\.|$)/u.test(name) || /^\.dev\.vars(?:\.|$)/u.test(name)
  }
  if (selector === 'wrangler-config') {
    return ['wrangler.json', 'wrangler.jsonc', 'wrangler.toml'].includes(name)
  }
  blocked()
}

const observeCollection = async (root, record) => {
  exactKeys(record, ['expectedNames', 'kind', 'path', 'selector'])
  if (
    record.kind !== 'collection'
    || !Array.isArray(record.expectedNames)
    || record.expectedNames.length > 10_000
  ) blocked()
  const relativePath = safeCollectionPath(record.path)
  const expectedNames = record.expectedNames.map(safeComponent)
  if (new Set(expectedNames).size !== expectedNames.length) blocked()
  sortUtf8(expectedNames)
  const absolutePath = relativePath === '.' ? root : path.join(root, relativePath)
  const physicalPath = await realpath(absolutePath).catch(blocked)
  if (physicalPath !== absolutePath) blocked()
  const before = await lstat(absolutePath, { bigint: true }).catch(blocked)
  if (!before.isDirectory() || before.isSymbolicLink()) blocked()
  const entries = await readdir(absolutePath, { withFileTypes: true }).catch(blocked)
  const observedNames = sortUtf8(entries
    .map((entry) => safeComponent(entry.name))
    .filter((name) => collectionMatches(record.selector, name)))
  const after = await lstat(absolutePath, { bigint: true }).catch(blocked)
  if (!sameIdentity(before, after)) blocked()
  try {
    assert.deepEqual(observedNames, expectedNames)
  } catch {
    blocked()
  }
  return {
    expectedNames,
    kind: 'collection',
    path: relativePath,
    selector: record.selector,
    ...statIdentity(before),
  }
}

const observeTree = async (root, record) => {
  exactKeys(record, ['kind', 'limits', 'path'])
  if (record.kind !== 'tree') blocked()
  const relativePath = safeRelativePath(record.path)
  const limits = validateTreeLimits(record.limits)
  const absoluteRoot = path.join(root, relativePath)
  const physicalRoot = await realpath(absoluteRoot).catch(blocked)
  if (physicalRoot !== absoluteRoot) blocked()
  const state = {
    directoryCount: 0,
    entryCount: 0,
    fileCount: 0,
    files: [],
    hardlinkGroups: new Map(),
    symlinkCount: 0,
    totalBytes: 0,
  }
  const digest = createHash('sha256')
  const addRecord = (value) => digest.update(canonicalBytes(value))

  const reserveEntry = () => {
    if (state.entryCount >= limits.maxEntries) blocked()
    state.entryCount += 1
  }

  const walk = async (absoluteDirectory, relativeDirectory, depth) => {
    if (depth > limits.maxDepth) blocked()
    reserveEntry()
    if (state.directoryCount >= limits.maxDirectories) blocked()
    state.directoryCount += 1
    const before = await lstat(absoluteDirectory, { bigint: true }).catch(blocked)
    if (!before.isDirectory() || before.isSymbolicLink()) blocked()
    addRecord({ kind: 'directory', path: relativeDirectory, ...statIdentity(before) })
    const directoryEntries = await readdir(absoluteDirectory, { withFileTypes: true }).catch(blocked)
    const names = sortUtf8(directoryEntries.map((entry) => safeComponent(entry.name)))
    if (state.entryCount + names.length > limits.maxEntries) blocked()
    for (const name of names) {
      const absoluteChild = path.join(absoluteDirectory, name)
      const relativeChild = `${relativeDirectory}/${name}`
      const metadata = await lstat(absoluteChild, { bigint: true }).catch(blocked)
      if (metadata.isDirectory() && !metadata.isSymbolicLink()) {
        await walk(absoluteChild, relativeChild, depth + 1)
      } else if (metadata.isFile() && !metadata.isSymbolicLink()) {
        reserveEntry()
        if (state.fileCount >= limits.maxFiles || metadata.size > BigInt(limits.maxFileBytes)) blocked()
        const fileSize = safeInteger(Number(metadata.size))
        if (state.totalBytes + fileSize > limits.maxTotalBytes) blocked()
        state.fileCount += 1
        state.totalBytes += fileSize
        const observed = await observeFile(
          root,
          { kind: 'file', path: relativeChild },
          { allowHardlinks: true },
        )
        state.files.push({ absolutePath: absoluteChild, observed })
        if (observed.nlink > 1) {
          const identity = `${observed.device}:${observed.inode}`
          const group = state.hardlinkGroups.get(identity) ?? {
            expectedPathCount: observed.nlink,
            observedPathCount: 0,
          }
          if (group.expectedPathCount !== observed.nlink) blocked()
          group.observedPathCount += 1
          state.hardlinkGroups.set(identity, group)
        }
        addRecord(observed)
      } else if (metadata.isSymbolicLink()) {
        reserveEntry()
        state.symlinkCount += 1
        const target = await readlink(absoluteChild, 'utf8').catch(blocked)
        const observed = await observeSymlink(root, {
          kind: 'symlink',
          path: relativeChild,
          target,
        })
        addRecord(observed)
      } else {
        blocked()
      }
    }
    const after = await lstat(absoluteDirectory, { bigint: true }).catch(blocked)
    if (!sameIdentity(before, after)) blocked()
  }

  await walk(absoluteRoot, relativePath, 0)
  for (const file of state.files) {
    const current = await lstat(file.absolutePath, { bigint: true }).catch(blocked)
    if (
      !current.isFile()
      || current.isSymbolicLink()
      || !matchesObservedIdentity(file.observed, current)
    ) blocked()
  }
  let hardlinkPathCount = 0
  for (const group of state.hardlinkGroups.values()) {
    if (group.observedPathCount !== group.expectedPathCount) blocked()
    hardlinkPathCount += group.observedPathCount
  }
  return {
    directoryCount: state.directoryCount,
    entryCount: state.entryCount,
    fileCount: state.fileCount,
    hardlinkGroupCount: state.hardlinkGroups.size,
    hardlinkPathCount,
    kind: 'tree',
    limits,
    path: relativePath,
    sha256: digest.digest('hex'),
    symlinkCount: state.symlinkCount,
    totalBytes: state.totalBytes,
  }
}

const observeRecord = async (root, record) => {
  if (!record || typeof record !== 'object' || Array.isArray(record)) blocked()
  if (record.kind === 'file') return observeFile(root, record)
  if (record.kind === 'symlink') return observeSymlink(root, record)
  if (record.kind === 'absent') return observeAbsent(root, record)
  if (record.kind === 'collection') return observeCollection(root, record)
  if (record.kind === 'tree') return observeTree(root, record)
  blocked()
}

const observeRoot = async (root) => {
  const metadata = await requirePhysicalDirectory(root)
  return rootDirectoryIdentity(metadata)
}

const canonicalize = (value) => {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]),
    )
  }
  return value
}

const canonicalBytes = (value) => Buffer.from(`${JSON.stringify(canonicalize(value))}\n`)

const readPrivateJson = async (filePath) => {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath) || path.normalize(filePath) !== filePath) {
    blocked()
  }
  const metadata = await lstat(filePath, { bigint: true }).catch(blocked)
  if (
    !metadata.isFile()
    || metadata.isSymbolicLink()
    || metadata.nlink !== 1n
    || Number(metadata.mode & 0o777n) !== 0o600
    || metadata.size > 16n * 1024n * 1024n
  ) blocked()
  const bytes = await readFile(filePath)
  const after = await lstat(filePath, { bigint: true }).catch(blocked)
  if (!sameIdentity(metadata, after)) blocked()
  try {
    return JSON.parse(bytes.toString('utf8'))
  } catch {
    blocked()
  }
}

const parseArguments = (argv) => {
  const [operation, ...rest] = argv
  if (operation !== 'create' && operation !== 'verify') blocked()
  if (rest.length % 2 !== 0) blocked()
  const values = new Map()
  for (let index = 0; index < rest.length; index += 2) {
    const flag = rest[index]
    const value = rest[index + 1]
    if (!flag.startsWith('--') || values.has(flag) || value === undefined) blocked()
    values.set(flag, value)
  }
  const expected = operation === 'create'
    ? ['--manifest', '--spec']
    : ['--expected-role', '--manifest', '--root']
  try {
    assert.deepEqual([...values.keys()].sort(), expected)
  } catch {
    blocked()
  }
  return { operation, values }
}

const createManifest = async (specPath, manifestPath) => {
  const spec = await readPrivateJson(specPath)
  exactKeys(spec, ['format', 'records', 'role', 'root'])
  if (spec.format !== SPEC_FORMAT || !ROLES.has(spec.role) || !Array.isArray(spec.records)) blocked()
  if (spec.records.length === 0 || spec.records.length > 100_000) blocked()
  const rootIdentity = await observeRoot(spec.root)
  const records = []
  const seen = new Set()
  for (const record of spec.records) {
    const observed = await observeRecord(spec.root, record)
    const identity = `${observed.kind}:${observed.path}`
    if (seen.has(identity)) blocked()
    seen.add(identity)
    records.push(observed)
  }
  records.sort((first, second) => {
    const pathOrder = Buffer.compare(Buffer.from(first.path), Buffer.from(second.path))
    return pathOrder || Buffer.compare(Buffer.from(first.kind), Buffer.from(second.kind))
  })
  const manifest = {
    format: MANIFEST_FORMAT,
    receipt: { recordCount: records.length },
    records,
    role: spec.role,
    root: spec.root,
    rootIdentity,
  }
  const bytes = canonicalBytes(manifest)
  if (typeof manifestPath !== 'string' || !path.isAbsolute(manifestPath) || path.normalize(manifestPath) !== manifestPath) {
    blocked()
  }
  const handle = await open(manifestPath, 'wx', 0o600).catch(blocked)
  try {
    await handle.chmod(0o600)
    await handle.writeFile(bytes)
    await handle.sync()
  } finally {
    await handle.close()
  }
  const published = await lstat(manifestPath, { bigint: true }).catch(blocked)
  if (!published.isFile() || published.isSymbolicLink() || published.nlink !== 1n || Number(published.mode & 0o777n) !== 0o600) {
    blocked()
  }
  process.stdout.write([
    'provenance_manifest_status=CREATED',
    `record_count=${records.length}`,
    `manifest_sha256=${createHash('sha256').update(bytes).digest('hex')}`,
    '',
  ].join('\n'))
}

const verifyManifest = async (manifestPath, root, expectedRole) => {
  const manifest = await readPrivateJson(manifestPath)
  exactKeys(manifest, ['format', 'receipt', 'records', 'role', 'root', 'rootIdentity'])
  exactKeys(manifest.receipt, ['recordCount'])
  if (
    manifest.format !== MANIFEST_FORMAT
    || manifest.role !== expectedRole
    || !ROLES.has(expectedRole)
    || manifest.root !== root
    || !Array.isArray(manifest.records)
    || manifest.receipt.recordCount !== manifest.records.length
  ) blocked()
  assert.deepEqual(await observeRoot(root), manifest.rootIdentity)
  const observedRecords = []
  for (const record of manifest.records) {
    let input
    if (record.kind === 'file' || record.kind === 'absent') {
      input = { kind: record.kind, path: record.path }
    } else if (record.kind === 'symlink') {
      input = { kind: record.kind, path: record.path, target: record.target }
    } else if (record.kind === 'collection') {
      input = {
        expectedNames: record.expectedNames,
        kind: record.kind,
        path: record.path,
        selector: record.selector,
      }
    } else if (record.kind === 'tree') {
      input = {
        kind: record.kind,
        limits: record.limits,
        path: record.path,
      }
    } else {
      blocked()
    }
    observedRecords.push(await observeRecord(root, input))
  }
  assert.deepEqual(observedRecords, manifest.records)
}

const main = async () => {
  const { operation, values } = parseArguments(process.argv.slice(2))
  if (operation === 'create') {
    await createManifest(values.get('--spec'), values.get('--manifest'))
    return
  }
  await verifyManifest(
    values.get('--manifest'),
    values.get('--root'),
    values.get('--expected-role'),
  )
}

try {
  await main()
} catch (error) {
  if (error instanceof ProvenanceBlocked || error instanceof assert.AssertionError) {
    process.exitCode = 78
  } else {
    process.exitCode = 70
  }
}
