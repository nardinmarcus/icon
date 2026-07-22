import { createHash } from 'node:crypto'
import {
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { loadFixtureCatalog } from '../tests/toolchains/fixture-catalog.mjs'
import {
  classifyExternalXcodeIncapability,
  xcodeShowBuildSettingsCommandArgs,
} from '../tests/toolchains/ios/xcode-external-capability.mjs'
import { verifyReleaseCandidate } from './release-candidate.mjs'
import { withMvpEvidenceManifestTransaction } from './mvp-evidence-lock.mjs'
import {
  MVP_EVIDENCE_RELATIVE_PATH,
  readStoredMvpEvidence,
  verifyMvpEvidence,
} from './verify-mvp-evidence.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rawSha256Pattern = /^[0-9a-f]{64}$/
const candidatePattern = /^sha256-([0-9a-f]{64})$/
const nativeRecordsPrefix = 'tasks/release-evidence/records/native/'
const recordCommand = 'npm run release:evidence:native'
const definitions = Object.freeze({
  android: Object.freeze({
    requirementId: 'android-artifact-contract',
    materializedPath: '.tmp/toolchains/android/generated-input/.materialized.json',
    expectedFiles: 17,
  }),
  ios: Object.freeze({
    requirementId: 'ios-xcode',
    materializedPath: '.tmp/toolchains/ios/materialized-input.json',
  }),
})
const androidBuildEvidencePaths = Object.freeze([
  'project-input-manifest.json',
  'app-debug.apk',
  'gradle-version.log',
  'gradle.log',
  'aapt2-badging.txt',
  'aapt2-resources.txt',
  'aapt2-manifest.txt',
  'apk-files.txt',
])
const androidRequiredRuntimePaths = Object.freeze([
  'canonical-reference-manifest.json',
  'emulator-properties.json',
  'launcher-resources.json',
  'launcher-screenshot.png',
  'launcher-window.xml',
  'raster-comparison.json',
  'runtime-commands.json',
  ...['background', 'foreground', 'monochrome'].flatMap((layer) => [
    `render-${layer}.rgba`,
    `render-${layer}.png`,
    `render-${layer}.json`,
  ]),
])
const iosEvidenceFiles = Object.freeze([
  Object.freeze({
    path: 'DerivedData-device/Build/Products/Release-iphoneos/IconToolchain.app/Assets.car',
    filename: 'ios-Assets.car',
    hashKey: 'assetsCar',
  }),
  Object.freeze({
    path: 'DerivedData-device/Build/Products/Release-iphoneos/IconToolchain.app/Info.plist',
    filename: 'ios-Info.plist',
    hashKey: 'infoPlist',
  }),
  Object.freeze({ path: 'device-build.log', filename: 'ios-device-build.log', hashKey: 'deviceBuildLog' }),
  Object.freeze({ path: 'simulator-build.log', filename: 'ios-simulator-build.log', hashKey: 'simulatorBuildLog' }),
  Object.freeze({ path: 'assetutil-info.json', filename: 'ios-assetutil-info.json', hashKey: 'assetutilInfo' }),
])

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

function rawSha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function assertObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object.`)
  }
  return value
}

function assertExactKeys(value, expectedKeys, label) {
  const actualKeys = Object.keys(assertObject(value, label)).sort()
  if (!isDeepStrictEqual(actualKeys, [...expectedKeys].sort())) {
    throw new Error(`${label} contains unexpected or missing fields.`)
  }
}

function assertDate(value, label) {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new Error(`${label} must be an ISO date.`)
  }
}

function assertSafeRelativePath(value, label) {
  if (
    typeof value !== 'string'
    || path.posix.isAbsolute(value)
    || value.includes('\\')
    || value.split('/').some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new Error(`${label} must be a safe relative path.`)
  }
}

async function readCanonicalBytes(repositoryRoot, relativePath, label) {
  const resolvedRoot = await realpath(repositoryRoot)
  assertSafeRelativePath(relativePath, `${label} path`)
  const absolutePath = path.join(resolvedRoot, ...relativePath.split('/'))
  const stats = await lstat(absolutePath)
  if (!stats.isFile() || stats.isSymbolicLink() || await realpath(absolutePath) !== absolutePath) {
    throw new Error(`${label} must be a canonical regular file.`)
  }
  const bytes = await readFile(absolutePath)
  return { bytes, relativePath }
}

async function readCanonicalJson(repositoryRoot, relativePath, label) {
  const source = await readCanonicalBytes(repositoryRoot, relativePath, label)
  try {
    return { ...source, value: JSON.parse(source.bytes.toString('utf8')) }
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${error.message}`)
  }
}

