import assert from 'node:assert/strict'
import test from 'node:test'
import { xcodeDvtActoolExternalCapabilityMessage } from './xcode-dvt-actool-external-capability.fixture.mjs'
import { xcodeDvtDestinationExternalCapabilityMessage } from './xcode-dvt-destination-external-capability.fixture.mjs'
import { xcodeDvtExternalCapabilityMessage } from './xcode-dvt-external-capability.fixture.mjs'
import { classifyExternalXcodeIncapability } from './xcode-external-capability.mjs'
import { xcodeNoDvtDestinationExternalCapabilityMessage } from './xcode-no-dvt-destination-external-capability.fixture.mjs'
import { xcodeShowBuildSettingsNoDvtExternalCapabilityMessage } from './xcode-show-build-settings-no-dvt-external-capability.fixture.mjs'

const candidateId = `sha256-${'a'.repeat(64)}`
const showBuildSettingsProjectPath = '/private/tmp/icon-toolchain/project/IconToolchain.xcodeproj'

function showBuildSettingsOverrides() {
  return {
    materializedFileCount: 5,
    phase: 'show-build-settings',
    exitCode: 64,
    simulatorSdkVersion: '26.5',
    expectedSimulatorSdkVersion: '26.5',
    commandResult: {
      command: 'xcodebuild',
      args: [
        '-project', showBuildSettingsProjectPath,
        '-scheme', 'IconToolchain',
        '-configuration', 'Release',
        '-sdk', 'iphoneos',
        '-destination', 'generic/platform=iOS',
        '-showBuildSettings',
        '-json',
      ],
      exitCode: 64,
    },
    projectPath: showBuildSettingsProjectPath,
  }
}

function classify(message, overrides = {}) {
  return classifyExternalXcodeIncapability({
    candidateId,
    materializationPassed: true,
    structuralPreflightPassed: true,
    phase: 'show-build-settings',
    destination: 'generic/platform=iOS',
    xcodeVersion: '26.6',
    xcodeBuild: '17F113',
    sdkVersion: '26.5',
    expectedXcodeVersion: '26.6',
    expectedXcodeBuild: '17F113',
    expectedSdkVersion: '26.5',
    exitCode: 70,
    message,
    productFailure: false,
    ...overrides,
  })
}

test('classifies only the three verified external Xcode incapabilities', async (context) => {
  const cases = [
    {
      name: 'first-launch incomplete',
      message: 'xcodebuild: error: Xcode first launch is incomplete; run sudo xcodebuild -runFirstLaunch.',
      classification: 'xcode-first-launch-incomplete',
      coreSimulatorInstalled: null,
      coreSimulatorRequired: null,
    },
    {
      name: 'CoreSimulator too old',
      message: 'xcodebuild: error: CoreSimulator 1051.50.0 is too old; Xcode requires CoreSimulator 1051.55.0.',
      classification: 'coresimulator-version-too-old',
      coreSimulatorInstalled: '1051.50.0',
      coreSimulatorRequired: '1051.55.0',
    },
    {
      name: 'required destination missing',
      message: [
        'xcodebuild: error: Unable to find a destination matching the provided destination specifier:',
        '{ generic:1, platform:iOS }',
        'Ineligible destinations: iOS 26.5 is not installed.',
      ].join('\n'),
      classification: 'required-destination-unavailable',
      coreSimulatorInstalled: null,
      coreSimulatorRequired: null,
    },
  ]

  for (const fixture of cases) {
    await context.test(fixture.name, () => {
      assert.deepEqual(classify(fixture.message), {
        classification: fixture.classification,
        phase: 'show-build-settings',
        tool: 'xcodebuild',
        versions: {
          xcode: '26.6',
          xcodeBuild: '17F113',
          sdk: '26.5',
          coreSimulatorInstalled: fixture.coreSimulatorInstalled,
          coreSimulatorRequired: fixture.coreSimulatorRequired,
        },
        destination: 'generic/platform=iOS',
        exitCode: 70,
        message: fixture.message,
      })
    })
  }
})

test('requires candidate-bound materialization and structural preflight before classification', () => {
  const message = 'xcodebuild: error: Xcode first launch is incomplete; run sudo xcodebuild -runFirstLaunch.'
  assert.equal(classify(message, { candidateId: null }), null)
  assert.equal(classify(message, { materializationPassed: false }), null)
  assert.equal(classify(message, { structuralPreflightPassed: false }), null)
})

test('preserves generic external-capability classification when an invocation prelude is present', () => {
  const message = [
    'Command line invocation:',
    '    /Applications/Xcode.app/Contents/Developer/usr/bin/xcodebuild -version',
    '',
    'xcodebuild: error: Xcode first launch is incomplete; run sudo xcodebuild -runFirstLaunch.',
  ].join('\n')

  assert.equal(classify(message)?.classification, 'xcode-first-launch-incomplete')

  assert.equal(classify([
    '2026-01-01 00:00:00.000 xcodebuild[100:200] Writing error result bundle to /var/folders/aa/sanitized0000000000000000000000/T/ResultBundle_2026-01-01_00-00-0000.xcresult',
    'xcodebuild: error: Xcode first launch is incomplete; run sudo xcodebuild -runFirstLaunch.',
  ].join('\n'))?.classification, 'xcode-first-launch-incomplete')
})

