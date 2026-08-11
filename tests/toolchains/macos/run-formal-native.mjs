import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, lstat, mkdtemp, readFile, readdir, realpath, rmdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import {
  FORMAL_MACOS_FILES,
  FORMAL_MACOS_PROJECT_FILES,
  formalSha256,
  resolveFormalPreparedPaths,
  validateFormalMacosBinding,
  validateFormalMacosDelivery,
  validateFormalPreparedReceipt,
} from './formal-contracts.mjs'
import {
  consumeFrozenMacosProject,
  freezeInjectedMacosProject,
  verifyInjectedMacosProject,
} from './project.mjs'
import {
  DEFAULT_EXPECTED_TOOLCHAIN_IDENTITY,
  inspectMacosAppIconRenditions,
  nativeBuildCommand,
  sanitizedToolchainProbeEvidence,
  successfulVersionText,
  toolchainIdentityMismatches,
  verifyBuildLog,
} from './xcode-verifier.mjs'

let repositoryRoot
let temporaryRootArgument
let untrustedTemporaryRoot
let commandArguments = []
let startedAt
let temporaryRoot
let terminalContext
let attempt
let recordedToolchainVersions
let timeoutMs
let expectedCommit
let expectedTree
let expectedPreparedReceiptSha256
let expectedBinding
let expectedToolchainIdentity
let executionEnvironment
let phase = 'terminal-bootstrap'

const commandMaxBuffer = 67_108_864
const terminalReceiptFileName = 'formal-native-result.json'
const terminalRootPrefix = 'icon-issue123-formal-native-terminal.'
const xcodeSelectPath = '/usr/bin/xcode-select'
const xcrunPath = '/usr/bin/xcrun'
const plutilPath = '/usr/bin/plutil'

function fail(message) {
  throw new Error(`macos.formal-native.NON_PASS: ${message}`)
}

function requiredArgument(flag) {
  const indexes = commandArguments.flatMap((value, index) => value === flag ? [index] : [])
  if (indexes.length !== 1 || !commandArguments[indexes[0] + 1]) fail(`expected exactly one ${flag} value.`)
  return commandArguments[indexes[0] + 1]
}

function requiredGitIdentity(flag) {
  const value = requiredArgument(flag)
  if (!/^[a-f0-9]{40}$/.test(value)) fail(`${flag} is not a full Git object identity.`)
  return value
}

function requiredSha256(flag) {
  const value = requiredArgument(flag)
  if (!/^[a-f0-9]{64}$/.test(value)) fail(`${flag} is not a SHA-256 digest.`)
  return value
}

function requiredAbsolutePath(flag) {
  const value = requiredArgument(flag)
  if (!path.isAbsolute(value) || path.normalize(value) !== value) fail(`${flag} is not a normalized absolute path.`)
  return value
}

function parseJson(value, label) {
  try {
    return JSON.parse(value)
  } catch {
    fail(`${label} is not valid JSON.`)
  }
}

function configureExpectedEnvelope() {
  timeoutMs = Number(requiredArgument('--timeout-ms'))
  if (!Number.isInteger(timeoutMs) || timeoutMs < 60_000 || timeoutMs > 900_000) {
    fail('expected a 60000-900000ms timeout.')
  }
  expectedCommit = requiredGitIdentity('--expected-source-commit')
  expectedTree = requiredGitIdentity('--expected-source-tree')
  expectedPreparedReceiptSha256 = requiredSha256('--expected-prepared-receipt-sha256')
  expectedBinding = parseJson(requiredArgument('--expected-binding-json'), 'expected binding')
  expectedToolchainIdentity = Object.freeze({
    ...DEFAULT_EXPECTED_TOOLCHAIN_IDENTITY,
    developerDir: requiredAbsolutePath('--expected-developer-dir'),
    xcodebuildPath: requiredAbsolutePath('--expected-xcodebuild-path'),
    actoolPath: requiredAbsolutePath('--expected-actool-path'),
    assetutilPath: requiredAbsolutePath('--expected-assetutil-path'),
    swiftcPath: requiredAbsolutePath('--expected-swiftc-path'),
    clangPath: requiredAbsolutePath('--expected-clang-path'),
  })
  executionEnvironment = Object.freeze({ ...process.env, DEVELOPER_DIR: expectedToolchainIdentity.developerDir })
}