function validateIosReleaseContext(materialized, structural, fixtureCatalog) {
  const context = assertObject(materialized.resolutionContext, 'iOS materialized appearance context')
  assertExactKeys(context, ['enabledAppearances', 'targetEnabled'], 'iOS materialized appearance context')
  const structuralInput = assertObject(structural.input, 'iOS structural input')
  const fixtures = fixtureCatalog.get('ios')
  const enabledAppearances = fixtures.spec.spec.assetCatalog.appearances
    .map((appearance) => appearance.appearance)
    .filter((appearance) => appearance !== 'any')
  if (
    context.targetEnabled !== true
    || !isDeepStrictEqual(context.enabledAppearances, enabledAppearances)
    || structuralInput.kind !== 'artifact-directory'
    || structuralInput.profile !== 'mvp'
    || structuralInput.requireFixedAnyOpaque !== false
    || !isDeepStrictEqual(structuralInput.enabledAppearances, context.enabledAppearances)
  ) {
    throw new Error('iOS native evidence appearance context does not match the full public-MVP release scenario.')
  }
  for (const [label, actual, expected] of [
    ['spec fixture ID', structural.spec?.fixtureId, fixtures.spec.fixtureId],
    ['spec fixture version', structural.spec?.fixtureVersion, fixtures.spec.fixtureVersion],
    ['spec fixture hash', structural.spec?.fixtureHash, fixtures.spec.fixtureHash],
    ['artifact contract ID', structural.contract?.fixtureId, fixtures.artifacts.fixtureId],
    ['artifact contract version', structural.contract?.fixtureVersion, fixtures.artifacts.fixtureVersion],
    ['artifact contract hash', structural.contract?.fixtureHash, fixtures.artifacts.fixtureHash],
  ]) {
    if (actual !== expected) {
      throw new Error(`iOS structural ${label} differs from the committed fixture.`)
    }
  }
  const definitions = fixtureCatalog.resolveArtifacts('ios', 'mvp', context)
  const expectedPaths = definitions.flatMap((definition) => (
    definition.variants?.length
      ? definition.variants.map((variant) => variant.path)
      : [definition.pathTemplate]
  ))
  for (const expectedPath of expectedPaths) {
    assertSafeRelativePath(expectedPath, 'iOS fixture artifact path')
  }
  if (new Set(expectedPaths).size !== expectedPaths.length) {
    throw new Error('The committed iOS fixture resolves duplicate release artifact paths.')
  }
  return {
    enabledAppearances,
    expectedPaths: expectedPaths.sort(),
    toolchainBaseline: fixtures.spec.spec.toolchainBaseline,
  }
}

function validateFileSet(materialized, structural, definition, target, expectedPaths) {
  if (!Array.isArray(materialized.files) || !Array.isArray(structural.files)) {
    throw new Error(`${target} native evidence does not contain the expected closed file set.`)
  }
  const materializedByPath = new Map()
  for (const file of materialized.files) {
    assertObject(file, `${target} materialized file`)
    assertSafeRelativePath(file.path, `${target} materialized file path`)
    if (
      materializedByPath.has(file.path)
      || !Number.isInteger(file.byteLength)
      || file.byteLength < 0
      || !rawSha256Pattern.test(file.sha256 ?? '')
    ) {
      throw new Error(`${target} materialized file metadata is invalid or duplicated.`)
    }
    materializedByPath.set(file.path, file)
  }
  const structuralPaths = new Set()
  for (const file of structural.files) {
    assertObject(file, `${target} structural file`)
    assertSafeRelativePath(file.path, `${target} structural file path`)
    const source = materializedByPath.get(file.path)
    if (
      structuralPaths.has(file.path)
      || !source
      || file.bytes !== source.byteLength
      || file.sha256 !== source.sha256
    ) {
      throw new Error(`${target} structural evidence differs from the materialized product artifacts.`)
    }
    structuralPaths.add(file.path)
  }
  const materializedPaths = [...materializedByPath.keys()].sort()
  const closedPaths = expectedPaths ?? (
    materialized.files.length === definition.expectedFiles
    && structural.files.length === definition.expectedFiles
      ? materializedPaths
      : undefined
  )
  if (
    !closedPaths
    || !isDeepStrictEqual(materializedPaths, closedPaths)
    || !isDeepStrictEqual([...structuralPaths].sort(), closedPaths)
  ) {
    throw new Error(`${target} native evidence does not contain the expected closed file set.`)
  }
}

function validateAuthoritativeOutcome(target, run, enabledAppearances) {
  if (run.status !== 'passed') return false
  if (target === 'android') {
    if (
      run.phase !== 'launcher'
      || run.build?.status !== 'passed'
      || run.runtime?.status !== 'passed'
      || run.runtime?.phase !== 'launcher'
      || run.runtime?.rasterComparison?.status !== 'exact-match'
      || run.runtime?.launcher?.verified !== true
      || run.runtime?.candidateZipSha256 !== run.input.zipSha256
    ) {
      throw new Error('Android passed evidence lacks the authoritative build, exact raster, or Launcher outcome.')
    }
  } else if (
    run.deviceBuildExitCode !== 0
    || run.simulatorBuildExitCode !== 0
    || run.assetsCarPresent !== true
    || run.appIconName !== 'AppIcon'
    || run.unsupportedAppearanceRenditions !== 0
    || !Array.isArray(run.verifiedAppearances)
    || !Array.isArray(run.expectedAppearances)
    || !isDeepStrictEqual(run.expectedAppearances, ['any', ...enabledAppearances])
    || !isDeepStrictEqual(run.verifiedAppearances, run.expectedAppearances)
  ) {
    throw new Error('iOS passed evidence lacks the authoritative builds or compiled AppIcon inspection.')
  }
  return true
}

function hasCommandArgument(args, flag, value) {
  const flagIndex = args.indexOf(flag)
  return flagIndex >= 0 && args[flagIndex + 1] === value
}

