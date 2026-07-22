import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, copyFile, cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { loadFixtureBundle } from '../fixture-catalog.mjs'
import {
  parseReleaseCandidateId,
  verifyReleaseCandidateBinding,
} from '../release-candidate-binding.mjs'
import { resetToolchainOutput } from '../safe-output-root.mjs'
import { inspectAppIconRenditions } from './verify-assetutil-appicon.mjs'
import {
  classifyExternalXcodeRunnerOutcome,
  xcodeShowBuildSettingsCommandArgs,
} from './xcode-external-capability.mjs'

const root = process.cwd()
const evidenceRoot = path.join(root, '.tmp/toolchains/ios')
const projectSource = path.join(root, 'fixtures/sample-projects/ios-toolchain')
const workRoot = path.join(evidenceRoot, 'project')
const project = path.join(workRoot, 'IconToolchain.xcodeproj')
const generatedRoot = path.join(evidenceRoot, 'generated-input')
const productExport = process.env.ICON_EXPORT_ZIP ? path.resolve(root, process.env.ICON_EXPORT_ZIP) : undefined
const inputProfile = productExport ? process.env.ICON_EXPECTED_PROFILE : 'mvp'
let expectedOptionalAppearances = ['dark', 'tinted']
const scheme = 'IconToolchain'
const commands = []
let candidateId = null
let productZipSha256 = null
let materializationPassed = false
let materializedFileCount = null
let structuralPreflightPassed = false

function execute(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    env: options.env ?? process.env,
    maxBuffer: 64 * 1024 * 1024,
  })
  commands.push({ command, args, exitCode: result.status })
  return result
}

function inputEvidence() {
  return productExport
    ? {
        kind: 'product-export',
        profile: inputProfile,
        zip: path.relative(root, productExport),
        ...(productZipSha256 ? { zipSha256: productZipSha256 } : {}),
      }
    : { kind: 'fixed-fixture', profile: inputProfile }
}

async function writeRun(value) {
  await writeFile(path.join(evidenceRoot, 'run.json'), `${JSON.stringify({
    schemaVersion: 1,
    candidateId,
    input: inputEvidence(),
    ...value,
  }, null, 2)}\n`)
}

async function finish(status, details, exitCode) {
  let finalStatus = status
  let finalDetails = details
  let finalExitCode = exitCode
  try {
    await verifyReleaseCandidateBinding(root, candidateId, 'iOS native postflight')
  } catch (error) {
    finalStatus = 'failed'
    finalDetails = {
      phase: 'candidate-integrity',
      attemptedOutcome: { status, phase: details.phase ?? null },
      message: `iOS release candidate verification failed: ${error.message}`,
    }
    finalExitCode = 1
  }
  await writeFile(path.join(evidenceRoot, 'commands.json'), `${JSON.stringify(commands, null, 2)}\n`)
  await writeRun({ status: finalStatus, checkedAt: new Date().toISOString(), ...finalDetails })
  const output = finalStatus === 'passed' ? process.stdout : process.stderr
  output.write(`${finalDetails.message}\n`)
  process.exit(finalExitCode)
}

async function sha256File(file) {
  return createHash('sha256').update(await readFile(file)).digest('hex')
}

async function hashDirectory(directory) {
  const manifest = []
  async function visit(current) {
    const entries = await readdir(current, { withFileTypes: true })
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      const absolute = path.join(current, entry.name)
      if (entry.isDirectory()) await visit(absolute)
      else manifest.push({ path: path.relative(directory, absolute), sha256: await sha256File(absolute) })
    }
  }
  await visit(directory)
  return {
    sha256: createHash('sha256').update(JSON.stringify(manifest)).digest('hex'),
    files: manifest.length,
  }
}

function findExactKey(value, key) {
  if (!value || typeof value !== 'object') return undefined
  if (Object.hasOwn(value, key)) return value[key]
  for (const child of Object.values(value)) {
    const found = findExactKey(child, key)
    if (found !== undefined) return found
  }
}