test('classifies the sanitized Xcode DVT failure envelope without changing its raw message', () => {
  assert.deepEqual(classify(xcodeDvtExternalCapabilityMessage), {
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
    message: xcodeDvtExternalCapabilityMessage,
  })
})

test('classifies the complete device-build DVT actool envelope without changing its raw message', () => {
  assert.deepEqual(classify(xcodeDvtActoolExternalCapabilityMessage, {
    materializedFileCount: 5,
    phase: 'device-build',
    exitCode: 65,
    productFailure: true,
  }), {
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
  })
})

test('classifies the complete no-actool device-build DVT destination envelope without changing its raw message', () => {
  assert.deepEqual(classify(xcodeDvtDestinationExternalCapabilityMessage, {
    materializedFileCount: 5,
    phase: 'device-build',
    exitCode: 70,
  }), {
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
    message: xcodeDvtDestinationExternalCapabilityMessage,
  })
})

test('classifies the exact Xcode 26.6 no-DVT missing-platform destination envelope', () => {
  assert.deepEqual(classify(xcodeNoDvtDestinationExternalCapabilityMessage, {
    materializedFileCount: 5,
    phase: 'device-build',
    exitCode: 70,
  }), {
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
    message: xcodeNoDvtDestinationExternalCapabilityMessage,
  })
})

test('classifies the exact Xcode 26.6 show-build-settings no-DVT missing-platform envelope', () => {
  assert.deepEqual(classify(xcodeShowBuildSettingsNoDvtExternalCapabilityMessage, {
    ...showBuildSettingsOverrides(),
  }), {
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
  })
})

