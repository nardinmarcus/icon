#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import {
  VENTURA_INSTALLER_PRODUCT,
  acquireRanges,
  assembleVerifiedPackage,
  buildRangeCurlArguments,
  commitSuccessfulResult,
  createCancellationGate,
  createObjectIdentity,
  createRangePlan,
  evaluateNetworkPostflight,
  parseIntegrityDataV1,
  parseRangeResponseHeaders,
  runInstallerAcceptanceWorkflow,
  selectPublicIpv4Address,
  selectScopedIpv4Resolver,
  validatePackageResultForResume,
  validatePhysicalSocketMetadata,
  verifyPackageForMaterialization,
  verifyVenturaInstallerAcceptance,
} from './ventura-installer-acquisition.mjs'

const PHYSICAL_INTERFACE = 'en0'
const SCRATCH_ROOT = path.join(
  os.homedir(),
  'Library',
  'Caches',
  'com.namooca.icon',
  'ventura-installer-093-22004',
)
const DESTINATION_APP = '/Applications/Install macOS Ventura.app'
const RANGE_BYTES = 64 * 1024 * 1024
const MAX_COMMAND_OUTPUT_BYTES = 65_536
const activeChildren = new Set()
let successCommitStarted = false
const HELP = `Usage: npm run installer:ventura -- <command>

Commands:
  probe        Run the bounded physical-interface and unrelated-control check.
  run          Probe, resume acquisition, verify, and materialize the installer.
  materialize  Re-verify a completed task-private package and materialize it.
  verify       Read-only verification of the retained package and existing app.
  cleanup      Remove only Issue #63 task-private transfer state.
`

class AcquisitionError extends Error {
  constructor(code, temporaryNetworkStateRestored = true) {
    super(code)
    this.code = code
    this.temporaryNetworkStateRestored = temporaryNetworkStateRestored
  }
}

function fixedFailure(code, temporaryNetworkStateRestored = true) {
  throw new AcquisitionError(code, temporaryNetworkStateRestored)
}

const cancellation = createCancellationGate(() => fixedFailure('TRANSFER_CANCELLED'))

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

async function sha256File(filePath) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filePath)) hash.update(chunk)
  return hash.digest('hex')
}

function collectChild(child, timeoutMs) {
  activeChildren.add(child)
  return new Promise((resolve) => {
    const stdout = []
    const stderr = []
    let stdoutBytes = 0
    let stderrBytes = 0
    let overflow = false
    let timedOut = false
    const collect = (target, chunk, kind) => {
      const nextBytes = (kind === 'stdout' ? stdoutBytes : stderrBytes) + chunk.length
      if (kind === 'stdout') stdoutBytes = nextBytes
      else stderrBytes = nextBytes
      if (nextBytes > MAX_COMMAND_OUTPUT_BYTES) {
        overflow = true
        child.kill('SIGTERM')
        return
      }
      target.push(chunk)
    }
    child.stdout?.on('data', (chunk) => collect(stdout, chunk, 'stdout'))
    child.stderr?.on('data', (chunk) => collect(stderr, chunk, 'stderr'))
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGTERM')
      setTimeout(() => child.kill('SIGKILL'), 2_000).unref()
    }, timeoutMs)
    timer.unref()
    child.on('error', () => {
      clearTimeout(timer)
      activeChildren.delete(child)
      resolve({
        status: null,
        signal: null,
        stdout: '',
        stderr: '',
        overflow,
        timedOut,
        spawnError: true,
      })
    })
    child.on('close', (status, signal) => {
      clearTimeout(timer)
      activeChildren.delete(child)
      resolve({
        status,
        signal,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
        overflow,
        timedOut,
        spawnError: false,
      })
    })
  })
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    cancellation.cancel(signal)
    for (const child of activeChildren) child.kill('SIGTERM')
    setTimeout(() => {
      for (const child of activeChildren) child.kill('SIGKILL')
    }, 2_000).unref()
  })
}

async function runCommand(
  command,
  args,
  { timeoutMs = 60_000, allowAfterCancellation = false } = {},
) {
  if (!allowAfterCancellation) cancellation.assertActive()
  const child = spawn(command, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      LANG: 'C',
      LC_ALL: 'C',
    },
  })
  return collectChild(child, timeoutMs)
}

function commandEvidence(result) {
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  }
}

