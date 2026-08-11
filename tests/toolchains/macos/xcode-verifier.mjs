const EXPECTED_SLOTS = Object.freeze([16, 32, 128, 256, 512].flatMap((size) => [1, 2].map((scale) => ({
  size,
  scale,
  key: `${size}-${scale}x`,
}))))

export const DEFAULT_EXPECTED_TOOLCHAIN_IDENTITY = Object.freeze({
  developerDir: '/Applications/Xcode.app/Contents/Developer',
  xcode: 'Xcode 26.6\nBuild version 17F113',
  sdkVersion: '26.5',
  sdkBuild: '25F70',
  actool: Object.freeze(['26.6', '24765']),
  assetutil: Object.freeze(['975.00']),
  swift: Object.freeze(['6.3.3']),
  clang: Object.freeze(['21.0.0']),
})

const TOKEN_IDENTITY_FIELDS = new Set(['actool', 'assetutil', 'swift', 'clang'])
const UNSUPPORTED_RENDITION_SEMANTIC_FIELDS = new Set([
  'appearance',
  'appearances',
  'layer',
  'layers',
  'layerindex',
  'layername',
  'renditionkind',
  'role',
  'state',
  'subtype',
  'theme',
  'variant',
])

function commandText(command, args) {
  return [command, ...args].map((value) => JSON.stringify(value)).join(' ')
}

function fail(message) {
  throw new Error(`macos.phase-a.NON_PASS: ${message}`)
}

function normalizedIdentityText(value) {
  return String(value ?? '').replace(/\r\n?/g, '\n').trim()
}

export function successfulVersionText({ stdout, stderr }) {
  const identity = [stdout, stderr]
    .map(normalizedIdentityText)
    .find((value) => value.length > 0)
  if (!identity) fail('successful version probe returned no identity text.')
  return identity
}

export function sanitizedToolchainProbeEvidence(probes, sanitizeValue = (value) => String(value ?? '')) {
  return Object.freeze(Object.fromEntries(Object.entries(probes).map(([name, result]) => [
    name,
    Object.freeze({
      command: sanitizeValue(result.command),
      args: Object.freeze((result.args ?? []).map(sanitizeValue)),
      commandText: sanitizeValue(result.commandText ?? commandText(result.command, result.args ?? [])),
      exitCode: result.exitCode,
      signal: result.signal,
      timedOut: result.timedOut,
      durationMs: result.durationMs,
      stdout: sanitizeValue(result.stdout),
      stderr: sanitizeValue(result.stderr),
      ...(result.error ? { error: sanitizeValue(result.error) } : {}),
    }),
  ])))
}

export function nativeBuildCommand(projectRoot, derivedDataPath, resultBundlePath, xcodebuildPath = 'xcodebuild') {
  return Object.freeze({
    command: xcodebuildPath,
    args: Object.freeze([
      '-project', `${projectRoot}/MacosToolchain.xcodeproj`,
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
    ]),
  })
}

export function toolchainIdentityMismatches(actual, expected = DEFAULT_EXPECTED_TOOLCHAIN_IDENTITY) {
  const mismatches = []
  for (const [field, expectedValue] of Object.entries(expected)) {
    if (TOKEN_IDENTITY_FIELDS.has(field)) {
      const expectedParts = Array.isArray(expectedValue) ? expectedValue : [expectedValue]
      if (expectedParts.some((part) => !actual[field]?.includes(part))) {
        mismatches.push(Object.freeze({
          field,
          expected: expectedParts.length === 1 ? expectedParts[0] : `contains ${expectedParts.join(' and ')}`,
          actual: actual[field],
        }))
      }
    } else if (actual[field] !== expectedValue) {
      mismatches.push(Object.freeze({ field, expected: expectedValue, actual: actual[field] }))
    }
  }
  return Object.freeze(mismatches)
}

