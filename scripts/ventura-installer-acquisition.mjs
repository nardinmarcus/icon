#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import {
  lstat,
  link,
  mkdir,
  open,
  readFile,
  readdir,
  readlink,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

export const VENTURA_INSTALLER_PRODUCT = Object.freeze({
  productId: '093-22004',
  productName: 'macOS Ventura',
  version: '13.7.8',
  build: '22H730',
  packageUrl: 'https://swcdn.apple.com/content/downloads/09/46/093-22004-A_QNZEDC334I/phigx2zvoggml6sh79my4y51fnvgy8hix4/InstallAssistant.pkg',
  integrityDataUrl: 'https://swcdn.apple.com/content/downloads/09/46/093-22004-A_QNZEDC334I/phigx2zvoggml6sh79my4y51fnvgy8hix4/InstallAssistant.pkg.integrityDataV1',
  packageBytes: 12_205_110_942,
  integrityDataBytes: 41_972,
  catalogTocDigestChecksum: '072098c6b951701714537d333f8e7dded6d64390',
  boundedProbeBytes: 1_024,
  boundedProbeSha256: 'd46bc8cfd508feb65974d7587380a263a501705285b03aa55445a9711aa8003c',
})

function fail(message) {
  throw new Error(`Ventura installer acquisition failed: ${message}`)
}

export function createCancellationGate(onCancelled) {
  if (typeof onCancelled !== 'function') fail('cancellation handler is invalid.')
  let signal = null
  return Object.freeze({
    cancel(nextSignal) {
      if (!['SIGINT', 'SIGTERM'].includes(nextSignal)) fail('cancellation signal is invalid.')
      signal ??= nextSignal
    },
    assertActive() {
      if (signal !== null) onCancelled(signal)
    },
    get signal() {
      return signal
    },
  })
}

function digest(algorithm, bytes) {
  return createHash(algorithm).update(bytes).digest()
}

async function digestFile(filePath) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filePath)) hash.update(chunk)
  return hash.digest('hex')
}

function assertExactKeys(value, expected, context) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)
      || !isDeepStrictEqual(Object.keys(value).sort(), [...expected].sort())) {
    fail(`${context} fields are invalid.`)
  }
}

export function parseIntegrityDataV1(bytes, { expectedPackageBytes }) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 68) fail('integrity data is truncated.')
  if (bytes.subarray(0, 4).toString('ascii') !== 'CNKL') fail('integrity data magic is invalid.')
  const headerBytes = bytes.readUInt32LE(4)
  const fileVersion = bytes.readUInt8(8)
  const chunkMethod = bytes.readUInt8(9)
  const signatureMethod = bytes.readUInt8(10)
  const reserved = bytes.readUInt8(11)
  const chunkCount = Number(bytes.readBigUInt64LE(12))
  const chunkOffset = Number(bytes.readBigUInt64LE(20))
  const signatureOffset = Number(bytes.readBigUInt64LE(28))
  if (headerBytes !== 36 || fileVersion !== 1 || chunkMethod !== 1
      || signatureMethod !== 2 || reserved !== 0) {
    fail('integrity data header is unsupported.')
  }
  if (!Number.isSafeInteger(chunkCount) || chunkCount < 1 || chunkCount > 2_000
      || chunkOffset !== headerBytes || signatureOffset !== chunkOffset + chunkCount * 36
      || bytes.length !== signatureOffset + 32) {
    fail('integrity data offsets are invalid.')
  }
  const expectedSignature = digest('sha256', bytes.subarray(0, signatureOffset))
  if (!expectedSignature.equals(bytes.subarray(signatureOffset))) {
    fail('integrity data signature is invalid.')
  }
  const chunks = []
  let packageBytes = 0
  for (let index = 0; index < chunkCount; index += 1) {
    const offset = chunkOffset + index * 36
    const chunkBytes = bytes.readUInt32LE(offset)
    if (chunkBytes < 1) fail('integrity data contains an empty chunk.')
    chunks.push(Object.freeze({
      index,
      offset: packageBytes,
      bytes: chunkBytes,
      sha256: bytes.subarray(offset + 4, offset + 36).toString('hex'),
    }))
    packageBytes += chunkBytes
  }
  if (packageBytes !== expectedPackageBytes) fail('integrity data package byte count is invalid.')
  return Object.freeze({
    signatureMethod,
    packageBytes,
    chunks: Object.freeze(chunks),
    sha256: digest('sha256', bytes).toString('hex'),
  })
}

export function verifyCatalogToc(bytes, expectedChecksum) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 48) fail('package XAR header is truncated.')
  if (bytes.subarray(0, 4).toString('ascii') !== 'xar!') fail('package is not a XAR archive.')
  const headerBytes = bytes.readUInt16BE(4)
  const version = bytes.readUInt16BE(6)
  const compressedTocBytes = Number(bytes.readBigUInt64BE(8))
  const uncompressedTocBytes = Number(bytes.readBigUInt64BE(16))
  const checksumAlgorithm = bytes.readUInt32BE(24)
  if (headerBytes !== 28 || version !== 1 || checksumAlgorithm !== 1
      || compressedTocBytes < 1 || uncompressedTocBytes < 0
      || bytes.length < headerBytes + compressedTocBytes + 20) {
    fail('package XAR header is unsupported.')
  }
  const compressedToc = bytes.subarray(headerBytes, headerBytes + compressedTocBytes)
  const computed = digest('sha1', compressedToc).toString('hex')
  const embedded = bytes.subarray(
    headerBytes + compressedTocBytes,
    headerBytes + compressedTocBytes + 20,
  ).toString('hex')
  if (computed !== expectedChecksum || embedded !== expectedChecksum) {
    fail('catalog TOC checksum does not match the package.')
  }
  return Object.freeze({
    checksumAlgorithm: 'sha1',
    compressedTocBytes,
    digest: computed,
  })
}

export function createObjectIdentity(product, integrity) {
  return Object.freeze({
    productId: product.productId,
    productName: product.productName,
    version: product.version,
    build: product.build,
    packageUrl: product.packageUrl,
    integrityDataUrl: product.integrityDataUrl,
    packageBytes: product.packageBytes,
    integrityDataBytes: product.integrityDataBytes,
    catalogTocDigestChecksum: product.catalogTocDigestChecksum,
    integrityDataSha256: integrity.sha256,
  })
}

export function validatePackageResultForResume(
  packageResult,
  { identity, integrity, expectedRangeCount },
) {
  assertExactKeys(packageResult, [
    'schemaVersion',
    'objectIdentity',
    'package',
    'acceptedRangeCount',
    'physicalInterfaceProbe',
    'unrelatedControlTraffic',
    'temporaryNetworkStateRestored',
  ], 'package result')
  assertExactKeys(packageResult.package, [
    'bytes',
    'sha256',
    'integrityDataSha256',
    'verifiedIntegrityChunks',
    'catalogTocDigestChecksum',
  ], 'package evidence')
  if (packageResult.schemaVersion !== 1
      || !isDeepStrictEqual(packageResult.objectIdentity, identity)) {
    fail('package result object identity is invalid.')
  }
  if (!Number.isSafeInteger(expectedRangeCount) || expectedRangeCount < 1
      || packageResult.acceptedRangeCount !== expectedRangeCount
      || packageResult.package.bytes !== identity.packageBytes
      || !/^[a-f0-9]{64}$/.test(packageResult.package.sha256)
      || packageResult.package.integrityDataSha256 !== integrity.sha256
      || packageResult.package.verifiedIntegrityChunks !== integrity.chunks.length
      || packageResult.package.catalogTocDigestChecksum
        !== identity.catalogTocDigestChecksum) {
    fail('package result package evidence is invalid.')
  }
  if (packageResult.physicalInterfaceProbe !== 'passed'
      || packageResult.unrelatedControlTraffic !== 'unchanged'
      || packageResult.temporaryNetworkStateRestored !== true) {
    fail('package result network evidence is invalid.')
  }
  return packageResult
}