await resetToolchainOutput(root, evidenceRoot)
try {
  candidateId = parseReleaseCandidateId(process.env.ICON_RELEASE_CANDIDATE_ID)
  await verifyReleaseCandidateBinding(root, candidateId, 'iOS native preflight')
} catch (error) {
  await writeFile(path.join(evidenceRoot, 'commands.json'), '[]\n')
  await writeRun({
    status: 'failed',
    checkedAt: new Date().toISOString(),
    phase: 'candidate-preflight',
    message: `iOS release candidate verification failed: ${error.message}`,
  })
  process.stderr.write(`iOS release candidate verification failed: ${error.message}\n`)
  process.exit(1)
}
if (productExport) {
  try {
    productZipSha256 = await sha256File(productExport)
  } catch (error) {
    await finish('failed', { phase: 'input-read', message: `iOS product export is unreadable: ${error.message}` }, 1)
  }
}
await writeRun({ status: 'running', startedAt: new Date().toISOString() })

await cp(projectSource, workRoot, { recursive: true })
if (productExport) {
  const materialize = execute(process.execPath, [
    'tests/toolchains/materialize-product-export.mjs',
    'ios',
    productExport,
    generatedRoot,
    inputProfile,
  ])
  process.stdout.write(materialize.stdout ?? '')
  process.stderr.write(materialize.stderr ?? '')
  if (materialize.status !== 0) {
    await finish('failed', { phase: 'generated-input', message: 'iOS product export materialization failed.' }, materialize.status ?? 1)
  }
  const materialized = JSON.parse(await readFile(path.join(generatedRoot, '.materialized.json'), 'utf8'))
  materializedFileCount = Array.isArray(materialized.files) ? materialized.files.length : null
  const enabledAppearances = materialized.resolutionContext?.enabledAppearances
  if (
    !Array.isArray(enabledAppearances)
    || enabledAppearances.some((appearance) => appearance !== 'dark' && appearance !== 'tinted')
  ) {
    await finish(
      'failed',
      { phase: 'generated-input', message: 'iOS product materialization has an invalid appearance context.' },
      1,
    )
  }
  expectedOptionalAppearances = enabledAppearances
  const preflight = execute(process.execPath, [
    'tests/toolchains/ios/preflight.mjs',
    generatedRoot,
    inputProfile,
    enabledAppearances.join(','),
  ])
  process.stdout.write(preflight.stdout ?? '')
  process.stderr.write(preflight.stderr ?? '')
  if (preflight.status !== 0) {
    await finish('failed', { phase: 'structural-preflight', message: 'iOS generated structural preflight failed.' }, preflight.status ?? 1)
  }
  const appIconSet = path.join(workRoot, 'IconToolchain/Assets.xcassets/AppIcon.appiconset')
  await rm(appIconSet, { recursive: true, force: true })
  await cp(path.join(generatedRoot, 'Assets.xcassets/AppIcon.appiconset'), appIconSet, { recursive: true })
  await copyFile(path.join(generatedRoot, '.materialized.json'), path.join(evidenceRoot, 'materialized-input.json'))
  materializationPassed = true
  structuralPreflightPassed = true
} else {
  const preflight = execute(process.execPath, ['tests/toolchains/ios/preflight.mjs'])
  process.stdout.write(preflight.stdout ?? '')
  process.stderr.write(preflight.stderr ?? '')
  if (preflight.status !== 0) {
    await finish('failed', { phase: 'structural-preflight', message: 'iOS structural preflight failed.' }, preflight.status ?? 1)
  }
}

const { spec, artifacts: contract } = await loadFixtureBundle(root, 'ios')
async function finishExternalXcodeUnavailable(outcome) {
  await finish(outcome.status, outcome.details, outcome.exitCode)
}
const selectedDeveloperDir = process.env.DEVELOPER_DIR || execute('xcode-select', ['-p']).stdout?.trim()
const environment = {
  selectedDeveloperDir: selectedDeveloperDir || null,
  requestedDeveloperDir: process.env.DEVELOPER_DIR || null,
  candidateId,
  probes: {},
  input: inputEvidence(),
}

if (!selectedDeveloperDir || selectedDeveloperDir.endsWith('/CommandLineTools')) {
  environment.probes.xcode = 'Full Xcode is not selected.'
  await writeFile(path.join(evidenceRoot, 'environment.json'), `${JSON.stringify(environment, null, 2)}\n`)
  await finish(
    'unavailable',
    {
      phase: 'probe',
      fixtureHash: spec.fixtureHash,
      artifactContractHash: contract.fixtureHash,
      message: 'Full Xcode 26.6 is required; only Command Line Tools are selected.',
    },
    2,
  )
}

