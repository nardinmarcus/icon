import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { xcodeDvtActoolExternalCapabilityMessage } from '../toolchains/ios/xcode-dvt-actool-external-capability.fixture.mjs'
import { xcodeDvtDestinationExternalCapabilityMessage } from '../toolchains/ios/xcode-dvt-destination-external-capability.fixture.mjs'
import { xcodeDvtExternalCapabilityMessage } from '../toolchains/ios/xcode-dvt-external-capability.fixture.mjs'
import { xcodeNoDvtDestinationExternalCapabilityMessage } from '../toolchains/ios/xcode-no-dvt-destination-external-capability.fixture.mjs'
import { xcodeShowBuildSettingsNoDvtExternalCapabilityMessage } from '../toolchains/ios/xcode-show-build-settings-no-dvt-external-capability.fixture.mjs'
import { recordNativeReleaseEvidence } from '../../scripts/record-native-release-evidence.mjs'
import { writeReleaseCandidate } from '../../scripts/release-candidate.mjs'
import { writeTestBrowserReleasePlan } from './browser-release-plan.fixture.mjs'
import {
  MVP_EVIDENCE_RELATIVE_PATH,
  MVP_REQUIREMENTS,
  verifyMvpEvidence,
} from '../../scripts/verify-mvp-evidence.mjs'
import { loadFixtureCatalog } from '../toolchains/fixture-catalog.mjs'

const fixtureCatalog = await loadFixtureCatalog(process.cwd())

function recordEvidence(repositoryRoot, options = {}) {
  return recordNativeReleaseEvidence(repositoryRoot, { ...options, fixtureCatalog })
}

function deferred() {
  let resolve
  const promise = new Promise((resolvePromise) => { resolve = resolvePromise })
  return { promise, resolve }
}

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`)
}

function jsonBytes(value) {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`)
}

async function writeBytes(file, bytes) {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, bytes)
}

function requirementEntry(requirement) {
  const blocked = ['native-projects-all-platforms', 'android-artifact-contract', 'ios-xcode', 'shared-rendering'].includes(requirement.id)
  return {
    id: requirement.id,
    planText: requirement.planText,
    status: blocked ? 'blocked' : 'pending',
    commands: [`verify ${requirement.id}`],
    requiredEnvironment: ['candidate-bound test environment'],
    evidence: [],
    blockers: blocked ? [`${requirement.id} authority is unavailable.`] : [],
    note: blocked ? 'The authoritative environment is unavailable.' : 'Evidence has not been recorded.',
  }
}

async function writePassedRecord(repositoryRoot, candidateId, requirementId) {
  const relativePath = `tasks/release-evidence/records/automated/gate-${requirementId}.json`
  const absolutePath = path.join(repositoryRoot, ...relativePath.split('/'))
  const record = {
    schemaVersion: 1,
    candidateId,
    requirementId,
    status: 'passed',
    observedAt: '2026-07-19T00:00:01.000Z',
    method: 'Candidate-bound test authority',
    environment: { runner: 'node:test' },
    commands: [`verify ${requirementId}`],
    assertions: ['The current-candidate regression contract passed.'],
    artifacts: [],
  }
  const bytes = Buffer.from(`${JSON.stringify(record, null, 2)}\n`)
  await mkdir(path.dirname(absolutePath), { recursive: true })
  await writeFile(absolutePath, bytes)
  return { path: relativePath, bytes: bytes.length, sha256: sha256(bytes), candidateId }
}