function commandLifecycleEvidence(result) {
  return {
    status: result.status,
    signal: result.signal ?? null,
    stdout: result.stdout,
    stderr: result.stderr,
    overflow: result.overflow,
    timedOut: result.timedOut,
    spawnError: result.spawnError,
  }
}

function assertCommandSucceeded(result, code) {
  if (result.status !== 0 || result.signal !== null && result.signal !== undefined
      || result.overflow || result.timedOut || result.spawnError) {
    fixedFailure(code)
  }
}

async function resolveOfficialAddress() {
  const dns = await runCommand('/usr/sbin/scutil', ['--dns'])
  assertCommandSucceeded(dns, 'PHYSICAL_DNS_UNAVAILABLE')
  let resolver
  try {
    resolver = selectScopedIpv4Resolver(dns.stdout, PHYSICAL_INTERFACE)
  } catch {
    fixedFailure('PHYSICAL_DNS_UNAVAILABLE')
  }
  const answer = await runCommand('/usr/bin/dig', [
    '+time=5',
    '+tries=1',
    '+short',
    'swcdn.apple.com',
    `@${resolver}`,
    'A',
  ])
  assertCommandSucceeded(answer, 'PHYSICAL_DNS_UNAVAILABLE')
  try {
    return selectPublicIpv4Address(answer.stdout)
  } catch {
    fixedFailure('PHYSICAL_DNS_FAKE_IP')
  }
}

async function networkSnapshot({ allowAfterCancellation = false } = {}) {
  const [proxy, processes] = await Promise.all([
    runCommand('/usr/sbin/scutil', ['--proxy'], { allowAfterCancellation }),
    runCommand('/bin/ps', ['-axo', 'comm='], { allowAfterCancellation }),
  ])
  assertCommandSucceeded(proxy, 'NETWORK_SNAPSHOT_UNAVAILABLE')
  assertCommandSucceeded(processes, 'NETWORK_SNAPSHOT_UNAVAILABLE')
  const shadowrocketProcessCount = processes.stdout.split(/\r?\n/).filter(
    (line) => line.includes('/Applications/Shadowrocket.app/')
      || line.includes('/MacPacketTunnel.appex/'),
  ).length
  if (shadowrocketProcessCount < 2) fixedFailure('SHADOWROCKET_NOT_RUNNING')
  return Object.freeze({
    proxySha256: sha256(Buffer.from(proxy.stdout)),
    shadowrocketProcessCount,
  })
}

function observedInterfaces(nettopOutput) {
  return Object.freeze([
    ...new Set(nettopOutput.match(/\b(?:utun\d+|en\d+|lo0)\b/g) ?? []),
  ].sort())
}

async function observeCurl(args, failureCode, { allowAfterCancellation = false } = {}) {
  if (!allowAfterCancellation) cancellation.assertActive()
  const child = spawn('/usr/bin/curl', args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      LANG: 'C',
      LC_ALL: 'C',
    },
  })
  const curlResultPromise = collectChild(child, 45_000)
  await new Promise((resolve) => setTimeout(resolve, 250))
  const nettop = await runCommand('/usr/bin/nettop', [
    '-L',
    '7',
    '-s',
    '1',
    '-n',
    '-p',
    String(child.pid),
  ], { timeoutMs: 12_000, allowAfterCancellation })
  const curlResult = await curlResultPromise
  assertCommandSucceeded(curlResult, failureCode)
  return {
    interfaces: observedInterfaces(`${nettop.stdout}\n${nettop.stderr}`),
  }
}

async function runControlProbe(
  probeRoot,
  suffix,
  { allowAfterCancellation = false } = {},
) {
  const destination = path.join(probeRoot, `control-${suffix}.bin`)
  const observed = await observeCurl([
    '--silent',
    '--show-error',
    '--fail',
    '--connect-timeout',
    '5',
    '--max-time',
    '12',
    '--range',
    '0-15',
    '--limit-rate',
    '2',
    '--output',
    destination,
    'https://example.com',
  ], 'CONTROL_PROBE_TRANSFER_FAILED', { allowAfterCancellation })
  const controlStat = await lstat(destination)
  if (!controlStat.isFile() || controlStat.isSymbolicLink() || controlStat.size !== 16) {
    fixedFailure('CONTROL_PROBE_INVALID')
  }
  if (observed.interfaces.length !== 1) fixedFailure('CONTROL_INTERFACE_AMBIGUOUS')
  return observed.interfaces[0].startsWith('utun') ? 'tunnel' : 'physical'
}

