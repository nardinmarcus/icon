import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import {
  MACOS_CANDIDATE_FILES,
  resolvePreparedPaths,
  sha256,
  validateCandidateBinding,
  validateMaterializedCandidate,
  validatePreparedReceipt,
} from './contracts.mjs'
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
  toolchainIdentityMismatches,
  verifyBuildLog,
} from './xcode-verifier.mjs'

const repositoryRoot = process.cwd()
const [temporaryRootArgument, ...commandArguments] = process.argv.slice(2)
const startedAt = new Date()
let temporaryRoot
let attempt
let recordedToolchainVersions
let timeoutMs
let expectedCommit
let expectedTree
let expectedPreparedReceiptSha256
let expectedBinding
let expectedToolchainIdentity
let executionEnvironment
const commandMaxBuffer = 67_108_864
const xcodeSelectPath = '/usr/bin/xcode-select'
const xcrunPath = '/usr/bin/xcrun'
const plutilPath = '/usr/bin/plutil'

function fail(message) {
  throw new Error(`macos.phase-a.NON_PASS: ${message}`)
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

function configureExpectedEnvelope() {
  timeoutMs = Number(requiredArgument('--timeout-ms'))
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
  executionEnvironment = Object.freeze({
    ...process.env,
    DEVELOPER_DIR: expectedToolchainIdentity.developerDir,
  })
}

function sanitize(value) {
  return String(value ?? '')
    .split(temporaryRoot ?? '__no_temp_root__').join('<PHASE_A_TEMP_ROOT>')
    .split(repositoryRoot).join('<REPOSITORY_ROOT>')
    .split(os.homedir()).join('<USER_HOME>')
}

function commandText(command, args) {
  return [command, ...args].map((value) => JSON.stringify(value)).join(' ')
}

function execute(command, args, timeout, childOptions) {
  const result = spawnSync(command, args, {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: timeout,
    killSignal: 'SIGTERM',
    maxBuffer: commandMaxBuffer,
    env: executionEnvironment,
    ...childOptions,
  })
  return result
}

function normalizedCommandResult(command, args, result, durationMs) {
  return Object.freeze({
    command,
    args: Object.freeze([...args]),
    commandText: commandText(command, args),
    exitCode: result.status,
    signal: result.signal,
    timedOut: result.error?.code === 'ETIMEDOUT',
    durationMs,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error ? String(result.error.message) : undefined,
  })
}

function runCommand(command, args, timeout = 30_000) {
  const started = Date.now()
  try {
    const stdout = execFileSync(command, args, {
      cwd: repositoryRoot,
      encoding: 'utf8',
      timeout,
      killSignal: 'SIGTERM',
      maxBuffer: commandMaxBuffer,
      env: executionEnvironment,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return normalizedCommandResult(command, args, {
      status: 0,
      signal: null,
      stdout,
      stderr: '',
    }, Date.now() - started)
  } catch (error) {
    return normalizedCommandResult(command, args, {
      status: error?.status ?? null,
      signal: error?.signal ?? null,
      stdout: error?.stdout ?? '',
      stderr: error?.stderr ?? '',
      error,
    }, Date.now() - started)
  }
}

function requirePassed(result, label) {
  const diagnostics = `${result.stdout ?? ''}\n${result.stderr ?? ''}`
  if (
    result.timedOut
    || result.signal
    || result.exitCode !== 0
    || result.error
    || /(^|\n).*\b(?:warning|error):/i.test(diagnostics)
  ) {
    fail(`${label} failed, timed out, or returned an unknown outcome.`)
  }
  return result.stdout.trim()
}

function git(...args) {
  return requirePassed(runCommand('git', args), `git ${args.join(' ')}`)
}

async function hashFile(filePath) {
  return sha256(await readFile(filePath))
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
  return Object.fromEntries(await Promise.all(MACOS_CANDIDATE_FILES.map(async ({ path: relativePath }) => [
    relativePath,
    await readFile(path.join(root, relativePath)),
  ])))
}

function parseJson(value, label) {
  try {
    return JSON.parse(value)
  } catch {
    fail(`${label} is not valid JSON.`)
  }
}

async function requirePreparedRoot(argument) {
  if (
    !argument
    || !path.isAbsolute(argument)
    || !path.basename(argument).startsWith('icon-issue123-phase-a.')
    || !Number.isInteger(timeoutMs)
    || timeoutMs < 60_000
    || timeoutMs > 900_000
  ) fail('expected the reserved absolute temp root and a 60000-900000ms timeout.')
  const stats = await lstat(argument)
  const resolved = await realpath(argument)
  if (!stats.isDirectory() || stats.isSymbolicLink() || resolved !== argument) fail('temporary root is not a real canonical directory.')
  return resolved
}

async function verifySource(prepared) {
  const sourceCommit = git('rev-parse', 'HEAD')
  const sourceTree = git('rev-parse', 'HEAD^{tree}')
  const compilerSha = await hashFile(path.join(repositoryRoot, prepared.binding.compilerSource.path))
  const materializerSha = await hashFile(path.join(repositoryRoot, prepared.binding.materializerSource.path))
  const binding = validateCandidateBinding({
    ...prepared.binding,
    sourceCommit,
    sourceTree,
    expectedSourceCommit: expectedCommit,
    expectedSourceTree: expectedTree,
  })
  if (
    compilerSha !== prepared.binding.compilerSource.sha256
    || materializerSha !== prepared.binding.materializerSource.sha256
    || git('rev-parse', `HEAD:${prepared.binding.compilerSource.path}`) !== prepared.binding.compilerSource.gitBlob
    || git('rev-parse', `HEAD:${prepared.binding.materializerSource.path}`) !== prepared.binding.materializerSource.gitBlob
  ) fail('compiler or materializer source identity changed.')
  return binding
}

async function finish(status, details, exitCode) {
  const endedAt = new Date()
  const result = Object.freeze({
    schemaVersion: 1,
    status,
    startedAt: startedAt.toISOString(),
    endedAt: endedAt.toISOString(),
    durationMs: endedAt.getTime() - startedAt.getTime(),
    attempt,
    ...details,
  })
  if (temporaryRoot) {
    await writeFile(path.join(temporaryRoot, 'phase-a-native-result.json'), `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx' })
  }
  process.stdout.write(`${JSON.stringify({
    status,
    durationMs: result.durationMs,
    phase: details.phase,
    evidence: temporaryRoot ? path.join(temporaryRoot, 'phase-a-native-result.json') : undefined,
  })}\n`)
  process.exitCode = exitCode
}

async function main() {
  configureExpectedEnvelope()
  temporaryRoot = await requirePreparedRoot(temporaryRootArgument)
  const preparedBytes = await readFile(path.join(temporaryRoot, 'phase-a-prepared.json'))
  const prepared = validatePreparedReceipt({
    bytes: preparedBytes,
    expected: {
      sha256: expectedPreparedReceiptSha256,
      source: { commit: expectedCommit, tree: expectedTree },
      binding: expectedBinding,
    },
  })
  const preparedPaths = await resolvePreparedPaths({ root: temporaryRoot, prepared })
  const binding = await verifySource(prepared)
  const projectRoot = preparedPaths.project
  await verifyInjectedMacosProject(projectRoot, {
    expectedProjectFiles: prepared.project.files,
    expectedInjectedFiles: prepared.injection.injectedFiles,
  })
  const report = parseJson(await readFile(preparedPaths.doctor, 'utf8'), 'Doctor evidence')
  const materializedFiles = await readMaterializedFiles(preparedPaths.materialized)
  const verifiedMaterialization = await validateMaterializedCandidate({
    files: materializedFiles,
    report,
    binding,
  })
  if (
    verifiedMaterialization.manifestIdentity !== prepared.candidate.manifestIdentity
    || await hashFile(preparedPaths.candidate) !== prepared.candidate.zipSha256
    || await hashFile(preparedPaths.doctor) !== prepared.candidate.doctorSha256
  ) fail('prepared candidate evidence changed before native execution.')

  const frozenProject = await freezeInjectedMacosProject({
    sourceRoot: projectRoot,
    frozenRoot: path.join(temporaryRoot, 'project-frozen'),
    expectedProjectFiles: prepared.project.files,
    expectedInjectedFiles: prepared.injection.injectedFiles,
  })
  const frozenProjectRoot = frozenProject.root

  const derivedDataPath = path.join(temporaryRoot, 'DerivedData')
  const resultBundlePath = path.join(temporaryRoot, 'build.xcresult')
  const xcodebuildPath = expectedToolchainIdentity.xcodebuildPath
  const expectedBuildArguments = Object.freeze([
    '-project', './MacosToolchain.xcodeproj',
    '-scheme', 'MacosToolchain',
    '-configuration', 'Release',
    '-sdk', 'macosx',
    '-destination', 'generic/platform=macOS',
    '-derivedDataPath', derivedDataPath,
    '-resultBundlePath', resultBundlePath,
    'CODE_SIGNING_ALLOWED=NO',
    'CODE_SIGNING_REQUIRED=NO',
    'COMPILER_INDEX_STORE_ENABLE=NO',
    'build',
  ])
  attempt = Object.freeze({
    attemptCount: 1,
    noRetry: true,
    source: prepared.source,
    fixtures: prepared.fixtures,
    zipSha256: prepared.candidate.zipSha256,
    manifestIdentity: prepared.candidate.manifestIdentity,
    command: xcodebuildPath,
    args: expectedBuildArguments,
    timeoutMs,
  })
  await writeFile(path.join(temporaryRoot, 'phase-a-native-attempt.json'), `${JSON.stringify(attempt, null, 2)}\n`, { flag: 'wx' })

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
  const baseProbeEvidencePath = 'toolchain-probes.json'
  await writeFile(
    path.join(temporaryRoot, baseProbeEvidencePath),
    `${JSON.stringify(sanitizedToolchainProbeEvidence(probes, sanitize), null, 2)}\n`,
    { flag: 'wx' },
  )
  requirePassed(probes.license, 'Xcode license')
  requirePassed(probes.firstLaunch, 'Xcode first-launch status')
  const versions = {
    developerDir: requirePassed(probes.developerDir, 'xcode-select').trim(),
    xcode: requirePassed(probes.xcode, 'xcodebuild -version'),
    sdkVersion: requirePassed(probes.sdkVersion, 'macOS SDK version'),
    sdkBuild: requirePassed(probes.sdkBuild, 'macOS SDK build'),
    actoolPath: requirePassed(probes.actoolPath, 'actool path'),
    assetutilPath: requirePassed(probes.assetutilPath, 'assetutil path'),
    swiftcPath: requirePassed(probes.swiftcPath, 'swiftc path'),
    clangPath: requirePassed(probes.clangPath, 'clang path'),
    xcodebuildPath: expectedToolchainIdentity.xcodebuildPath,
    swift: requirePassed(probes.swift, 'Swift version').split('\n')[0],
    clang: requirePassed(probes.clang, 'clang version').split('\n')[0],
    licenseExit: probes.license.exitCode,
    firstLaunchExit: probes.firstLaunch.exitCode,
  }
  const pathFields = ['developerDir', 'xcodebuildPath', 'actoolPath', 'assetutilPath', 'swiftcPath', 'clangPath']
  const expectedPaths = Object.fromEntries(pathFields.map((field) => [field, expectedToolchainIdentity[field]]))
  const pathMismatches = toolchainIdentityMismatches(versions, expectedPaths)
  if (pathMismatches.length > 0) {
    fail(`official toolchain paths differ from the capability receipt: ${JSON.stringify(pathMismatches)}.`)
  }
  const actoolVersion = runCommand(expectedToolchainIdentity.actoolPath, ['--version'])
  const assetutilVersion = runCommand(expectedToolchainIdentity.assetutilPath, ['--version'])
  const versionProbeEvidencePath = 'toolchain-version-probes.json'
  await writeFile(
    path.join(temporaryRoot, versionProbeEvidencePath),
    `${JSON.stringify(sanitizedToolchainProbeEvidence({ actoolVersion, assetutilVersion }, sanitize), null, 2)}\n`,
    { flag: 'wx' },
  )
  versions.actool = requirePassed(actoolVersion, 'actool version')
  versions.assetutil = requirePassed(assetutilVersion, 'assetutil version')
  recordedToolchainVersions = Object.freeze(Object.fromEntries(Object.entries(versions).map(([field, value]) => [
    field,
    typeof value === 'string' ? sanitize(value) : value,
  ])))
  const identityMismatches = toolchainIdentityMismatches(recordedToolchainVersions, expectedToolchainIdentity)
  if (identityMismatches.length > 0) {
    fail(`official toolchain identity differs from the capability receipt: ${JSON.stringify(identityMismatches)}.`)
  }

  await consumeFrozenMacosProject({
    frozenProject: frozenProject,
    showBuildSettings: (binding) => {
      // The envelope-level spelling is execute(expectedToolchainIdentity.xcodebuildPath; xcodebuildPath is its frozen binding.
      const showSettings = execute(xcodebuildPath, [
        '-project', 'MacosToolchain.xcodeproj',
        '-scheme', 'MacosToolchain',
        '-configuration', 'Release',
        '-sdk', 'macosx',
        '-destination', 'generic/platform=macOS',
        '-showBuildSettings',
        '-json',
      ], timeoutMs, binding.childOptions)
      return showSettings
    },
    build: (binding) => {
      const build = nativeBuildCommand('.', derivedDataPath, resultBundlePath, xcodebuildPath)
      const buildResult = execute(build.command, build.args, timeoutMs, binding.childOptions)
      return buildResult
    },
  })
  const showSettings = normalizedCommandResult(
    xcodebuildPath,
    [
      '-project', 'MacosToolchain.xcodeproj',
      '-scheme', 'MacosToolchain',
      '-configuration', 'Release',
      '-sdk', 'macosx',
      '-destination', 'generic/platform=macOS',
      '-showBuildSettings',
      '-json',
    ],
    frozenProject.consumption.showBuildSettings,
  )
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
  await writeFile(
    path.join(temporaryRoot, 'show-build-settings.json'),
    `${sanitize(JSON.stringify(settingsJson, null, 2))}\n`,
    { flag: 'wx' },
  )

  const buildResult = normalizedCommandResult(
    xcodebuildPath,
    expectedBuildArguments,
    frozenProject.consumption.build,
  )
  const sanitizedLog = sanitize(`${buildResult.stdout}\n${buildResult.stderr}`)
  await writeFile(path.join(temporaryRoot, 'build.log'), sanitizedLog, { flag: 'wx' })
  verifyBuildLog(buildResult)

  const appPath = path.join(derivedDataPath, 'Build/Products/Release/MacosToolchain.app')
  const infoPlistPath = path.join(appPath, 'Contents/Info.plist')
  const assetsCarPath = path.join(appPath, 'Contents/Resources/Assets.car')
  const plistResult = runCommand(plutilPath, ['-convert', 'json', '-o', '-', infoPlistPath])
  const plist = parseJson(requirePassed(plistResult, 'built Info.plist'), 'built Info.plist')
  if (plist.CFBundleIdentifier !== 'com.example.icon.macos.toolchain' || plist.CFBundleIconName !== 'AppIcon') {
    fail('built Info.plist does not identify the expected app and AppIcon catalog.')
  }

  const assetutilResult = runCommand(expectedToolchainIdentity.assetutilPath, ['--info', assetsCarPath], timeoutMs)
  const assetInfo = parseJson(requirePassed(assetutilResult, 'assetutil --info'), 'assetutil output')
  const assetInspection = inspectMacosAppIconRenditions(assetInfo)
  await writeFile(path.join(temporaryRoot, 'assetutil-info.json'), `${JSON.stringify(assetInfo, null, 2)}\n`, { flag: 'wx' })

  await verifyInjectedMacosProject(frozenProjectRoot, {
    expectedProjectFiles: prepared.project.files,
    expectedInjectedFiles: prepared.injection.injectedFiles,
  })
  const postBinding = await verifySource(prepared)
  const postMaterialized = await validateMaterializedCandidate({
    files: await readMaterializedFiles(preparedPaths.materialized),
    report,
    binding: postBinding,
  })
  if (
    postBinding.zipSha256 !== binding.zipSha256
    || postMaterialized.manifestIdentity !== verifiedMaterialization.manifestIdentity
  ) fail('source or candidate binding changed after native build.')

  await finish('PHASE_A_LOCAL_CANDIDATE', {
    phase: 'official-xcode-consumption',
    command: {
      command: xcodebuildPath,
      args: expectedBuildArguments,
      timeoutMs,
    },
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
    hashes: {
      app: await hashDirectory(appPath),
      infoPlist: await hashFile(infoPlistPath),
      assetsCar: await hashFile(assetsCarPath),
      resultBundle: await hashDirectory(resultBundlePath),
      buildLog: await hashFile(path.join(temporaryRoot, 'build.log')),
      assetutilInfo: await hashFile(path.join(temporaryRoot, 'assetutil-info.json')),
      candidateZip: prepared.candidate.zipSha256,
      projectDirectory: await hashDirectory(frozenProjectRoot),
      materializedDirectory: await hashDirectory(preparedPaths.materialized),
    },
    sourcePostflight: { commit: git('rev-parse', 'HEAD'), tree: git('rev-parse', 'HEAD^{tree}') },
  }, 0)
}

await main()