function validateIosUnavailableOutcome(
  repositoryRoot,
  run,
  environment,
  commands,
  toolchainBaseline,
  materializedFileCount,
) {
  if (run.status !== 'unavailable') return
  if (run.phase === 'probe') {
    const missingFullXcode = (
      run.message === 'Full Xcode 26.6 is required; only Command Line Tools are selected.'
      && typeof environment.selectedDeveloperDir === 'string'
      && environment.selectedDeveloperDir.endsWith('/CommandLineTools')
    )
    const incompleteProbe = (
      run.message === 'The selected developer directory does not provide the complete iOS toolchain.'
      && Object.values(assertObject(environment.probes, 'iOS Xcode probes')).some((probe) => probe?.exitCode !== 0)
    )
    if (missingFullXcode || incompleteProbe) return
    throw new Error('iOS unavailable probe evidence is not a verified Xcode capability outcome.')
  }

  const externalCapability = assertObject(run.externalCapability, 'iOS external Xcode capability')
  assertExactKeys(
    externalCapability,
    ['classification', 'destination', 'exitCode', 'message', 'phase', 'tool', 'versions'],
    'iOS external Xcode capability',
  )
  assertExactKeys(
    externalCapability.versions,
    ['coreSimulatorInstalled', 'coreSimulatorRequired', 'sdk', 'xcode', 'xcodeBuild'],
    'iOS external Xcode capability versions',
  )
  const probes = assertObject(environment.probes, 'iOS Xcode probes')
  const xcodebuildProbe = assertObject(probes.xcodebuild, 'iOS xcodebuild probe')
  const sdkProbeName = externalCapability.phase === 'simulator-build' ? 'iphonesimulatorSdk' : 'iphoneosSdk'
  const sdkProbe = assertObject(probes[sdkProbeName], `iOS ${sdkProbeName} probe`)
  const isShowBuildSettingsNoDvtEnvelope = externalCapability.message.includes(
    'Could not configure request to show build settings:',
  )
  const simulatorSdkProbe = isShowBuildSettingsNoDvtEnvelope
    ? assertObject(probes.iphonesimulatorSdk, 'iOS iphonesimulatorSdk probe')
    : null
  const expectedSdk = toolchainBaseline.sdkVersion.replace(/^iOS /, '')
  const projectPath = path.join(repositoryRoot, '.tmp/toolchains/ios/project/IconToolchain.xcodeproj')
  const expectedShowBuildSettingsArgs = xcodeShowBuildSettingsCommandArgs(projectPath)
  const exactShowBuildSettingsCommands = commands.filter((entry) => (
    entry?.command === 'xcodebuild'
    && entry.exitCode === externalCapability.exitCode
    && isDeepStrictEqual(entry.args, expectedShowBuildSettingsArgs)
  ))
  const verified = classifyExternalXcodeIncapability({
    candidateId: run.candidateId,
    materializationPassed: true,
    materializedFileCount,
    structuralPreflightPassed: true,
    phase: externalCapability.phase,
    destination: externalCapability.destination,
    xcodeVersion: externalCapability.versions.xcode,
    xcodeBuild: externalCapability.versions.xcodeBuild,
    sdkVersion: externalCapability.versions.sdk,
    simulatorSdkVersion: simulatorSdkProbe?.stdout?.trim(),
    expectedXcodeVersion: toolchainBaseline.xcodeVersion,
    expectedXcodeBuild: toolchainBaseline.xcodeBuild,
    expectedSdkVersion: toolchainBaseline.sdkVersion.replace(/^iOS /, ''),
    expectedSimulatorSdkVersion: expectedSdk,
    exitCode: externalCapability.exitCode,
    message: externalCapability.message,
    productFailure: false,
    commandResult: exactShowBuildSettingsCommands.length === 1
      ? exactShowBuildSettingsCommands[0]
      : undefined,
    projectPath,
  })
  const versionMatch = /^Xcode (.+)\nBuild version (.+)$/m.exec(xcodebuildProbe.stdout?.trim())
  const expectedCommandSdk = externalCapability.phase === 'simulator-build' ? 'iphonesimulator' : 'iphoneos'
  const expectedOperation = externalCapability.phase === 'show-build-settings' ? '-showBuildSettings' : 'build'
  const expectedDeviceBuildArgs = [
    '-project', projectPath,
    '-scheme', 'IconToolchain',
    '-configuration', 'Release',
    '-sdk', 'iphoneos',
    '-destination', 'generic/platform=iOS',
    '-derivedDataPath', path.join(repositoryRoot, '.tmp/toolchains/ios/DerivedData-device'),
    '-resultBundlePath', path.join(repositoryRoot, '.tmp/toolchains/ios/device-build.xcresult'),
    'CODE_SIGNING_ALLOWED=NO',
    'CODE_SIGNING_REQUIRED=NO',
    'COMPILER_INDEX_STORE_ENABLE=NO',
    'clean',
    'build',
  ]
  const rawDeviceBuildInvocationMatches = (
    !externalCapability.message.startsWith('Command line invocation:\n')
    || externalCapability.message.split('\n')[1] === (
      `    /Applications/Xcode.app/Contents/Developer/usr/bin/xcodebuild ${expectedDeviceBuildArgs.join(' ')}`
    )
  )
  const matchingCommands = isShowBuildSettingsNoDvtEnvelope
    ? exactShowBuildSettingsCommands
    : commands.filter((entry) => (
      entry?.command === 'xcodebuild'
      && Array.isArray(entry.args)
      && hasCommandArgument(entry.args, '-sdk', expectedCommandSdk)
      && hasCommandArgument(entry.args, '-destination', externalCapability.destination)
      && entry.args.includes(expectedOperation)
      && entry.exitCode === externalCapability.exitCode
      && (
        externalCapability.phase !== 'device-build'
        || isDeepStrictEqual(entry.args, expectedDeviceBuildArgs)
      )
    ))
  if (
    !verified
    || !isDeepStrictEqual(verified, externalCapability)
    || run.phase !== externalCapability.phase
    || run.message !== externalCapability.message
    || xcodebuildProbe.exitCode !== 0
    || sdkProbe.exitCode !== 0
    || versionMatch?.[1] !== externalCapability.versions.xcode
    || versionMatch?.[2] !== externalCapability.versions.xcodeBuild
    || sdkProbe.stdout?.trim() !== externalCapability.versions.sdk
    || (
      isShowBuildSettingsNoDvtEnvelope
      && (simulatorSdkProbe.exitCode !== 0 || simulatorSdkProbe.stdout?.trim() !== expectedSdk)
    )
    || externalCapability.versions.xcode !== toolchainBaseline.xcodeVersion
    || externalCapability.versions.xcodeBuild !== toolchainBaseline.xcodeBuild
    || externalCapability.versions.sdk !== expectedSdk
    || !rawDeviceBuildInvocationMatches
    || matchingCommands.length !== 1
  ) {
    throw new Error('iOS unavailable evidence is not a verified external Xcode capability outcome.')
  }
}

