import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  ANDROID_LAYERS,
  CANONICAL_RENDER_SIZE,
  compareRgba,
  createCanonicalSidecar,
  parseAdbDevices,
  resolveEmulatorAvdName,
  resolveRunOutcome,
  selectOnlineEmulator,
  validateCanonicalSidecar,
  validateLauncherResourceMetadata,
  validateLayerRenderMetadata,
} from './runtime-evidence.mjs'

const digest = (digit) => digit.repeat(64)
const reference = Object.freeze({
  authority: 'renderPlanPixels',
  source: 'tests/e2e/fixtures/path-only.svg',
  sourceSha256: digest('1'),
  fixtureId: 'android-platform-spec',
  fixtureVersion: '1.0.0',
  fixtureHash: `sha256-${digest('2')}`,
  environment: Object.freeze({
    browserEngine: 'chromium',
    browserVersion: 'test-browser',
    colorSpace: 'srgb',
    deviceScaleFactor: 1,
  }),
  vectorEligibility: Object.freeze({ background: 'eligible', foreground: 'eligible', monochrome: 'eligible' }),
})

function layers() {
  const byteLength = CANONICAL_RENDER_SIZE * CANONICAL_RENDER_SIZE * 4
  return Object.fromEntries(ANDROID_LAYERS.map((layer, index) => [layer, Buffer.alloc(byteLength, index * 17)]))
}

test('canonical sidecar is closed, candidate-bound, and hash-verified', () => {
  const sidecar = createCanonicalSidecar({
    candidateZipSha256: digest('a'),
    scenario: 'default',
    reference,
    layers: layers(),
  })
  const validated = validateCanonicalSidecar(sidecar.manifest, sidecar.files, digest('a'))
  assert.deepEqual(validated.manifest, sidecar.manifest)

  assert.throws(
    () => validateCanonicalSidecar(sidecar.manifest, sidecar.files, digest('b')),
    /different product candidate ZIP/,
  )
  const tampered = new Map(sidecar.files)
  tampered.get('foreground.rgba')[0] = 255
  assert.throws(
    () => validateCanonicalSidecar(sidecar.manifest, tampered, digest('a')),
    /foreground\.rgba SHA-256/,
  )
  const extra = new Map(sidecar.files)
  extra.set('unexpected.rgba', Buffer.alloc(4))
  assert.throws(
    () => validateCanonicalSidecar(sidecar.manifest, extra, digest('a')),
    /must contain exactly/,
  )
})

test('canonical sidecar rejects path substitution and non-vector reference layers', () => {
  const sidecar = createCanonicalSidecar({
    candidateZipSha256: digest('a'),
    scenario: 'default',
    reference,
    layers: layers(),
  })
  const traversal = structuredClone(sidecar.manifest)
  traversal.layers.background.file = '../background.rgba'
  assert.throws(
    () => validateCanonicalSidecar(traversal, sidecar.files, digest('a')),
    /background\.rgba/,
  )
  assert.throws(
    () => createCanonicalSidecar({
      candidateZipSha256: digest('a'),
      scenario: 'default',
      reference: {
        ...reference,
        vectorEligibility: { ...reference.vectorEligibility, foreground: 'ineligible' },
      },
      layers: layers(),
    }),
    /foreground must be eligible/,
  )
})

test('pixel comparison records exact dimensions, hashes, maximum delta, and differing pixels', () => {
  const expected = Buffer.alloc(3 * 2 * 4)
  const actual = Buffer.from(expected)
  actual[0] = 4
  actual[7] = 200
  actual[8] = 9

  assert.deepEqual(compareRgba(expected, actual, 3, 2), {
    width: 3,
    height: 2,
    expectedSha256: '9d908ecfb6b256def8b49a7c504e6c889c4b0e41fe6ce3e01863dd7b61a20aa0',
    actualSha256: '45d5f49ceb1484860b3428be0ea9ee04365940fe561afe01a8268c37653974a0',
    maxChannelDelta: 200,
    differingPixels: 3,
    exact: false,
  })
  assert.equal(compareRgba(expected, expected, 3, 2).exact, true)
})

test('emulator selection accepts only one explicit or unambiguous online emulator', () => {
  const devices = parseAdbDevices([
    'List of devices attached',
    'emulator-5554\tdevice product:sdk_phone64_arm64',
    'emulator-5556\toffline',
    'physical-device\tdevice',
    '',
  ].join('\n'))
  assert.deepEqual(selectOnlineEmulator(devices), { status: 'selected', serial: 'emulator-5554' })
  assert.equal(selectOnlineEmulator(devices, 'physical-device').status, 'unavailable')
  assert.equal(selectOnlineEmulator(devices, 'emulator-5556').status, 'unavailable')
  assert.equal(selectOnlineEmulator([
    ...devices,
    { serial: 'emulator-5558', state: 'device' },
  ]).status, 'unavailable')
})