async function createRepository() {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-native-evidence-'))
  const initialized = spawnSync('git', ['init', '--quiet'], { cwd: repositoryRoot, encoding: 'utf8' })
  if (initialized.status !== 0) throw new Error(initialized.stderr)
  await mkdir(path.join(repositoryRoot, 'src'), { recursive: true })
  await mkdir(path.join(repositoryRoot, 'tasks', 'release-evidence'), { recursive: true })
  await writeFile(path.join(repositoryRoot, '.gitignore'), '.tmp/\n')
  await writeFile(path.join(repositoryRoot, 'src', 'app.js'), 'export const value = 1\n')
  await writeFile(path.join(repositoryRoot, 'PLAN.md'), [
    '### 17.1 公共 MVP',
    '',
    ...MVP_REQUIREMENTS.map((requirement) => `- [ ] ${requirement.planText}`),
    '',
    '### 17.2 后续里程碑',
    '',
  ].join('\n'))
  await writeTestBrowserReleasePlan(repositoryRoot)
  const candidate = await writeReleaseCandidate(repositoryRoot, '2026-07-19T00:00:00.000Z')
  const requirements = MVP_REQUIREMENTS.map(requirementEntry)
  for (const requirementId of ['web-minimal-pwa', 'shared-rendering']) {
    const requirement = requirements.find((entry) => entry.id === requirementId)
    requirement.evidence = [await writePassedRecord(repositoryRoot, candidate.candidateId, requirementId)]
    if (requirementId === 'web-minimal-pwa') {
      requirement.status = 'passed'
      requirement.blockers = []
      requirement.note = 'Web consumer authority passed.'
    }
  }
  const manifest = {
    schemaVersion: 1,
    candidateId: candidate.candidateId,
    planSection: 'PLAN.md#17.1',
    generatedAt: candidate.generatedAt,
    overallStatus: 'incomplete',
    requirements,
  }
  await writeJson(path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')), manifest)
  return { repositoryRoot, candidate }
}

function rawHash(value) {
  return createHash('sha256').update(value).digest('hex')
}

const iosBasePaths = Object.freeze([
  'Assets.xcassets/AppIcon.appiconset/AppIcon-Any-1024.png',
  'Assets.xcassets/AppIcon.appiconset/Contents.json',
  'README.md',
])
const iosAppearancePaths = Object.freeze({
  dark: 'Assets.xcassets/AppIcon.appiconset/AppIcon-Dark-1024.png',
  tinted: 'Assets.xcassets/AppIcon.appiconset/AppIcon-Tinted-1024.png',
})

function iosExternalCapability(overrides = {}) {
  const message = xcodeDvtExternalCapabilityMessage
  return {
    classification: 'coresimulator-version-too-old',
    phase: 'show-build-settings',
    tool: 'xcodebuild',
    versions: {
      xcode: '26.6',
      xcodeBuild: '17F113',
      sdk: '26.5',
      coreSimulatorInstalled: '1051.50.0',
      coreSimulatorRequired: '1051.55.0',
    },
    destination: 'generic/platform=iOS',
    exitCode: 70,
    message,
    ...overrides,
  }
}

function iosActoolExternalCapability(overrides = {}) {
  return {
    classification: 'coresimulator-version-too-old',
    phase: 'device-build',
    tool: 'xcodebuild',
    versions: {
      xcode: '26.6',
      xcodeBuild: '17F113',
      sdk: '26.5',
      coreSimulatorInstalled: '1051.50.0',
      coreSimulatorRequired: '1051.55.0',
    },
    destination: 'generic/platform=iOS',
    exitCode: 65,
    message: xcodeDvtActoolExternalCapabilityMessage,
    ...overrides,
  }
}

function iosDestinationExternalCapability(repositoryRoot, overrides = {}) {
  const message = xcodeDvtDestinationExternalCapabilityMessage.replaceAll(
    '/private/tmp/icon-toolchain',
    path.join(repositoryRoot, '.tmp/toolchains/ios'),
  )
  return {
    classification: 'coresimulator-version-too-old',
    phase: 'device-build',
    tool: 'xcodebuild',
    versions: {
      xcode: '26.6',
      xcodeBuild: '17F113',
      sdk: '26.5',
      coreSimulatorInstalled: '1051.50.0',
      coreSimulatorRequired: '1051.55.0',
    },
    destination: 'generic/platform=iOS',
    exitCode: 70,
    message,
    ...overrides,
  }
}

function iosNoDvtDestinationExternalCapability(repositoryRoot, overrides = {}) {
  const message = xcodeNoDvtDestinationExternalCapabilityMessage.replaceAll(
    '/private/tmp/icon-toolchain',
    path.join(repositoryRoot, '.tmp/toolchains/ios'),
  )
  return {
    classification: 'required-destination-unavailable',
    phase: 'device-build',
    tool: 'xcodebuild',
    versions: {
      xcode: '26.6',
      xcodeBuild: '17F113',
      sdk: '26.5',
      coreSimulatorInstalled: null,
      coreSimulatorRequired: null,
    },
    destination: 'generic/platform=iOS',
    exitCode: 70,
    message,
    ...overrides,
  }
}

function iosShowBuildSettingsNoDvtExternalCapability(overrides = {}) {
  return {
    classification: 'required-destination-unavailable',
    phase: 'show-build-settings',
    tool: 'xcodebuild',
    versions: {
      xcode: '26.6',
      xcodeBuild: '17F113',
      sdk: '26.5',
      coreSimulatorInstalled: null,
      coreSimulatorRequired: null,
    },
    destination: 'generic/platform=iOS',
    exitCode: 64,
    message: xcodeShowBuildSettingsNoDvtExternalCapabilityMessage,
    ...overrides,
  }
}

async function writeNativeEvidence(
  repositoryRoot,
  candidateId,
  target,
  status,
  { enabledAppearances = [], externalCapability } = {},
) {
  const isAndroid = target === 'android'
  const iosFixtures = isAndroid ? undefined : fixtureCatalog.get('ios')
  const checkedAt = isAndroid ? '2026-07-19T00:01:00.000Z' : '2026-07-19T00:02:00.000Z'
  const unavailableCapability = isAndroid ? undefined : (externalCapability ?? iosExternalCapability())
  const zipSha256 = rawHash(`${target}-zip`)
  const androidApkBytes = Buffer.from('authoritative-android-apk')
  const iosEvidenceBytes = {
    assetsCar: Buffer.from('compiled-assets-car'),
    infoPlist: Buffer.from('compiled-info-plist'),
    deviceBuildLog: Buffer.from('device build passed\n'),
    simulatorBuildLog: Buffer.from('simulator build passed\n'),
    assetutilInfo: jsonBytes([
      { Name: 'AppIcon' },
      ...enabledAppearances.map((appearance) => ({
        Name: `AppIcon/${appearance}`,
        Appearance: appearance,
      })),
    ]),
  }
  const iosEvidenceHashes = {
    ...Object.fromEntries(Object.entries(iosEvidenceBytes).map(([key, bytes]) => [key, rawHash(bytes)])),
    deviceResultBundle: { sha256: rawHash('device-result-bundle'), files: 1 },
    simulatorResultBundle: { sha256: rawHash('simulator-result-bundle'), files: 1 },
  }
  const input = {
    kind: 'product-export',
    profile: 'mvp',
    zip: isAndroid
      ? '.tmp/toolchains/generated/path-only.zip'
      : '.tmp/toolchains/generated/ios-appearances.zip',
    zipSha256,
  }
  const filePaths = isAndroid
    ? Array.from({ length: 17 }, (_, index) => `artifact-${index}.bin`)
    : [
        ...iosBasePaths,
        ...enabledAppearances.map((appearance) => iosAppearancePaths[appearance]),
      ].sort()
  const files = filePaths.map((filePath, index) => ({
    path: filePath,
    byteLength: index + 1,
    sha256: rawHash(`${target}-${filePath}`),
  }))
  const run = {
    schemaVersion: 1,
    candidateId,
    input,
    status,
    checkedAt,
    ...(status === 'passed' && isAndroid
      ? {
          phase: 'launcher',
          build: { status: 'passed', apkSha256: rawHash(androidApkBytes) },
          runtime: {
            status: 'passed',
            phase: 'launcher',
            candidateZipSha256: zipSha256,
            rasterComparison: { status: 'exact-match' },
            launcher: { verified: true, resources: { normal: true, round: true, monochrome: true } },
          },
        }
      : {}),
    ...(status === 'passed' && !isAndroid
      ? {
          deviceBuildExitCode: 0,
          simulatorBuildExitCode: 0,
          assetsCarPresent: true,
          appIconName: 'AppIcon',
          unsupportedAppearanceRenditions: 0,
          expectedAppearances: ['any', ...enabledAppearances],
          verifiedAppearances: ['any', ...enabledAppearances],
          evidenceHashes: iosEvidenceHashes,
        }
      : {}),
    ...(status === 'unavailable'
      ? {
          phase: isAndroid ? 'probe' : unavailableCapability.phase,
          missing: isAndroid ? ['JDK 17'] : undefined,
          message: isAndroid ? 'Android toolchain unavailable: JDK 17.' : unavailableCapability.message,
          ...(!isAndroid ? { externalCapability: unavailableCapability } : {}),
        }
      : {}),
  }
  const materialized = {
    status: 'passed',
    doctorStatus: 'passed',
    warnings: [],
    target,
    profile: 'mvp',
    resolutionContext: {
      targetEnabled: true,
      ...(!isAndroid ? { enabledAppearances } : {}),
    },
    sourceZip: input.zip,
    sourceZipSha256: zipSha256,
    exportedAt: checkedAt,
    files,
  }
  const structural = {
    status: 'structural-preflight-passed',
    checkedAt,
    input: {
      kind: 'artifact-directory',
      profile: 'mvp',
      ...(!isAndroid ? { enabledAppearances, requireFixedAnyOpaque: false } : {}),
    },
    spec: {
      fixtureId: isAndroid ? `${target}-spec` : iosFixtures.spec.fixtureId,
      fixtureVersion: isAndroid ? '1.0.0' : iosFixtures.spec.fixtureVersion,
      fixtureHash: isAndroid ? `sha256-${rawHash(`${target}-spec`)}` : iosFixtures.spec.fixtureHash,
    },
    contract: {
      fixtureId: isAndroid ? `${target}-artifacts` : iosFixtures.artifacts.fixtureId,
      fixtureVersion: isAndroid ? '1.0.0' : iosFixtures.artifacts.fixtureVersion,
      fixtureHash: isAndroid
        ? `sha256-${rawHash(`${target}-contract`)}`
        : iosFixtures.artifacts.fixtureHash,
    },
    files: (isAndroid
      ? files
      : [
          files.find((file) => file.path.endsWith('/Contents.json')),
          files.find((file) => file.path.includes('AppIcon-Any')),
          ...enabledAppearances.map((appearance) => files.find((file) => (
            file.path.includes(appearance === 'dark' ? 'AppIcon-Dark' : 'AppIcon-Tinted')
          ))),
          files.find((file) => file.path === 'README.md'),
        ]
    ).map((file) => ({ path: file.path, bytes: file.byteLength, sha256: file.sha256 })),
  }
  const environment = {
    candidateId,
    input,
    ...(isAndroid
      ? { androidHome: null }
      : {
          selectedDeveloperDir: '/Applications/Xcode.app/Contents/Developer',
          probes: {
            xcodebuild: { exitCode: 0, stdout: 'Xcode 26.6\nBuild version 17F113', stderr: '' },
            iphoneosSdk: { exitCode: 0, stdout: '26.5', stderr: '' },
            iphonesimulatorSdk: { exitCode: 0, stdout: '26.5', stderr: '' },
          },
        }),
  }
  const base = path.join(repositoryRoot, '.tmp', 'toolchains', target)
  await writeJson(path.join(base, 'run.json'), run)
  await writeJson(
    isAndroid ? path.join(base, 'generated-input', '.materialized.json') : path.join(base, 'materialized-input.json'),
    materialized,
  )
  await writeJson(path.join(base, 'structural-preflight.json'), structural)
  await writeJson(path.join(base, 'environment.json'), environment)
  await writeJson(path.join(base, 'commands.json'), isAndroid
    ? [{ command: 'node', args: [`${target}/run.mjs`] }]
    : [{
        command: 'xcodebuild',
        args: unavailableCapability.phase === 'device-build'
          ? [
              '-project', path.join(repositoryRoot, '.tmp/toolchains/ios/project/IconToolchain.xcodeproj'),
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
          : unavailableCapability.message.includes('Could not configure request to show build settings:')
            ? [
                '-project', path.join(repositoryRoot, '.tmp/toolchains/ios/project/IconToolchain.xcodeproj'),
                '-scheme', 'IconToolchain',
                '-configuration', 'Release',
                '-sdk', 'iphoneos',
                '-destination', 'generic/platform=iOS',
                '-showBuildSettings',
                '-json',
              ]
          : [
              '-sdk',
              unavailableCapability.phase === 'simulator-build' ? 'iphonesimulator' : 'iphoneos',
              '-destination',
              unavailableCapability.destination,
              unavailableCapability.phase === 'show-build-settings' ? '-showBuildSettings' : 'build',
              ...(unavailableCapability.phase === 'show-build-settings' ? ['-json'] : []),
            ],
        exitCode: unavailableCapability.exitCode,
      }])
  if (status !== 'passed') return

  if (isAndroid) {
    const buildFiles = new Map([
      ['project-input-manifest.json', jsonBytes([{ path: 'app/src/main/res/drawable/icon.xml', sha256: rawHash('icon') }])],
      ['app-debug.apk', androidApkBytes],
      ['gradle-version.log', Buffer.from('Gradle 9.5.0\n')],
      ['gradle.log', Buffer.from('BUILD SUCCESSFUL\n')],
      ['aapt2-badging.txt', Buffer.from('package: dev.icon.toolchain\n')],
      ['aapt2-resources.txt', Buffer.from('mipmap/ic_launcher\n')],
      ['aapt2-manifest.txt', Buffer.from('android:icon android:roundIcon\n')],
      ['apk-files.txt', Buffer.from('AndroidManifest.xml\nresources.arsc\n')],
    ])
    for (const [name, bytes] of buildFiles) await writeBytes(path.join(base, name), bytes)
    await writeJson(path.join(base, 'artifact-manifest.json'), [...buildFiles].map(([name, bytes]) => ({
      path: name,
      sha256: rawHash(bytes),
    })))

    const runtimeFiles = new Map([
      ['canonical-reference-manifest.json', jsonBytes({ candidateZipSha256: zipSha256 })],
      ['emulator-properties.json', jsonBytes({ serial: 'emulator-5554', sdkFull: '37.0' })],
      ['launcher-resources.json', jsonBytes(run.runtime.launcher.resources)],
      ['launcher-screenshot.png', Buffer.from('validated-launcher-png')],
      ['launcher-window.xml', Buffer.from('<hierarchy>launcher resources</hierarchy>\n')],
      ['raster-comparison.json', jsonBytes(run.runtime.rasterComparison)],
      ['runtime-commands.json', jsonBytes([{ command: 'adb', args: ['devices'] }])],
    ])
    for (const layer of ['background', 'foreground', 'monochrome']) {
      runtimeFiles.set(`render-${layer}.rgba`, Buffer.from(`${layer}-rgba`))
      runtimeFiles.set(`render-${layer}.png`, Buffer.from(`${layer}-png`))
      runtimeFiles.set(`render-${layer}.json`, jsonBytes({ layer, drawableClass: 'VectorDrawable' }))
    }
    for (const [name, bytes] of runtimeFiles) await writeBytes(path.join(base, name), bytes)
    await writeJson(path.join(base, 'runtime.json'), run.runtime)
    await writeJson(path.join(base, 'runtime-artifact-manifest.json'), [...runtimeFiles]
      .map(([name, bytes]) => ({ path: name, byteLength: bytes.byteLength, sha256: rawHash(bytes) }))
      .sort((left, right) => left.path.localeCompare(right.path)))
    return
  }

  const iosPaths = {
    assetsCar: 'DerivedData-device/Build/Products/Release-iphoneos/IconToolchain.app/Assets.car',
    infoPlist: 'DerivedData-device/Build/Products/Release-iphoneos/IconToolchain.app/Info.plist',
    deviceBuildLog: 'device-build.log',
    simulatorBuildLog: 'simulator-build.log',
    assetutilInfo: 'assetutil-info.json',
  }
  for (const [key, relativePath] of Object.entries(iosPaths)) {
    await writeBytes(path.join(base, relativePath), iosEvidenceBytes[key])
  }
  await writeJson(path.join(base, 'product-inspection.json'), {
    assetsCarPresent: true,
    appIconName: run.appIconName,
    expectedAppearances: run.expectedAppearances,
    verifiedAppearances: run.verifiedAppearances,
    evidenceHashes: run.evidenceHashes,
    materializedFiles: materialized.files,
    structuralFiles: structural.files,
  })
}

function requirement(manifest, id) {
  return manifest.requirements.find((entry) => entry.id === id)
}

async function readManifest(repositoryRoot) {
  return JSON.parse(await readFile(path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')), 'utf8'))
}

test('unavailable native runs persist partial records without closing authority gates', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'android', 'unavailable')
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'ios', 'unavailable', {
    enabledAppearances: ['dark', 'tinted'],
  })

  const result = await recordEvidence(repositoryRoot)
  assert.deepEqual(result.outcomes, { android: 'unavailable', ios: 'unavailable' })
  const manifest = await readManifest(repositoryRoot)
  for (const id of ['native-projects-all-platforms', 'android-artifact-contract', 'ios-xcode', 'shared-rendering']) {
    assert.equal(requirement(manifest, id).status, 'blocked')
    assert.ok(requirement(manifest, id).evidence.some((reference) => reference.path.includes('/records/native/')))
  }
  const androidReference = requirement(manifest, 'android-artifact-contract').evidence[0]
  const androidRecord = JSON.parse(await readFile(path.join(repositoryRoot, ...androidReference.path.split('/')), 'utf8'))
  assert.equal(androidRecord.environment.nativeOutcome, 'unavailable')
  assert.match(androidRecord.assertions.at(-1), /partial record/)
  assert.equal(androidRecord.artifacts.length, 5)
  assert.ok(androidRecord.artifacts.every((artifact) => artifact.path.includes('/records/native/')))
  const iosReference = requirement(manifest, 'ios-xcode').evidence[0]
  const iosRecord = JSON.parse(await readFile(path.join(repositoryRoot, ...iosReference.path.split('/')), 'utf8'))
  assert.equal(iosRecord.environment.materialization.files, 5)
  assert.deepEqual(iosRecord.environment.toolchain.externalCapability, iosExternalCapability())
  await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
})

test('device-build DVT actool unavailability preserves the exact candidate-bound diagnostic', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'android', 'passed')
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'ios', 'unavailable', {
    enabledAppearances: ['dark', 'tinted'],
    externalCapability: iosActoolExternalCapability(),
  })

  const result = await recordEvidence(repositoryRoot)
  assert.deepEqual(result.outcomes, { android: 'passed', ios: 'unavailable' })
  const manifest = await readManifest(repositoryRoot)
  const iosRequirement = requirement(manifest, 'ios-xcode')
  assert.equal(iosRequirement.status, 'blocked')
  assert.deepEqual(iosRequirement.blockers, [xcodeDvtActoolExternalCapabilityMessage])
  const iosRecord = JSON.parse(await readFile(
    path.join(repositoryRoot, ...iosRequirement.evidence[0].path.split('/')),
    'utf8',
  ))
  assert.equal(iosRecord.environment.materialization.files, 5)
  assert.deepEqual(iosRecord.environment.toolchain.externalCapability, iosActoolExternalCapability())
})