function artifactSource(filename, source) {
  if (!/^[a-zA-Z0-9._-]+$/.test(filename) || filename.startsWith('.')) {
    throw new Error(`Unsafe persistent native artifact filename: ${filename}.`)
  }
  return { filename, bytes: source.bytes }
}

function assertUniqueArtifactSources(sources, target) {
  const filenames = sources.map((source) => source.filename)
  if (new Set(filenames).size !== filenames.length) {
    throw new Error(`${target} persistent native artifact filenames are not unique.`)
  }
}

async function loadAndroidAuthoritativeArtifacts(repositoryRoot, run) {
  const base = '.tmp/toolchains/android'
  const buildManifestSource = await readCanonicalJson(
    repositoryRoot,
    `${base}/artifact-manifest.json`,
    'Android build artifact manifest',
  )
  if (!Array.isArray(buildManifestSource.value)) {
    throw new Error('Android build artifact manifest must be an array.')
  }
  const buildEntries = new Map()
  for (const entry of buildManifestSource.value) {
    assertExactKeys(entry, ['path', 'sha256'], 'Android build artifact manifest entry')
    assertSafeRelativePath(entry.path, 'Android build artifact path')
    if (buildEntries.has(entry.path) || !rawSha256Pattern.test(entry.sha256)) {
      throw new Error('Android build artifact manifest contains a duplicate path or invalid hash.')
    }
    buildEntries.set(entry.path, entry)
  }
  const artifacts = [artifactSource('android-artifact-manifest.json', buildManifestSource)]
  for (const relativePath of androidBuildEvidencePaths) {
    const entry = buildEntries.get(relativePath)
    if (!entry) throw new Error(`Android build evidence is missing ${relativePath}.`)
    const source = await readCanonicalBytes(repositoryRoot, `${base}/${relativePath}`, `Android ${relativePath}`)
    if (rawSha256(source.bytes) !== entry.sha256) {
      throw new Error(`Android build evidence hash differs for ${relativePath}.`)
    }
    artifacts.push(artifactSource(`android-${relativePath}`, source))
  }
  if (
    !rawSha256Pattern.test(run.build?.apkSha256 ?? '')
    || run.build.apkSha256 !== buildEntries.get('app-debug.apk')?.sha256
  ) {
    throw new Error('Android APK bytes are not bound to the passed run outcome.')
  }

  const runtimeSource = await readCanonicalJson(repositoryRoot, `${base}/runtime.json`, 'Android runtime outcome')
  if (!isDeepStrictEqual(runtimeSource.value, run.runtime)) {
    throw new Error('Android runtime outcome differs from the parent native run.')
  }
  const runtimeManifestSource = await readCanonicalJson(
    repositoryRoot,
    `${base}/runtime-artifact-manifest.json`,
    'Android runtime artifact manifest',
  )
  if (!Array.isArray(runtimeManifestSource.value)) {
    throw new Error('Android runtime artifact manifest must be an array.')
  }
  const runtimeEntries = new Map()
  for (const entry of runtimeManifestSource.value) {
    assertExactKeys(entry, ['byteLength', 'path', 'sha256'], 'Android runtime artifact manifest entry')
    assertSafeRelativePath(entry.path, 'Android runtime artifact path')
    if (
      path.posix.basename(entry.path) !== entry.path
      || runtimeEntries.has(entry.path)
      || !Number.isInteger(entry.byteLength)
      || entry.byteLength < 0
      || !rawSha256Pattern.test(entry.sha256)
    ) {
      throw new Error('Android runtime artifact manifest contains an unsafe, duplicate, or invalid entry.')
    }
    runtimeEntries.set(entry.path, entry)
  }
  for (const requiredPath of androidRequiredRuntimePaths) {
    if (!runtimeEntries.has(requiredPath)) {
      throw new Error(`Android runtime evidence is missing ${requiredPath}.`)
    }
  }
  artifacts.push(
    artifactSource('android-runtime.json', runtimeSource),
    artifactSource('android-runtime-artifact-manifest.json', runtimeManifestSource),
  )
  for (const entry of [...runtimeEntries.values()].sort((left, right) => left.path.localeCompare(right.path))) {
    const source = await readCanonicalBytes(repositoryRoot, `${base}/${entry.path}`, `Android ${entry.path}`)
    if (source.bytes.byteLength !== entry.byteLength || rawSha256(source.bytes) !== entry.sha256) {
      throw new Error(`Android runtime artifact hash differs for ${entry.path}.`)
    }
    artifacts.push(artifactSource(`android-${entry.path}`, source))
  }
  return artifacts
}