export async function evaluateNetworkPostflight({
  baseline,
  controlClassification,
  runControlProbe,
  networkSnapshot,
}) {
  let failed = false
  let observedControl
  let observedSnapshot
  try {
    observedControl = await runControlProbe()
  } catch {
    failed = true
  }
  try {
    observedSnapshot = await networkSnapshot()
  } catch {
    failed = true
  }
  return !failed
    && observedControl === controlClassification
    && observedSnapshot.proxySha256 === baseline.proxySha256
    && observedSnapshot.shadowrocketProcessCount === baseline.shadowrocketProcessCount
}

export async function commitSuccessfulResult({
  result,
  assertActive,
  enterCommit,
  persistResult,
  cleanupTransfer,
}) {
  for (const step of [assertActive, enterCommit, persistResult, cleanupTransfer]) {
    if (typeof step !== 'function') fail('success commit stage is invalid.')
  }
  assertActive()
  enterCommit()
  await cleanupTransfer()
  await persistResult(result)
  return result
}

export async function runInstallerAcceptanceWorkflow({
  probe,
  acquire,
  postflight,
  materialize,
  createResult,
  commit,
}) {
  for (const stage of [probe, acquire, postflight, materialize, createResult, commit]) {
    if (typeof stage !== 'function') fail('acceptance workflow stage is invalid.')
  }
  const probeEvidence = await probe()
  let acquired
  let acquisitionError = null
  try {
    acquired = await acquire(probeEvidence)
  } catch (error) {
    acquisitionError = error
  }
  await postflight(probeEvidence)
  if (acquisitionError !== null) throw acquisitionError
  const materialized = await materialize(acquired)
  const result = await createResult({ acquired, materialized })
  await commit(result)
  return result
}

export function createRangePlan(chunks, maxRangeBytes) {
  if (!Array.isArray(chunks) || chunks.length < 1
      || !Number.isSafeInteger(maxRangeBytes) || maxRangeBytes < 1) {
    fail('range plan input is invalid.')
  }
  const ranges = []
  let firstChunkIndex = 0
  let rangeBytes = 0
  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index]
    if (chunk.index !== index || chunk.offset < 0 || chunk.bytes < 1
        || (index > 0 && chunk.offset !== chunks[index - 1].offset + chunks[index - 1].bytes)) {
      fail('integrity chunks are not contiguous.')
    }
    if (rangeBytes > 0 && rangeBytes + chunk.bytes > maxRangeBytes) {
      const first = chunks[firstChunkIndex]
      const last = chunks[index - 1]
      ranges.push(Object.freeze({
        index: ranges.length,
        firstChunkIndex,
        lastChunkIndex: index - 1,
        start: first.offset,
        end: last.offset + last.bytes - 1,
        bytes: rangeBytes,
      }))
      firstChunkIndex = index
      rangeBytes = 0
    }
    rangeBytes += chunk.bytes
  }
  const first = chunks[firstChunkIndex]
  const last = chunks.at(-1)
  ranges.push(Object.freeze({
    index: ranges.length,
    firstChunkIndex,
    lastChunkIndex: chunks.length - 1,
    start: first.offset,
    end: last.offset + last.bytes - 1,
    bytes: rangeBytes,
  }))
  return Object.freeze(ranges)
}

function rangeFileName(index) {
  return `range-${String(index).padStart(4, '0')}.bin`
}

function validateRangePlan(ranges, packageBytes) {
  let nextStart = 0
  for (let index = 0; index < ranges.length; index += 1) {
    const range = ranges[index]
    if (range.index !== index || range.start !== nextStart || range.end < range.start
        || range.bytes !== range.end - range.start + 1) {
      fail('range plan contains a gap, overlap, or invalid range.')
    }
    nextStart = range.end + 1
  }
  if (nextStart !== packageBytes) fail('range plan does not cover the complete package.')
}

function validateObjectIdentity(actual, expected) {
  assertExactKeys(actual, [
    'productId',
    'productName',
    'version',
    'build',
    'packageUrl',
    'integrityDataUrl',
    'packageBytes',
    'integrityDataBytes',
    'catalogTocDigestChecksum',
    'integrityDataSha256',
  ], 'checkpoint object identity')
  if (!isDeepStrictEqual(actual, expected)) fail('checkpoint object identity does not match.')
}

function validateResponseIdentity(value) {
  if (value === null) return
  assertExactKeys(value, ['etag', 'lastModified'], 'checkpoint response identity')
  if (typeof value.etag !== 'string' || value.etag.length < 1 || value.etag.length > 256
      || typeof value.lastModified !== 'string' || value.lastModified.length < 1
      || value.lastModified.length > 128) {
    fail('checkpoint response identity is invalid.')
  }
}

function validateAcceptedRange(value, expectedRange) {
  assertExactKeys(value, ['index', 'start', 'end', 'bytes', 'sha256'], 'checkpoint range')
  if (value.index !== expectedRange.index || value.start !== expectedRange.start
      || value.end !== expectedRange.end || value.bytes !== expectedRange.bytes
      || typeof value.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(value.sha256)) {
    fail('checkpoint range identity is invalid.')
  }
}

function validateCheckpoint(value, identity, ranges) {
  assertExactKeys(value, [
    'schemaVersion',
    'objectIdentity',
    'responseIdentity',
    'acceptedRanges',
  ], 'checkpoint')
  if (value.schemaVersion !== 1 || !Array.isArray(value.acceptedRanges)
      || value.acceptedRanges.length > ranges.length) {
    fail('checkpoint shape is invalid.')
  }
  validateObjectIdentity(value.objectIdentity, identity)
  validateResponseIdentity(value.responseIdentity)
  value.acceptedRanges.forEach((accepted, index) => validateAcceptedRange(accepted, ranges[index]))
  return value
}

async function writeCheckpoint(checkpointPath, checkpoint) {
  const temporaryPath = `${checkpointPath}.next`
  await writeFile(temporaryPath, `${JSON.stringify(checkpoint)}\n`, {
    encoding: 'utf8',
    flag: 'wx',
    mode: 0o600,
  })
  await rename(temporaryPath, checkpointPath)
}