test('device-build DVT actool recorder rejects raw, probe, command, candidate, and version tampering', async (context) => {
  const fixtures = [
    {
      name: 'mixed raw diagnostic',
      mutate({ run }) {
        const message = `${run.message}\nAssets.xcassets: warning: AppIcon is malformed.`
        run.message = message
        run.externalCapability.message = message
      },
    },
    {
      name: 'probe SDK mismatch',
      mutate({ environment }) { environment.probes.iphoneosSdk.stdout = '26.4' },
    },
    {
      name: 'failed command exit mismatch',
      mutate({ commands }) { commands[0].exitCode = 70 },
    },
    {
      name: 'failed command project mismatch',
      mutate({ commands }) { commands[0].args[1] = '/private/tmp/other/IconToolchain.xcodeproj' },
    },
    {
      name: 'failed command scheme mismatch',
      mutate({ commands }) { commands[0].args[3] = 'OtherToolchain' },
    },
    {
      name: 'failed command configuration mismatch',
      mutate({ commands }) { commands[0].args[5] = 'Debug' },
    },
    {
      name: 'failed command derived data mismatch',
      mutate({ commands }) { commands[0].args[11] = '/private/tmp/other/DerivedData-device' },
    },
    {
      name: 'failed command result bundle mismatch',
      mutate({ commands }) { commands[0].args[13] = '/private/tmp/other/device-build.xcresult' },
    },
    {
      name: 'failed command signing flags missing',
      mutate({ commands }) { commands[0].args.splice(14, 2) },
    },
    {
      name: 'failed command clean missing',
      mutate({ commands }) { commands[0].args.splice(-2, 1) },
    },
    {
      name: 'candidate mismatch',
      mutate({ run }) { run.candidateId = `sha256-${'f'.repeat(64)}` },
    },
    {
      name: 'version record mismatch',
      mutate({ run }) { run.externalCapability.versions.coreSimulatorInstalled = '1051.55.0' },
    },
  ]

  for (const fixture of fixtures) {
    await context.test(fixture.name, async (caseContext) => {
      const { repositoryRoot, candidate } = await createRepository()
      caseContext.after(() => rm(repositoryRoot, { recursive: true, force: true }))
      await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'android', 'passed')
      await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'ios', 'unavailable', {
        enabledAppearances: ['dark', 'tinted'],
        externalCapability: iosActoolExternalCapability(),
      })
      const base = path.join(repositoryRoot, '.tmp/toolchains/ios')
      const runPath = path.join(base, 'run.json')
      const environmentPath = path.join(base, 'environment.json')
      const commandsPath = path.join(base, 'commands.json')
      const run = JSON.parse(await readFile(runPath, 'utf8'))
      const environment = JSON.parse(await readFile(environmentPath, 'utf8'))
      const commands = JSON.parse(await readFile(commandsPath, 'utf8'))
      fixture.mutate({ run, environment, commands })
      await writeJson(runPath, run)
      await writeJson(environmentPath, environment)
      await writeJson(commandsPath, commands)

      await assert.rejects(recordEvidence(repositoryRoot), /eligible candidate-bound MVP outcome|external Xcode capability/)
    })
  }
})