async function loadIosAuthoritativeArtifacts(repositoryRoot, run, materialized, structural) {
  const base = '.tmp/toolchains/ios'
  const inspectionSource = await readCanonicalJson(
    repositoryRoot,
    `${base}/product-inspection.json`,
    'iOS product inspection',
  )
  const inspection = assertObject(inspectionSource.value, 'iOS product inspection')
  const evidenceHashes = assertObject(run.evidenceHashes, 'iOS passed evidence hashes')
  if (
    !isDeepStrictEqual(inspection.evidenceHashes, evidenceHashes)
    || inspection.assetsCarPresent !== true
    || inspection.appIconName !== run.appIconName
    || !isDeepStrictEqual(inspection.expectedAppearances, run.expectedAppearances)
    || !isDeepStrictEqual(inspection.verifiedAppearances, run.verifiedAppearances)
    || !isDeepStrictEqual(inspection.materializedFiles, materialized.files)
    || !isDeepStrictEqual(inspection.structuralFiles, structural.files)
  ) {
    throw new Error('iOS product inspection differs from the passed native run.')
  }
  const artifacts = [artifactSource('ios-product-inspection.json', inspectionSource)]
  for (const definition of iosEvidenceFiles) {
    const expectedHash = evidenceHashes[definition.hashKey]
    if (!rawSha256Pattern.test(expectedHash ?? '')) {
      throw new Error(`iOS passed evidence does not bind ${definition.hashKey}.`)
    }
    const source = await readCanonicalBytes(repositoryRoot, `${base}/${definition.path}`, `iOS ${definition.path}`)
    if (rawSha256(source.bytes) !== expectedHash) {
      throw new Error(`iOS authoritative artifact hash differs for ${definition.path}.`)
    }
    artifacts.push(artifactSource(definition.filename, source))
  }
  return artifacts
}

async function loadTargetEvidence(repositoryRoot, candidateId, target, fixtureCatalog) {
  const definition = definitions[target]
  const base = `.tmp/toolchains/${target}`
  const sources = {
    run: await readCanonicalJson(repositoryRoot, `${base}/run.json`, `${target} run evidence`),
    materialized: await readCanonicalJson(repositoryRoot, definition.materializedPath, `${target} materialization evidence`),
    structural: await readCanonicalJson(repositoryRoot, `${base}/structural-preflight.json`, `${target} structural evidence`),
    environment: await readCanonicalJson(repositoryRoot, `${base}/environment.json`, `${target} environment evidence`),
    commands: await readCanonicalJson(repositoryRoot, `${base}/commands.json`, `${target} command evidence`),
  }
  const run = assertObject(sources.run.value, `${target} run evidence`)
  const materialized = assertObject(sources.materialized.value, `${target} materialization evidence`)
  const structural = assertObject(sources.structural.value, `${target} structural evidence`)
  const environment = assertObject(sources.environment.value, `${target} environment evidence`)
  const input = assertObject(run.input, `${target} run input`)
  if (
    run.schemaVersion !== 1
    || run.candidateId !== candidateId
    || !['passed', 'unavailable'].includes(run.status)
    || input.kind !== 'product-export'
    || input.profile !== 'mvp'
    || !rawSha256Pattern.test(input.zipSha256 ?? '')
  ) {
    throw new Error(`${target} run evidence is not an eligible candidate-bound MVP outcome.`)
  }
  assertSafeRelativePath(input.zip, `${target} product ZIP`)
  if (target === 'ios' && input.zip !== '.tmp/toolchains/generated/ios-appearances.zip') {
    throw new Error('iOS native evidence does not come from the full appearance release scenario.')
  }
  assertDate(run.checkedAt, `${target} run checkedAt`)
  if (
    materialized.status !== 'passed'
    || materialized.doctorStatus !== 'passed'
    || materialized.target !== target
    || materialized.profile !== 'mvp'
    || materialized.sourceZip !== input.zip
    || materialized.sourceZipSha256 !== input.zipSha256
    || !Array.isArray(materialized.warnings)
  ) {
    throw new Error(`${target} materialization evidence does not match the native run input.`)
  }
  assertDate(materialized.exportedAt, `${target} materialization exportedAt`)
  if (
    structural.status !== 'structural-preflight-passed'
    || !candidatePattern.test(structural.spec?.fixtureHash ?? '')
    || !candidatePattern.test(structural.contract?.fixtureHash ?? '')
  ) {
    throw new Error(`${target} structural preflight evidence is incomplete.`)
  }
  assertDate(structural.checkedAt, `${target} structural checkedAt`)
  if (
    environment.candidateId !== candidateId
    || environment.input?.profile !== 'mvp'
    || environment.input?.zip !== input.zip
    || environment.input?.zipSha256 !== input.zipSha256
    || !Array.isArray(sources.commands.value)
  ) {
    throw new Error(`${target} environment or command evidence belongs to another run.`)
  }
  const iosReleaseContext = target === 'ios'
    ? validateIosReleaseContext(materialized, structural, fixtureCatalog)
    : undefined
  const expectedPaths = iosReleaseContext?.expectedPaths
  const enabledAppearances = iosReleaseContext?.enabledAppearances ?? []
  validateFileSet(materialized, structural, definition, target, expectedPaths)
  if (target === 'ios') {
    validateIosUnavailableOutcome(
      repositoryRoot,
      run,
      environment,
      sources.commands.value,
      iosReleaseContext.toolchainBaseline,
      materialized.files.length,
    )
  }
  const authoritative = validateAuthoritativeOutcome(target, run, enabledAppearances)
  const artifacts = Object.entries(sources).map(([name, source]) => (
    artifactSource(`${target}-${name}.json`, source)
  ))
  if (authoritative) {
    artifacts.push(...(target === 'android'
      ? await loadAndroidAuthoritativeArtifacts(repositoryRoot, run)
      : await loadIosAuthoritativeArtifacts(repositoryRoot, run, materialized, structural)))
  }
  assertUniqueArtifactSources(artifacts, target)
  return { target, definition, sources, run, materialized, structural, environment, authoritative, artifacts }
}