function validateRangeResponse(response, range, identity, responseIdentity) {
  assertExactKeys(response, [
    'status',
    'finalUrl',
    'redirected',
    'contentRange',
    'contentLength',
    'interfaceClassification',
    'etag',
    'lastModified',
  ], 'range response')
  if (response.status !== 206 || response.redirected !== false
      || response.finalUrl !== identity.packageUrl) {
    fail('range response redirected or changed the official package URL.')
  }
  if (response.interfaceClassification !== 'physical') {
    fail('range response did not use the physical interface.')
  }
  if (response.contentRange !== `bytes ${range.start}-${range.end}/${identity.packageBytes}`
      || response.contentLength !== range.bytes) {
    fail('range response content length or identity is invalid.')
  }
  const observed = {
    etag: response.etag,
    lastModified: response.lastModified,
  }
  validateResponseIdentity(observed)
  if (responseIdentity !== null && !isDeepStrictEqual(observed, responseIdentity)) {
    fail('range response object identity drifted.')
  }
  return observed
}

export async function acquireRanges({
  scratchDirectory,
  identity,
  ranges,
  fetchRange,
}) {
  validateRangePlan(ranges, identity.packageBytes)
  await mkdir(scratchDirectory, { recursive: true, mode: 0o700 })
  const rootStat = await lstat(scratchDirectory)
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) fail('scratch root is unsafe.')
  const checkpointPath = path.join(scratchDirectory, 'checkpoint.json')
  const nextCheckpointPath = `${checkpointPath}.next`
  try {
    const nextStat = await lstat(nextCheckpointPath)
    if (!nextStat.isFile() || nextStat.isSymbolicLink()) {
      fail('checkpoint temporary state is unsafe.')
    }
    await rm(nextCheckpointPath)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  let checkpoint
  try {
    checkpoint = validateCheckpoint(
      JSON.parse(await readFile(checkpointPath, 'utf8')),
      identity,
      ranges,
    )
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    checkpoint = {
      schemaVersion: 1,
      objectIdentity: identity,
      responseIdentity: null,
      acceptedRanges: [],
    }
    await writeCheckpoint(checkpointPath, checkpoint)
  }
  const allowedNames = new Set([
    'checkpoint.json',
    ...checkpoint.acceptedRanges.map(({ index }) => rangeFileName(index)),
  ])
  let scratchEntries = await readdir(scratchDirectory)
  if (checkpoint.acceptedRanges.length < ranges.length) {
    const crashWindowName = rangeFileName(checkpoint.acceptedRanges.length)
    if (scratchEntries.includes(crashWindowName) && !allowedNames.has(crashWindowName)) {
      const crashWindowPath = path.join(scratchDirectory, crashWindowName)
      const crashWindowStat = await lstat(crashWindowPath)
      if (!crashWindowStat.isFile() || crashWindowStat.isSymbolicLink()) {
        fail('scratch root contains unsafe crash-window state.')
      }
      await rm(crashWindowPath)
      scratchEntries = scratchEntries.filter((entry) => entry !== crashWindowName)
    }
  }
  for (const entry of scratchEntries) {
    if (!allowedNames.has(entry)) fail('scratch root contains unbound transfer state.')
  }
  for (const accepted of checkpoint.acceptedRanges) {
    const acceptedPath = path.join(scratchDirectory, rangeFileName(accepted.index))
    const acceptedStat = await lstat(acceptedPath)
    if (!acceptedStat.isFile() || acceptedStat.isSymbolicLink()
        || acceptedStat.size !== accepted.bytes
        || await digestFile(acceptedPath) !== accepted.sha256) {
      fail('checkpoint range bytes are invalid.')
    }
  }
  for (let index = checkpoint.acceptedRanges.length; index < ranges.length; index += 1) {
    const range = ranges[index]
    const partialPath = path.join(scratchDirectory, `range-${String(index).padStart(4, '0')}.part`)
    const finalPath = path.join(scratchDirectory, rangeFileName(index))
    let response
    try {
      const handle = await open(partialPath, 'wx', 0o600)
      await handle.close()
      response = await fetchRange({ range, destination: partialPath })
      const observedIdentity = validateRangeResponse(
        response,
        range,
        identity,
        checkpoint.responseIdentity,
      )
      const partialStat = await stat(partialPath)
      if (!partialStat.isFile() || partialStat.size !== range.bytes) {
        fail('range byte count is invalid.')
      }
      const rangeSha256 = await digestFile(partialPath)
      await rename(partialPath, finalPath)
      checkpoint = {
        ...checkpoint,
        responseIdentity: checkpoint.responseIdentity ?? observedIdentity,
        acceptedRanges: [
          ...checkpoint.acceptedRanges,
          {
            index,
            start: range.start,
            end: range.end,
            bytes: range.bytes,
            sha256: rangeSha256,
          },
        ],
      }
      await writeCheckpoint(checkpointPath, checkpoint)
    } catch (error) {
      await rm(partialPath, { force: true })
      throw error
    }
  }
  return Object.freeze(checkpoint)
}

async function readExact(handle, buffer, position) {
  let offset = 0
  while (offset < buffer.length) {
    const { bytesRead } = await handle.read(
      buffer,
      offset,
      buffer.length - offset,
      position + offset,
    )
    if (bytesRead === 0) fail('integrity chunk is truncated.')
    offset += bytesRead
  }
}

async function readCatalogPrefix(packagePath) {
  const handle = await open(packagePath, 'r')
  try {
    const header = Buffer.alloc(28)
    await readExact(handle, header, 0)
    if (header.subarray(0, 4).toString('ascii') !== 'xar!') {
      fail('package is not a XAR archive.')
    }
    const compressedTocBytes = Number(header.readBigUInt64BE(8))
    if (!Number.isSafeInteger(compressedTocBytes) || compressedTocBytes < 1
        || compressedTocBytes > 16 * 1024 * 1024) {
      fail('package XAR TOC is outside the bounded size.')
    }
    const prefix = Buffer.alloc(28 + compressedTocBytes + 20)
    await readExact(handle, prefix, 0)
    return prefix
  } finally {
    await handle.close()
  }
}

async function verifyWholePackageBytes({
  packagePath,
  packageBytes,
  catalogTocDigestChecksum,
  integrity,
  assertActive = () => {},
}) {
  const packageStat = await lstat(packagePath)
  if (!packageStat.isFile() || packageStat.isSymbolicLink()
      || packageStat.size !== packageBytes || integrity.packageBytes !== packageBytes) {
    fail('whole package byte count is invalid.')
  }
  const handle = await open(packagePath, 'r')
  const fullHash = createHash('sha256')
  try {
    for (const chunk of integrity.chunks) {
      assertActive()
      const chunkBytes = Buffer.allocUnsafe(chunk.bytes)
      await readExact(handle, chunkBytes, chunk.offset)
      if (digest('sha256', chunkBytes).toString('hex') !== chunk.sha256) {
        fail('integrity chunk bytes are invalid.')
      }
      fullHash.update(chunkBytes)
    }
  } finally {
    await handle.close()
  }
  verifyCatalogToc(
    await readCatalogPrefix(packagePath),
    catalogTocDigestChecksum,
  )
  return Object.freeze({
    bytes: packageStat.size,
    sha256: fullHash.digest('hex'),
    integrityDataSha256: integrity.sha256,
    verifiedIntegrityChunks: integrity.chunks.length,
    catalogTocDigestChecksum,
  })
}