test('no-actool DVT destination unavailability preserves the exact candidate-bound diagnostic', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'android', 'passed')
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'ios', 'unavailable', {
    enabledAppearances: ['dark', 'tinted'],
    externalCapability: iosDestinationExternalCapability(repositoryRoot),
  })

  const result = await recordEvidence(repositoryRoot)
  assert.deepEqual(result.outcomes, { android: 'passed', ios: 'unavailable' })
  const manifest = await readManifest(repositoryRoot)
  const iosRequirement = requirement(manifest, 'ios-xcode')
  assert.equal(iosRequirement.status, 'blocked')
  assert.deepEqual(iosRequirement.blockers, [iosDestinationExternalCapability(repositoryRoot).message])
  const iosRecord = JSON.parse(await readFile(
    path.join(repositoryRoot, ...iosRequirement.evidence[0].path.split('/')),
    'utf8',
  ))
  assert.equal(iosRecord.environment.materialization.files, 5)
  assert.deepEqual(
    iosRecord.environment.toolchain.externalCapability,
    iosDestinationExternalCapability(repositoryRoot),
  )
})

test('no-actool DVT destination recorder rejects raw, probe, command, candidate, and version tampering', async (context) => {
  const fixtures = [
    {
      name: 'mixed raw diagnostic',
      mutate({ run }) {
        const message = `${run.message}\nSwiftCompile failed for destination generic/platform=iOS.`
        run.message = message
        run.externalCapability.message = message
      },
    },
    {
      name: 'raw command root mismatch',
      mutate({ run, repositoryRoot }) {
        const expectedRoot = path.join(repositoryRoot, '.tmp/toolchains/ios')
        const message = run.message.replaceAll(expectedRoot, '/private/tmp/other')
        run.message = message
        run.externalCapability.message = message
      },
    },
    { name: 'probe SDK mismatch', mutate({ environment }) { environment.probes.iphoneosSdk.stdout = '26.4' } },
    { name: 'failed command exit mismatch', mutate({ commands }) { commands[0].exitCode = 65 } },
    { name: 'failed command project mismatch', mutate({ commands }) { commands[0].args[1] = '/private/tmp/other/IconToolchain.xcodeproj' } },
    { name: 'failed command destination mismatch', mutate({ commands }) { commands[0].args[9] = 'generic/platform=iOS Simulator' } },
    { name: 'failed command result bundle mismatch', mutate({ commands }) { commands[0].args[13] = '/private/tmp/other/device-build.xcresult' } },
    { name: 'candidate mismatch', mutate({ run }) { run.candidateId = `sha256-${'f'.repeat(64)}` } },
    { name: 'version record mismatch', mutate({ run }) { run.externalCapability.versions.coreSimulatorInstalled = '1051.55.0' } },
  ]

  for (const fixture of fixtures) {
    await context.test(fixture.name, async (caseContext) => {
      const { repositoryRoot, candidate } = await createRepository()
      caseContext.after(() => rm(repositoryRoot, { recursive: true, force: true }))
      await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'android', 'passed')
      await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'ios', 'unavailable', {
        enabledAppearances: ['dark', 'tinted'],
        externalCapability: iosDestinationExternalCapability(repositoryRoot),
      })
      const base = path.join(repositoryRoot, '.tmp/toolchains/ios')
      const runPath = path.join(base, 'run.json')
      const environmentPath = path.join(base, 'environment.json')
      const commandsPath = path.join(base, 'commands.json')
      const run = JSON.parse(await readFile(runPath, 'utf8'))
      const environment = JSON.parse(await readFile(environmentPath, 'utf8'))
      const commands = JSON.parse(await readFile(commandsPath, 'utf8'))
      fixture.mutate({ run, environment, commands, repositoryRoot })
      await writeJson(runPath, run)
      await writeJson(environmentPath, environment)
      await writeJson(commandsPath, commands)
      const manifestBytes = await readFile(path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')))

      await assert.rejects(recordEvidence(repositoryRoot), /eligible candidate-bound MVP outcome|external Xcode capability/)
      assert.deepEqual(
        await readFile(path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))),
        manifestBytes,
      )
    })
  }
})