async function runTargetProbe(probeRoot, resolvedAddress) {
  const destination = path.join(probeRoot, 'package-probe.bin')
  const headerPath = path.join(probeRoot, 'package-probe.headers')
  const args = buildRangeCurlArguments({
    interfaceName: PHYSICAL_INTERFACE,
    resolvedAddress,
    range: { start: 0, end: VENTURA_INSTALLER_PRODUCT.boundedProbeBytes - 1 },
    destination,
    headerPath,
  })
  args.splice(-1, 0, '--write-out', '%{json}')
  const transfer = await runCommand('/usr/bin/curl', args, { timeoutMs: 45_000 })
  assertCommandSucceeded(transfer, 'TARGET_PROBE_TRANSFER_FAILED')
  const headers = parseRangeResponseHeaders(await readFile(headerPath, 'utf8'))
  const probeStat = await lstat(destination)
  const ifconfig = await runCommand('/sbin/ifconfig', [PHYSICAL_INTERFACE])
  assertCommandSucceeded(ifconfig, 'PHYSICAL_INTERFACE_ADDRESS_UNAVAILABLE')
  const physicalAddress = /\n\s*inet\s+(\d+\.\d+\.\d+\.\d+)/.exec(ifconfig.stdout)?.[1]
  let socket
  try {
    socket = validatePhysicalSocketMetadata(JSON.parse(transfer.stdout), {
      physicalAddress,
    })
  } catch {
    fixedFailure('PHYSICAL_INTERFACE_PROBE_INVALID')
  }
  if (probeStat.size !== VENTURA_INSTALLER_PRODUCT.boundedProbeBytes
      || headers.contentLength !== VENTURA_INSTALLER_PRODUCT.boundedProbeBytes
      || headers.contentRange
        !== `bytes 0-${VENTURA_INSTALLER_PRODUCT.boundedProbeBytes - 1}/${VENTURA_INSTALLER_PRODUCT.packageBytes}`) {
    fixedFailure('PHYSICAL_INTERFACE_PROBE_INVALID')
  }
  const boundedProbeSha256 = await sha256File(destination)
  if (boundedProbeSha256 !== VENTURA_INSTALLER_PRODUCT.boundedProbeSha256) {
    fixedFailure('PHYSICAL_INTERFACE_PROBE_INVALID')
  }
  return Object.freeze({
    bytes: probeStat.size,
    sha256: boundedProbeSha256,
    interfaceClassification: socket.interfaceClassification,
  })
}

async function runBoundedProbe() {
  const probeRoot = path.join(SCRATCH_ROOT, 'probe')
  await mkdir(probeRoot, { recursive: true, mode: 0o700 })
  const rootStat = await lstat(probeRoot)
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    fixedFailure('PROBE_ROOT_UNSAFE')
  }
  const before = await networkSnapshot()
  let primaryError = null
  let evidence
  let controlBefore = null
  try {
    const resolvedAddress = await resolveOfficialAddress()
    controlBefore = await runControlProbe(probeRoot, 'before')
    const target = await runTargetProbe(probeRoot, resolvedAddress)
    evidence = {
      target,
      controlClassification: controlBefore,
      baseline: before,
    }
  } catch (error) {
    primaryError = error
  }
  if (controlBefore !== null) {
    try {
      const controlAfter = await runControlProbe(probeRoot, 'after')
      if (controlBefore !== controlAfter) fixedFailure('CONTROL_TRAFFIC_CHANGED')
    } catch (error) {
      primaryError ??= error
    }
  }
  let after
  try {
    after = await networkSnapshot()
  } catch (error) {
    primaryError ??= error
  } finally {
    await rm(probeRoot, { recursive: true, force: true })
  }
  const restored = after !== undefined
    && before.proxySha256 === after.proxySha256
    && before.shadowrocketProcessCount === after.shadowrocketProcessCount
  if (!restored) fixedFailure('NETWORK_STATE_RESTORATION_FAILED', false)
  if (primaryError) throw primaryError
  return Object.freeze({
    ...evidence,
    temporaryNetworkStateRestored: true,
  })
}

