import { createHash } from 'node:crypto'

export const ANDROID_LAYERS = Object.freeze(['background', 'foreground', 'monochrome'])
export const CANONICAL_RENDER_SIZE = 108
export const CANONICAL_SIDECAR_SCHEMA_VERSION = 1
export const ANDROID_PACKAGE = 'dev.icon.toolchain'
export const ANDROID_ACTIVITY = 'dev.icon.toolchain/.MainActivity'
export const LAUNCHER_MARKER = 'ICON_ANDROID_LAUNCHER_READY'
export const LAUNCHER_RESOURCE_MARKERS = Object.freeze({
  normal: 'ICON_ANDROID_NORMAL_READY',
  round: 'ICON_ANDROID_ROUND_READY',
  monochrome: 'ICON_ANDROID_MONOCHROME_READY',
})

const SHA256_PATTERN = /^[0-9a-f]{64}$/
const FIXTURE_HASH_PATTERN = /^sha256-[0-9a-f]{64}$/
const SCENARIO_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const EMULATOR_SERIAL_PATTERN = /^emulator-[0-9]+$/

function fail(message) {
  throw new Error(message)
}

function assertObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object.`)
  return value
}

function assertExactKeys(value, expected, label) {
  const actual = Object.keys(value).sort()
  const sortedExpected = [...expected].sort()
  if (JSON.stringify(actual) !== JSON.stringify(sortedExpected)) {
    fail(`${label} must contain exactly: ${sortedExpected.join(', ')}.`)
  }
}

function assertSha256(value, label) {
  if (typeof value !== 'string' || !SHA256_PATTERN.test(value)) fail(`${label} must be a lowercase SHA-256 digest.`)
  return value
}

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

export function createCanonicalSidecar({ candidateZipSha256, scenario, reference, layers }) {
  assertSha256(candidateZipSha256, 'candidateZipSha256')
  if (typeof scenario !== 'string' || !SCENARIO_PATTERN.test(scenario)) fail('scenario must be a stable lowercase identifier.')
  const checkedReference = assertObject(reference, 'reference')
  assertExactKeys(
    checkedReference,
    ['authority', 'environment', 'fixtureHash', 'fixtureId', 'fixtureVersion', 'source', 'sourceSha256', 'vectorEligibility'],
    'reference',
  )
  if (checkedReference.authority !== 'renderPlanPixels') fail('reference.authority must be renderPlanPixels.')
  if (checkedReference.source !== 'tests/e2e/fixtures/path-only.svg') fail('reference.source must be the canonical path-only fixture.')
  assertSha256(checkedReference.sourceSha256, 'reference.sourceSha256')
  if (typeof checkedReference.fixtureHash !== 'string' || !FIXTURE_HASH_PATTERN.test(checkedReference.fixtureHash)) {
    fail('reference.fixtureHash must use the canonical sha256-<digest> form.')
  }
  if (typeof checkedReference.fixtureId !== 'string' || checkedReference.fixtureId.length === 0) fail('reference.fixtureId is required.')
  if (typeof checkedReference.fixtureVersion !== 'string' || checkedReference.fixtureVersion.length === 0) fail('reference.fixtureVersion is required.')
  const environment = assertObject(checkedReference.environment, 'reference.environment')
  assertExactKeys(environment, ['browserEngine', 'browserVersion', 'colorSpace', 'deviceScaleFactor'], 'reference.environment')
  if (environment.browserEngine !== 'chromium') fail('reference.environment.browserEngine must be chromium.')
  if (typeof environment.browserVersion !== 'string' || environment.browserVersion.length === 0) {
    fail('reference.environment.browserVersion is required.')
  }
  if (environment.colorSpace !== 'srgb') fail('reference.environment.colorSpace must be srgb.')
  if (environment.deviceScaleFactor !== 1) fail('reference.environment.deviceScaleFactor must be 1.')
  const vectorEligibility = assertObject(checkedReference.vectorEligibility, 'reference.vectorEligibility')
  assertExactKeys(vectorEligibility, ANDROID_LAYERS, 'reference.vectorEligibility')
  for (const layer of ANDROID_LAYERS) {
    if (vectorEligibility[layer] !== 'eligible') fail(`reference.vectorEligibility.${layer} must be eligible.`)
  }

  const checkedLayers = assertObject(layers, 'layers')
  assertExactKeys(checkedLayers, ANDROID_LAYERS, 'layers')
  const files = new Map()
  const manifestLayers = {}
  const expectedByteLength = CANONICAL_RENDER_SIZE * CANONICAL_RENDER_SIZE * 4
  for (const layer of ANDROID_LAYERS) {
    const rgba = Buffer.from(checkedLayers[layer])
    if (rgba.byteLength !== expectedByteLength) {
      fail(`${layer} RGBA must contain exactly ${expectedByteLength} bytes.`)
    }
    const file = `${layer}.rgba`
    files.set(file, rgba)
    manifestLayers[layer] = Object.freeze({
      file,
      width: CANONICAL_RENDER_SIZE,
      height: CANONICAL_RENDER_SIZE,
      byteLength: rgba.byteLength,
      sha256: sha256(rgba),
    })
  }

  const manifest = Object.freeze({
    schemaVersion: CANONICAL_SIDECAR_SCHEMA_VERSION,
    candidateZipSha256,
    scenario,
    reference: Object.freeze({
      ...checkedReference,
      environment: Object.freeze({ ...environment }),
      vectorEligibility: Object.freeze({ ...vectorEligibility }),
    }),
    layers: Object.freeze(manifestLayers),
  })
  return Object.freeze({ manifest, files })
}

export function validateCanonicalSidecar(manifest, files, expectedCandidateZipSha256) {
  const checkedManifest = assertObject(manifest, 'manifest')
  assertExactKeys(
    checkedManifest,
    ['candidateZipSha256', 'layers', 'reference', 'scenario', 'schemaVersion'],
    'manifest',
  )
  if (checkedManifest.schemaVersion !== CANONICAL_SIDECAR_SCHEMA_VERSION) {
    fail(`manifest.schemaVersion must be ${CANONICAL_SIDECAR_SCHEMA_VERSION}.`)
  }
  assertSha256(checkedManifest.candidateZipSha256, 'manifest.candidateZipSha256')
  assertSha256(expectedCandidateZipSha256, 'expectedCandidateZipSha256')
  if (checkedManifest.candidateZipSha256 !== expectedCandidateZipSha256) {
    fail('Canonical sidecar belongs to a different product candidate ZIP.')
  }
  if (typeof checkedManifest.scenario !== 'string' || !SCENARIO_PATTERN.test(checkedManifest.scenario)) {
    fail('manifest.scenario must be a stable lowercase identifier.')
  }
  const manifestLayers = assertObject(checkedManifest.layers, 'manifest.layers')
  assertExactKeys(manifestLayers, ANDROID_LAYERS, 'manifest.layers')
  if (!(files instanceof Map)) fail('Canonical sidecar files must be a Map.')
  assertExactKeys(Object.fromEntries(files), ANDROID_LAYERS.map((layer) => `${layer}.rgba`), 'Canonical sidecar files')

  const normalized = createCanonicalSidecar({
    candidateZipSha256: checkedManifest.candidateZipSha256,
    scenario: checkedManifest.scenario,
    reference: checkedManifest.reference,
    layers: Object.fromEntries(ANDROID_LAYERS.map((layer) => {
      const descriptor = assertObject(manifestLayers[layer], `manifest.layers.${layer}`)
      assertExactKeys(descriptor, ['byteLength', 'file', 'height', 'sha256', 'width'], `manifest.layers.${layer}`)
      const expectedFile = `${layer}.rgba`
      if (descriptor.file !== expectedFile) fail(`manifest.layers.${layer}.file must be ${expectedFile}.`)
      if (descriptor.width !== CANONICAL_RENDER_SIZE || descriptor.height !== CANONICAL_RENDER_SIZE) {
        fail(`manifest.layers.${layer} must be ${CANONICAL_RENDER_SIZE}x${CANONICAL_RENDER_SIZE}.`)
      }
      const bytes = files.get(expectedFile)
      if (!Buffer.isBuffer(bytes)) fail(`Canonical sidecar is missing ${expectedFile}.`)
      if (descriptor.byteLength !== bytes.byteLength) fail(`${expectedFile} byteLength does not match its manifest.`)
      assertSha256(descriptor.sha256, `manifest.layers.${layer}.sha256`)
      if (sha256(bytes) !== descriptor.sha256) fail(`${expectedFile} SHA-256 does not match its manifest.`)
      return [layer, bytes]
    })),
  })

  for (const layer of ANDROID_LAYERS) {
    const expected = checkedManifest.layers[layer]
    const actual = normalized.manifest.layers[layer]
    if (JSON.stringify(expected) !== JSON.stringify(actual)) fail(`manifest.layers.${layer} is not canonical.`)
  }
  return normalized
}

export function compareRgba(expected, actual, width = CANONICAL_RENDER_SIZE, height = CANONICAL_RENDER_SIZE) {
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1) {
    fail('RGBA dimensions must be positive integers.')
  }
  const expectedBytes = Buffer.from(expected)
  const actualBytes = Buffer.from(actual)
  const byteLength = width * height * 4
  if (expectedBytes.byteLength !== byteLength || actualBytes.byteLength !== byteLength) {
    fail(`RGBA buffers must each contain ${byteLength} bytes.`)
  }

  let maxChannelDelta = 0
  let differingPixels = 0
  for (let offset = 0; offset < byteLength; offset += 4) {
    let pixelDiffers = false
    for (let channel = 0; channel < 4; channel += 1) {
      const delta = Math.abs(expectedBytes[offset + channel] - actualBytes[offset + channel])
      if (delta > 0) pixelDiffers = true
      if (delta > maxChannelDelta) maxChannelDelta = delta
    }
    if (pixelDiffers) differingPixels += 1
  }

  return Object.freeze({
    width,
    height,
    expectedSha256: sha256(expectedBytes),
    actualSha256: sha256(actualBytes),
    maxChannelDelta,
    differingPixels,
    exact: differingPixels === 0,
  })
}

export function validateLauncherResourceMetadata(metadata) {
  const checked = assertObject(metadata, 'launcher resource metadata')
  assertExactKeys(
    checked,
    [
      'monochromeClass',
      'monochromeMarker',
      'monochromeTint',
      'normalClass',
      'normalMarker',
      'roundClass',
      'roundMarker',
      'status',
    ],
    'launcher resource metadata',
  )
  if (
    checked.status !== 'presented'
    || checked.normalMarker !== LAUNCHER_RESOURCE_MARKERS.normal
    || checked.roundMarker !== LAUNCHER_RESOURCE_MARKERS.round
    || checked.monochromeMarker !== LAUNCHER_RESOURCE_MARKERS.monochrome
    || checked.normalClass !== 'android.graphics.drawable.AdaptiveIconDrawable'
    || checked.roundClass !== 'android.graphics.drawable.AdaptiveIconDrawable'
    || checked.monochromeClass !== 'android.graphics.drawable.VectorDrawable'
    || checked.monochromeTint !== '#FF6750A4'
  ) {
    fail('Launcher metadata does not prove normal, round, and fixed-tint monochrome framework resources.')
  }
  return Object.freeze({ ...checked })
}

export function validateLayerRenderMetadata(metadata, layer, resourceType) {
  if (!ANDROID_LAYERS.includes(layer)) fail('Layer render metadata has an unsupported layer.')
  if (resourceType !== 'drawable') fail('Canonical layer render metadata requires a drawable resource.')
  const checked = assertObject(metadata, `${layer} render metadata`)
  assertExactKeys(
    checked,
    ['drawableClass', 'height', 'layer', 'resourceType', 'rgbaByteLength', 'status', 'width'],
    `${layer} render metadata`,
  )
  if (
    checked.status !== 'rendered'
    || checked.layer !== layer
    || checked.resourceType !== resourceType
    || checked.drawableClass !== 'android.graphics.drawable.VectorDrawable'
    || checked.width !== CANONICAL_RENDER_SIZE
    || checked.height !== CANONICAL_RENDER_SIZE
    || checked.rgbaByteLength !== CANONICAL_RENDER_SIZE * CANONICAL_RENDER_SIZE * 4
  ) {
    fail(`${layer} render metadata does not prove a canonical Android VectorDrawable raster.`)
  }
  return Object.freeze({ ...checked })
}

export function parseAdbDevices(output) {
  if (typeof output !== 'string') fail('adb devices output must be text.')
  return Object.freeze(output
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [serial, state] = line.split(/\s+/, 2)
      return Object.freeze({ serial, state })
    }))
}

export function resolveEmulatorAvdName(properties) {
  for (const property of ['ro.boot.qemu.avd_name', 'ro.kernel.qemu.avd_name']) {
    const value = properties?.[property]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return null
}

export function selectOnlineEmulator(devices, requestedSerial) {
  const online = devices.filter((device) => device.state === 'device' && EMULATOR_SERIAL_PATTERN.test(device.serial))
  if (requestedSerial !== undefined) {
    if (typeof requestedSerial !== 'string' || !EMULATOR_SERIAL_PATTERN.test(requestedSerial)) {
      return Object.freeze({ status: 'unavailable', reason: 'ICON_ANDROID_SERIAL must name an emulator-N serial.' })
    }
    if (!online.some((device) => device.serial === requestedSerial)) {
      return Object.freeze({ status: 'unavailable', reason: `${requestedSerial} is not an online Android emulator.` })
    }
    return Object.freeze({ status: 'selected', serial: requestedSerial })
  }
  if (online.length === 0) return Object.freeze({ status: 'unavailable', reason: 'No online Android emulator is connected.' })
  if (online.length > 1) {
    return Object.freeze({ status: 'unavailable', reason: 'Multiple Android emulators are online; set ICON_ANDROID_SERIAL.' })
  }
  return Object.freeze({ status: 'selected', serial: online[0].serial })
}

export function resolveRunOutcome({ buildPassed, runtimeAvailable, comparisons, launcherVerified }) {
  if (!buildPassed) return Object.freeze({ status: 'failed', phase: 'build' })
  if (!runtimeAvailable) return Object.freeze({ status: 'unavailable', phase: 'runtime-probe' })
  if (
    !comparisons
    || ANDROID_LAYERS.some((layer) => comparisons[layer]?.exact !== true)
  ) {
    return Object.freeze({ status: 'failed', phase: 'raster-compare' })
  }
  if (!launcherVerified) return Object.freeze({ status: 'failed', phase: 'launcher' })
  return Object.freeze({ status: 'passed', phase: 'launcher' })
}