const xcodeEnv = { ...process.env, DEVELOPER_DIR: selectedDeveloperDir }
const probes = {
  xcodebuild: execute('xcodebuild', ['-version'], { env: xcodeEnv }),
  actool: execute('xcrun', ['--find', 'actool'], { env: xcodeEnv }),
  assetutil: execute('xcrun', ['--find', 'assetutil'], { env: xcodeEnv }),
  iphoneosSdk: execute('xcrun', ['--sdk', 'iphoneos', '--show-sdk-version'], { env: xcodeEnv }),
  iphonesimulatorSdk: execute('xcrun', ['--sdk', 'iphonesimulator', '--show-sdk-version'], { env: xcodeEnv }),
  sdks: execute('xcodebuild', ['-showsdks'], { env: xcodeEnv }),
}
for (const [name, result] of Object.entries(probes)) {
  environment.probes[name] = {
    exitCode: result.status,
    stdout: result.stdout?.trim(),
    stderr: result.stderr?.trim(),
  }
}
await writeFile(path.join(evidenceRoot, 'environment.json'), `${JSON.stringify(environment, null, 2)}\n`)

if (Object.values(probes).some((result) => result.status !== 0)) {
  await finish(
    'unavailable',
    {
      phase: 'probe',
      fixtureHash: spec.fixtureHash,
      artifactContractHash: contract.fixtureHash,
      message: 'The selected developer directory does not provide the complete iOS toolchain.',
    },
    2,
  )
}

const versionMatch = /^Xcode (.+)\nBuild version (.+)$/m.exec(probes.xcodebuild.stdout.trim())
const actual = {
  xcodeVersion: versionMatch?.[1],
  xcodeBuild: versionMatch?.[2],
  iphoneosSdk: probes.iphoneosSdk.stdout.trim(),
  iphonesimulatorSdk: probes.iphonesimulatorSdk.stdout.trim(),
}
const expected = {
  xcodeVersion: spec.spec.toolchainBaseline.xcodeVersion,
  xcodeBuild: spec.spec.toolchainBaseline.xcodeBuild,
  iphoneosSdk: spec.spec.toolchainBaseline.sdkVersion.replace(/^iOS /, ''),
  iphonesimulatorSdk: spec.spec.toolchainBaseline.sdkVersion.replace(/^iOS /, ''),
}
if (JSON.stringify(actual) !== JSON.stringify(expected)) {
  await finish(
    'incompatible',
    {
      phase: 'probe',
      actual,
      expected,
      fixtureHash: spec.fixtureHash,
      artifactContractHash: contract.fixtureHash,
      message: 'The selected Xcode or SDK does not match the pinned fixture baseline.',
    },
    3,
  )
}

const showBuildSettingsArgs = xcodeShowBuildSettingsCommandArgs(project)
const showSettings = execute('xcodebuild', showBuildSettingsArgs, { env: xcodeEnv })
await writeFile(path.join(evidenceRoot, 'show-build-settings.json'), showSettings.stdout || '{}\n')
if (showSettings.status !== 0) {
  const message = `${showSettings.stdout ?? ''}${showSettings.stderr ?? ''}`.trim()
  await writeFile(path.join(evidenceRoot, 'show-build-settings.log'), `${message}\n`)
  const externalOutcome = classifyExternalXcodeRunnerOutcome({
    candidateId,
    materializationPassed,
    materializedFileCount,
    structuralPreflightPassed,
    phase: 'show-build-settings',
    destination: 'generic/platform=iOS',
    xcodeVersion: actual.xcodeVersion,
    xcodeBuild: actual.xcodeBuild,
    sdkVersion: actual.iphoneosSdk,
    simulatorSdkVersion: actual.iphonesimulatorSdk,
    expectedXcodeVersion: expected.xcodeVersion,
    expectedXcodeBuild: expected.xcodeBuild,
    expectedSdkVersion: expected.iphoneosSdk,
    expectedSimulatorSdkVersion: expected.iphonesimulatorSdk,
    exitCode: showSettings.status ?? 1,
    message,
    productFailure: false,
    commandResult: {
      command: 'xcodebuild',
      args: showBuildSettingsArgs,
      exitCode: showSettings.status,
    },
    projectPath: project,
    fixtureHash: spec.fixtureHash,
    artifactContractHash: contract.fixtureHash,
  })
  if (externalOutcome) {
    await finishExternalXcodeUnavailable(externalOutcome)
  }
  await finish('failed', { phase: 'show-build-settings', message: 'xcodebuild could not resolve the fixture project.' }, 1)
}