async function verifyNetworkPostflight(probe) {
  const postflightRoot = path.join(SCRATCH_ROOT, 'network-postflight')
  let restored = false
  try {
    await mkdir(postflightRoot, { recursive: true, mode: 0o700 })
    restored = await evaluateNetworkPostflight({
      baseline: probe.baseline,
      controlClassification: probe.controlClassification,
      runControlProbe: () => runControlProbe(postflightRoot, 'final', {
        allowAfterCancellation: true,
      }),
      networkSnapshot: () => networkSnapshot({ allowAfterCancellation: true }),
    })
  } catch {
    restored = false
  } finally {
    await rm(postflightRoot, { recursive: true, force: true })
  }
  if (!restored) {
    fixedFailure('NETWORK_STATE_RESTORATION_FAILED', false)
  }
}

async function downloadIntegrityData(resolvedAddress) {
  const finalPath = path.join(SCRATCH_ROOT, 'InstallAssistant.pkg.integrityDataV1')
  const partialPath = `${finalPath}.part`
  const headersPath = `${finalPath}.headers`
  await rm(partialPath, { force: true })
  await rm(headersPath, { force: true })
  try {
    const result = await runCommand('/usr/bin/curl', [
      '--silent',
      '--show-error',
      '--fail',
      '--noproxy',
      '*',
      '--interface',
      PHYSICAL_INTERFACE,
      '--resolve',
      `swcdn.apple.com:443:${resolvedAddress}`,
      '--proto',
      '=https',
      '--connect-timeout',
      '15',
      '--max-time',
      '60',
      '--dump-header',
      headersPath,
      '--output',
      partialPath,
      VENTURA_INSTALLER_PRODUCT.integrityDataUrl,
    ], { timeoutMs: 75_000 })
    assertCommandSucceeded(result, 'INTEGRITY_DATA_TRANSFER_FAILED')
    const integrityStat = await lstat(partialPath)
    const headers = await readFile(headersPath, 'utf8')
    const statusLines = headers.match(/^HTTP\/\S+\s+\d{3}.*$/gim) ?? []
    const contentLength = Number(
      /^content-length:\s*(\d+)\s*$/im.exec(headers)?.[1],
    )
    if (statusLines.length !== 1 || !/\s200(?:\s|$)/.test(statusLines[0])
        || integrityStat.size !== VENTURA_INSTALLER_PRODUCT.integrityDataBytes
        || contentLength !== VENTURA_INSTALLER_PRODUCT.integrityDataBytes) {
      fixedFailure('INTEGRITY_DATA_RESPONSE_INVALID')
    }
    await rename(partialPath, finalPath)
    return readFile(finalPath)
  } finally {
    await rm(partialPath, { force: true })
    await rm(headersPath, { force: true })
  }
}