test('rejects malformed, altered, extended, or mixed show-build-settings no-DVT envelopes', async (context) => {
  const lines = xcodeShowBuildSettingsNoDvtExternalCapabilityMessage.split('\n')
  const messages = [
    ['missing result bundle line', lines.slice(1).join('\n')],
    ['missing destination closure line', lines.slice(0, -1).join('\n')],
    ['reordered closure', [lines[0], lines[1], lines[4], lines[3], lines[2], lines[5]].join('\n')],
    ['extra line', `${xcodeShowBuildSettingsNoDvtExternalCapabilityMessage}\nnote: unrelated output`],
    ['wrong diagnostic timestamp', xcodeShowBuildSettingsNoDvtExternalCapabilityMessage.replace('2026-01-01 00:00:00.000', 'not-a-timestamp')],
    ['wrong result bundle root', xcodeShowBuildSettingsNoDvtExternalCapabilityMessage.replace('/var/folders/aa/', '/private/tmp/')],
    ['traversal-shaped result bundle', xcodeShowBuildSettingsNoDvtExternalCapabilityMessage.replace('/T/ResultBundle_', '/T/../ResultBundle_')],
    ['wrong result bundle filename', xcodeShowBuildSettingsNoDvtExternalCapabilityMessage.replace('ResultBundle_2026-01-01_00-00-0000.xcresult', 'Other.xcresult')],
    ['generic fallback shape', xcodeShowBuildSettingsNoDvtExternalCapabilityMessage.replace('Could not configure request to show build settings: ', '')],
    ['wrong destination specifier', xcodeShowBuildSettingsNoDvtExternalCapabilityMessage.replace('{ generic:1, platform:iOS }', '{ generic:1, platform:iOS Simulator }')],
    ['wrong scheme closure', xcodeShowBuildSettingsNoDvtExternalCapabilityMessage.replace('"IconToolchain"', '"OtherToolchain"')],
    ['wrong destination SDK', xcodeShowBuildSettingsNoDvtExternalCapabilityMessage.replace('iOS 26.5 is not installed', 'iOS 26.4 is not installed')],
    ['Swift compile failure', `${xcodeShowBuildSettingsNoDvtExternalCapabilityMessage}\nSwiftCompile failed for destination generic/platform=iOS.`],
    ['Clang compile failure', `${xcodeShowBuildSettingsNoDvtExternalCapabilityMessage}\nCompileC /private/tmp/IconToolchain.o /private/tmp/IconToolchain.m normal arm64\nclang: error: compilation failed`],
    ['link failure', `${xcodeShowBuildSettingsNoDvtExternalCapabilityMessage}\nLd /private/tmp/IconToolchain.app/IconToolchain normal\nclang: error: linker command failed with exit code 1`],
    ['asset catalog failure', `${xcodeShowBuildSettingsNoDvtExternalCapabilityMessage}\nCompileAssetCatalog failed for destination generic/platform=iOS.`],
    ['actool failure', `${xcodeShowBuildSettingsNoDvtExternalCapabilityMessage}\ncom.apple.actool.errors: AppIcon compilation failed.`],
    ['code signing failure', `${xcodeShowBuildSettingsNoDvtExternalCapabilityMessage}\nCodeSign /private/tmp/IconToolchain.app failed.`],
    ['unknown failure', `${xcodeShowBuildSettingsNoDvtExternalCapabilityMessage}\nerror: Unknown build failure.`],
  ]
  for (const [name, message] of messages) {
    await context.test(name, () => {
      assert.equal(classify(message, showBuildSettingsOverrides()), null)
    })
  }

  const contexts = [
    ['malformed candidate', { candidateId: 'sha256-not-a-candidate' }],
    ['missing materialization', { materializationPassed: false }],
    ['incomplete materialized closure', { materializedFileCount: 4 }],
    ['missing structural preflight', { structuralPreflightPassed: false }],
    ['wrong Xcode', { xcodeVersion: '26.5' }],
    ['wrong Xcode build', { xcodeBuild: '17F112' }],
    ['wrong iphoneos SDK', { sdkVersion: '26.4' }],
    ['wrong simulator SDK', { simulatorSdkVersion: '26.4' }],
    ['wrong expected Xcode', { expectedXcodeVersion: '26.5' }],
    ['wrong expected Xcode build', { expectedXcodeBuild: '17F112' }],
    ['wrong expected iphoneos SDK', { expectedSdkVersion: '26.4' }],
    ['wrong expected simulator SDK', { expectedSimulatorSdkVersion: '26.4' }],
    ['wrong phase', { phase: 'device-build' }],
    ['wrong destination', { destination: 'generic/platform=iOS Simulator' }],
    ['wrong exit', { exitCode: 70 }],
    ['product failure guard', { productFailure: true }],
    ['missing command result', { commandResult: undefined }],
    ['wrong command', { commandResult: { ...showBuildSettingsOverrides().commandResult, command: 'xcrun' } }],
    ['wrong command exit', { commandResult: { ...showBuildSettingsOverrides().commandResult, exitCode: 70 } }],
    ['wrong command project', { commandResult: { ...showBuildSettingsOverrides().commandResult, args: showBuildSettingsOverrides().commandResult.args.with(1, '/private/tmp/other/project/IconToolchain.xcodeproj') } }],
    ['wrong command scheme', { commandResult: { ...showBuildSettingsOverrides().commandResult, args: showBuildSettingsOverrides().commandResult.args.with(3, 'OtherToolchain') } }],
    ['wrong command configuration', { commandResult: { ...showBuildSettingsOverrides().commandResult, args: showBuildSettingsOverrides().commandResult.args.with(5, 'Debug') } }],
    ['wrong command SDK', { commandResult: { ...showBuildSettingsOverrides().commandResult, args: showBuildSettingsOverrides().commandResult.args.with(7, 'iphonesimulator') } }],
    ['wrong command destination', { commandResult: { ...showBuildSettingsOverrides().commandResult, args: showBuildSettingsOverrides().commandResult.args.with(9, 'generic/platform=iOS Simulator') } }],
    ['wrong command operation', { commandResult: { ...showBuildSettingsOverrides().commandResult, args: showBuildSettingsOverrides().commandResult.args.with(10, 'build') } }],
    ['missing json argument', { commandResult: { ...showBuildSettingsOverrides().commandResult, args: showBuildSettingsOverrides().commandResult.args.slice(0, -1) } }],
    ['extra command argument', { commandResult: { ...showBuildSettingsOverrides().commandResult, args: [...showBuildSettingsOverrides().commandResult.args, 'EXTRA=1'] } }],
    ['wrong project identity', { projectPath: '/private/tmp/other/project/IconToolchain.xcodeproj' }],
    ['traversal-shaped project identity', { projectPath: '/private/tmp/icon-toolchain/project/../project/IconToolchain.xcodeproj' }],
  ]
  for (const [name, override] of contexts) {
    await context.test(name, () => {
      assert.equal(classify(xcodeShowBuildSettingsNoDvtExternalCapabilityMessage, {
        ...showBuildSettingsOverrides(),
        ...override,
      }), null)
    })
  }

  await context.test('matching but unsupported Xcode baseline', () => {
    assert.equal(classify(xcodeShowBuildSettingsNoDvtExternalCapabilityMessage, {
      ...showBuildSettingsOverrides(),
      xcodeVersion: '26.5',
      xcodeBuild: '17F112',
      expectedXcodeVersion: '26.5',
      expectedXcodeBuild: '17F112',
    }), null)
  })
  await context.test('matching but unsupported SDK baseline', () => {
    assert.equal(classify(xcodeShowBuildSettingsNoDvtExternalCapabilityMessage.replaceAll('26.5', '26.4'), {
      ...showBuildSettingsOverrides(),
      sdkVersion: '26.4',
      simulatorSdkVersion: '26.4',
      expectedSdkVersion: '26.4',
      expectedSimulatorSdkVersion: '26.4',
    }), null)
  })
})

