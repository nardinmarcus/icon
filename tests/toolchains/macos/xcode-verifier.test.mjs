import assert from 'node:assert/strict'
import test from 'node:test'
import {
  inspectMacosAppIconRenditions,
  nativeBuildCommand,
  sanitizedToolchainProbeEvidence,
  successfulVersionText,
  toolchainIdentityMismatches,
  verifyBuildLog,
} from './xcode-verifier.mjs'

test('native command is one unsigned generic macOS Release build with isolated outputs', () => {
  const command = nativeBuildCommand('/tmp/phase-a/project', '/tmp/phase-a/DerivedData', '/tmp/phase-a/build.xcresult')
  assert.equal(command.command, 'xcodebuild')
  assert.deepEqual(command.args.slice(0, 8), [
    '-project', '/tmp/phase-a/project/MacosToolchain.xcodeproj',
    '-scheme', 'MacosToolchain',
    '-configuration', 'Release',
    '-sdk', 'macosx',
  ])
  assert.ok(command.args.includes('generic/platform=macOS'))
  assert.ok(command.args.includes('CODE_SIGNING_ALLOWED=NO'))
  assert.equal(command.args.at(-1), 'build')
})

test('build log is fail-closed for warning, error, nonzero, timeout, and unknown outcome', () => {
  assert.equal(verifyBuildLog({ exitCode: 0, signal: null, timedOut: false, stdout: '** BUILD SUCCEEDED **', stderr: '' }).status, 'passed')
  for (const result of [
    { exitCode: 0, signal: null, timedOut: false, stdout: 'warning: AppIcon issue', stderr: '' },
    { exitCode: 0, signal: null, timedOut: false, stdout: '** BUILD SUCCEEDED **', stderr: 'error: actool failed' },
    { exitCode: 65, signal: null, timedOut: false, stdout: '', stderr: '' },
    { exitCode: null, signal: 'SIGTERM', timedOut: true, stdout: '', stderr: '' },
    { exitCode: 0, signal: null, timedOut: false, stdout: '', stderr: '' },
  ]) assert.throws(() => verifyBuildLog(result), /NON_PASS/)
})

test('assetutil accepts the Xcode 26.6 Icon Image leaves without Idiom and rejects invalid AppIcon shapes', () => {
  const sizes = [16, 32, 128, 256, 512]
  const leaves = sizes.flatMap((size) => [1, 2].map((scale) => ({
    Name: 'AppIcon',
    RenditionType: 'Icon Image',
    Scale: scale,
    PixelWidth: size * scale,
    PixelHeight: size * scale,
  })))
  const assetInfo = [{
    Name: 'AppIcon',
    RenditionType: 'MultiSized Image',
    Renditions: leaves,
  }]

  assert.equal(inspectMacosAppIconRenditions(assetInfo).slots.length, 10)
  for (const idiom of ['universal', 'iphone']) {
    assert.throws(() => inspectMacosAppIconRenditions([{
      ...assetInfo[0],
      Renditions: [{ ...leaves[0], Idiom: idiom }, ...leaves.slice(1)],
    }]), /ungoverned/i)
  }
  assert.throws(() => inspectMacosAppIconRenditions([{
    ...assetInfo[0], Renditions: leaves.slice(1),
  }]), /missing/i)
  assert.throws(() => inspectMacosAppIconRenditions([{
    ...assetInfo[0], Renditions: [...leaves, { ...leaves[0] }],
  }]), /ungoverned/i)
  assert.throws(() => inspectMacosAppIconRenditions([{
    ...assetInfo[0],
    Renditions: [...leaves, {
      Name: 'AppIcon', RenditionType: 'Icon Image', Scale: 1, PixelWidth: 1024, PixelHeight: 1024,
    }],
  }]), /ungoverned/i)
  assert.throws(() => inspectMacosAppIconRenditions([{
    ...assetInfo[0], Renditions: [{ ...leaves[0], Appearance: 'dark' }, ...leaves.slice(1)],
  }]), /unsupported Appearance/i)
  assert.throws(() => inspectMacosAppIconRenditions([{
    ...assetInfo[0], Renditions: [{ ...leaves[0], Layer: 0 }, ...leaves.slice(1)],
  }]), /unsupported Layer/i)
})

test('toolchain probes are sanitized before persistence and mismatches name exact fields and values', () => {
  const probes = sanitizedToolchainProbeEvidence({
    sdkBuild: {
      command: 'xcrun',
      args: ['--sdk', 'macosx', '--show-sdk-build-version'],
      exitCode: 0,
      signal: null,
      timedOut: false,
      durationMs: 12,
      stdout: '/Users/example/private/25F71\n',
      stderr: '',
    },
  }, (value) => String(value).replace('/Users/example/private', '<USER_HOME>'))
  assert.equal(probes.sdkBuild.stdout, '<USER_HOME>/25F71\n')
  assert.equal(JSON.stringify(probes).includes('/Users/example/private'), false)

  const mismatches = toolchainIdentityMismatches({
    developerDir: '/Applications/Xcode.app/Contents/Developer',
    xcode: 'Xcode 26.6\nBuild version 17F113',
    sdkVersion: '26.5',
    sdkBuild: '25F71',
    actool: 'actool version 26.6 (24765)',
    assetutil: 'assetutil version 975.00',
    swift: 'Apple Swift version 6.3.3',
    clang: 'Apple clang version 21.0.0',
  })
  assert.deepEqual(mismatches, [{ field: 'sdkBuild', expected: '25F70', actual: '25F71' }])
})

test('successful version identity uses the first non-empty normalized stdout or stderr value', () => {
  assert.equal(successfulVersionText({
    stdout: '  actool version 26.6 (24765)\r\n',
    stderr: 'ignored stderr identity\n',
  }), 'actool version 26.6 (24765)')
  assert.equal(successfulVersionText({
    stdout: ' \r\n ',
    stderr: '  assetutil version 975.00\r\n',
  }), 'assetutil version 975.00')
  assert.throws(() => successfulVersionText({ stdout: '\n', stderr: '\r\n' }), /NON_PASS.*no identity text/i)
})