function systemAdapter() {
  return {
    checkPackageSignature: async (packagePath) => commandEvidence(
      await runCommand('/usr/sbin/pkgutil', ['--check-signature', packagePath], {
        timeoutMs: 120_000,
      }),
    ),
    codesignVerify: async (appPath) => commandLifecycleEvidence(
      await runCommand('/usr/bin/codesign', [
        '--verify',
        '--deep',
        '--strict',
        '--verbose=2',
        appPath,
      ], { timeoutMs: 300_000 }),
    ),
    codesignVerifyFile: async (filePath) => commandLifecycleEvidence(
      await runCommand('/usr/bin/codesign', [
        '--verify',
        '--strict',
        '--verbose=2',
        filePath,
      ], { timeoutMs: 120_000 }),
    ),
    codesignDisplay: async (appPath) => commandLifecycleEvidence(
      await runCommand('/usr/bin/codesign', ['-d', '--verbose=4', appPath]),
    ),
    hdiutilVerify: async (dmgPath) => commandLifecycleEvidence(
      await runCommand('/usr/bin/hdiutil', ['verify', dmgPath], {
        timeoutMs: 1_800_000,
      }),
    ),
    architectures: async (filePath) => commandLifecycleEvidence(
      await runCommand('/usr/bin/lipo', ['-archs', filePath]),
    ),
    readMobileAssetCatalog: async (dmgPath) => {
      const probeRoot = await mkdtemp(path.join(os.tmpdir(), 'icon-ventura-catalog-'))
      const mountPoint = path.join(probeRoot, 'mount')
      await mkdir(mountPoint, { mode: 0o700 })
      let attached = false
      let detachFailed = false
      try {
        const attach = await runCommand('/usr/bin/hdiutil', [
          'attach',
          '-readonly',
          '-nobrowse',
          '-mountpoint',
          mountPoint,
          dmgPath,
        ], { timeoutMs: 1_800_000 })
        assertCommandSucceeded(attach, 'MOBILE_ASSET_CATALOG_INVALID')
        attached = true
        const catalogPath = path.join(
          mountPoint,
          'com_apple_MobileAsset_MacSoftwareUpdate',
          'com_apple_MobileAsset_MacSoftwareUpdate.xml',
        )
        const bytes = await readFile(catalogPath)
        const records = []
        for (let index = 0; index < 128; index += 1) {
          const [version, build] = await Promise.all([
            runCommand('/usr/bin/plutil', [
              '-extract',
              `Assets.${index}.OSVersion`,
              'raw',
              '-o',
              '-',
              catalogPath,
            ]),
            runCommand('/usr/bin/plutil', [
              '-extract',
              `Assets.${index}.Build`,
              'raw',
              '-o',
              '-',
              catalogPath,
            ]),
          ])
          if (version.status !== 0 && build.status !== 0
              && version.signal === null && build.signal === null
              && !version.overflow && !build.overflow
              && !version.timedOut && !build.timedOut
              && !version.spawnError && !build.spawnError) {
            break
          }
          assertCommandSucceeded(version, 'MOBILE_ASSET_CATALOG_INVALID')
          assertCommandSucceeded(build, 'MOBILE_ASSET_CATALOG_INVALID')
          records.push({
            version: version.stdout.trim(),
            build: build.stdout.trim(),
          })
        }
        return { bytes, records }
      } finally {
        if (attached) {
          const detach = await runCommand('/usr/bin/hdiutil', [
            'detach',
            mountPoint,
          ], { timeoutMs: 120_000, allowAfterCancellation: true })
          detachFailed = detach.status !== 0 || detach.signal !== null
            || detach.overflow || detach.timedOut || detach.spawnError
        }
        await rm(probeRoot, { recursive: true, force: true })
        if (detachFailed) fixedFailure('MOBILE_ASSET_CATALOG_INVALID')
      }
    },
  }
}

async function fetchRangeWithCurl({ range, destination }, resolvedAddress, probe) {
  if (!probe.temporaryNetworkStateRestored
      || probe.target.interfaceClassification !== 'physical') {
    fixedFailure('PHYSICAL_INTERFACE_PROBE_REQUIRED')
  }
  const headerPath = `${destination}.headers`
  try {
    const result = await runCommand('/usr/bin/curl', buildRangeCurlArguments({
      interfaceName: PHYSICAL_INTERFACE,
      resolvedAddress,
      range,
      destination,
      headerPath,
    }), { timeoutMs: 620_000 })
    if (cancellation.signal !== null || result.status !== 0 || result.overflow
        || result.timedOut || result.spawnError) {
      fixedFailure(cancellation.signal === null
        ? 'RANGE_TRANSFER_INTERRUPTED'
        : 'TRANSFER_CANCELLED')
    }
    const headers = parseRangeResponseHeaders(await readFile(headerPath, 'utf8'))
    process.stderr.write(`${JSON.stringify({
      event: 'range-received',
      range: range.index + 1,
    })}\n`)
    return {
      ...headers,
      finalUrl: VENTURA_INSTALLER_PRODUCT.packageUrl,
      redirected: false,
      interfaceClassification: 'physical',
    }
  } finally {
    await rm(headerPath, { force: true })
  }
}