test('rejects incomplete, reordered, spliced, or wrong-context DVT destination envelopes', async (context) => {
  const cases = [
    ['missing command prelude', xcodeDvtDestinationExternalCapabilityMessage.replace('Command line invocation:\n', '')],
    ['wrong build configuration', xcodeDvtDestinationExternalCapabilityMessage.replace('-configuration Release', '-configuration Debug')],
    ['wrong command SDK', xcodeDvtDestinationExternalCapabilityMessage.replace('-sdk iphoneos', '-sdk iphonesimulator')],
    ['wrong command destination', xcodeDvtDestinationExternalCapabilityMessage.replace('-destination generic/platform=iOS', '-destination generic/platform=iOS Simulator')],
    ['wrong project', xcodeDvtDestinationExternalCapabilityMessage.replace('-scheme IconToolchain', '-scheme OtherToolchain')],
    ['spliced derived data path', xcodeDvtDestinationExternalCapabilityMessage.replace('/private/tmp/icon-toolchain/DerivedData-device', '/private/tmp/other/DerivedData-device')],
    ['traversal-shaped project path', xcodeDvtDestinationExternalCapabilityMessage.replace('/private/tmp/icon-toolchain/project/IconToolchain.xcodeproj', '/private/tmp/icon-toolchain/project/../other/IconToolchain.xcodeproj')],
    ['wrong result bundle path', xcodeDvtDestinationExternalCapabilityMessage.replaceAll('/private/tmp/icon-toolchain/device-build.xcresult', '/private/tmp/other/device-build.xcresult')],
    ['wrong SDKROOT', xcodeDvtDestinationExternalCapabilityMessage.replace('SDKROOT = iphoneos26.5', 'SDKROOT = iphoneos26.4')],
    ['reordered DVT domain and code', xcodeDvtDestinationExternalCapabilityMessage.replace('Domain: DVTCoreSimulatorAdditionsErrorDomain\nCode: 3', 'Code: 3\nDomain: DVTCoreSimulatorAdditionsErrorDomain')],
    ['duplicated DVT presenter', xcodeDvtDestinationExternalCapabilityMessage.replace('Domain: DVTCoreSimulatorAdditionsErrorDomain', 'DVTErrorPresenter: Unable to load simulator devices.\nDomain: DVTCoreSimulatorAdditionsErrorDomain')],
    ['arbitrary DVT presenter prefix', xcodeDvtDestinationExternalCapabilityMessage.replace('2026-01-01 00:00:00.000 xcodebuild[100:200]  DVTErrorPresenter:', 'arbitrary-prefix DVTErrorPresenter:')],
    ['invalid CoreSimulator version relationship', xcodeDvtDestinationExternalCapabilityMessage.replaceAll('1051.50.0', '1051.55.0')],
    ['spliced iOSSimulator version pair', xcodeDvtDestinationExternalCapabilityMessage.replace('returned nil (Error Domain=', 'returned nil (Current version (1.0) is older than build version (2.0). Error Domain=')],
    ['arbitrary iOSSimulator prefix', xcodeDvtDestinationExternalCapabilityMessage.replace('2026-01-01 00:00:00.001 xcodebuild[100:200]  iOSSimulator:', 'arbitrary-prefix iOSSimulator:')],
    ['missing simulator disabled closure', xcodeDvtDestinationExternalCapabilityMessage.replace('Simulator device support disabled.', 'Simulator device support degraded.')],
    ['wrong destination specifier', xcodeDvtDestinationExternalCapabilityMessage.replace('{ generic:1, platform:iOS }', '{ generic:1, platform:iOS Simulator }')],
    ['wrong ineligible scheme', xcodeDvtDestinationExternalCapabilityMessage.replace('for the "IconToolchain" scheme:', 'for the "OtherToolchain" scheme:')],
    ['wrong required SDK', xcodeDvtDestinationExternalCapabilityMessage.replace('iOS 26.5 is not installed', 'iOS 26.4 is not installed')],
    ['actool-mixed envelope', `${xcodeDvtDestinationExternalCapabilityMessage}\n/* com.apple.actool.errors */`],
    ['unknown extra line', `${xcodeDvtDestinationExternalCapabilityMessage}\nnote: unrelated extra output`],
  ]

  for (const [name, message] of cases) {
    await context.test(name, () => {
      assert.equal(classify(message, {
        materializedFileCount: 5,
        phase: 'device-build',
        exitCode: 70,
      }), null)
    })
  }

  for (const [name, overrides] of [
    ['wrong Xcode', { xcodeVersion: '26.5' }],
    ['wrong Xcode build', { xcodeBuild: '17F112' }],
    ['wrong expected Xcode', { expectedXcodeVersion: '26.5' }],
    ['wrong expected Xcode build', { expectedXcodeBuild: '17F112' }],
    ['wrong expected SDK', { expectedSdkVersion: '26.4' }],
    ['wrong phase', { phase: 'show-build-settings' }],
    ['wrong destination', { destination: 'generic/platform=iOS Simulator' }],
    ['wrong exit', { exitCode: 65 }],
    ['wrong file count', { materializedFileCount: 4 }],
    ['missing materialization', { materializationPassed: false }],
    ['missing structural preflight', { structuralPreflightPassed: false }],
    ['product failure guard', { productFailure: true }],
  ]) {
    await context.test(name, () => {
      assert.equal(classify(xcodeDvtDestinationExternalCapabilityMessage, {
        materializedFileCount: 5,
        phase: 'device-build',
        exitCode: 70,
        ...overrides,
      }), null)
    })
  }

})