test('no-DVT missing-platform destination unavailability preserves the exact candidate-bound diagnostic', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'android', 'passed')
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'ios', 'unavailable', {
    enabledAppearances: ['dark', 'tinted'],
    externalCapability: iosNoDvtDestinationExternalCapability(repositoryRoot),
  })

  const result = await recordEvidence(repositoryRoot)
  assert.deepEqual(result.outcomes, { android: 'passed', ios: 'unavailable' })
  const manifest = await readManifest(repositoryRoot)
  const iosRequirement = requirement(manifest, 'ios-xcode')
  assert.equal(iosRequirement.status, 'blocked')
  assert.deepEqual(iosRequirement.blockers, [iosNoDvtDestinationExternalCapability(repositoryRoot).message])
  const iosRecord = JSON.parse(await readFile(
    path.join(repositoryRoot, ...iosRequirement.evidence[0].path.split('/')),
    'utf8',
  ))
  assert.equal(iosRecord.environment.materialization.files, 5)
  assert.deepEqual(
    iosRecord.environment.toolchain.externalCapability,
    iosNoDvtDestinationExternalCapability(repositoryRoot),
  )
})

test('no-DVT missing-platform recorder rejects raw, closure, command, candidate, and version tampering', async (context) => {
  const fixtures = [
    {
      name: 'mixed raw diagnostic',
      mutate({ run }) {
        const message = `${run.message}\nSwiftCompile failed for destination generic/platform=iOS.`
        run.message = message
        run.externalCapability.message = message
      },
    },
    {
      name: 'raw command root mismatch',
      mutate({ run, repositoryRoot }) {
        const expectedRoot = path.join(repositoryRoot, '.tmp/toolchains/ios')
        const message = run.message.replaceAll(expectedRoot, '/private/tmp/other')
        run.message = message
        run.externalCapability.message = message
      },
    },
    { name: 'probe SDK mismatch', mutate({ environment }) { environment.probes.iphoneosSdk.stdout = '26.4' } },
    { name: 'failed command exit mismatch', mutate({ commands }) { commands[0].exitCode = 65 } },
    { name: 'failed command project mismatch', mutate({ commands }) { commands[0].args[1] = '/private/tmp/other/IconToolchain.xcodeproj' } },
    { name: 'failed command destination mismatch', mutate({ commands }) { commands[0].args[9] = 'generic/platform=iOS Simulator' } },
    { name: 'failed command result bundle mismatch', mutate({ commands }) { commands[0].args[13] = '/private/tmp/other/device-build.xcresult' } },
    {
      name: 'incomplete materialized closure',
      mutate({ materialized, structural }) {
        materialized.files = materialized.files.filter((file) => !file.path.includes('AppIcon-Tinted'))
        structural.files = structural.files.filter((file) => !file.path.includes('AppIcon-Tinted'))
      },
    },
    {
      name: 'materialized hash mismatch',
      mutate({ structural }) { structural.files[0].sha256 = rawHash('mismatch') },
    },
    { name: 'candidate mismatch', mutate({ run }) { run.candidateId = `sha256-${'f'.repeat(64)}` } },
    { name: 'version record mismatch', mutate({ run }) { run.externalCapability.versions.sdk = '26.4' } },
  ]

  for (const fixture of fixtures) {
    await context.test(fixture.name, async (caseContext) => {
      const { repositoryRoot, candidate } = await createRepository()
      caseContext.after(() => rm(repositoryRoot, { recursive: true, force: true }))
      await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'android', 'passed')
      await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'ios', 'unavailable', {
        enabledAppearances: ['dark', 'tinted'],
        externalCapability: iosNoDvtDestinationExternalCapability(repositoryRoot),
      })
      const base = path.join(repositoryRoot, '.tmp/toolchains/ios')
      const runPath = path.join(base, 'run.json')
      const environmentPath = path.join(base, 'environment.json')
      const commandsPath = path.join(base, 'commands.json')
      const materializedPath = path.join(base, 'materialized-input.json')
      const structuralPath = path.join(base, 'structural-preflight.json')
      const run = JSON.parse(await readFile(runPath, 'utf8'))
      const environment = JSON.parse(await readFile(environmentPath, 'utf8'))
      const commands = JSON.parse(await readFile(commandsPath, 'utf8'))
      const materialized = JSON.parse(await readFile(materializedPath, 'utf8'))
      const structural = JSON.parse(await readFile(structuralPath, 'utf8'))
      fixture.mutate({ run, environment, commands, materialized, structural, repositoryRoot })
      await writeJson(runPath, run)
      await writeJson(environmentPath, environment)
      await writeJson(commandsPath, commands)
      await writeJson(materializedPath, materialized)
      await writeJson(structuralPath, structural)
      const manifestBytes = await readFile(path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')))

      await assert.rejects(recordEvidence(repositoryRoot), /eligible candidate-bound MVP outcome|external Xcode capability|materialized|structural|closed file set/)
      assert.deepEqual(
        await readFile(path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))),
        manifestBytes,
      )
    })
  }
})