function sanitize(value) {
  let sanitized = String(value ?? '')
  for (const [sensitive, placeholder] of [
    [temporaryRoot, '<FORMAL_NATIVE_TEMP_ROOT>'],
    [untrustedTemporaryRoot, '<UNTRUSTED_FORMAL_NATIVE_ROOT>'],
    [repositoryRoot, '<REPOSITORY_ROOT>'],
  ]) {
    if (sensitive) sanitized = sanitized.split(sensitive).join(placeholder)
  }
  try {
    const userHome = os.homedir()
    if (userHome) sanitized = sanitized.split(userHome).join('<USER_HOME>')
  } catch {
    // A missing home directory must not bypass terminal receipt persistence.
  }
  return sanitized
}

function sanitizedReceiptValue(value) {
  if (typeof value === 'string') return sanitize(value)
  if (Array.isArray(value)) return Object.freeze(value.map(sanitizedReceiptValue))
  if (value && typeof value === 'object') {
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key,
      sanitizedReceiptValue(item),
    ])))
  }
  return value
}

function normalizedCommandResult(command, args, result, durationMs) {
  return Object.freeze({
    command,
    args: Object.freeze([...args]),
    exitCode: result.status,
    signal: result.signal,
    timedOut: result.error?.code === 'ETIMEDOUT',
    durationMs,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error ? String(result.error.message) : undefined,
  })
}

function execute(command, args, timeout, childOptions = {}) {
  const started = Date.now()
  const result = spawnSync(command, args, {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout,
    killSignal: 'SIGTERM',
    maxBuffer: commandMaxBuffer,
    env: executionEnvironment,
    stdio: ['ignore', 'pipe', 'pipe'],
    ...childOptions,
  })
  return { raw: result, normalized: normalizedCommandResult(command, args, result, Date.now() - started) }
}

function runCommand(command, args, timeout = 30_000) {
  return execute(command, args, timeout).normalized
}

function requirePassed(result, label) {
  const diagnostics = `${result.stdout ?? ''}\n${result.stderr ?? ''}`
  if (
    result.timedOut
    || result.signal
    || result.exitCode !== 0
    || result.error
    || /(^|\n).*\b(?:warning|error):/i.test(diagnostics)
  ) fail(`${label} failed, timed out, or returned an unknown outcome.`)
  return result.stdout.trim()
}

function requireSuccessfulIdentity(result, label) {
  requirePassed(result, label)
  return successfulVersionText(result)
}

function git(...args) {
  return requirePassed(runCommand('git', args), `git ${args.join(' ')}`)
}

async function hashFile(filePath) {
  return formalSha256(await readFile(filePath))
}

async function hashDirectory(root) {
  const hash = createHash('sha256')
  async function visit(relativeDirectory) {
    const entries = await readdir(path.join(root, relativeDirectory), { withFileTypes: true })
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      const relativePath = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name
      const absolutePath = path.join(root, relativePath)
      const stats = await lstat(absolutePath)
      if (stats.isSymbolicLink()) fail(`evidence directory contains symlink ${relativePath}.`)
      if (stats.isDirectory()) await visit(relativePath)
      else if (stats.isFile()) {
        hash.update(relativePath)
        hash.update('\0')
        hash.update(await readFile(absolutePath))
        hash.update('\0')
      } else fail(`evidence directory contains special entry ${relativePath}.`)
    }
  }
  await visit('')
  return hash.digest('hex')
}

async function readMaterializedFiles(root) {
  return Object.fromEntries(await Promise.all(FORMAL_MACOS_FILES.map(async ({ path: relativePath }) => [
    relativePath,
    await readFile(path.join(root, relativePath)),
  ])))
}

async function requirePreparedRoot(argument) {
  if (!argument || !path.isAbsolute(argument) || !path.basename(argument).startsWith('icon-issue123-formal-native.')) {
    fail('expected the reserved absolute formal native root.')
  }
  untrustedTemporaryRoot = argument
  let stats
  try {
    stats = await lstat(argument)
  } catch {
    fail('temporary root is not an existing readable directory.')
  }
  if (!stats.isDirectory() || stats.isSymbolicLink()) fail('temporary root is not a real canonical directory.')
  const resolved = await realpath(argument)
  if (resolved !== argument) fail('temporary root is not a real canonical directory.')
  return resolved
}