test('rejects incomplete, altered, or product-failure no-DVT destination envelopes', async (context) => {
  const noDvtLines = xcodeNoDvtDestinationExternalCapabilityMessage.split('\n')
  const cases = [
    ['missing command prelude', xcodeNoDvtDestinationExternalCapabilityMessage.replace('Command line invocation:\n', '')],
    ['missing invocation', noDvtLines.filter((_, index) => index !== 1).join('\n')],
    ['missing settings header', xcodeNoDvtDestinationExternalCapabilityMessage.replace('Build settings from command line:\n', '')],
    ['altered settings header', xcodeNoDvtDestinationExternalCapabilityMessage.replace('Build settings from command line:', 'Build settings:')],
    ['closure only', noDvtLines.slice(-5).join('\n')],
    ['wrong build configuration', xcodeNoDvtDestinationExternalCapabilityMessage.replace('-configuration Release', '-configuration Debug')],
    ['wrong command SDK', xcodeNoDvtDestinationExternalCapabilityMessage.replace('-sdk iphoneos', '-sdk iphonesimulator')],
    ['wrong command destination', xcodeNoDvtDestinationExternalCapabilityMessage.replace('-destination generic/platform=iOS', '-destination generic/platform=iOS Simulator')],
    ['wrong scheme', xcodeNoDvtDestinationExternalCapabilityMessage.replace('-scheme IconToolchain', '-scheme OtherToolchain')],
    ['spliced derived data path', xcodeNoDvtDestinationExternalCapabilityMessage.replace('/private/tmp/icon-toolchain/DerivedData-device', '/private/tmp/other/DerivedData-device')],
    ['traversal-shaped project path', xcodeNoDvtDestinationExternalCapabilityMessage.replace('/private/tmp/icon-toolchain/project/IconToolchain.xcodeproj', '/private/tmp/icon-toolchain/project/../other/IconToolchain.xcodeproj')],
    ['wrong result bundle path', xcodeNoDvtDestinationExternalCapabilityMessage.replaceAll('/private/tmp/icon-toolchain/device-build.xcresult', '/private/tmp/other/device-build.xcresult')],
    ['wrong SDKROOT', xcodeNoDvtDestinationExternalCapabilityMessage.replace('SDKROOT = iphoneos26.5', 'SDKROOT = iphoneos26.4')],
    ['missing result-bundle line', xcodeNoDvtDestinationExternalCapabilityMessage.replace('Writing result bundle at path:\n', '')],
    ['wrong destination specifier', xcodeNoDvtDestinationExternalCapabilityMessage.replace('{ generic:1, platform:iOS }', '{ generic:1, platform:iOS Simulator }')],
    ['wrong ineligible scheme', xcodeNoDvtDestinationExternalCapabilityMessage.replace('for the "IconToolchain" scheme:', 'for the "OtherToolchain" scheme:')],
    ['wrong required SDK', xcodeNoDvtDestinationExternalCapabilityMessage.replace('iOS 26.5 is not installed', 'iOS 26.4 is not installed')],
    ['incomplete closure', xcodeNoDvtDestinationExternalCapabilityMessage.replace('\n\tIneligible destinations for the "IconToolchain" scheme:', '')],
    ['unknown extra error', `${xcodeNoDvtDestinationExternalCapabilityMessage}\nerror: Unknown build failure.`],
    ['Swift compile failure', `${xcodeNoDvtDestinationExternalCapabilityMessage}\nSwiftCompile failed for destination generic/platform=iOS.`],
    ['Clang compile failure', `${xcodeNoDvtDestinationExternalCapabilityMessage}\nCompileC /private/tmp/IconToolchain.o /private/tmp/IconToolchain.m normal arm64\nclang: error: compilation failed`],
    ['link failure', `${xcodeNoDvtDestinationExternalCapabilityMessage}\nLd /private/tmp/IconToolchain.app/IconToolchain normal\nclang: error: linker command failed with exit code 1`],
    ['asset-catalog failure', `${xcodeNoDvtDestinationExternalCapabilityMessage}\nCompileAssetCatalog failed for destination generic/platform=iOS.`],
    ['actool failure', `${xcodeNoDvtDestinationExternalCapabilityMessage}\ncom.apple.actool.errors: AppIcon compilation failed.`],
    ['code-signing failure', `${xcodeNoDvtDestinationExternalCapabilityMessage}\nCodeSign /private/tmp/IconToolchain.app failed.`],
  ]

  for (const [name, message] of cases) {
    await context.test(name, () => {
      assert.equal(classify(message, {
        materializedFileCount: 5,
        phase: 'device-build',
        exitCode: 70,
      }), null)
    })
  }

  for (const [name, overrides] of [
    ['wrong Xcode', { xcodeVersion: '26.5' }],
    ['wrong Xcode build', { xcodeBuild: '17F112' }],
    ['wrong SDK', { sdkVersion: '26.4' }],
    ['wrong expected Xcode', { expectedXcodeVersion: '26.5' }],
    ['wrong expected Xcode build', { expectedXcodeBuild: '17F112' }],
    ['wrong expected SDK', { expectedSdkVersion: '26.4' }],
    ['wrong phase', { phase: 'show-build-settings' }],
    ['wrong destination', { destination: 'generic/platform=iOS Simulator' }],
    ['wrong exit', { exitCode: 65 }],
    ['wrong file count', { materializedFileCount: 4 }],
    ['missing materialization', { materializationPassed: false }],
    ['missing structural preflight', { structuralPreflightPassed: false }],
    ['product failure guard', { productFailure: true }],
  ]) {
    await context.test(name, () => {
      assert.equal(classify(xcodeNoDvtDestinationExternalCapabilityMessage, {
        materializedFileCount: 5,
        phase: 'device-build',
        exitCode: 70,
        ...overrides,
      }), null)
    })
  }

  await context.test('matching but unsupported Xcode baseline', () => {
    assert.equal(classify(xcodeNoDvtDestinationExternalCapabilityMessage, {
      materializedFileCount: 5,
      phase: 'device-build',
      exitCode: 70,
      xcodeVersion: '26.5',
      xcodeBuild: '17F112',
      expectedXcodeVersion: '26.5',
      expectedXcodeBuild: '17F112',
    }), null)
  })

  await context.test('matching but unsupported SDK baseline', () => {
    assert.equal(classify(xcodeNoDvtDestinationExternalCapabilityMessage.replaceAll('26.5', '26.4'), {
      materializedFileCount: 5,
      phase: 'device-build',
      exitCode: 70,
      sdkVersion: '26.4',
      expectedSdkVersion: '26.4',
    }), null)
  })
})