const buildMatrix = [
  {
    id: 'device',
    configuration: 'Release',
    sdk: 'iphoneos',
    destination: 'generic/platform=iOS',
  },
  {
    id: 'simulator',
    configuration: 'Debug',
    sdk: 'iphonesimulator',
    destination: 'generic/platform=iOS Simulator',
  },
]

for (const build of buildMatrix) {
  const derivedDataPath = path.join(evidenceRoot, `DerivedData-${build.id}`)
  const resultBundlePath = path.join(evidenceRoot, `${build.id}-build.xcresult`)
  await rm(derivedDataPath, { recursive: true, force: true })
  await rm(resultBundlePath, { recursive: true, force: true })
  const result = execute(
    'xcodebuild',
    [
      '-project',
      project,
      '-scheme',
      scheme,
      '-configuration',
      build.configuration,
      '-sdk',
      build.sdk,
      '-destination',
      build.destination,
      '-derivedDataPath',
      derivedDataPath,
      '-resultBundlePath',
      resultBundlePath,
      'CODE_SIGNING_ALLOWED=NO',
      'CODE_SIGNING_REQUIRED=NO',
      'COMPILER_INDEX_STORE_ENABLE=NO',
      ...(build.id === 'device' ? ['clean'] : []),
      'build',
    ],
    { env: xcodeEnv },
  )
  const log = `${result.stdout ?? ''}${result.stderr ?? ''}`
  await writeFile(path.join(evidenceRoot, `${build.id}-build.log`), log)
  const assetCatalogWarning = /(?:warning:.*(?:actool|asset catalog|app icon|Assets\.xcassets)|(?:actool|asset catalog|app icon|Assets\.xcassets).*warning:)/i.test(
    log,
  )
  const productFailure = log.includes('com.apple.actool.errors') || assetCatalogWarning
  if (result.status !== 0) {
    const externalOutcome = classifyExternalXcodeRunnerOutcome({
      candidateId,
      materializationPassed,
      materializedFileCount,
      structuralPreflightPassed,
      phase: `${build.id}-build`,
      destination: build.destination,
      xcodeVersion: actual.xcodeVersion,
      xcodeBuild: actual.xcodeBuild,
      sdkVersion: build.id === 'device' ? actual.iphoneosSdk : actual.iphonesimulatorSdk,
      expectedXcodeVersion: expected.xcodeVersion,
      expectedXcodeBuild: expected.xcodeBuild,
      expectedSdkVersion: build.id === 'device' ? expected.iphoneosSdk : expected.iphonesimulatorSdk,
      exitCode: result.status ?? 1,
      message: log.trim(),
      productFailure,
      fixtureHash: spec.fixtureHash,
      artifactContractHash: contract.fixtureHash,
    })
    if (externalOutcome) {
      await finishExternalXcodeUnavailable(externalOutcome)
    }
  }
  if (productFailure) {
    await finish(
      'failed',
      { phase: `${build.id}-build`, exitCode: result.status, message: `The ${build.id} Xcode build failed.` },
      result.status ?? 1,
    )
  }
  if (result.status !== 0) {
    await finish(
      'failed',
      { phase: `${build.id}-build`, exitCode: result.status, message: `The ${build.id} Xcode build failed.` },
      result.status ?? 1,
    )
  }
}

const appPath = path.join(evidenceRoot, 'DerivedData-device/Build/Products/Release-iphoneos/IconToolchain.app')
const assetsCar = path.join(appPath, 'Assets.car')
const infoPlist = path.join(appPath, 'Info.plist')
try {
  await access(assetsCar)
  await access(infoPlist)
} catch {
  await finish('failed', { phase: 'inspect', message: 'The built app is missing Assets.car or Info.plist.' }, 1)
}

const plist = execute('plutil', ['-convert', 'json', '-o', '-', infoPlist])
let parsedPlist
try {
  parsedPlist = JSON.parse(plist.stdout)
} catch {
  parsedPlist = undefined
}
const appIconName = findExactKey(parsedPlist, 'CFBundleIconName')
if (plist.status !== 0 || appIconName !== 'AppIcon') {
  await finish('failed', { phase: 'inspect', message: 'The built Info.plist does not identify AppIcon.' }, 1)
}