export function verifyBuildLog({ exitCode, signal, timedOut, stdout, stderr }) {
  const log = `${stdout ?? ''}\n${stderr ?? ''}`
  if (
    timedOut
    || signal
    || exitCode !== 0
    || !log.includes('** BUILD SUCCEEDED **')
    || /(^|\n).*\b(?:warning|error):/i.test(log)
    || /com\.apple\.actool\.(?:warnings|errors)/i.test(log)
  ) fail('official Xcode build timed out, failed, warned, errored, or returned an unknown outcome.')
  return Object.freeze({ status: 'passed' })
}

function objects(value, output = []) {
  if (!value || typeof value !== 'object') return output
  if (Array.isArray(value)) {
    for (const item of value) objects(item, output)
    return output
  }
  output.push(value)
  for (const item of Object.values(value)) objects(item, output)
  return output
}

function field(record, names) {
  const wanted = new Set(names.map((name) => name.toLowerCase()))
  const entry = Object.entries(record).find(([key]) => wanted.has(key.toLowerCase()))
  return entry?.[1]
}

function numericField(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const match = value.match(/[\d.]+/)
    if (match) return Number(match[0])
  }
  return undefined
}

export function inspectMacosAppIconRenditions(assetInfo) {
  const namedCandidates = objects(assetInfo).filter((record) => {
    const name = field(record, ['Name', 'RenditionName', 'AssetName'])
    return typeof name === 'string' && (name === 'AppIcon' || name.startsWith('AppIcon/'))
  })
  if (namedCandidates.some((record) => field(record, ['Name', 'RenditionName', 'AssetName']) !== 'AppIcon')) {
    fail('assetutil contains an AppIcon subpath instead of the flat AppIcon contract.')
  }
  const candidates = namedCandidates.filter((record) => {
    const unsupportedField = Object.keys(record).find((key) => (
      UNSUPPORTED_RENDITION_SEMANTIC_FIELDS.has(key.toLowerCase().replace(/[^a-z0-9]/g, ''))
    ))
    if (unsupportedField) fail(`assetutil AppIcon rendition contains unsupported ${unsupportedField} metadata.`)
    const renditionType = field(record, ['RenditionType'])
    if (String(renditionType).trim().toLowerCase() === 'multisized image') return false
    if (
      renditionType !== undefined
      && !['app icon', 'icon image', 'image'].includes(String(renditionType).trim().toLowerCase())
    ) fail('assetutil AppIcon rendition type is not the flat image contract.')
    return true
  })
  const renditions = candidates.flatMap((record) => {
    const pixelWidth = numericField(field(record, ['PixelWidth', 'Width']))
    const pixelHeight = numericField(field(record, ['PixelHeight', 'Height']))
    const scale = numericField(field(record, ['Scale', 'RenditionScale']))
    const explicitPointSize = numericField(field(record, ['PointWidth', 'PointSize', 'Size']))
    if (!pixelWidth || !pixelHeight || !scale) return []
    const pointSize = explicitPointSize ?? pixelWidth / scale
    return [{ record, pixelWidth, pixelHeight, scale, pointSize, key: `${pointSize}-${scale}x` }]
  })
  const keys = renditions.map(({ key }) => key).sort()
  const expectedKeys = EXPECTED_SLOTS.map(({ key }) => key).sort()
  const missing = expectedKeys.filter((key) => !keys.includes(key))
  const ungoverned = renditions.filter(({ key, pixelWidth, pixelHeight, scale, pointSize, record }) => {
    const idiom = field(record, ['Idiom'])
    return !expectedKeys.includes(key)
      || pixelWidth !== pixelHeight
      || pixelWidth !== pointSize * scale
      || (idiom !== undefined && String(idiom).toLowerCase() !== 'mac')
  })
  if (missing.length > 0) fail(`assetutil is missing governed macOS AppIcon slots: ${missing.join(', ')}.`)
  if (ungoverned.length > 0 || keys.length !== expectedKeys.length || new Set(keys).size !== keys.length) {
    fail('assetutil contains an ungoverned or duplicate AppIcon rendition.')
  }
  return Object.freeze({ slots: Object.freeze(renditions.map(({ record: _record, ...item }) => Object.freeze(item))) })
}
