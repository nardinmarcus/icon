import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyExternalXcodeIncapability } from './xcode-external-capability.mjs'

const candidateId = `sha256-${'a'.repeat(64)}`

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