test('rejects genuine or mixed product failures in the DVT destination envelope', async (context) => {
  for (const failure of [
    'SwiftCompile failed for destination generic/platform=iOS.',
    'CompileC /private/tmp/IconToolchain.o /private/tmp/IconToolchain.m normal arm64\nclang: error: compilation failed',
    'Ld /private/tmp/IconToolchain.app/IconToolchain normal\nclang: error: linker command failed with exit code 1',
    'CompileAssetCatalog failed for destination generic/platform=iOS.',
    'Assets.xcassets: warning: AppIcon has an unassigned child.',
    'com.apple.actool.errors: AppIcon compilation failed.',
    'error: Unknown build failure.',
  ]) {
    await context.test(failure.split('\n').at(-1), () => {
      assert.equal(classify(xcodeDvtDestinationExternalCapabilityMessage.replace(
        'xcodebuild: error: Unable to find a destination',
        `${failure}\nxcodebuild: error: Unable to find a destination`,
      ), {
        materializedFileCount: 5,
        phase: 'device-build',
        exitCode: 70,
      }), null)
    })
  }
})

test('rejects incomplete or mismatched device-build DVT actool envelopes', async (context) => {
  const cases = [
    {
      name: 'missing actool error marker',
      message: xcodeDvtActoolExternalCapabilityMessage.replace('/* com.apple.actool.errors */\n', ''),
    },
    {
      name: 'missing DVT presenter',
      message: xcodeDvtActoolExternalCapabilityMessage.replace('DVTErrorPresenter: Unable to load simulator devices.', 'DVTErrorPresenter: Simulator warning.'),
    },
    {
      name: 'non-empty supported runtimes',
      message: xcodeDvtActoolExternalCapabilityMessage.replace('supportedRuntimes=[]', 'supportedRuntimes=[iOS 26.5]'),
    },
    {
      name: 'missing simulator-disabled closure',
      message: xcodeDvtActoolExternalCapabilityMessage.replace('Simulator device support disabled.', 'Simulator device support degraded.'),
    },
    {
      name: 'wrong failed command closure',
      message: xcodeDvtActoolExternalCapabilityMessage.replace('\tCompileAssetCatalogVariant thinned', '\tSwiftCompile normal arm64'),
    },
    {
      name: 'spliced failed command app path',
      message: xcodeDvtActoolExternalCapabilityMessage.replace(
        '\tCompileAssetCatalogVariant thinned /private/tmp/icon-toolchain/DerivedData-device/Build/Products/Release-iphoneos/IconToolchain.app',
        '\tCompileAssetCatalogVariant thinned /private/tmp/other/IconToolchain.app',
      ),
    },
    {
      name: 'spliced opening and failed app paths',
      message: xcodeDvtActoolExternalCapabilityMessage.replaceAll(
        '/private/tmp/icon-toolchain/DerivedData-device/Build/Products/Release-iphoneos/IconToolchain.app',
        '/private/tmp/other/DerivedData-device/Build/Products/Release-iphoneos/IconToolchain.app',
      ),
    },
    {
      name: 'spliced project working directory',
      message: xcodeDvtActoolExternalCapabilityMessage.replace(
        '    cd /private/tmp/icon-toolchain/project',
        '    cd /private/tmp/other',
      ),
    },
    {
      name: 'spliced actool input path',
      message: xcodeDvtActoolExternalCapabilityMessage.replace(
        '/usr/bin/actool /private/tmp/icon-toolchain/project/IconToolchain/Assets.xcassets',
        '/usr/bin/actool /private/tmp/other/IconToolchain/Assets.xcassets',
      ),
    },
    {
      name: 'spliced actool error path',
      message: xcodeDvtActoolExternalCapabilityMessage.replace(
        '\n/private/tmp/icon-toolchain/project/IconToolchain/Assets.xcassets: error:',
        '\n/private/tmp/other/IconToolchain/Assets.xcassets: error:',
      ),
    },
    {
      name: 'spliced actool result path',
      message: xcodeDvtActoolExternalCapabilityMessage.replace(
        '/private/tmp/icon-toolchain/DerivedData-device/Build/Intermediates.noindex/IconToolchain.build/Release-iphoneos/IconToolchain.build/assetcatalog_output/thinned/AppIcon60x60@2x.png',
        '/private/tmp/other/assetcatalog_output/thinned/AppIcon60x60@2x.png',
      ),
    },
    {
      name: 'additional compilation result outside the evidence root',
      message: xcodeDvtActoolExternalCapabilityMessage.replace(
        '/* com.apple.actool.compilation-results */',
        '/* com.apple.actool.compilation-results */\n/private/tmp/unrelated/outside.txt',
      ),
    },
    {
      name: 'traversal-shaped compilation result outside the actool output',
      message: xcodeDvtActoolExternalCapabilityMessage.replace(
        'AppIcon60x60@2x.png',
        '../../outside.txt',
      ),
    },
    {
      name: 'DVT presenter block embedded in compilation results',
      message: xcodeDvtActoolExternalCapabilityMessage.replace(
        '\n\n2026-01-01 00:00:00.000 xcodebuild[100:200] DVTErrorPresenter: Unable to load simulator devices.',
        '\n2026-01-01 00:00:00.000 xcodebuild[100:200] DVTErrorPresenter: Unable to load simulator devices.',
      ),
    },
    {
      name: 'invalid CoreSimulator version relationship',
      message: xcodeDvtActoolExternalCapabilityMessage.replaceAll('1051.50.0', '1051.55.0'),
    },
    { name: 'wrong Xcode', message: xcodeDvtActoolExternalCapabilityMessage, overrides: { xcodeVersion: '26.5' } },
    { name: 'wrong Xcode build', message: xcodeDvtActoolExternalCapabilityMessage, overrides: { xcodeBuild: '17F112' } },
    { name: 'wrong SDK', message: xcodeDvtActoolExternalCapabilityMessage, overrides: { sdkVersion: '26.4' } },
    { name: 'wrong expected Xcode', message: xcodeDvtActoolExternalCapabilityMessage, overrides: { expectedXcodeVersion: '26.5' } },
    { name: 'wrong expected Xcode build', message: xcodeDvtActoolExternalCapabilityMessage, overrides: { expectedXcodeBuild: '17F112' } },
    { name: 'wrong expected SDK', message: xcodeDvtActoolExternalCapabilityMessage, overrides: { expectedSdkVersion: '26.4' } },
    { name: 'wrong destination', message: xcodeDvtActoolExternalCapabilityMessage, overrides: { destination: 'generic/platform=iOS Simulator' } },
    { name: 'wrong phase', message: xcodeDvtActoolExternalCapabilityMessage, overrides: { phase: 'simulator-build' } },
    { name: 'wrong exit', message: xcodeDvtActoolExternalCapabilityMessage, overrides: { exitCode: 70 } },
    { name: 'wrong materialized file count', message: xcodeDvtActoolExternalCapabilityMessage, overrides: { materializedFileCount: 4 } },
    { name: 'missing materialization', message: xcodeDvtActoolExternalCapabilityMessage, overrides: { materializationPassed: false } },
    { name: 'missing structural preflight', message: xcodeDvtActoolExternalCapabilityMessage, overrides: { structuralPreflightPassed: false } },
  ]

  for (const fixture of cases) {
    await context.test(fixture.name, () => {
      assert.equal(classify(fixture.message, {
        materializedFileCount: 5,
        phase: 'device-build',
        exitCode: 65,
        productFailure: true,
        ...fixture.overrides,
      }), null)
    })
  }
})