test('show-build-settings no-DVT unavailability preserves the exact candidate-bound diagnostic', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'android', 'passed')
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'ios', 'unavailable', {
    enabledAppearances: ['dark', 'tinted'],
    externalCapability: iosShowBuildSettingsNoDvtExternalCapability(),
  })

  const result = await recordEvidence(repositoryRoot)
  assert.deepEqual(result.outcomes, { android: 'passed', ios: 'unavailable' })
  const manifest = await readManifest(repositoryRoot)
  const iosRequirement = requirement(manifest, 'ios-xcode')
  assert.equal(iosRequirement.status, 'blocked')
  assert.deepEqual(iosRequirement.blockers, [xcodeShowBuildSettingsNoDvtExternalCapabilityMessage])
  const iosRecord = JSON.parse(await readFile(
    path.join(repositoryRoot, ...iosRequirement.evidence[0].path.split('/')),
    'utf8',
  ))
  assert.equal(iosRecord.environment.materialization.files, 5)
  assert.deepEqual(
    iosRecord.environment.toolchain.externalCapability,
    iosShowBuildSettingsNoDvtExternalCapability(),
  )
})

test('show-build-settings no-DVT recorder rejects malformed, cross-phase, identity, and closure tampering before manifest mutation', async (context) => {
  const fixtures = [
    {
      name: 'mixed raw diagnostic',
      mutate({ run }) {
        const message = `${run.message}\nSwiftCompile failed for destination generic/platform=iOS.`
        run.message = message
        run.externalCapability.message = message
      },
    },
    {
      name: 'cross-phase claim',
      mutate({ run }) {
        run.phase = 'device-build'
        run.externalCapability.phase = 'device-build'
      },
    },
    { name: 'iphoneos SDK probe mismatch', mutate({ environment }) { environment.probes.iphoneosSdk.stdout = '26.4' } },
    { name: 'simulator SDK probe mismatch', mutate({ environment }) { environment.probes.iphonesimulatorSdk.stdout = '26.4' } },
    { name: 'failed command exit mismatch', mutate({ commands }) { commands[0].exitCode = 70 } },
    { name: 'failed command project mismatch', mutate({ commands }) { commands[0].args[1] = '/private/tmp/other/project/IconToolchain.xcodeproj' } },
    { name: 'failed command scheme mismatch', mutate({ commands }) { commands[0].args[3] = 'OtherToolchain' } },
    { name: 'failed command configuration mismatch', mutate({ commands }) { commands[0].args[5] = 'Debug' } },
    { name: 'failed command SDK mismatch', mutate({ commands }) { commands[0].args[7] = 'iphonesimulator' } },
    { name: 'failed command destination mismatch', mutate({ commands }) { commands[0].args[9] = 'generic/platform=iOS Simulator' } },
    { name: 'failed command operation mismatch', mutate({ commands }) { commands[0].args[10] = 'build' } },
    { name: 'failed command JSON flag missing', mutate({ commands }) { commands[0].args.pop() } },
    { name: 'duplicate matching failed command', mutate({ commands }) { commands.push(structuredClone(commands[0])) } },
    {
      name: 'incomplete materialized closure',
      mutate({ materialized, structural }) {
        materialized.files = materialized.files.filter((file) => !file.path.includes('AppIcon-Tinted'))
        structural.files = structural.files.filter((file) => !file.path.includes('AppIcon-Tinted'))
      },
    },
    { name: 'materialized hash mismatch', mutate({ structural }) { structural.files[0].sha256 = rawHash('mismatch') } },
    { name: 'stale candidate', mutate({ run }) { run.candidateId = `sha256-${'f'.repeat(64)}` } },
    { name: 'version record mismatch', mutate({ run }) { run.externalCapability.versions.sdk = '26.4' } },
  ]

  for (const fixture of fixtures) {
    await context.test(fixture.name, async (caseContext) => {
      const { repositoryRoot, candidate } = await createRepository()
      caseContext.after(() => rm(repositoryRoot, { recursive: true, force: true }))
      await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'android', 'passed')
      await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'ios', 'unavailable', {
        enabledAppearances: ['dark', 'tinted'],
        externalCapability: iosShowBuildSettingsNoDvtExternalCapability(),
      })
      const base = path.join(repositoryRoot, '.tmp/toolchains/ios')
      const runPath = path.join(base, 'run.json')
      const environmentPath = path.join(base, 'environment.json')
      const commandsPath = path.join(base, 'commands.json')
      const materializedPath = path.join(base, 'materialized-input.json')
      const structuralPath = path.join(base, 'structural-preflight.json')
      const run = JSON.parse(await readFile(runPath, 'utf8'))
      const environment = JSON.parse(await readFile(environmentPath, 'utf8'))
      const commands = JSON.parse(await readFile(commandsPath, 'utf8'))
      const materialized = JSON.parse(await readFile(materializedPath, 'utf8'))
      const structural = JSON.parse(await readFile(structuralPath, 'utf8'))
      fixture.mutate({ run, environment, commands, materialized, structural })
      await writeJson(runPath, run)
      await writeJson(environmentPath, environment)
      await writeJson(commandsPath, commands)
      await writeJson(materializedPath, materialized)
      await writeJson(structuralPath, structural)
      const manifestPath = path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))
      const manifestBytes = await readFile(manifestPath)

      await assert.rejects(recordEvidence(repositoryRoot), /eligible candidate-bound MVP outcome|external Xcode capability|materialized|structural|closed file set/)
      assert.deepEqual(await readFile(manifestPath), manifestBytes)
    })
  }
})

test('passed Android authority is promoted while eligible iOS external unavailability stays blocked', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'android', 'passed')
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'ios', 'unavailable', {
    enabledAppearances: ['dark', 'tinted'],
  })

  await recordEvidence(repositoryRoot)
  const manifest = await readManifest(repositoryRoot)
  assert.equal(requirement(manifest, 'android-artifact-contract').status, 'passed')
  assert.equal(requirement(manifest, 'ios-xcode').status, 'blocked')
  assert.equal(requirement(manifest, 'native-projects-all-platforms').status, 'blocked')
  assert.deepEqual(requirement(manifest, 'ios-xcode').blockers, [iosExternalCapability().message])
  assert.ok(requirement(manifest, 'native-projects-all-platforms').blockers.includes(iosExternalCapability().message))
})