test('AVD identity prefers the Android 17 boot property and preserves legacy fallback', () => {
  assert.equal(resolveEmulatorAvdName({
    'ro.boot.qemu.avd_name': 'icon-api37',
    'ro.kernel.qemu.avd_name': 'legacy-name',
  }), 'icon-api37')
  assert.equal(resolveEmulatorAvdName({ 'ro.kernel.qemu.avd_name': 'legacy-name' }), 'legacy-name')
  assert.equal(resolveEmulatorAvdName({ 'ro.boot.qemu.avd_name': '   ' }), null)
})

test('overall passed is impossible without build, runtime, three exact rasters, and launcher proof', () => {
  const exact = { exact: true }
  const comparisons = { background: exact, foreground: exact, monochrome: exact }
  assert.deepEqual(resolveRunOutcome({ buildPassed: false }), { status: 'failed', phase: 'build' })
  assert.deepEqual(resolveRunOutcome({ buildPassed: true, runtimeAvailable: false }), {
    status: 'unavailable',
    phase: 'runtime-probe',
  })
  assert.deepEqual(resolveRunOutcome({
    buildPassed: true,
    runtimeAvailable: true,
    comparisons: { ...comparisons, monochrome: { exact: false } },
    launcherVerified: true,
  }), { status: 'failed', phase: 'raster-compare' })
  assert.deepEqual(resolveRunOutcome({
    buildPassed: true,
    runtimeAvailable: true,
    comparisons,
    launcherVerified: false,
  }), { status: 'failed', phase: 'launcher' })
  assert.deepEqual(resolveRunOutcome({
    buildPassed: true,
    runtimeAvailable: true,
    comparisons,
    launcherVerified: true,
  }), { status: 'passed', phase: 'launcher' })
})

test('launcher and layer metadata require the exact framework resource classes and markers', () => {
  const launcher = {
    status: 'presented',
    normalMarker: 'ICON_ANDROID_NORMAL_READY',
    normalClass: 'android.graphics.drawable.AdaptiveIconDrawable',
    roundMarker: 'ICON_ANDROID_ROUND_READY',
    roundClass: 'android.graphics.drawable.AdaptiveIconDrawable',
    monochromeMarker: 'ICON_ANDROID_MONOCHROME_READY',
    monochromeClass: 'android.graphics.drawable.VectorDrawable',
    monochromeTint: '#FF6750A4',
  }
  assert.deepEqual(validateLauncherResourceMetadata(launcher), launcher)
  assert.throws(
    () => validateLauncherResourceMetadata({ ...launcher, monochromeTint: '#00000000' }),
    /fixed-tint monochrome/,
  )

  const layer = {
    status: 'rendered',
    layer: 'foreground',
    resourceType: 'drawable',
    drawableClass: 'android.graphics.drawable.VectorDrawable',
    width: 108,
    height: 108,
    rgbaByteLength: 46_656,
  }
  assert.deepEqual(validateLayerRenderMetadata(layer, 'foreground', 'drawable'), layer)
  assert.throws(
    () => validateLayerRenderMetadata({ ...layer, drawableClass: 'android.graphics.drawable.BitmapDrawable' }, 'foreground', 'drawable'),
    /VectorDrawable raster/,
  )
})

test('SDK-independent structure pins API 37.0 and a non-empty launcher/raster harness', async () => {
  const [runner, build, wrapper, activity, manifest] = await Promise.all([
    readFile('tests/toolchains/android/run.mjs', 'utf8'),
    readFile('tests/toolchains/android/project/app/build.gradle.kts', 'utf8'),
    readFile('tests/toolchains/android/project/gradle/wrapper/gradle-wrapper.properties', 'utf8'),
    readFile('tests/toolchains/android/project/app/src/main/java/dev/icon/toolchain/MainActivity.java', 'utf8'),
    readFile('tests/toolchains/android/project/app/src/main/AndroidManifest.xml', 'utf8'),
  ])
  assert.match(runner, /platforms\/android-37\.0\/android\.jar/)
  assert.doesNotMatch(runner, /platforms\/android-37\/android\.jar/)
  assert.match(build, /version = release\(37\)/)
  assert.match(build, /minorApiLevel = 0/)
  assert.match(wrapper, /^networkTimeout=120000$/m)
  assert.match(activity, /R\.mipmap\.ic_launcher_round/)
  assert.match(activity, /getMonochrome\(\)/)
  assert.match(activity, /drawable\.draw\(canvas\)/)
  assert.match(manifest, /android\.intent\.category\.LAUNCHER/)
})