test('rejects genuine or mixed product failures in the device-build DVT actool envelope', async (context) => {
  for (const failure of [
    'Assets.xcassets: warning: AppIcon has an unassigned child.',
    'Assets.xcassets: error: AppIcon contains an invalid rendition.',
    'com.apple.actool.errors: AppIcon compilation failed.',
    'SwiftCompile failed for destination generic/platform=iOS.',
    'CompileC /private/tmp/IconToolchain.o /private/tmp/IconToolchain.m normal arm64\nclang: error: compilation failed',
    'Ld /private/tmp/IconToolchain.app/IconToolchain normal\nclang: error: linker command failed with exit code 1',
    'Undefined symbols for architecture arm64:',
    'error: Unknown build failure.',
  ]) {
    await context.test(failure.split('\n').at(-1), () => {
      const mixedMessage = xcodeDvtActoolExternalCapabilityMessage.replace(
        '\n2026-01-01 00:00:00.000 xcodebuild[100:200] DVTErrorPresenter:',
        `\n${failure}\n2026-01-01 00:00:00.000 xcodebuild[100:200] DVTErrorPresenter:`,
      )
      assert.equal(classify(mixedMessage, {
        materializedFileCount: 5,
        phase: 'device-build',
        exitCode: 65,
        productFailure: true,
      }), null)
    })
  }
})