test('generic failed and malformed iOS unavailable outcomes are rejected before promotion', async (context) => {
  for (const fixture of [
    { name: 'generic failed', mutate({ run }) { run.status = 'failed'; delete run.externalCapability } },
    { name: 'missing external classification', mutate({ run }) { delete run.externalCapability } },
    { name: 'mutated external message', mutate({ run }) { run.externalCapability.message = 'Unverified Xcode failure.' } },
    {
      name: 'mixed Swift product failure',
      mutate({ run }) {
        const message = `${run.message}\nSwiftCompile failed for destination generic/platform=iOS.`
        run.message = message
        run.externalCapability.message = message
      },
    },
    {
      name: 'invalid CoreSimulator version relationship',
      mutate({ run }) {
        const message = run.message.replaceAll('1051.50.0', '1051.55.0')
        run.message = message
        run.externalCapability.message = message
        run.externalCapability.versions.coreSimulatorInstalled = '1051.55.0'
      },
    },
    {
      name: 'zero external exit code',
      mutate({ run, commands }) {
        run.externalCapability.exitCode = 0
        commands[0].exitCode = 0
      },
    },
    {
      name: 'mismatched Xcode probe version',
      mutate({ environment }) { environment.probes.xcodebuild.stdout = 'Xcode 26.5\nBuild version 17F113' },
    },
    {
      name: 'mismatched destination command',
      mutate({ commands }) { commands[0].args[3] = 'generic/platform=iOS Simulator' },
    },
    {
      name: 'phase changed to an earlier successful build command',
      mutate({ run, commands }) {
        run.phase = 'device-build'
        run.externalCapability.phase = 'device-build'
        commands.splice(0, commands.length,
          {
            command: 'xcodebuild',
            args: ['-sdk', 'iphoneos', '-destination', 'generic/platform=iOS', '-showBuildSettings', '-json'],
            exitCode: 0,
          },
          {
            command: 'xcodebuild',
            args: ['-sdk', 'iphoneos', '-destination', 'generic/platform=iOS', 'build'],
            exitCode: 0,
          },
          {
            command: 'xcodebuild',
            args: ['-sdk', 'iphonesimulator', '-destination', 'generic/platform=iOS Simulator', 'build'],
            exitCode: 70,
          },
        )
      },
    },
  ]) {
    await context.test(fixture.name, async (caseContext) => {
      const { repositoryRoot, candidate } = await createRepository()
      caseContext.after(() => rm(repositoryRoot, { recursive: true, force: true }))
      await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'android', 'passed')
      await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'ios', 'unavailable', {
        enabledAppearances: ['dark', 'tinted'],
      })
      const base = path.join(repositoryRoot, '.tmp/toolchains/ios')
      const runPath = path.join(base, 'run.json')
      const environmentPath = path.join(base, 'environment.json')
      const commandsPath = path.join(base, 'commands.json')
      const run = JSON.parse(await readFile(runPath, 'utf8'))
      const environment = JSON.parse(await readFile(environmentPath, 'utf8'))
      const commands = JSON.parse(await readFile(commandsPath, 'utf8'))
      fixture.mutate({ run, environment, commands })
      await writeJson(runPath, run)
      await writeJson(environmentPath, environment)
      await writeJson(commandsPath, commands)
      const manifestBytes = await readFile(path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')))

      await assert.rejects(recordEvidence(repositoryRoot), /eligible candidate-bound MVP outcome|external Xcode capability/)
      assert.deepEqual(
        await readFile(path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))),
        manifestBytes,
      )
    })
  }
})

test('authoritative native runs promote only the requirements whose complete evidence exists', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'android', 'passed')
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'ios', 'passed', {
    enabledAppearances: ['dark', 'tinted'],
  })

  await recordEvidence(repositoryRoot)
  const manifest = await readManifest(repositoryRoot)
  for (const id of ['native-projects-all-platforms', 'android-artifact-contract', 'ios-xcode', 'shared-rendering']) {
    assert.equal(requirement(manifest, id).status, 'passed')
    assert.deepEqual(requirement(manifest, id).blockers, [])
  }
  const androidRecord = JSON.parse(await readFile(
    path.join(repositoryRoot, ...requirement(manifest, 'android-artifact-contract').evidence[0].path.split('/')),
    'utf8',
  ))
  const iosRecord = JSON.parse(await readFile(
    path.join(repositoryRoot, ...requirement(manifest, 'ios-xcode').evidence[0].path.split('/')),
    'utf8',
  ))
  assert.ok(androidRecord.artifacts.some((artifact) => artifact.path.endsWith('/android-app-debug.apk')))
  assert.ok(androidRecord.artifacts.some((artifact) => artifact.path.endsWith('/android-launcher-screenshot.png')))
  assert.ok(androidRecord.artifacts.some((artifact) => artifact.path.endsWith('/android-raster-comparison.json')))
  assert.ok(iosRecord.artifacts.some((artifact) => artifact.path.endsWith('/ios-Assets.car')))
  assert.ok(iosRecord.artifacts.some((artifact) => artifact.path.endsWith('/ios-assetutil-info.json')))
  await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
})

test('the candidate iOS release entry point selects the full public-MVP appearance scenario', async () => {
  const packageJson = JSON.parse(await readFile(path.join(process.cwd(), 'package.json'), 'utf8'))

  assert.equal(
    packageJson.scripts['release:native:ios'],
    'node tests/toolchains/run-generated-native.mjs ios ios-appearances --require-candidate',
  )
  assert.equal(
    packageJson.scripts['toolchain:ios:generated'],
    'node tests/toolchains/run-generated-native.mjs ios',
  )
})

test('malformed iOS release closures fail before manifest promotion', async (context) => {
  const cases = [
    {
      name: 'three files',
      mutate({ materialized, structural }) {
        materialized.files = materialized.files.filter((file) => (
          !file.path.includes('AppIcon-Dark') && !file.path.includes('AppIcon-Tinted')
        ))
        structural.files = structural.files.filter((file) => (
          !file.path.includes('AppIcon-Dark') && !file.path.includes('AppIcon-Tinted')
        ))
        materialized.resolutionContext.enabledAppearances = []
        structural.input.enabledAppearances = []
      },
      message: /appearance context/,
    },
    {
      name: 'four files',
      mutate({ materialized, structural }) {
        materialized.files = materialized.files.filter((file) => !file.path.includes('AppIcon-Tinted'))
        structural.files = structural.files.filter((file) => !file.path.includes('AppIcon-Tinted'))
        materialized.resolutionContext.enabledAppearances = ['dark']
        structural.input.enabledAppearances = ['dark']
      },
      message: /appearance context/,
    },
    {
      name: 'extra file',
      mutate({ materialized, structural }) {
        const extra = { path: 'unexpected.txt', byteLength: 9, sha256: rawHash('unexpected') }
        materialized.files.push(extra)
        structural.files.push({ path: extra.path, bytes: extra.byteLength, sha256: extra.sha256 })
      },
      message: /closed file set/,
    },
    {
      name: 'wrong five-path set',
      mutate({ materialized, structural }) {
        const materializedDark = materialized.files.findIndex((file) => file.path.includes('AppIcon-Dark'))
        const structuralDark = structural.files.findIndex((file) => file.path.includes('AppIcon-Dark'))
        const replacement = { path: 'unexpected.txt', byteLength: 9, sha256: rawHash('unexpected') }
        materialized.files[materializedDark] = replacement
        structural.files[structuralDark] = {
          path: replacement.path,
          bytes: replacement.byteLength,
          sha256: replacement.sha256,
        }
      },
      message: /closed file set/,
    },
    {
      name: 'duplicate file',
      mutate({ materialized, structural }) {
        materialized.files[materialized.files.length - 1] = { ...materialized.files[0] }
        structural.files[structural.files.length - 1] = { ...structural.files[0] }
      },
      message: /invalid or duplicated/,
    },
    {
      name: 'unsafe path',
      mutate({ materialized, structural }) {
        materialized.files[0].path = '../AppIcon-Any-1024.png'
        structural.files[0].path = '../AppIcon-Any-1024.png'
      },
      message: /safe relative path/,
    },
    {
      name: 'hash mismatch',
      mutate({ structural }) {
        structural.files[0].sha256 = rawHash('contradiction')
      },
      message: /differs from the materialized product artifacts/,
    },
    {
      name: 'context and file-set mismatch',
      mutate({ materialized, structural }) {
        materialized.resolutionContext.enabledAppearances = ['dark']
        structural.input.enabledAppearances = ['dark']
      },
      message: /appearance context/,
    },
    {
      name: 'cross-source appearance context mismatch',
      mutate({ structural }) {
        structural.input.enabledAppearances = ['dark']
      },
      message: /appearance context/,
    },
  ]

  for (const malformed of cases) {
    await context.test(malformed.name, async (caseContext) => {
      const { repositoryRoot, candidate } = await createRepository()
      caseContext.after(() => rm(repositoryRoot, { recursive: true, force: true }))
      await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'android', 'unavailable')
      await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'ios', 'unavailable', {
        enabledAppearances: ['dark', 'tinted'],
      })
      const base = path.join(repositoryRoot, '.tmp/toolchains/ios')
      const materializedPath = path.join(base, 'materialized-input.json')
      const structuralPath = path.join(base, 'structural-preflight.json')
      const materialized = JSON.parse(await readFile(materializedPath, 'utf8'))
      const structural = JSON.parse(await readFile(structuralPath, 'utf8'))
      malformed.mutate({ materialized, structural })
      await writeJson(materializedPath, materialized)
      await writeJson(structuralPath, structural)
      const manifestBytes = await readFile(path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')))

      await assert.rejects(recordEvidence(repositoryRoot), malformed.message)
      assert.deepEqual(
        await readFile(path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))),
        manifestBytes,
      )
    })
  }
})