async function ensureRealDirectory(repositoryRoot, segments) {
  const resolvedRoot = await realpath(repositoryRoot)
  let current = resolvedRoot
  for (const segment of segments) {
    if (!/^[a-zA-Z0-9._-]+$/.test(segment) || segment === '.' || segment === '..') {
      throw new Error(`Unsafe native evidence directory segment: ${segment}.`)
    }
    current = path.join(current, segment)
    try {
      const stats = await lstat(current)
      if (!stats.isDirectory() || stats.isSymbolicLink()) {
        throw new Error(`${path.relative(resolvedRoot, current)} must be a real directory.`)
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
      await mkdir(current)
    }
  }
  if (await realpath(current) !== path.join(resolvedRoot, ...segments)) {
    throw new Error('Native evidence directory resolves outside the repository.')
  }
  return current
}

async function writeBytesAtomically(directory, filename, bytes) {
  if (!/^[a-zA-Z0-9._-]+$/.test(filename) || filename.startsWith('.')) {
    throw new Error(`Unsafe native evidence filename: ${filename}.`)
  }
  const temporary = path.join(directory, `.${filename}.tmp`)
  const destination = path.join(directory, filename)
  await rm(temporary, { force: true })
  try {
    await writeFile(temporary, bytes, { flag: 'wx' })
    await rename(temporary, destination)
  } finally {
    await rm(temporary, { force: true })
  }
  return bytes
}

async function writeJsonRecord(directory, relativePrefix, filename, value, candidateId) {
  const bytes = Buffer.from(`${JSON.stringify(value, null, 2)}\n`)
  await writeBytesAtomically(directory, filename, bytes)
  return {
    path: `${relativePrefix}${filename}`,
    bytes: bytes.byteLength,
    sha256: sha256(bytes),
    candidateId,
  }
}

async function persistArtifactSources(directory, relativePrefix, sources) {
  const references = []
  for (const source of sources) {
    await writeBytesAtomically(directory, source.filename, source.bytes)
    references.push({
      path: `${relativePrefix}${source.filename}`,
      bytes: source.bytes.byteLength,
      sha256: sha256(source.bytes),
    })
  }
  return references
}

function attachment(reference) {
  return { path: reference.path, bytes: reference.bytes, sha256: reference.sha256 }
}

function targetRecord(evidence, candidateId, artifacts) {
  const { target, run, materialized, structural, environment, authoritative } = evidence
  const releaseCommand = `npm run release:native:${target} -- --candidate-id ${candidateId}`
  return {
    schemaVersion: 1,
    candidateId,
    requirementId: evidence.definition.requirementId,
    status: 'passed',
    observedAt: run.checkedAt,
    method: authoritative
      ? `Candidate-bound authoritative ${target} native project verification`
      : `Candidate-bound ${target} materialization and structural preflight`,
    environment: {
      target,
      nativeOutcome: run.status,
      phase: run.phase ?? null,
      input: run.input,
      materialization: {
        doctorStatus: materialized.doctorStatus,
        exportedAt: materialized.exportedAt,
        files: materialized.files.length,
        warnings: materialized.warnings.length,
      },
      structuralPreflight: {
        checkedAt: structural.checkedAt,
        fixtureId: structural.spec.fixtureId,
        fixtureVersion: structural.spec.fixtureVersion,
        fixtureHash: structural.spec.fixtureHash,
        contractId: structural.contract.fixtureId,
        contractVersion: structural.contract.fixtureVersion,
        contractHash: structural.contract.fixtureHash,
        files: structural.files.length,
      },
      toolchain: target === 'android'
        ? { missing: run.missing ?? [], build: run.build ?? null, runtime: run.runtime?.status ?? null }
        : {
            selectedDeveloperDir: environment.selectedDeveloperDir ?? null,
            xcodeVersion: run.xcodeVersion ?? null,
            iphoneosSdk: run.iphoneosSdk ?? null,
            externalCapability: run.externalCapability ?? null,
          },
    },
    commands: [releaseCommand, recordCommand],
    assertions: [
      `The exact release candidate produced a Doctor-passed ${target} MVP ZIP with ${materialized.files.length} closed artifacts.`,
      `The committed ${target} fixture and artifact contract matched every materialized file by path, byte length, and SHA-256.`,
      authoritative
        ? `The authoritative ${target} native runner completed every required build, inspection, and runtime stage.`
        : `The overall ${target} native outcome remains unavailable; this partial record does not establish the missing authoritative toolchain stages.`,
    ],
    artifacts: artifacts.map(attachment),
  }
}

function addCommand(requirement) {
  return requirement.commands.includes(recordCommand)
    ? requirement.commands
    : [...requirement.commands, recordCommand]
}

function replaceNativeReferences(requirement, reference) {
  return [
    ...requirement.evidence.filter((evidence) => !evidence.path.startsWith(nativeRecordsPrefix)),
    reference,
  ]
}

export async function recordNativeReleaseEvidence(
  repositoryRoot,
  { beforeManifestCommit = async () => {}, fixtureCatalog: providedFixtureCatalog } = {},
) {
  const initialResult = await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
  const candidate = await verifyReleaseCandidate(repositoryRoot)
  const manifestPath = path.join(await realpath(repositoryRoot), ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))
  const initialManifestBytes = await readFile(manifestPath)
  const manifest = await readStoredMvpEvidence(repositoryRoot)
  if (manifest.candidateId !== candidate.candidateId || initialResult.candidateId !== candidate.candidateId) {
    throw new Error('Native evidence manifest is not synchronized to the verified release candidate.')
  }

  const fixtureCatalog = providedFixtureCatalog ?? await loadFixtureCatalog(repositoryRoot)
  const android = await loadTargetEvidence(repositoryRoot, candidate.candidateId, 'android', fixtureCatalog)
  const ios = await loadTargetEvidence(repositoryRoot, candidate.candidateId, 'ios', fixtureCatalog)
  const candidateHash = candidatePattern.exec(candidate.candidateId)?.[1]
  if (!candidateHash) throw new Error('Native evidence requires a valid release candidate ID.')
  const runHash = createHash('sha256')
  for (const evidence of [android, ios]) {
    for (const artifact of evidence.artifacts) {
      runHash.update(evidence.target).update('\0').update(artifact.filename).update('\0').update(artifact.bytes).update('\0')
    }
  }
  const runId = runHash.digest('hex')
  const relativePrefix = `${nativeRecordsPrefix}${candidateHash}/${runId}/`
  const runDirectory = await ensureRealDirectory(repositoryRoot, relativePrefix.slice(0, -1).split('/'))
  const androidArtifacts = await persistArtifactSources(runDirectory, relativePrefix, android.artifacts)
  const iosArtifacts = await persistArtifactSources(runDirectory, relativePrefix, ios.artifacts)

  const androidReference = await writeJsonRecord(
    runDirectory,
    relativePrefix,
    'gate-android-artifact-contract.json',
    targetRecord(android, candidate.candidateId, androidArtifacts),
    candidate.candidateId,
  )
  const iosReference = await writeJsonRecord(
    runDirectory,
    relativePrefix,
    'gate-ios-xcode.json',
    targetRecord(ios, candidate.candidateId, iosArtifacts),
    candidate.candidateId,
  )

  const webRequirement = manifest.requirements.find((requirement) => requirement.id === 'web-minimal-pwa')
  const webReferences = webRequirement.status === 'passed'
    ? webRequirement.evidence.filter((reference) => reference.candidateId === candidate.candidateId)
    : []
  const combinedAuthoritative = android.authoritative && ios.authoritative && webReferences.length > 0
  const combinedRecord = {
    schemaVersion: 1,
    candidateId: candidate.candidateId,
    requirementId: 'native-projects-all-platforms',
    status: 'passed',
    observedAt: new Date(Math.max(Date.parse(android.run.checkedAt), Date.parse(ios.run.checkedAt))).toISOString(),
    method: combinedAuthoritative
      ? 'Candidate-bound Android, iOS, and Web consumer-project authority'
      : 'Candidate-bound Android and iOS structural project integration',
    environment: {
      android: { status: android.run.status, zipSha256: android.run.input.zipSha256 },
      ios: { status: ios.run.status, zipSha256: ios.run.input.zipSha256 },
      web: { status: webRequirement.status, records: webReferences.length },
    },
    commands: [
      `npm run release:native:android -- --candidate-id ${candidate.candidateId}`,
      `npm run release:native:ios -- --candidate-id ${candidate.candidateId}`,
      recordCommand,
    ],
    assertions: [
      'The Android and iOS records consume the same verified repository candidate and independently bind their exact generated ZIP bytes.',
      combinedAuthoritative
        ? 'Android, iOS, and Web all passed their authoritative candidate-bound consumer-project gates.'
        : 'This is partial integration evidence; every unavailable native target remains a blocker for the combined requirement.',
    ],
    artifacts: [androidReference, iosReference, ...webReferences].map(attachment),
  }
  const combinedReference = await writeJsonRecord(
    runDirectory,
    relativePrefix,
    'gate-native-projects-all-platforms.json',
    combinedRecord,
    candidate.candidateId,
  )

  const sharedRequirement = manifest.requirements.find((requirement) => requirement.id === 'shared-rendering')
  const sharedRegressionReferences = sharedRequirement.evidence.filter((reference) => (
    reference.candidateId === candidate.candidateId && !reference.path.startsWith(nativeRecordsPrefix)
  ))
  const sharedAuthoritative = android.authoritative && sharedRegressionReferences.length > 0
  const sharedRecord = {
    schemaVersion: 1,
    candidateId: candidate.candidateId,
    requirementId: 'shared-rendering',
    status: 'passed',
    observedAt: android.run.checkedAt,
    method: sharedAuthoritative
      ? 'Candidate-bound canonical bitmap, cross-browser, and Android framework raster authority'
      : 'Candidate-bound Android vector structure with canonical bitmap regression evidence',
    environment: {
      android: { status: android.run.status, zipSha256: android.run.input.zipSha256 },
      regressionRecords: sharedRegressionReferences.length,
    },
    commands: [
      `npm run release:native:android -- --candidate-id ${candidate.candidateId}`,
      'npm run release:evidence:auto',
      recordCommand,
    ],
    assertions: [
      'The Android product ZIP retained the committed VectorDrawable and adaptive-icon structural contract.',
      sharedAuthoritative
        ? 'Android framework raster comparison, canonical bitmap golden, and cross-browser structure all passed for this candidate.'
        : 'Android framework raster authority remains unavailable, so this record is partial and cannot close shared rendering.',
    ],
    artifacts: [androidReference, ...sharedRegressionReferences].map(attachment),
  }
  const sharedReference = await writeJsonRecord(
    runDirectory,
    relativePrefix,
    'gate-shared-rendering-native.json',
    sharedRecord,
    candidate.candidateId,
  )

  const requirements = manifest.requirements.map((requirement) => {
    if (requirement.id === android.definition.requirementId || requirement.id === ios.definition.requirementId) {
      const evidence = requirement.id === android.definition.requirementId ? android : ios
      const reference = requirement.id === android.definition.requirementId ? androidReference : iosReference
      return {
        ...requirement,
        status: evidence.authoritative ? 'passed' : 'blocked',
        commands: addCommand(requirement),
        evidence: replaceNativeReferences(requirement, reference),
        blockers: evidence.authoritative ? [] : [evidence.run.message],
        note: evidence.authoritative
          ? `The candidate-bound authoritative ${evidence.target} native run passed.`
          : `Candidate-bound ${evidence.target} materialization and structural preflight passed; the overall native run remains unavailable.`,
      }
    }
    if (requirement.id === 'native-projects-all-platforms') {
      const blockers = []
      if (!android.authoritative) blockers.push(android.run.message)
      if (!ios.authoritative) blockers.push(ios.run.message)
      if (webReferences.length === 0) blockers.push('Current-candidate Web consumer-project evidence is missing.')
      return {
        ...requirement,
        status: combinedAuthoritative ? 'passed' : 'blocked',
        commands: addCommand(requirement),
        evidence: replaceNativeReferences(requirement, combinedReference),
        blockers,
        note: combinedAuthoritative
          ? 'Android, iOS, and Web authoritative consumer-project evidence passed for the same candidate.'
          : 'Android and iOS product materialization passed, but unavailable native authority still blocks the combined gate.',
      }
    }
    if (requirement.id === 'shared-rendering') {
      const blockers = []
      if (!android.authoritative) blockers.push('Android framework VectorDrawable reference raster comparison remains unavailable.')
      if (sharedRegressionReferences.length === 0) blockers.push('Current-candidate canonical bitmap and cross-browser evidence is missing.')
      return {
        ...requirement,
        status: sharedAuthoritative ? 'passed' : 'blocked',
        commands: addCommand(requirement),
        evidence: replaceNativeReferences(requirement, sharedReference),
        blockers,
        note: sharedAuthoritative
          ? 'Canonical bitmap, cross-browser structure, and Android framework reference raster all passed for this candidate.'
          : 'Android vector structure is recorded, but framework reference raster authority remains blocking.',
      }
    }
    return requirement
  })
  const updatedManifest = {
    ...manifest,
    overallStatus: requirements.every((requirement) => requirement.status === 'passed') ? 'passed' : 'incomplete',
    requirements,
  }
  const updatedManifestBytes = Buffer.from(`${JSON.stringify(updatedManifest, null, 2)}\n`)

  await verifyReleaseCandidate(repositoryRoot)
  await beforeManifestCommit()
  return withMvpEvidenceManifestTransaction(repositoryRoot, async ({ commit }) => {
    await verifyReleaseCandidate(repositoryRoot)
    const result = await commit({
      expectedBytes: initialManifestBytes,
      updatedBytes: updatedManifestBytes,
      changedMessage: 'MVP evidence manifest changed while native evidence was being recorded.',
      verificationMessage: 'MVP evidence manifest changed before the native evidence commit was verified.',
      verify: () => verifyMvpEvidence(repositoryRoot, { requireComplete: false }),
    })
    return {
      ...result,
      nativeRun: relativePrefix.slice(0, -1),
      outcomes: { android: android.run.status, ios: ios.run.status },
    }
  })
}

async function main() {
  if (process.argv.length !== 2) throw new Error('Usage: node scripts/record-native-release-evidence.mjs')
  console.log(JSON.stringify(await recordNativeReleaseEvidence(root), null, 2))
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