test('rejects incomplete or mismatched DVT failure envelopes', async (context) => {
  const cases = [
    {
      name: 'Failure Reason alone',
      message: 'Failure Reason: CoreSimulator 1051.50.0 is older than required CoreSimulator 1051.55.0.',
    },
    {
      name: 'wrong installed version relationship',
      message: xcodeDvtExternalCapabilityMessage.replaceAll('1051.50.0', '1051.55.0'),
    },
    {
      name: 'wrong required SDK',
      message: xcodeDvtExternalCapabilityMessage.replace('iOS 26.5 is not installed', 'iOS 26.4 is not installed'),
    },
    {
      name: 'wrong destination',
      message: xcodeDvtExternalCapabilityMessage,
      overrides: { destination: 'generic/platform=iOS Simulator' },
    },
    {
      name: 'zero exit',
      message: xcodeDvtExternalCapabilityMessage,
      overrides: { exitCode: 0 },
    },
    {
      name: 'materialization prerequisite missing',
      message: xcodeDvtExternalCapabilityMessage,
      overrides: { materializationPassed: false },
    },
    {
      name: 'structural prerequisite missing',
      message: xcodeDvtExternalCapabilityMessage,
      overrides: { structuralPreflightPassed: false },
    },
  ]

  for (const fixture of cases) {
    await context.test(fixture.name, () => {
      assert.equal(classify(fixture.message, fixture.overrides), null)
    })
  }
})

test('rejects DVT envelopes mixed with genuine product failures', async (context) => {
  for (const failure of [
    'SwiftCompile failed for destination generic/platform=iOS.',
    'CompileC /tmp/IconToolchain.o /tmp/IconToolchain.m normal arm64\nclang: error: compilation failed',
    'Ld /tmp/IconToolchain.app/IconToolchain normal\nclang: error: linker command failed with exit code 1',
    'CompileAssetCatalog failed for destination generic/platform=iOS.',
    'com.apple.actool.errors: AppIcon compilation failed.',
  ]) {
    await context.test(failure.split('\n').at(-1), () => {
      assert.equal(classify(`${xcodeDvtExternalCapabilityMessage}\n${failure}`), null)
    })
  }
})

test('keeps unknown and genuine build or asset failures outside unavailable', () => {
  assert.equal(classify('xcodebuild: error: The operation could not be completed.'), null)
  assert.equal(classify('SwiftCompile failed for destination generic/platform=iOS.'), null)
  assert.equal(classify('Xcode first launch is complete; xcodebuild -runFirstLaunch is not required.'), null)
  assert.equal(classify(
    'xcodebuild: error: Unable to find a destination matching the provided destination specifier. Ineligible destinations.',
    { destination: 'generic/platform=iOS Simulator' },
  ), null)
  assert.equal(classify(
    'com.apple.actool.errors: AppIcon compilation failed. Unable to find a destination matching the provided destination specifier.',
    { phase: 'device-build', productFailure: true },
  ), null)
  assert.equal(classify([
    'SwiftCompile failed for destination generic/platform=iOS.',
    'note: CoreSimulator 1.0 is older than required CoreSimulator 2.0.',
  ].join('\n'), { phase: 'device-build' }), null)
  assert.equal(classify([
    'Ld /tmp/IconToolchain.app/IconToolchain normal',
    'clang: error: linker command failed with exit code 1',
    'xcodebuild: error: CoreSimulator 1051.50.0 is too old; Xcode requires CoreSimulator 1051.55.0.',
  ].join('\n'), { phase: 'device-build' }), null)
  assert.equal(classify([
    'Signing phase failed unexpectedly.',
    'xcodebuild: error: CoreSimulator 1051.50.0 is too old; Xcode requires CoreSimulator 1051.55.0.',
  ].join('\n'), { phase: 'device-build' }), null)
})