test('authoritative iOS inspection must reference the same materialized and structural closure', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'android', 'passed')
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'ios', 'passed', {
    enabledAppearances: ['dark', 'tinted'],
  })
  const inspectionPath = path.join(repositoryRoot, '.tmp/toolchains/ios/product-inspection.json')
  const inspection = JSON.parse(await readFile(inspectionPath, 'utf8'))
  inspection.structuralFiles = inspection.structuralFiles.slice(0, 4)
  await writeJson(inspectionPath, inspection)

  await assert.rejects(recordEvidence(repositoryRoot), /product inspection differs/)
})

test('authoritative iOS appearance expectations must match the release context', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'android', 'passed')
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'ios', 'passed', {
    enabledAppearances: ['dark', 'tinted'],
  })
  const base = path.join(repositoryRoot, '.tmp/toolchains/ios')
  const runPath = path.join(base, 'run.json')
  const inspectionPath = path.join(base, 'product-inspection.json')
  const run = JSON.parse(await readFile(runPath, 'utf8'))
  const inspection = JSON.parse(await readFile(inspectionPath, 'utf8'))
  run.expectedAppearances = ['any', 'dark']
  run.verifiedAppearances = ['any', 'dark']
  inspection.expectedAppearances = run.expectedAppearances
  inspection.verifiedAppearances = run.verifiedAppearances
  await writeJson(runPath, run)
  await writeJson(inspectionPath, inspection)

  await assert.rejects(recordEvidence(repositoryRoot), /authoritative builds/)
})

test('candidate mismatch, contradictory file hashes, and manifest concurrency fail before promotion', async (context) => {
  const first = await createRepository()
  context.after(() => rm(first.repositoryRoot, { recursive: true, force: true }))
  await writeNativeEvidence(first.repositoryRoot, `sha256-${'f'.repeat(64)}`, 'android', 'unavailable')
  await writeNativeEvidence(first.repositoryRoot, first.candidate.candidateId, 'ios', 'unavailable', {
    enabledAppearances: ['dark', 'tinted'],
  })
  const firstManifest = await readFile(path.join(first.repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')))
  await assert.rejects(recordEvidence(first.repositoryRoot), /eligible candidate-bound MVP outcome/)
  assert.deepEqual(await readFile(path.join(first.repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))), firstManifest)

  const second = await createRepository()
  context.after(() => rm(second.repositoryRoot, { recursive: true, force: true }))
  await writeNativeEvidence(second.repositoryRoot, second.candidate.candidateId, 'android', 'unavailable')
  await writeNativeEvidence(second.repositoryRoot, second.candidate.candidateId, 'ios', 'unavailable', {
    enabledAppearances: ['dark', 'tinted'],
  })
  const structuralPath = path.join(second.repositoryRoot, '.tmp/toolchains/android/structural-preflight.json')
  const structural = JSON.parse(await readFile(structuralPath, 'utf8'))
  structural.files[0].sha256 = rawHash('contradiction')
  await writeJson(structuralPath, structural)
  await assert.rejects(recordEvidence(second.repositoryRoot), /differs from the materialized product artifacts/)

  const third = await createRepository()
  context.after(() => rm(third.repositoryRoot, { recursive: true, force: true }))
  await writeNativeEvidence(third.repositoryRoot, third.candidate.candidateId, 'android', 'unavailable')
  await writeNativeEvidence(third.repositoryRoot, third.candidate.candidateId, 'ios', 'unavailable', {
    enabledAppearances: ['dark', 'tinted'],
  })
  const manifestPath = path.join(third.repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))
  await assert.rejects(
    recordEvidence(third.repositoryRoot, {
      beforeManifestCommit: async () => writeFile(manifestPath, `${await readFile(manifestPath, 'utf8')} `),
    }),
    /manifest changed/,
  )

  const fourth = await createRepository()
  context.after(() => rm(fourth.repositoryRoot, { recursive: true, force: true }))
  await writeNativeEvidence(fourth.repositoryRoot, fourth.candidate.candidateId, 'android', 'passed')
  await writeNativeEvidence(fourth.repositoryRoot, fourth.candidate.candidateId, 'ios', 'passed', {
    enabledAppearances: ['dark', 'tinted'],
  })
  const fourthManifest = await readFile(path.join(fourth.repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')))
  await writeFile(
    path.join(fourth.repositoryRoot, '.tmp/toolchains/android/launcher-screenshot.png'),
    'tampered screenshot',
  )
  await assert.rejects(recordEvidence(fourth.repositoryRoot), /runtime artifact hash differs/)
  assert.deepEqual(
    await readFile(path.join(fourth.repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))),
    fourthManifest,
  )
})

test('does not overwrite candidate synchronization that wins while native recording is in flight', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'android', 'unavailable')
  await writeNativeEvidence(repositoryRoot, candidate.candidateId, 'ios', 'unavailable', {
    enabledAppearances: ['dark', 'tinted'],
  })
  const nativeReady = deferred()
  const releaseNative = deferred()
  const nativePromise = recordEvidence(repositoryRoot, {
    beforeManifestCommit: async () => {
      nativeReady.resolve()
      await releaseNative.promise
    },
  })
  await nativeReady.promise

  const generatedAt = '2026-07-19T00:05:00.000Z'
  const synchronizedCandidate = await writeReleaseCandidate(repositoryRoot, generatedAt)
  releaseNative.resolve()
  await assert.rejects(nativePromise, /manifest changed/)

  assert.equal(synchronizedCandidate.candidateId, candidate.candidateId)
  const manifest = await readManifest(repositoryRoot)
  assert.equal(manifest.generatedAt, generatedAt)
  assert.ok(manifest.requirements.every((entry) => (
    entry.evidence.every((reference) => !reference.path.includes('/records/native/'))
  )))
  await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
})