export async function assembleVerifiedPackage({
  scratchDirectory,
  outputPath,
  identity,
  integrity,
  ranges,
  assertActive = () => {},
}) {
  validateRangePlan(ranges, identity.packageBytes)
  const checkpoint = validateCheckpoint(
    JSON.parse(await readFile(path.join(scratchDirectory, 'checkpoint.json'), 'utf8')),
    identity,
    ranges,
  )
  if (checkpoint.acceptedRanges.length !== ranges.length) {
    fail('checkpoint is incomplete.')
  }
  const partialOutputPath = `${outputPath}.part`
  try {
    const outputStat = await lstat(outputPath)
    if (!outputStat.isFile() || outputStat.isSymbolicLink()) {
      fail('assembled package output is unsafe.')
    }
    const verified = await verifyWholePackageBytes({
      packagePath: outputPath,
      packageBytes: identity.packageBytes,
      catalogTocDigestChecksum: identity.catalogTocDigestChecksum,
      integrity,
      assertActive,
    })
    try {
      const partialStat = await lstat(partialOutputPath)
      if (!partialStat.isFile() || partialStat.isSymbolicLink()
          || partialStat.dev !== outputStat.dev || partialStat.ino !== outputStat.ino) {
        fail('assembled package crash-window state is unsafe.')
      }
      await rm(partialOutputPath)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    return verified
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  try {
    const partialStat = await lstat(partialOutputPath)
    if (!partialStat.isFile() || partialStat.isSymbolicLink()) {
      fail('assembled package temporary state is unsafe.')
    }
    await rm(partialOutputPath)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }

  const fullHash = createHash('sha256')
  let writtenBytes = 0
  try {
    const output = await open(partialOutputPath, 'wx', 0o600)
    try {
      for (const range of ranges) {
        assertActive()
        const accepted = checkpoint.acceptedRanges[range.index]
        const rangePath = path.join(scratchDirectory, rangeFileName(range.index))
        const rangeStat = await lstat(rangePath)
        if (!rangeStat.isFile() || rangeStat.isSymbolicLink()
            || rangeStat.size !== accepted.bytes
            || await digestFile(rangePath) !== accepted.sha256) {
          fail('checkpoint range bytes are invalid.')
        }
        const rangeHandle = await open(rangePath, 'r')
        try {
          for (let index = range.firstChunkIndex; index <= range.lastChunkIndex; index += 1) {
            assertActive()
            const chunk = integrity.chunks[index]
            const chunkBytes = Buffer.allocUnsafe(chunk.bytes)
            await readExact(rangeHandle, chunkBytes, chunk.offset - range.start)
            if (digest('sha256', chunkBytes).toString('hex') !== chunk.sha256) {
              fail('integrity chunk bytes are invalid.')
            }
            await output.write(chunkBytes)
            fullHash.update(chunkBytes)
            writtenBytes += chunkBytes.length
          }
        } finally {
          await rangeHandle.close()
        }
      }
      await output.sync()
    } finally {
      await output.close()
    }
    if (writtenBytes !== identity.packageBytes) {
      fail('assembled package byte count is invalid.')
    }
    verifyCatalogToc(
      await readCatalogPrefix(partialOutputPath),
      identity.catalogTocDigestChecksum,
    )
    assertActive()
    await link(partialOutputPath, outputPath)
    await rm(partialOutputPath)
  } catch (error) {
    await rm(partialOutputPath, { force: true })
    throw error
  }
  return Object.freeze({
    bytes: writtenBytes,
    sha256: fullHash.digest('hex'),
    integrityDataSha256: integrity.sha256,
    verifiedIntegrityChunks: integrity.chunks.length,
    catalogTocDigestChecksum: identity.catalogTocDigestChecksum,
  })
}

export function parsePackageSignature(output) {
  if (typeof output !== 'string' || Buffer.byteLength(output, 'utf8') > 32_768
      || !(/Status: signed Apple Software/i.test(output)
        || /Status: signed by a certificate trusted by macOS/i.test(output))) {
    fail('Apple package signature is invalid.')
  }
  const authorities = output
    .split(/\r?\n/)
    .map((line) => /^\s*\d+\.\s+(.+?)\s*$/.exec(line)?.[1])
    .filter(Boolean)
  const allowed = authorities.every(
    (authority) => authority === 'Software Update' || authority.startsWith('Apple '),
  )
  if (authorities.length < 3 || !allowed || authorities.at(-1) !== 'Apple Root CA'
      || !authorities.some(
        (authority) => /^Apple Software Update Certificat(?:e|ion) Authority$/.test(authority),
      )) {
    fail('Apple package authority chain is invalid.')
  }
  return Object.freeze({
    status: 'valid',
    authorities: Object.freeze(authorities),
    authorityChainSha256: digest('sha256', Buffer.from(authorities.join('\n'))).toString('hex'),
  })
}

export function buildRangeCurlArguments({
  interfaceName,
  resolvedAddress,
  range,
  destination,
  headerPath,
}) {
  if (!/^en\d+$/.test(interfaceName) || !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(resolvedAddress)
      || !Number.isSafeInteger(range.start) || !Number.isSafeInteger(range.end)
      || range.start < 0 || range.end < range.start
      || !path.isAbsolute(destination) || !path.isAbsolute(headerPath)) {
    fail('curl range request input is invalid.')
  }
  return [
    '--silent',
    '--show-error',
    '--fail',
    '--noproxy',
    '*',
    '--interface',
    interfaceName,
    '--resolve',
    `swcdn.apple.com:443:${resolvedAddress}`,
    '--proto',
    '=https',
    '--proto-redir',
    '=https',
    '--connect-timeout',
    '15',
    '--max-time',
    '600',
    '--speed-limit',
    '1',
    '--speed-time',
    '30',
    '--range',
    `${range.start}-${range.end}`,
    '--dump-header',
    headerPath,
    '--output',
    destination,
    VENTURA_INSTALLER_PRODUCT.packageUrl,
  ]
}

function isIpv4(value) {
  if (typeof value !== 'string') return false
  const octets = value.split('.').map(Number)
  return octets.length === 4 && octets.every(
    (octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255,
  )
}

function isPublicIpv4(value) {
  if (!isIpv4(value)) return false
  const [a, b] = value.split('.').map(Number)
  return a !== 0 && a !== 10 && a !== 127 && a < 224
    && !(a === 169 && b === 254)
    && !(a === 172 && b >= 16 && b <= 31)
    && !(a === 192 && b === 168)
    && !(a === 198 && (b === 18 || b === 19))
}

export function selectScopedIpv4Resolver(scutilOutput, interfaceName) {
  if (typeof scutilOutput !== 'string' || Buffer.byteLength(scutilOutput, 'utf8') > 65_536
      || !/^en\d+$/.test(interfaceName)) {
    fail('scoped resolver input is invalid.')
  }
  const scopedBlock = scutilOutput.split(/\n\s*\n/).find(
    (block) => block.includes(`(${interfaceName})`)
      && /nameserver\[\d+\]\s*:/.test(block),
  )
  const resolver = scopedBlock
    ?.split(/\r?\n/)
    .map((line) => /nameserver\[\d+\]\s*:\s*(\d+\.\d+\.\d+\.\d+)/.exec(line)?.[1])
    .find(isIpv4)
  if (!resolver) fail('scoped physical IPv4 resolver is unavailable.')
  return resolver
}

export function selectPublicIpv4Address(digOutput) {
  if (typeof digOutput !== 'string' || Buffer.byteLength(digOutput, 'utf8') > 8_192) {
    fail('public IPv4 answer is invalid.')
  }
  const address = digOutput.split(/\s+/).find(isPublicIpv4)
  if (!address) fail('public IPv4 answer is unavailable.')
  return address
}

export function validatePhysicalSocketMetadata(metadata, { physicalAddress }) {
  if (metadata === null || typeof metadata !== 'object'
      || !isIpv4(physicalAddress)
      || metadata.http_code !== 206
      || metadata.num_redirects !== 0
      || metadata.url_effective !== VENTURA_INSTALLER_PRODUCT.packageUrl
      || metadata.local_ip !== physicalAddress
      || !isPublicIpv4(metadata.remote_ip)) {
    fail('package transfer did not use the expected physical socket.')
  }
  return Object.freeze({
    interfaceClassification: 'physical',
    redirected: false,
    finalUrl: VENTURA_INSTALLER_PRODUCT.packageUrl,
  })
}

export function parseRangeResponseHeaders(headers) {
  if (typeof headers !== 'string' || Buffer.byteLength(headers, 'utf8') > 32_768
      || /[\0]/.test(headers)) {
    fail('range response headers are invalid.')
  }
  const lines = headers.split(/\r?\n/)
  const statusLines = lines.filter((line) => /^HTTP\/\S+\s+\d{3}(?:\s|$)/i.test(line))
  if (statusLines.length !== 1) fail('range response headers are invalid.')
  const status = Number(/^HTTP\/\S+\s+(\d{3})/i.exec(statusLines[0])?.[1])
  const values = new Map()
  for (const line of lines) {
    const match = /^([A-Za-z0-9-]+):\s*(.*?)\s*$/.exec(line)
    if (!match) continue
    const name = match[1].toLowerCase()
    if (['content-length', 'content-range', 'etag', 'last-modified'].includes(name)) {
      if (values.has(name)) fail('range response headers are ambiguous.')
      values.set(name, match[2])
    }
  }
  const contentLength = Number(values.get('content-length'))
  const contentRange = values.get('content-range')
  const etag = values.get('etag')
  const lastModified = values.get('last-modified')
  if (status !== 206 || !Number.isSafeInteger(contentLength) || contentLength < 1
      || !/^bytes \d+-\d+\/\d+$/.test(contentRange ?? '')
      || typeof etag !== 'string' || etag.length < 1 || etag.length > 256
      || typeof lastModified !== 'string' || lastModified.length < 1
      || lastModified.length > 128) {
    fail('range response headers are invalid.')
  }
  return Object.freeze({ status, contentLength, contentRange, etag, lastModified })
}

async function deterministicAppManifest(appPath) {
  const entries = []
  async function visit(directory, relativeDirectory) {
    const names = (await readdir(directory)).sort()
    for (const name of names) {
      const absolutePath = path.join(directory, name)
      const relativePath = path.posix.join(relativeDirectory, name)
      const entryStat = await lstat(absolutePath)
      if (entryStat.isDirectory()) {
        await visit(absolutePath, relativePath)
      } else if (entryStat.isFile() && !entryStat.isSymbolicLink()) {
        entries.push({
          type: 'file',
          path: relativePath,
          bytes: entryStat.size,
          sha256: await digestFile(absolutePath),
        })
      } else if (entryStat.isSymbolicLink()) {
        const target = await readlink(absolutePath)
        const resolved = path.resolve(path.dirname(absolutePath), target)
        if (path.isAbsolute(target)
            || (resolved !== appPath && !resolved.startsWith(`${appPath}${path.sep}`))) {
          fail('installer app contains an unsafe symlink.')
        }
        entries.push({ type: 'symlink', path: relativePath, target })
      } else {
        fail('installer app contains an unsupported filesystem entry.')
      }
    }
  }
  await visit(appPath, '')
  const regularFileCount = entries.filter(({ type }) => type === 'file').length
  const relativeSymlinkCount = entries.filter(({ type }) => type === 'symlink').length
  if (regularFileCount < 1) fail('installer app manifest is empty.')
  return Object.freeze({
    regularFileCount,
    relativeSymlinkCount,
    sha256: digest('sha256', Buffer.from(JSON.stringify(entries))).toString('hex'),
  })
}

function validateCommandResult(result, context) {
  assertExactKeys(result, ['status', 'stdout', 'stderr'], context)
  if (!Number.isInteger(result.status)
      || typeof result.stdout !== 'string' || typeof result.stderr !== 'string'
      || Buffer.byteLength(result.stdout, 'utf8') > 65_536
      || Buffer.byteLength(result.stderr, 'utf8') > 65_536) {
    fail(`${context} result is invalid.`)
  }
  return result
}

function parseSoftwareSignature(output, expectedIdentifier, context) {
  const identifiers = output
    .split(/\r?\n/)
    .map((line) => /^Identifier=(.+?)\s*$/.exec(line)?.[1])
    .filter(Boolean)
  const authorities = output
    .split(/\r?\n/)
    .map((line) => /^Authority=(.+?)\s*$/.exec(line)?.[1])
    .filter(Boolean)
  if (identifiers.length !== 1 || identifiers[0] !== expectedIdentifier
      || authorities.length < 3 || authorities.at(-1) !== 'Apple Root CA'
      || authorities[0] !== 'Software Signing'
      || authorities.slice(1).some((authority) => !authority.startsWith('Apple '))) {
    fail(`${context} Apple identity is invalid.`)
  }
  return Object.freeze({
    status: 'valid',
    identifier: identifiers[0],
    authorities: Object.freeze(authorities),
    authorityChainSha256: digest('sha256', Buffer.from(authorities.join('\n'))).toString('hex'),
  })
}

const VENTURA_PACKAGE_SHA256 =
  '5a5a197dfe87574119bfcdd123db567613999acd5a9d304c936280a31cb0e7c2'
const VENTURA_INTEGRITY_DATA_SHA256 =
  'f980b92a40845b44c202364d3623a58b7bf839290c04764032814be3dde22193'
const VENTURA_MOBILE_ASSET_CATALOG_SHA256 =
  '34fa69bd5426204267bda17d861f7eca7b0184337473a4e7f1fe78709407aebb'
const VENTURA_APP_MANIFEST_SHA256 =
  'e15f754bc00a9c0029978fcd6df743bcc646c2302913e9ec72d47a62d622d19d'
const VENTURA_APP_PATH = '/Applications/Install macOS Ventura.app'
const LEGACY_RESOURCE_ENVELOPE_DIAGNOSTIC =
  'resource envelope is obsolete (custom omit rules)'
const SOFTWARE_SIGNING_AUTHORITIES = Object.freeze([
  'Software Signing',
  'Apple Code Signing Certification Authority',
  'Apple Root CA',
])

function validateSoftwareSignatureEvidence(value, identifier, context) {
  assertExactKeys(
    value,
    ['status', 'identifier', 'authorities', 'authorityChainSha256'],
    context,
  )
  const expectedAuthorityHash = digest(
    'sha256',
    Buffer.from(SOFTWARE_SIGNING_AUTHORITIES.join('\n')),
  ).toString('hex')
  if (value.status !== 'valid' || value.identifier !== identifier
      || !isDeepStrictEqual(value.authorities, SOFTWARE_SIGNING_AUTHORITIES)
      || value.authorityChainSha256 !== expectedAuthorityHash) {
    fail(`${context} is invalid.`)
  }
}

function validatePackageSignatureEvidence(value) {
  assertExactKeys(
    value,
    ['status', 'authorities', 'authorityChainSha256'],
    'package signature evidence',
  )
  const authorities = [
    'Software Update',
    'Apple Software Update Certification Authority',
    'Apple Root CA',
  ]
  if (value.status !== 'valid' || !isDeepStrictEqual(value.authorities, authorities)
      || value.authorityChainSha256
        !== digest('sha256', Buffer.from(authorities.join('\n'))).toString('hex')) {
    fail('package signature evidence is invalid.')
  }
}

function validateProtectedIdentity(value, type, context) {
  assertExactKeys(
    value,
    ['type', 'device', 'inode', 'bytes', 'mtimeMs', 'mode', 'uid', 'gid'],
    context,
  )
  if (value.type !== type
      || !['device', 'inode', 'bytes', 'mtimeMs', 'mode', 'uid', 'gid'].every(
        (field) => Number.isSafeInteger(value[field]) && value[field] >= 0,
      )) {
    fail(`${context} is invalid.`)
  }
}

function validateReadinessItem(item, {
  identifier,
  architectures,
  contract,
  context,
}) {
  assertExactKeys(item, ['mode', 'architectures', 'contract', 'signature'], context)
  if (item.mode !== 0o755 || !isDeepStrictEqual(item.architectures, architectures)
      || item.contract !== contract) {
    fail(`${context} is invalid.`)
  }
  validateSoftwareSignatureEvidence(item.signature, identifier, `${context} signature`)
}

export function evaluateVenturaInstallerAcceptance(evidence) {
  assertExactKeys(evidence, [
    'appPath',
    'product',
    'package',
    'mobileAssetCatalog',
    'manifest',
    'wholeAppCodesign',
    'appSignature',
    'sharedSupport',
    'readiness',
    'protectedIdentity',
  ], 'Ventura installer acceptance evidence')
  assertExactKeys(evidence.product, ['productId', 'version', 'build'], 'product evidence')
  if (evidence.appPath !== VENTURA_APP_PATH
      || evidence.product.productId !== VENTURA_INSTALLER_PRODUCT.productId
      || evidence.product.version !== VENTURA_INSTALLER_PRODUCT.version
      || evidence.product.build !== VENTURA_INSTALLER_PRODUCT.build) {
    fail('Ventura installer product evidence is invalid.')
  }

  assertExactKeys(evidence.package, [
    'bytes',
    'sha256',
    'integrityDataSha256',
    'verifiedIntegrityChunks',
    'catalogTocDigestChecksum',
    'signature',
  ], 'package acceptance evidence')
  if (evidence.package.bytes !== VENTURA_INSTALLER_PRODUCT.packageBytes
      || evidence.package.sha256 !== VENTURA_PACKAGE_SHA256
      || evidence.package.integrityDataSha256 !== VENTURA_INTEGRITY_DATA_SHA256
      || evidence.package.verifiedIntegrityChunks !== 1_164
      || evidence.package.catalogTocDigestChecksum
        !== VENTURA_INSTALLER_PRODUCT.catalogTocDigestChecksum) {
    fail('package acceptance evidence is invalid.')
  }
  validatePackageSignatureEvidence(evidence.package.signature)

  assertExactKeys(evidence.mobileAssetCatalog, [
    'bytes',
    'sha256',
    'recordCount',
    'matchingRecordCount',
    'version',
    'build',
  ], 'MobileAsset catalog evidence')
  if (evidence.mobileAssetCatalog.bytes !== 1_000_633
      || evidence.mobileAssetCatalog.sha256 !== VENTURA_MOBILE_ASSET_CATALOG_SHA256
      || evidence.mobileAssetCatalog.recordCount !== 74
      || evidence.mobileAssetCatalog.matchingRecordCount !== 74
      || evidence.mobileAssetCatalog.version !== VENTURA_INSTALLER_PRODUCT.version
      || evidence.mobileAssetCatalog.build !== VENTURA_INSTALLER_PRODUCT.build) {
    fail('MobileAsset catalog evidence is invalid.')
  }

  assertExactKeys(
    evidence.manifest,
    ['regularFileCount', 'relativeSymlinkCount', 'sha256'],
    'app manifest evidence',
  )
  if (evidence.manifest.regularFileCount !== 721
      || evidence.manifest.relativeSymlinkCount !== 25
      || evidence.manifest.sha256 !== VENTURA_APP_MANIFEST_SHA256) {
    fail('app manifest evidence is invalid.')
  }

  const wholeAppCodesign = evidence.wholeAppCodesign
  assertExactKeys(wholeAppCodesign, [
    'status',
    'signal',
    'stdout',
    'stderr',
    'overflow',
    'timedOut',
    'spawnError',
  ], 'whole-app codesign evidence')
  if (!Number.isInteger(wholeAppCodesign.status)
      || wholeAppCodesign.signal !== null
      || typeof wholeAppCodesign.stdout !== 'string'
      || typeof wholeAppCodesign.stderr !== 'string'
      || Buffer.byteLength(wholeAppCodesign.stdout, 'utf8') > 65_536
      || Buffer.byteLength(wholeAppCodesign.stderr, 'utf8') > 65_536
      || typeof wholeAppCodesign.overflow !== 'boolean'
      || typeof wholeAppCodesign.timedOut !== 'boolean'
      || typeof wholeAppCodesign.spawnError !== 'boolean'
      || wholeAppCodesign.overflow || wholeAppCodesign.timedOut
      || wholeAppCodesign.spawnError || wholeAppCodesign.stdout !== '') {
    fail('whole-app codesign evidence is invalid.')
  }
  let signatureOutcome
  if (wholeAppCodesign.status === 0) {
    signatureOutcome = Object.freeze({ outcome: 'verified', deepStrict: true })
  } else if (wholeAppCodesign.status === 1
      && wholeAppCodesign.stderr
        === `${VENTURA_APP_PATH}: ${LEGACY_RESOURCE_ENVELOPE_DIAGNOSTIC}\n`) {
    signatureOutcome = Object.freeze({
      outcome: 'apple-legacy-resource-envelope-compatible',
      deepStrict: false,
      diagnostic: LEGACY_RESOURCE_ENVELOPE_DIAGNOSTIC,
    })
  } else {
    fail('installer app deep strict code signing failed.')
  }
  validateSoftwareSignatureEvidence(
    evidence.appSignature,
    'com.apple.InstallAssistant.macOSVentura',
    'installer app signature evidence',
  )

  assertExactKeys(
    evidence.sharedSupport,
    ['bytes', 'sha256', 'hdiutil'],
    'SharedSupport evidence',
  )
  if (evidence.sharedSupport.bytes !== VENTURA_INSTALLER_PRODUCT.packageBytes
      || evidence.sharedSupport.sha256 !== VENTURA_PACKAGE_SHA256
      || evidence.sharedSupport.hdiutil !== 'passed') {
    fail('SharedSupport evidence is invalid.')
  }

  assertExactKeys(evidence.readiness, [
    'startosinstall',
    'createinstallmedia',
    'createinstallmediaDylib',
  ], 'readiness evidence')
  validateReadinessItem(evidence.readiness.startosinstall, {
    identifier: 'com.apple.InstallAssistant.startosinstall',
    architectures: ['x86_64', 'arm64'],
    contract: 'static-usage-and-volume',
    context: 'startosinstall readiness evidence',
  })
  validateReadinessItem(evidence.readiness.createinstallmedia, {
    identifier: 'com.apple.InstallAssistant.createinstallmedia',
    architectures: ['x86_64', 'arm64'],
    contract: 'static-dylib-reference',
    context: 'createinstallmedia readiness evidence',
  })
  validateReadinessItem(evidence.readiness.createinstallmediaDylib, {
    identifier: 'com.apple.createinstallmedia',
    architectures: ['x86_64', 'arm64e'],
    contract: 'static-usage-and-volume',
    context: 'createinstallmedia dylib readiness evidence',
  })

  assertExactKeys(evidence.protectedIdentity, ['app', 'package'], 'protected identity')
  for (const [name, type] of [['app', 'directory'], ['package', 'file']]) {
    const pair = evidence.protectedIdentity[name]
    assertExactKeys(pair, ['before', 'after'], `${name} protected identity`)
    validateProtectedIdentity(pair.before, type, `${name} identity before`)
    validateProtectedIdentity(pair.after, type, `${name} identity after`)
    if (!isDeepStrictEqual(pair.before, pair.after)) {
      fail(`${name} protected identity changed during acceptance.`)
    }
  }

  return Object.freeze({
    version: evidence.product.version,
    build: evidence.product.build,
    package: evidence.package,
    mobileAssetCatalog: evidence.mobileAssetCatalog,
    manifest: evidence.manifest,
    signature: Object.freeze({
      ...signatureOutcome,
      displayIdentity: evidence.appSignature,
    }),
    sharedSupport: evidence.sharedSupport,
    readiness: evidence.readiness,
    protectedIdentity: Object.freeze({ app: 'unchanged', package: 'unchanged' }),
  })
}

function validateLifecycleCommandResult(result, context) {
  assertExactKeys(result, [
    'status',
    'signal',
    'stdout',
    'stderr',
    'overflow',
    'timedOut',
    'spawnError',
  ], context)
  if (!Number.isInteger(result.status) || result.status < 0 || result.status > 255
      || result.signal !== null
      || typeof result.stdout !== 'string' || typeof result.stderr !== 'string'
      || Buffer.byteLength(result.stdout, 'utf8') > 65_536
      || Buffer.byteLength(result.stderr, 'utf8') > 65_536
      || typeof result.overflow !== 'boolean'
      || typeof result.timedOut !== 'boolean'
      || typeof result.spawnError !== 'boolean') {
    fail(`${context} result is invalid.`)
  }
  return result
}

function requireSucceededLifecycleCommand(result, context, { emptyStdout = false } = {}) {
  const validated = validateLifecycleCommandResult(result, context)
  if (validated.status !== 0 || validated.overflow || validated.timedOut
      || validated.spawnError || emptyStdout && validated.stdout !== '') {
    fail(`${context} failed.`)
  }
  return validated
}

function protectedFilesystemIdentity(entryStat, type) {
  return Object.freeze({
    type,
    device: entryStat.dev,
    inode: entryStat.ino,
    bytes: entryStat.size,
    mtimeMs: Math.trunc(entryStat.mtimeMs),
    mode: entryStat.mode,
    uid: entryStat.uid,
    gid: entryStat.gid,
  })
}

async function inspectReadinessFile({
  filePath,
  identifier,
  architectures,
  contract,
  requiredStrings,
  system,
  context,
}) {
  const fileStat = await lstat(filePath)
  if (!fileStat.isFile() || fileStat.isSymbolicLink()
      || (fileStat.mode & 0o7777) !== 0o755 || fileStat.size < 1
      || fileStat.size > 8 * 1024 * 1024) {
    fail(`${context} file identity is invalid.`)
  }
  const bytes = await readFile(filePath)
  if (bytes.length !== fileStat.size
      || requiredStrings.some((value) => !bytes.includes(Buffer.from(value)))) {
    fail(`${context} static contract is invalid.`)
  }
  requireSucceededLifecycleCommand(
    await system.codesignVerifyFile(filePath),
    `${context} codesign verify`,
    { emptyStdout: true },
  )
  const display = requireSucceededLifecycleCommand(
    await system.codesignDisplay(filePath),
    `${context} codesign display`,
  )
  const architectureResult = requireSucceededLifecycleCommand(
    await system.architectures(filePath),
    `${context} architectures`,
  )
  const observedArchitectures = architectureResult.stdout.trim().split(/\s+/).filter(Boolean)
  if (!isDeepStrictEqual(observedArchitectures, architectures)) {
    fail(`${context} architectures are invalid.`)
  }
  return Object.freeze({
    mode: fileStat.mode & 0o7777,
    architectures: Object.freeze(observedArchitectures),
    contract,
    signature: parseSoftwareSignature(
      `${display.stdout}\n${display.stderr}`,
      identifier,
      context,
    ),
  })
}

async function collectInstallerApplicationEvidence({ appPath, product, system }) {
  const appStat = await lstat(appPath)
  if (!appStat.isDirectory() || appStat.isSymbolicLink()) {
    fail('materialized installer app identity is invalid.')
  }
  const contents = path.join(appPath, 'Contents')
  const wholeAppCodesign = validateLifecycleCommandResult(
    await system.codesignVerify(appPath),
    'whole-app codesign verify',
  )
  const codesignDisplay = requireSucceededLifecycleCommand(
    await system.codesignDisplay(appPath),
    'codesign display',
  )
  const appSignature = parseSoftwareSignature(
    `${codesignDisplay.stdout}\n${codesignDisplay.stderr}`,
    'com.apple.InstallAssistant.macOSVentura',
    'installer app',
  )
  const sharedSupportPath = path.join(contents, 'SharedSupport', 'SharedSupport.dmg')
  const sharedSupportStat = await lstat(sharedSupportPath)
  if (!sharedSupportStat.isFile() || sharedSupportStat.isSymbolicLink()) {
    fail('SharedSupport.dmg is unavailable.')
  }
  requireSucceededLifecycleCommand(
    await system.hdiutilVerify(sharedSupportPath),
    'hdiutil verify',
  )
  const startosinstallPath = path.join(contents, 'Resources', 'startosinstall')
  const createinstallmediaPath = path.join(contents, 'Resources', 'createinstallmedia')
  const createinstallmediaDylibPath = path.join(
    contents,
    'Resources',
    'createinstallmedia.dylib',
  )
  const catalog = await system.readMobileAssetCatalog(sharedSupportPath)
  assertExactKeys(catalog, ['bytes', 'records'], 'MobileAsset catalog')
  if (!Buffer.isBuffer(catalog.bytes) || catalog.bytes.length < 1
      || catalog.bytes.length > 2 * 1024 * 1024 || !Array.isArray(catalog.records)
      || catalog.records.length < 1 || catalog.records.length > 128) {
    fail('MobileAsset catalog is invalid.')
  }
  for (const record of catalog.records) {
    assertExactKeys(record, ['version', 'build'], 'MobileAsset catalog record')
    if (typeof record.version !== 'string' || typeof record.build !== 'string') {
      fail('MobileAsset catalog record is invalid.')
    }
  }
  const matchingRecordCount = catalog.records.filter(
    (record) => record.version === product.version && record.build === product.build,
  ).length
  if (matchingRecordCount !== catalog.records.length) {
    fail('MobileAsset catalog Ventura version or build is invalid.')
  }
  const readiness = Object.freeze({
    startosinstall: await inspectReadinessFile({
      filePath: startosinstallPath,
      identifier: 'com.apple.InstallAssistant.startosinstall',
      architectures: ['x86_64', 'arm64'],
      contract: 'static-usage-and-volume',
      requiredStrings: ['Usage: startosinstall --volume', '--usage, prints this message.'],
      system,
      context: 'startosinstall',
    }),
    createinstallmedia: await inspectReadinessFile({
      filePath: createinstallmediaPath,
      identifier: 'com.apple.InstallAssistant.createinstallmedia',
      architectures: ['x86_64', 'arm64'],
      contract: 'static-dylib-reference',
      requiredStrings: ['createinstallmedia.dylib'],
      system,
      context: 'createinstallmedia',
    }),
    createinstallmediaDylib: await inspectReadinessFile({
      filePath: createinstallmediaDylibPath,
      identifier: 'com.apple.createinstallmedia',
      architectures: ['x86_64', 'arm64e'],
      contract: 'static-usage-and-volume',
      requiredStrings: ['Usage: createinstallmedia --volume'],
      system,
      context: 'createinstallmedia dylib',
    }),
  })
  return Object.freeze({
    mobileAssetCatalog: Object.freeze({
      bytes: catalog.bytes.length,
      sha256: digest('sha256', catalog.bytes).toString('hex'),
      recordCount: catalog.records.length,
      matchingRecordCount,
      version: product.version,
      build: product.build,
    }),
    manifest: await deterministicAppManifest(appPath),
    wholeAppCodesign,
    appSignature,
    sharedSupport: Object.freeze({
      bytes: sharedSupportStat.size,
      sha256: await digestFile(sharedSupportPath),
      hdiutil: 'passed',
    }),
    readiness,
  })
}

export async function verifyInstallerApplication({
  appPath,
  product,
  packageSha256,
  system,
}) {
  if (!/^[a-f0-9]{64}$/.test(packageSha256)) {
    fail('materialized installer app identity is invalid.')
  }
  const evidence = await collectInstallerApplicationEvidence({ appPath, product, system })
  const codesign = evidence.wholeAppCodesign
  if (codesign.status !== 0 || codesign.overflow || codesign.timedOut
      || codesign.spawnError || codesign.stdout !== '') {
    fail('installer app deep strict code signing failed.')
  }
  return Object.freeze({
    version: product.version,
    build: product.build,
    packageSha256,
    manifest: evidence.manifest,
    mobileAssetCatalog: evidence.mobileAssetCatalog,
    signature: Object.freeze({
      ...evidence.appSignature,
      outcome: 'verified',
      deepStrict: true,
    }),
    sharedSupport: evidence.sharedSupport,
    readiness: evidence.readiness,
  })
}

export async function verifyPackageForMaterialization({
  packagePath,
  expectedBytes,
  expectedSha256,
  integrity,
  expectedCatalogTocDigestChecksum,
  system,
  assertActive = () => {},
}) {
  const observed = await verifyWholePackageBytes({
    packagePath,
    packageBytes: expectedBytes,
    catalogTocDigestChecksum: expectedCatalogTocDigestChecksum,
    integrity,
    assertActive,
  })
  if (observed.sha256 !== expectedSha256) fail('whole package hash is invalid.')
  assertActive()
  const signatureResult = validateCommandResult(
    await system.checkPackageSignature(packagePath),
    'pkgutil signature',
  )
  if (signatureResult.status !== 0) fail('Apple package signature is invalid.')
  return Object.freeze({
    bytes: observed.bytes,
    sha256: observed.sha256,
    integrityDataSha256: observed.integrityDataSha256,
    verifiedIntegrityChunks: observed.verifiedIntegrityChunks,
    catalogTocDigestChecksum: observed.catalogTocDigestChecksum,
    signature: parsePackageSignature(
      `${signatureResult.stdout}\n${signatureResult.stderr}`,
    ),
  })
}

export async function verifyVenturaInstallerAcceptance({
  appPath,
  packagePath,
  integrity,
  system,
  assertActive = () => {},
}) {
  const [appBeforeStat, packageBeforeStat] = await Promise.all([
    lstat(appPath),
    lstat(packagePath),
  ])
  if (!appBeforeStat.isDirectory() || appBeforeStat.isSymbolicLink()
      || !packageBeforeStat.isFile() || packageBeforeStat.isSymbolicLink()) {
    fail('protected installer identity is invalid.')
  }
  const appBefore = protectedFilesystemIdentity(appBeforeStat, 'directory')
  const packageBefore = protectedFilesystemIdentity(packageBeforeStat, 'file')
  const packageEvidence = await verifyPackageForMaterialization({
    packagePath,
    expectedBytes: VENTURA_INSTALLER_PRODUCT.packageBytes,
    expectedSha256: VENTURA_PACKAGE_SHA256,
    integrity,
    expectedCatalogTocDigestChecksum:
      VENTURA_INSTALLER_PRODUCT.catalogTocDigestChecksum,
    system,
    assertActive,
  })
  assertActive()
  const appEvidence = await collectInstallerApplicationEvidence({
    appPath,
    product: VENTURA_INSTALLER_PRODUCT,
    system,
  })
  assertActive()
  const [appAfterStat, packageAfterStat] = await Promise.all([
    lstat(appPath),
    lstat(packagePath),
  ])
  if (!appAfterStat.isDirectory() || appAfterStat.isSymbolicLink()
      || !packageAfterStat.isFile() || packageAfterStat.isSymbolicLink()) {
    fail('protected installer identity changed during acceptance.')
  }
  const app = evaluateVenturaInstallerAcceptance({
    appPath,
    product: {
      productId: VENTURA_INSTALLER_PRODUCT.productId,
      version: VENTURA_INSTALLER_PRODUCT.version,
      build: VENTURA_INSTALLER_PRODUCT.build,
    },
    package: packageEvidence,
    ...appEvidence,
    protectedIdentity: {
      app: {
        before: appBefore,
        after: protectedFilesystemIdentity(appAfterStat, 'directory'),
      },
      package: {
        before: packageBefore,
        after: protectedFilesystemIdentity(packageAfterStat, 'file'),
      },
    },
  })
  return Object.freeze({ package: packageEvidence, app })
}