const assetutilPath = probes.assetutil.stdout.trim()
const assetInfo = execute(assetutilPath, ['--info', assetsCar])
let parsedAssetInfo
try {
  parsedAssetInfo = JSON.parse(assetInfo.stdout)
} catch {
  parsedAssetInfo = undefined
}
await writeFile(path.join(evidenceRoot, 'assetutil-info.json'), assetInfo.stdout || '{}\n')
const appIconInspection = inspectAppIconRenditions(parsedAssetInfo, expectedOptionalAppearances)
const appIconRenditions = appIconInspection.renditions
if (
  assetInfo.status !== 0 ||
  appIconInspection.missingAppearances.length > 0 ||
  appIconInspection.unsupportedAppearanceRenditions.length > 0
) {
  await finish(
    'failed',
    {
      phase: 'inspect',
      appIconRenditions: appIconRenditions.length,
      expectedAppearances: ['any', ...expectedOptionalAppearances],
      verifiedAppearances: appIconInspection.verifiedAppearances,
      missingAppearances: appIconInspection.missingAppearances,
      unsupportedAppearanceRenditions: appIconInspection.unsupportedAppearanceRenditions.length,
      message: appIconInspection.missingAppearances.length > 0
        ? `Assets.car is missing verifiable AppIcon renditions: ${appIconInspection.missingAppearances.join(', ')}.`
        : 'Assets.car contains unsupported AppIcon appearance metadata.',
    },
    1,
  )
}

const structuralEvidence = JSON.parse(await readFile(path.join(evidenceRoot, 'structural-preflight.json'), 'utf8'))
const materializedEvidence = productExport
  ? JSON.parse(await readFile(path.join(evidenceRoot, 'materialized-input.json'), 'utf8'))
  : undefined
const evidenceHashes = {
  assetsCar: await sha256File(assetsCar),
  infoPlist: await sha256File(infoPlist),
  deviceBuildLog: await sha256File(path.join(evidenceRoot, 'device-build.log')),
  simulatorBuildLog: await sha256File(path.join(evidenceRoot, 'simulator-build.log')),
  deviceResultBundle: await hashDirectory(path.join(evidenceRoot, 'device-build.xcresult')),
  simulatorResultBundle: await hashDirectory(path.join(evidenceRoot, 'simulator-build.xcresult')),
  assetutilInfo: await sha256File(path.join(evidenceRoot, 'assetutil-info.json')),
}
await writeFile(
  path.join(evidenceRoot, 'product-inspection.json'),
  `${JSON.stringify(
    {
      appPath: path.relative(root, appPath),
      assetsCarPresent: true,
      appIconName,
      appIconRenditions: appIconRenditions.length,
      expectedAppearances: ['any', ...expectedOptionalAppearances],
      verifiedAppearances: appIconInspection.verifiedAppearances,
      evidenceHashes,
      structuralFiles: structuralEvidence.files,
      ...(materializedEvidence ? { materializedFiles: materializedEvidence.files } : {}),
    },
    null,
    2,
  )}\n`,
)
await finish('passed', {
  xcodeVersion: actual.xcodeVersion,
  xcodeBuild: actual.xcodeBuild,
  iphoneosSdk: actual.iphoneosSdk,
  fixtureId: spec.fixtureId,
  fixtureVersion: spec.fixtureVersion,
  fixtureHash: spec.fixtureHash,
  artifactContractHash: contract.fixtureHash,
  deviceBuildExitCode: 0,
  simulatorBuildExitCode: 0,
  assetsCarPresent: true,
  appIconName,
  appIconRenditions: appIconRenditions.length,
  expectedAppearances: ['any', ...expectedOptionalAppearances],
  verifiedAppearances: appIconInspection.verifiedAppearances,
  unsupportedAppearanceRenditions: appIconInspection.unsupportedAppearanceRenditions.length,
  evidenceHashes,
  note: productExport
    ? `This proves the generated MVP AppIcon build for ${['Any', ...expectedOptionalAppearances.map((appearance) => appearance[0].toUpperCase() + appearance.slice(1))].join(', ')}; it is not App Store Connect or App Review evidence.`
    : 'This proves the fixed full-contract project build only; it is not App Store Connect or App Review evidence.',
  message: 'iOS toolchain completed with the pinned Xcode baseline.',
}, 0)
