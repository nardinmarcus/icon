import assert from 'node:assert/strict'
import test from 'node:test'
import { xcodeDvtActoolExternalCapabilityMessage } from './xcode-dvt-actool-external-capability.fixture.mjs'
import { xcodeDvtDestinationExternalCapabilityMessage } from './xcode-dvt-destination-external-capability.fixture.mjs'
import { xcodeDvtExternalCapabilityMessage } from './xcode-dvt-external-capability.fixture.mjs'
import { xcodeNoDvtDestinationExternalCapabilityMessage } from './xcode-no-dvt-destination-external-capability.fixture.mjs'
import { xcodeShowBuildSettingsNoDvtExternalCapabilityMessage } from './xcode-show-build-settings-no-dvt-external-capability.fixture.mjs'
import { classifyExternalXcodeRunnerOutcome } from './xcode-external-capability.mjs'

const candidateId = `sha256-${'a'.repeat(64)}`
const fixtureHash = `sha256-${'b'.repeat(64)}`
const artifactContractHash = `sha256-${'c'.repeat(64)}`

function classify(message, overrides = {}) {
  return classifyExternalXcodeRunnerOutcome({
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
    fixtureHash,
    artifactContractHash,
    ...overrides,
  })
}

test('runner creates an unavailable outcome from the exact sanitized DVT envelope', () => {
  const outcome = classify(xcodeDvtExternalCapabilityMessage)

  assert.equal(outcome.status, 'unavailable')
  assert.equal(outcome.exitCode, 2)
  assert.equal(outcome.details.phase, 'show-build-settings')
  assert.equal(outcome.details.fixtureHash, fixtureHash)
  assert.equal(outcome.details.artifactContractHash, artifactContractHash)
  assert.equal(outcome.details.message, xcodeDvtExternalCapabilityMessage)
  assert.equal(outcome.details.externalCapability.message, xcodeDvtExternalCapabilityMessage)
  assert.deepEqual(outcome.details.externalCapability.versions, {
    xcode: '26.6',
    xcodeBuild: '17F113',
    sdk: '26.5',
    coreSimulatorInstalled: '1051.50.0',
    coreSimulatorRequired: '1051.55.0',
  })
})

test('runner lets only the complete device-build DVT envelope pass the broad actool guard', () => {
  const outcome = classify(xcodeDvtActoolExternalCapabilityMessage, {
    materializedFileCount: 5,
    phase: 'device-build',
    exitCode: 65,
    productFailure: true,
  })

  assert.equal(outcome.status, 'unavailable')
  assert.equal(outcome.exitCode, 2)
  assert.equal(outcome.details.phase, 'device-build')
  assert.equal(outcome.details.message, xcodeDvtActoolExternalCapabilityMessage)
  assert.equal(outcome.details.externalCapability.message, xcodeDvtActoolExternalCapabilityMessage)
})

test('runner preserves the exact no-actool device-build DVT destination outcome before generic failure handling', () => {
  const outcome = classify(xcodeDvtDestinationExternalCapabilityMessage, {
    materializedFileCount: 5,
    phase: 'device-build',
    exitCode: 70,
  })

  assert.equal(outcome.status, 'unavailable')
  assert.equal(outcome.exitCode, 2)
  assert.equal(outcome.details.phase, 'device-build')
  assert.equal(outcome.details.message, xcodeDvtDestinationExternalCapabilityMessage)
  assert.equal(outcome.details.externalCapability.message, xcodeDvtDestinationExternalCapabilityMessage)
})

test('runner preserves the exact no-DVT missing-platform destination outcome before generic failure handling', () => {
  const outcome = classify(xcodeNoDvtDestinationExternalCapabilityMessage, {
    materializedFileCount: 5,
    phase: 'device-build',
    exitCode: 70,
  })

  assert.equal(outcome.status, 'unavailable')
  assert.equal(outcome.exitCode, 2)
  assert.equal(outcome.details.phase, 'device-build')
  assert.equal(outcome.details.message, xcodeNoDvtDestinationExternalCapabilityMessage)
  assert.equal(outcome.details.externalCapability.message, xcodeNoDvtDestinationExternalCapabilityMessage)
  assert.equal(outcome.details.externalCapability.classification, 'required-destination-unavailable')
  assert.deepEqual(outcome.details.externalCapability.versions, {
    xcode: '26.6',
    xcodeBuild: '17F113',
    sdk: '26.5',
    coreSimulatorInstalled: null,
    coreSimulatorRequired: null,
  })
})

test('runner preserves the exact show-build-settings no-DVT outcome before generic failure handling', () => {
  const projectPath = '/private/tmp/icon-toolchain/project/IconToolchain.xcodeproj'
  const commandResult = {
    command: 'xcodebuild',
    args: [
      '-project', projectPath,
      '-scheme', 'IconToolchain',
      '-configuration', 'Release',
      '-sdk', 'iphoneos',
      '-destination', 'generic/platform=iOS',
      '-showBuildSettings',
      '-json',
    ],
    exitCode: 64,
  }
  const outcome = classify(xcodeShowBuildSettingsNoDvtExternalCapabilityMessage, {
    materializedFileCount: 5,
    phase: 'show-build-settings',
    exitCode: 64,
    simulatorSdkVersion: '26.5',
    expectedSimulatorSdkVersion: '26.5',
    commandResult,
    projectPath,
  })

  assert.equal(outcome.status, 'unavailable')
  assert.equal(outcome.exitCode, 2)
  assert.equal(outcome.details.phase, 'show-build-settings')
  assert.equal(outcome.details.message, xcodeShowBuildSettingsNoDvtExternalCapabilityMessage)
  assert.equal(outcome.details.externalCapability.message, xcodeShowBuildSettingsNoDvtExternalCapabilityMessage)
  assert.equal(outcome.details.externalCapability.classification, 'required-destination-unavailable')

  assert.equal(classify(xcodeShowBuildSettingsNoDvtExternalCapabilityMessage, {
    materializedFileCount: 5,
    phase: 'device-build',
    exitCode: 64,
    simulatorSdkVersion: '26.5',
    expectedSimulatorSdkVersion: '26.5',
    commandResult,
    projectPath,
  }), null)
})

test('runner keeps malformed or mixed actool outcomes failed', () => {
  assert.equal(classify(`${xcodeDvtActoolExternalCapabilityMessage}\nAssets.xcassets: warning: AppIcon is malformed.`, {
    materializedFileCount: 5,
    phase: 'device-build',
    exitCode: 65,
    productFailure: true,
  }), null)
  assert.equal(classify(xcodeDvtExternalCapabilityMessage, { productFailure: true }), null)
})

test('runner keeps malformed or mixed no-DVT destination outcomes failed', () => {
  assert.equal(classify(`${xcodeNoDvtDestinationExternalCapabilityMessage}\nSwiftCompile failed for destination generic/platform=iOS.`, {
    materializedFileCount: 5,
    phase: 'device-build',
    exitCode: 70,
  }), null)
  assert.equal(classify(xcodeNoDvtDestinationExternalCapabilityMessage.replace(
    'Writing result bundle at path:',
    'Result bundle:',
  ), {
    materializedFileCount: 5,
    phase: 'device-build',
    exitCode: 70,
  }), null)
})

test('runner keeps mixed DVT and product failures outside unavailable', () => {
  assert.equal(classify([
    xcodeDvtExternalCapabilityMessage,
    'SwiftCompile failed for destination generic/platform=iOS.',
  ].join('\n')), null)
})