async function ensureDestinationAbsent() {
  try {
    await lstat(DESTINATION_APP)
    fixedFailure('DESTINATION_APP_ALREADY_EXISTS')
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
}

async function destinationExists() {
  try {
    await lstat(DESTINATION_APP)
    return true
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw error
  }
}

async function persistJson(filePath, value) {
  const temporaryPath = `${filePath}.next`
  await rm(temporaryPath, { force: true })
  await writeFile(temporaryPath, `${JSON.stringify(value)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
    flag: 'wx',
  })
  await rename(temporaryPath, filePath)
}

const materializationStatePath = path.join(SCRATCH_ROOT, 'materialization-state.json')

function materializationState(status, packageSha256) {
  return {
    schemaVersion: 1,
    productId: VENTURA_INSTALLER_PRODUCT.productId,
    packageSha256,
    status,
  }
}

async function readMatchingMaterializationState(packageSha256) {
  try {
    const value = JSON.parse(await readFile(materializationStatePath, 'utf8'))
    if (JSON.stringify(Object.keys(value).sort())
          !== JSON.stringify(['packageSha256', 'productId', 'schemaVersion', 'status'])
        || value.schemaVersion !== 1
        || value.productId !== VENTURA_INSTALLER_PRODUCT.productId
        || value.packageSha256 !== packageSha256
        || !['attempting', 'partial'].includes(value.status)) {
      return null
    }
    return value
  } catch {
    return null
  }
}

async function materialize(packagePath, packageEvidence, integrity) {
  cancellation.assertActive()
  const verifiedPackage = await verifyPackageForMaterialization({
    packagePath,
    expectedBytes: VENTURA_INSTALLER_PRODUCT.packageBytes,
    expectedSha256: packageEvidence.sha256,
    integrity,
    expectedCatalogTocDigestChecksum:
      VENTURA_INSTALLER_PRODUCT.catalogTocDigestChecksum,
    system: systemAdapter(),
    assertActive: () => cancellation.assertActive(),
  })
  cancellation.assertActive()
  const existingDestination = await destinationExists()
  if (existingDestination) {
    if (await readMatchingMaterializationState(verifiedPackage.sha256) === null) {
      fixedFailure('DESTINATION_APP_ALREADY_EXISTS')
    }
  } else {
    await persistJson(
      materializationStatePath,
      materializationState('attempting', verifiedPackage.sha256),
    )
    const install = await runCommand('/usr/sbin/installer', [
      '-pkg',
      packagePath,
      '-target',
      '/',
    ], { timeoutMs: 1_800_000 })
    const createdDestination = await destinationExists()
    if (cancellation.signal !== null) {
      if (createdDestination) {
        await persistJson(
          materializationStatePath,
          materializationState('partial', verifiedPackage.sha256),
        )
      } else {
        await rm(materializationStatePath, { force: true })
      }
      fixedFailure('TRANSFER_CANCELLED')
    }
    if (install.status !== 0 || install.overflow || install.timedOut || install.spawnError) {
      const normalized = `${install.stdout}\n${install.stderr}`
      if (createdDestination) {
        await persistJson(
          materializationStatePath,
          materializationState('partial', verifiedPackage.sha256),
        )
        fixedFailure('MATERIALIZATION_PARTIAL_APP_PRESENT')
      }
      await rm(materializationStatePath, { force: true })
      if (/authoriz|permission|privilege|root/i.test(normalized)) {
        fixedFailure('MATERIALIZATION_PERMISSION_REQUIRED')
      }
      fixedFailure('MATERIALIZATION_FAILED')
    }
  }
  let accepted
  try {
    accepted = await verifyVenturaInstallerAcceptance({
      appPath: DESTINATION_APP,
      packagePath,
      integrity,
      system: systemAdapter(),
      assertActive: () => cancellation.assertActive(),
    })
  } catch {
    if (await destinationExists()) {
      await persistJson(
        materializationStatePath,
        materializationState('partial', verifiedPackage.sha256),
      )
      fixedFailure('MATERIALIZATION_PARTIAL_APP_PRESENT')
    }
    await rm(materializationStatePath, { force: true })
    fixedFailure('MATERIALIZATION_FAILED')
  }
  cancellation.assertActive()
  return accepted
}

function successfulResult(identity, materialized) {
  return {
    schemaVersion: 1,
    status: 'passed',
    productId: identity.productId,
    version: identity.version,
    build: identity.build,
    package: {
      bytes: materialized.package.bytes,
      sha256: materialized.package.sha256,
      signature: materialized.package.signature,
      packageUrl: VENTURA_INSTALLER_PRODUCT.packageUrl,
      integrityDataUrl: VENTURA_INSTALLER_PRODUCT.integrityDataUrl,
      catalogTocDigestChecksum: identity.catalogTocDigestChecksum,
      integrityDataSha256: identity.integrityDataSha256,
      verifiedIntegrityChunks: materialized.verifiedIntegrityChunks,
    },
    app: materialized.app,
    network: {
      physicalInterfaceProbe: 'passed',
      boundedProbeBytes: VENTURA_INSTALLER_PRODUCT.boundedProbeBytes,
      boundedProbeSha256: VENTURA_INSTALLER_PRODUCT.boundedProbeSha256,
      unrelatedControlTraffic: 'unchanged',
      temporaryNetworkStateRestored: true,
    },
    privacy: {
      personalNetworkIdentifiersRetained: false,
      rawNetworkLogsRetained: false,
      unrelatedTrafficContentsRetained: false,
    },
  }
}

async function persistSuccessAndCleanTransfer(result) {
  await commitSuccessfulResult({
    result,
    assertActive: () => cancellation.assertActive(),
    enterCommit: () => {
      successCommitStarted = true
    },
    persistResult: (value) => persistJson(path.join(SCRATCH_ROOT, 'result.json'), value),
    cleanupTransfer: async () => {
      await rm(path.join(SCRATCH_ROOT, 'ranges'), { recursive: true, force: true })
      await rm(path.join(SCRATCH_ROOT, 'InstallAssistant.pkg.integrityDataV1'), { force: true })
      await rm(path.join(SCRATCH_ROOT, 'InstallAssistant.pkg'), { force: true })
      await rm(path.join(SCRATCH_ROOT, 'package-result.json'), { force: true })
      await rm(materializationStatePath, { force: true })
    },
  })
}

async function runAcquisition() {
  return runInstallerAcceptanceWorkflow({
    probe: async () => {
      await ensureDestinationAbsent()
      await mkdir(path.join(SCRATCH_ROOT, 'ranges'), { recursive: true, mode: 0o700 })
      return runBoundedProbe()
    },
    acquire: async (probe) => {
      const resolvedAddress = await resolveOfficialAddress()
      const integrityBytes = await downloadIntegrityData(resolvedAddress)
      const integrity = parseIntegrityDataV1(integrityBytes, {
        expectedPackageBytes: VENTURA_INSTALLER_PRODUCT.packageBytes,
      })
      const identity = createObjectIdentity(VENTURA_INSTALLER_PRODUCT, integrity)
      const ranges = createRangePlan(integrity.chunks, RANGE_BYTES)
      const rangesRoot = path.join(SCRATCH_ROOT, 'ranges')
      const packagePath = path.join(SCRATCH_ROOT, 'InstallAssistant.pkg')
      const checkpoint = await acquireRanges({
        scratchDirectory: rangesRoot,
        identity,
        ranges,
        fetchRange: (request) => fetchRangeWithCurl(request, resolvedAddress, probe),
      })
      const packageEvidence = await assembleVerifiedPackage({
        scratchDirectory: rangesRoot,
        outputPath: packagePath,
        identity,
        integrity,
        ranges,
        assertActive: () => cancellation.assertActive(),
      })
      return {
        identity,
        integrity,
        checkpoint,
        packageEvidence,
        packagePath,
      }
    },
    postflight: (probe) => verifyNetworkPostflight(probe),
    materialize: async (acquired) => {
      const packageResult = {
        schemaVersion: 1,
        objectIdentity: acquired.identity,
        package: acquired.packageEvidence,
        acceptedRangeCount: acquired.checkpoint.acceptedRanges.length,
        physicalInterfaceProbe: 'passed',
        unrelatedControlTraffic: 'unchanged',
        temporaryNetworkStateRestored: true,
      }
      await persistJson(path.join(SCRATCH_ROOT, 'package-result.json'), packageResult)
      return materialize(
        acquired.packagePath,
        acquired.packageEvidence,
        acquired.integrity,
      )
    },
    createResult: ({ acquired, materialized }) => successfulResult(acquired.identity, {
      ...materialized,
      verifiedIntegrityChunks: acquired.integrity.chunks.length,
    }),
    commit: (result) => persistSuccessAndCleanTransfer(result),
  })
}

async function readRetainedIntegrity() {
  const integrityBytes = await readFile(
    path.join(SCRATCH_ROOT, 'InstallAssistant.pkg.integrityDataV1'),
  )
  if (integrityBytes.length !== VENTURA_INSTALLER_PRODUCT.integrityDataBytes) {
    fixedFailure('PACKAGE_RESULT_INVALID')
  }
  let integrity
  try {
    integrity = parseIntegrityDataV1(integrityBytes, {
      expectedPackageBytes: VENTURA_INSTALLER_PRODUCT.packageBytes,
    })
  } catch {
    fixedFailure('PACKAGE_RESULT_INVALID')
  }
  return integrity
}

async function resumeMaterialization() {
  const packagePath = path.join(SCRATCH_ROOT, 'InstallAssistant.pkg')
  const integrity = await readRetainedIntegrity()
  const identity = createObjectIdentity(VENTURA_INSTALLER_PRODUCT, integrity)
  const ranges = createRangePlan(integrity.chunks, RANGE_BYTES)
  const packageResult = JSON.parse(
    await readFile(path.join(SCRATCH_ROOT, 'package-result.json'), 'utf8'),
  )
  try {
    validatePackageResultForResume(packageResult, {
      identity,
      integrity,
      expectedRangeCount: ranges.length,
    })
  } catch {
    fixedFailure('PACKAGE_RESULT_INVALID')
  }
  const materialized = await materialize(packagePath, packageResult.package, integrity)
  const result = successfulResult(identity, {
    ...materialized,
    verifiedIntegrityChunks: packageResult.package.verifiedIntegrityChunks,
  })
  await persistSuccessAndCleanTransfer(result)
  return result
}

async function runReadOnlyVerification() {
  const packagePath = path.join(SCRATCH_ROOT, 'InstallAssistant.pkg')
  const integrity = await readRetainedIntegrity()
  let accepted
  try {
    accepted = await verifyVenturaInstallerAcceptance({
      appPath: DESTINATION_APP,
      packagePath,
      integrity,
      system: systemAdapter(),
      assertActive: () => cancellation.assertActive(),
    })
  } catch {
    fixedFailure('INSTALLER_ACCEPTANCE_FAILED')
  }
  return {
    schemaVersion: 1,
    status: 'passed',
    operation: 'read-only-verification',
    productId: VENTURA_INSTALLER_PRODUCT.productId,
    version: VENTURA_INSTALLER_PRODUCT.version,
    build: VENTURA_INSTALLER_PRODUCT.build,
    package: accepted.package,
    app: accepted.app,
  }
}

async function cleanupScratch() {
  if (SCRATCH_ROOT !== path.join(
    os.homedir(),
    'Library',
    'Caches',
    'com.namooca.icon',
    'ventura-installer-093-22004',
  )) {
    fixedFailure('CLEANUP_ROOT_INVALID')
  }
  try {
    const rootStat = await lstat(SCRATCH_ROOT)
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) fixedFailure('CLEANUP_ROOT_INVALID')
    await rm(SCRATCH_ROOT, { recursive: true, force: true })
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  return {
    schemaVersion: 1,
    status: 'cleaned',
    temporaryNetworkStateRestored: true,
  }
}

async function main() {
  const [command, ...extra] = process.argv.slice(2)
  if (command === '--help' && extra.length === 0) {
    process.stdout.write(HELP)
    return
  }
  if (extra.length !== 0
      || !['probe', 'run', 'materialize', 'verify', 'cleanup'].includes(command)) {
    fixedFailure('INVALID_INVOCATION')
  }
  let result
  if (command === 'probe') {
    await mkdir(SCRATCH_ROOT, { recursive: true, mode: 0o700 })
    const probe = await runBoundedProbe()
    result = {
      schemaVersion: 1,
      status: 'passed',
      productId: VENTURA_INSTALLER_PRODUCT.productId,
      packageBytes: VENTURA_INSTALLER_PRODUCT.packageBytes,
      boundedProbeBytes: probe.target.bytes,
      boundedProbeSha256: probe.target.sha256,
      physicalInterface: true,
      tunnelInterface: false,
      unrelatedControlTraffic: 'unchanged',
      temporaryNetworkStateRestored: true,
    }
  } else if (command === 'run') {
    result = await runAcquisition()
  } else if (command === 'materialize') {
    result = await resumeMaterialization()
  } else if (command === 'verify') {
    result = await runReadOnlyVerification()
  } else {
    result = await cleanupScratch()
  }
  if (!successCommitStarted) cancellation.assertActive()
  process.stdout.write(`${JSON.stringify(result)}\n`)
}

try {
  await main()
} catch (error) {
  const code = error instanceof AcquisitionError ? error.code : 'ACQUISITION_FAILED'
  const temporaryNetworkStateRestored = error instanceof AcquisitionError
    ? error.temporaryNetworkStateRestored
    : true
  process.stderr.write(`${JSON.stringify({
    schemaVersion: 1,
    status: 'failed',
    code,
    temporaryNetworkStateRestored,
  })}\n`)
  process.exitCode = 1
}