async function establishTerminalContext() {
  const root = await mkdtemp(path.join(os.tmpdir(), terminalRootPrefix))
  await chmod(root, 0o700)
  terminalContext = Object.freeze({
    root,
    receiptPath: path.join(root, terminalReceiptFileName),
    evidence: path.join(root, terminalReceiptFileName),
  })
  phase = 'argument-preflight'
}

async function adoptPreparedRoot(root) {
  try {
    await lstat(path.join(root, terminalReceiptFileName))
    fail('prepared root already has terminal receipt.')
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  await rmdir(terminalContext.root)
  temporaryRoot = root
  terminalContext = Object.freeze({
    root,
    receiptPath: path.join(root, terminalReceiptFileName),
    evidence: `<FORMAL_NATIVE_TEMP_ROOT>/${terminalReceiptFileName}`,
  })
}

async function verifySource(prepared) {
  const sourceCommit = git('rev-parse', 'HEAD')
  const sourceTree = git('rev-parse', 'HEAD^{tree}')
  const binding = validateFormalMacosBinding({
    ...prepared.binding,
    sourceCommit,
    sourceTree,
    expectedSourceCommit: expectedCommit,
    expectedSourceTree: expectedTree,
  })
  for (const source of prepared.binding.sourceFiles ?? []) {
    if (
      await hashFile(path.join(repositoryRoot, source.path)) !== source.sha256
      || git('rev-parse', `HEAD:${source.path}`) !== source.gitBlob
    ) fail(`bound source identity changed for ${source.path}.`)
  }
  return binding
}

async function finish(status, details, exitCode) {
  const endedAt = new Date()
  const effectiveStartedAt = startedAt ?? endedAt
  const result = sanitizedReceiptValue({
    schemaVersion: 1,
    status,
    exitCode,
    startedAt: effectiveStartedAt.toISOString(),
    endedAt: endedAt.toISOString(),
    durationMs: endedAt.getTime() - effectiveStartedAt.getTime(),
    ...(attempt ? { attempt } : {}),
    ...details,
  })
  await writeFile(terminalContext.receiptPath, `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx' })
  process.exitCode = exitCode
  process.stdout.write(`${JSON.stringify(sanitizedReceiptValue({
    status,
    durationMs: result.durationMs,
    phase: details.phase,
    evidence: terminalContext.evidence,
  }))}\n`)
}

async function closeTerminalFailure(error) {
  try {
    await finish('NON_PASS', {
      phase,
      error: sanitize(error instanceof Error ? error.message : String(error ?? 'unknown failure')),
      ...(recordedToolchainVersions ? { versions: recordedToolchainVersions } : {}),
    }, 1)
  } catch (receiptError) {
    process.exitCode = 1
    process.stderr.write(`${JSON.stringify(sanitizedReceiptValue({
      status: 'NON_PASS',
      phase,
      error: receiptError instanceof Error ? receiptError.message : String(receiptError),
    }))}\n`)
  }
}

async function main() {
  startedAt = new Date()
  await establishTerminalContext()
  repositoryRoot = process.cwd()
  ;[temporaryRootArgument, ...commandArguments] = process.argv.slice(2)
  const preparedRoot = await requirePreparedRoot(temporaryRootArgument)
  await adoptPreparedRoot(preparedRoot)
  configureExpectedEnvelope()

  phase = 'prepared-evidence'
  const preparedBytes = await readFile(path.join(temporaryRoot, 'formal-prepared.json'))
  const prepared = validateFormalPreparedReceipt({
    bytes: preparedBytes,
    expected: {
      sha256: expectedPreparedReceiptSha256,
      source: { commit: expectedCommit, tree: expectedTree },
      binding: expectedBinding,
    },
  })
  const preparedPaths = await resolveFormalPreparedPaths({ root: temporaryRoot, prepared })
  const binding = await verifySource(prepared)
  await verifyInjectedMacosProject(preparedPaths.project, {
    expectedProjectFiles: prepared.project.files,
    expectedInjectedFiles: prepared.injection.injectedFiles,
  }, FORMAL_MACOS_PROJECT_FILES)
  const report = parseJson(await readFile(preparedPaths.doctor, 'utf8'), 'Doctor evidence')
  const materializedFiles = await readMaterializedFiles(preparedPaths.materialized)
  const verifiedMaterialization = await validateFormalMacosDelivery({ files: materializedFiles, report, binding })
  if (
    verifiedMaterialization.manifestIdentity !== prepared.delivery.manifestIdentity
    || await hashFile(preparedPaths.delivery) !== prepared.delivery.zipSha256
    || await hashFile(preparedPaths.doctor) !== prepared.delivery.doctorSha256
  ) fail('prepared formal product evidence changed before native execution.')

  const frozenProject = await freezeInjectedMacosProject({
    sourceRoot: preparedPaths.project,
    frozenRoot: path.join(temporaryRoot, 'project-frozen'),
    expectedProjectFiles: prepared.project.files,
    expectedInjectedFiles: prepared.injection.injectedFiles,
    injectedProjectFiles: FORMAL_MACOS_PROJECT_FILES,
  })
  const derivedDataPath = path.join(temporaryRoot, 'DerivedData')
  const resultBundlePath = path.join(temporaryRoot, 'build.xcresult')
  const xcodebuildPath = expectedToolchainIdentity.xcodebuildPath
  const buildCommand = nativeBuildCommand('.', derivedDataPath, resultBundlePath, xcodebuildPath)
  attempt = sanitizedReceiptValue({
    attemptCount: 1,
    noRetry: true,
    source: prepared.source,
    fixtures: prepared.fixtures,
    zipSha256: prepared.delivery.zipSha256,
    doctorSha256: prepared.delivery.doctorSha256,
    manifestIdentity: prepared.delivery.manifestIdentity,
    attemptId: prepared.binding.attemptId,
    command: buildCommand.command,
    args: buildCommand.args,
    timeoutMs,
  })
  await writeFile(path.join(temporaryRoot, 'formal-native-attempt.json'), `${JSON.stringify(attempt, null, 2)}\n`, { flag: 'wx' })

  phase = 'toolchain-identity'
  const probes = {
    developerDir: runCommand(xcodeSelectPath, ['-p']),
    xcode: runCommand(expectedToolchainIdentity.xcodebuildPath, ['-version']),
    sdkVersion: runCommand(xcrunPath, ['--sdk', 'macosx', '--show-sdk-version']),
    sdkBuild: runCommand(xcrunPath, ['--sdk', 'macosx', '--show-sdk-build-version']),
    actoolPath: runCommand(xcrunPath, ['--find', 'actool']),
    assetutilPath: runCommand(xcrunPath, ['--find', 'assetutil']),
    swiftcPath: runCommand(xcrunPath, ['--find', 'swiftc']),
    clangPath: runCommand(xcrunPath, ['--find', 'clang']),
    swift: runCommand(expectedToolchainIdentity.swiftcPath, ['--version']),
    clang: runCommand(expectedToolchainIdentity.clangPath, ['--version']),
    license: runCommand(expectedToolchainIdentity.xcodebuildPath, ['-license', 'check']),
    firstLaunch: runCommand(expectedToolchainIdentity.xcodebuildPath, ['-checkFirstLaunchStatus']),
  }
  await writeFile(
    path.join(temporaryRoot, 'toolchain-probes.json'),
    `${JSON.stringify(sanitizedToolchainProbeEvidence(probes, sanitize), null, 2)}\n`,
    { flag: 'wx' },
  )
  requirePassed(probes.license, 'Xcode license')
  requirePassed(probes.firstLaunch, 'Xcode first-launch status')
  const versions = {
    developerDir: requireSuccessfulIdentity(probes.developerDir, 'xcode-select'),
    xcode: requireSuccessfulIdentity(probes.xcode, 'xcodebuild -version'),
    sdkVersion: requireSuccessfulIdentity(probes.sdkVersion, 'macOS SDK version'),
    sdkBuild: requireSuccessfulIdentity(probes.sdkBuild, 'macOS SDK build'),
    actoolPath: requireSuccessfulIdentity(probes.actoolPath, 'actool path'),
    assetutilPath: requireSuccessfulIdentity(probes.assetutilPath, 'assetutil path'),
    swiftcPath: requireSuccessfulIdentity(probes.swiftcPath, 'swiftc path'),
    clangPath: requireSuccessfulIdentity(probes.clangPath, 'clang path'),
    xcodebuildPath: expectedToolchainIdentity.xcodebuildPath,
    swift: requireSuccessfulIdentity(probes.swift, 'Swift version').split('\n')[0],
    clang: requireSuccessfulIdentity(probes.clang, 'clang version').split('\n')[0],
    licenseExit: probes.license.exitCode,
    firstLaunchExit: probes.firstLaunch.exitCode,
  }
  const pathFields = ['developerDir', 'xcodebuildPath', 'actoolPath', 'assetutilPath', 'swiftcPath', 'clangPath']
  const expectedPaths = Object.fromEntries(pathFields.map((field) => [field, expectedToolchainIdentity[field]]))
  const pathMismatches = toolchainIdentityMismatches(versions, expectedPaths)
  if (pathMismatches.length > 0) fail(`official toolchain paths differ from the capability receipt: ${JSON.stringify(pathMismatches)}.`)
  const actoolVersion = runCommand(expectedToolchainIdentity.actoolPath, ['--version'])
  const assetutilVersion = runCommand(expectedToolchainIdentity.assetutilPath, ['--version'])
  await writeFile(
    path.join(temporaryRoot, 'toolchain-version-probes.json'),
    `${JSON.stringify(sanitizedToolchainProbeEvidence({ actoolVersion, assetutilVersion }, sanitize), null, 2)}\n`,
    { flag: 'wx' },
  )
  versions.actool = requireSuccessfulIdentity(actoolVersion, 'actool version')
  versions.assetutil = requireSuccessfulIdentity(assetutilVersion, 'assetutil version')
  recordedToolchainVersions = Object.freeze(Object.fromEntries(Object.entries(versions).map(([field, value]) => [
    field,
    typeof value === 'string' ? sanitize(value) : value,
  ])))
  const identityMismatches = toolchainIdentityMismatches(recordedToolchainVersions, expectedToolchainIdentity)
  if (identityMismatches.length > 0) {
    fail(`official toolchain identity differs from the capability receipt: ${JSON.stringify(identityMismatches)}.`)
  }

  phase = 'official-xcode-consumption'
  let showSettings
  let buildResult
  await consumeFrozenMacosProject({
    frozenProject,
    showBuildSettings: (frozenBinding) => {
      const args = [
        '-project', 'MacosToolchain.xcodeproj',
        '-scheme', 'MacosToolchain',
        '-configuration', 'Release',
        '-sdk', 'macosx',
        '-destination', 'generic/platform=macOS',
        '-showBuildSettings',
        '-json',
      ]
      const result = execute(xcodebuildPath, args, timeoutMs, frozenBinding.childOptions)
      showSettings = result.normalized
      return result.raw
    },
    build: (frozenBinding) => {
      const result = execute(buildCommand.command, buildCommand.args, timeoutMs, frozenBinding.childOptions)
      buildResult = result.normalized
      return result.raw
    },
  })
  const settingsJson = parseJson(requirePassed(showSettings, 'xcodebuild -showBuildSettings'), 'Xcode build settings')
  const settings = settingsJson[0]?.buildSettings
  if (
    settingsJson.length !== 1
    || settingsJson[0]?.target !== 'MacosToolchain'
    || settings?.ASSETCATALOG_COMPILER_APPICON_NAME !== 'AppIcon'
    || settings?.CONFIGURATION !== 'Release'
    || settings?.PRODUCT_BUNDLE_IDENTIFIER !== 'com.example.icon.macos.toolchain'
    || settings?.PLATFORM_NAME !== 'macosx'
    || !String(settings?.SDK_NAME ?? '').startsWith('macosx')
    || settings?.SUPPORTED_PLATFORMS !== 'macosx'
  ) fail('resolved Xcode build settings differ from the static project contract.')
  await writeFile(path.join(temporaryRoot, 'show-build-settings.json'), `${sanitize(JSON.stringify(settingsJson, null, 2))}\n`, { flag: 'wx' })

  const sanitizedLog = sanitize(`${buildResult.stdout}\n${buildResult.stderr}`)
  await writeFile(path.join(temporaryRoot, 'build.log'), sanitizedLog, { flag: 'wx' })
  verifyBuildLog(buildResult)

  const appPath = path.join(derivedDataPath, 'Build/Products/Release/MacosToolchain.app')
  const infoPlistPath = path.join(appPath, 'Contents/Info.plist')
  const assetsCarPath = path.join(appPath, 'Contents/Resources/Assets.car')
  const plist = parseJson(
    requirePassed(runCommand(plutilPath, ['-convert', 'json', '-o', '-', infoPlistPath]), 'built Info.plist'),
    'built Info.plist',
  )
  if (plist.CFBundleIdentifier !== 'com.example.icon.macos.toolchain' || plist.CFBundleIconName !== 'AppIcon') {
    fail('built Info.plist does not identify the expected app and AppIcon catalog.')
  }
  const assetutilResult = runCommand(expectedToolchainIdentity.assetutilPath, ['--info', assetsCarPath], timeoutMs)
  const assetInfo = parseJson(requirePassed(assetutilResult, 'assetutil --info'), 'assetutil output')
  const assetInspection = inspectMacosAppIconRenditions(assetInfo)
  await writeFile(path.join(temporaryRoot, 'assetutil-info.json'), `${JSON.stringify(assetInfo, null, 2)}\n`, { flag: 'wx' })

  await verifyInjectedMacosProject(frozenProject.root, {
    expectedProjectFiles: prepared.project.files,
    expectedInjectedFiles: prepared.injection.injectedFiles,
  }, FORMAL_MACOS_PROJECT_FILES)
  const postBinding = await verifySource(prepared)
  const postMaterialized = await validateFormalMacosDelivery({
    files: await readMaterializedFiles(preparedPaths.materialized),
    report,
    binding: postBinding,
  })
  if (
    postBinding.zipSha256 !== binding.zipSha256
    || postMaterialized.manifestIdentity !== verifiedMaterialization.manifestIdentity
  ) fail('source or formal product binding changed after native build.')

  await finish('FORMAL_MACOS_NATIVE_PASS', {
    phase: 'official-xcode-consumption',
    command: { command: buildCommand.command, args: buildCommand.args, timeoutMs },
    build: {
      exitCode: buildResult.exitCode,
      signal: buildResult.signal,
      timedOut: buildResult.timedOut,
      durationMs: buildResult.durationMs,
      log: 'build.log',
      resultBundle: 'build.xcresult',
    },
    versions: recordedToolchainVersions,
    product: {
      app: 'DerivedData/Build/Products/Release/MacosToolchain.app',
      bundleIdentifier: plist.CFBundleIdentifier,
      appIconName: plist.CFBundleIconName,
      assetutilSlots: assetInspection.slots,
    },
    formal: {
      attemptId: prepared.binding.attemptId,
      projectIdentity: prepared.binding.projectIdentity,
      dependencyIdentity: prepared.binding.dependencyIdentity,
      manifestIdentity: prepared.binding.manifestIdentity,
      fixtures: prepared.fixtures,
      zipSha256: prepared.delivery.zipSha256,
      doctorSha256: prepared.delivery.doctorSha256,
      materializedFiles: prepared.materialized.files,
      injectedFiles: prepared.injection.injectedFiles,
    },
    hashes: {
      app: await hashDirectory(appPath),
      infoPlist: await hashFile(infoPlistPath),
      assetsCar: await hashFile(assetsCarPath),
      resultBundle: await hashDirectory(resultBundlePath),
      buildLog: await hashFile(path.join(temporaryRoot, 'build.log')),
      assetutilInfo: await hashFile(path.join(temporaryRoot, 'assetutil-info.json')),
      formalZip: prepared.delivery.zipSha256,
      formalDoctor: prepared.delivery.doctorSha256,
      projectDirectory: await hashDirectory(frozenProject.root),
      materializedDirectory: await hashDirectory(preparedPaths.materialized),
    },
    sourcePostflight: { commit: git('rev-parse', 'HEAD'), tree: git('rev-parse', 'HEAD^{tree}') },
  }, 0)
}

export async function runFormalNativeWithTerminalBoundary() {
  try {
    await main()
  } catch (error) {
    await closeTerminalFailure(error)
  }
}

await runFormalNativeWithTerminalBoundary()
