import { types } from 'node:util'

export const PHYSICAL_MACOS_AUTHORITY_RESULT_MAX_BYTES = 65_536

const STATUS_VALUES = new Set([
  'passed',
  'failed',
  'unavailable',
  'integrity-failed',
  'lifecycle-failed',
])
const FAILURE_PHASES_BY_STATUS = Object.freeze({
  unavailable: new Set([
    'preflight-unavailable',
    'baseline-unavailable',
    'package-current-unavailable',
    'package-previous-unavailable',
  ]),
  'integrity-failed': new Set([
    'package-current-integrity',
    'package-previous-integrity',
    'row-current-integrity',
    'row-previous-integrity',
  ]),
  failed: new Set(['baseline-failed', 'row-current-failed', 'row-previous-failed']),
  'lifecycle-failed': new Set(['cleanup-lifecycle']),
})
const FAILURE_PHASES = new Set(
  Object.values(FAILURE_PHASES_BY_STATUS).flatMap((phases) => [...phases]),
)
const EXPECTED_ROWS = Object.freeze([
  Object.freeze({
    rank: 'current',
    version: '150.0.4078.83',
    packageUrl: 'https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/a746c1d3-7688-46d9-93de-9ececc350dfe/MicrosoftEdge-150.0.4078.83.pkg',
    packageBytes: 418_604_041,
    packageSha256: 'sha256-846f6322d16b23ee8da31bf61651b768aafa29ea7889f9586221e1bfc3a9bb6c',
  }),
  Object.freeze({
    rank: 'previous',
    version: '149.0.4022.98',
    packageUrl: 'https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/351963e1-f6ca-4391-a0a5-fb84132a0d98/MicrosoftEdge-149.0.4022.98.pkg',
    packageBytes: 412_487_785,
    packageSha256: 'sha256-0165f110a529d2ed8ce98ed82ef4b19c39ae6b0485b88ccd5797e710f6b9b9d5',
  }),
])
const EXPECTED_HELPERS = Object.freeze(['gpu', 'network', 'renderer', 'storage', 'utility'])
const HASH_PATTERN = /^sha256-[0-9a-f]{64}$/
const VERSION_PATTERN = /^[0-9]+(?:\.[0-9]+){1,3}$/
const BUILD_PATTERN = /^[0-9A-Za-z]{3,24}$/
const RUN_ID_PATTERN = /^issue62-physical-[0-9]{8}t[0-9]{6}z$/
const ERROR_CODE_PATTERN = /^[A-Z][A-Z0-9_]{2,63}$/

function fail(message) {
  throw new Error(`Physical macOS authority result ${message}`)
}

function assertPlainDataTree(value, label, seen = new Set()) {
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return
  if (typeof value !== 'object' || types.isProxy(value)) fail(`${label} must contain plain data only.`)
  if (seen.has(value)) fail(`${label} must not contain cycles.`)
  seen.add(value)
  const prototype = Object.getPrototypeOf(value)
  if (Array.isArray(value)) {
    if (prototype !== Array.prototype) fail(`${label} must contain plain data only.`)
    const keys = Reflect.ownKeys(value)
    const expectedKeys = Array.from({ length: value.length }, (_, index) => String(index))
    if (keys.length !== expectedKeys.length + 1
      || keys.at(-1) !== 'length'
      || expectedKeys.some((key, index) => keys[index] !== key)) {
      fail(`${label} must contain a dense plain array.`)
    }
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
        fail(`${label} must contain plain data fields only.`)
      }
      assertPlainDataTree(descriptor.value, `${label}.${key}`, seen)
    }
    seen.delete(value)
    return
  } else if (prototype !== Object.prototype && prototype !== null) {
    fail(`${label} must contain plain data only.`)
  }
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') fail(`${label} must contain string keys only.`)
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
      fail(`${label} must contain plain data fields only.`)
    }
    assertPlainDataTree(descriptor.value, `${label}.${key}`, seen)
  }
  seen.delete(value)
}

function assertExactKeys(value, expected, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object.`)
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(`${label} must contain the exact fields: ${wanted.join(', ')}.`)
  }
}

function assertString(value, label, pattern, maximum = 2_048) {
  if (typeof value !== 'string' || value.length === 0 || value.length > maximum || !pattern.test(value)) {
    fail(`${label} is invalid.`)
  }
}

function assertInteger(value, label, { minimum = 0, maximum = Number.MAX_SAFE_INTEGER } = {}) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) fail(`${label} is invalid.`)
}

function assertTimestamp(value, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    fail(`${label} must be an exact UTC timestamp.`)
  }
  const milliseconds = Date.parse(value)
  if (!Number.isFinite(milliseconds) || new Date(milliseconds).toISOString() !== value) {
    fail(`${label} must be an exact UTC timestamp.`)
  }
}

function assertHash(value, label) {
  assertString(value, label, HASH_PATTERN, 71)
}

function assertHashEvidence(value, label) {
  assertExactKeys(value, ['bytes', 'sha256'], label)
  assertInteger(value.bytes, `${label}.bytes`, { minimum: 1 })
  assertHash(value.sha256, `${label}.sha256`)
}

function assertPassed(value, label) {
  if (value !== 'passed') fail(`${label} must be passed.`)
}

function assertRun(run) {
  assertExactKeys(run, ['id', 'startedAt', 'finishedAt', 'executorCount', 'zeroRetry'], 'run')
  assertString(run.id, 'run.id', RUN_ID_PATTERN, 40)
  assertTimestamp(run.startedAt, 'run.startedAt')
  assertTimestamp(run.finishedAt, 'run.finishedAt')
  if (Date.parse(run.finishedAt) < Date.parse(run.startedAt)) fail('run timestamps are out of order.')
  if (run.executorCount !== 1 || run.zeroRetry !== true) fail('run must prove one executor and zero retries.')
}

function assertEnvironment(environment) {
  assertExactKeys(
    environment,
    ['authorityKind', 'architecture', 'hardwareClass', 'macOS', 'safari', 'startupVolume', 'security'],
    'environment',
  )
  if (environment.authorityKind !== 'physical-mac-dedicated-apfs-startup-volume'
    || environment.architecture !== 'arm64'
    || environment.hardwareClass !== 'apple-silicon') {
    fail('environment is not the dedicated Apple-silicon physical authority.')
  }
  assertExactKeys(environment.macOS, ['version', 'build'], 'environment.macOS')
  assertString(environment.macOS.version, 'environment.macOS.version', VERSION_PATTERN, 24)
  assertString(environment.macOS.build, 'environment.macOS.build', BUILD_PATTERN, 24)
  if (environment.macOS.version !== '13.7.8') fail('environment must be macOS Ventura 13.7.8.')
  if (environment.macOS.build !== '22H730') fail('environment build must be 22H730.')
  assertExactKeys(environment.safari, ['version'], 'environment.safari')
  if (environment.safari.version !== '18.6') fail('environment must prove the planned Safari 18.6 row.')
  assertExactKeys(environment.startupVolume, ['dedicated', 'freshInstall', 'identity'], 'environment.startupVolume')
  if (environment.startupVolume.dedicated !== true || environment.startupVolume.freshInstall !== true) {
    fail('startup volume must be dedicated and freshly installed.')
  }
  assertHashEvidence(environment.startupVolume.identity, 'environment.startupVolume.identity')
  assertExactKeys(environment.security, ['sip', 'gatekeeper', 'startupPolicy'], 'environment.security')
  if (environment.security.sip !== 'enabled'
    || environment.security.gatekeeper !== 'enabled'
    || !['full-security', 'reduced-security'].includes(environment.security.startupPolicy)) {
    fail('security posture is invalid.')
  }
}

function assertProvisioning(provisioning) {
  assertExactKeys(provisioning, ['macOSInstaller'], 'provisioning')
  const installer = provisioning.macOSInstaller
  assertExactKeys(
    installer,
    ['source', 'product', 'version', 'bytes', 'sha256', 'signature'],
    'provisioning.macOSInstaller',
  )
  if (installer.source !== 'apple-softwareupdate') {
    fail('installer must come from Apple Software Update.')
  }
  if (installer.product !== 'macOS Ventura' || installer.version !== '13.7.8') {
    fail('installer must be the reviewed macOS Ventura 13.7.8 baseline.')
  }
  assertInteger(installer.bytes, 'provisioning.macOSInstaller.bytes', { minimum: 1 })
  assertHash(installer.sha256, 'provisioning.macOSInstaller.sha256')
  assertExactKeys(installer.signature, ['status', 'authorityChainSha256'], 'provisioning.macOSInstaller.signature')
  if (installer.signature.status !== 'valid') fail('installer signature must be valid.')
  assertHash(installer.signature.authorityChainSha256, 'provisioning.macOSInstaller.signature.authorityChainSha256')
}

function assertBaseline(baseline) {
  assertExactKeys(
    baseline,
    ['edgeApplicationCount', 'launchServicesRegistrationCount', 'edgeProcessCount', 'query'],
    'baseline',
  )
  if (baseline.edgeApplicationCount !== 0
    || baseline.launchServicesRegistrationCount !== 0
    || baseline.edgeProcessCount !== 0) {
    fail('must begin from a zero Edge baseline.')
  }
  assertHashEvidence(baseline.query, 'baseline.query')
}

function assertMicrosoftUrl(value) {
  if (typeof value !== 'string' || value.length > 2_048) fail('official Microsoft package URL is invalid.')
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    fail('official Microsoft package URL is invalid.')
  }
  if (parsed.protocol !== 'https:'
    || parsed.username !== ''
    || parsed.password !== ''
    || parsed.search !== ''
    || parsed.hash !== ''
    || !(parsed.hostname === 'microsoft.com' || parsed.hostname.endsWith('.microsoft.com'))
    || !parsed.pathname.endsWith('.pkg')) {
    fail('official Microsoft package URL is invalid.')
  }
}

function assertPackageSignature(signature, label) {
  assertExactKeys(signature, ['status', 'teamIdentifier', 'authorityChainSha256'], label)
  if (signature.status !== 'valid' || signature.teamIdentifier !== 'UBF8T346G9') {
    fail(`${label} must retain the Microsoft signature.`)
  }
  assertHash(signature.authorityChainSha256, `${label}.authorityChainSha256`)
}

function assertExpandedSignature(signature, label) {
  assertExactKeys(
    signature,
    ['status', 'teamIdentifier', 'authorityChainSha256', 'deepStrict', 'nestedBundleCount'],
    label,
  )
  if (signature.status !== 'valid'
    || signature.teamIdentifier !== 'UBF8T346G9'
    || signature.deepStrict !== true) {
    fail(`${label} must retain the complete deep/strict Microsoft signature closure.`)
  }
  assertHash(signature.authorityChainSha256, `${label}.authorityChainSha256`)
  assertInteger(signature.nestedBundleCount, `${label}.nestedBundleCount`, { minimum: 1 })
}

function assertPackage(value, expected, index) {
  const label = `packages[${index}]`
  assertExactKeys(value, ['rank', 'product', 'version', 'source', 'package', 'expandedApp'], label)
  if (value.rank !== expected.rank || value.version !== expected.version) {
    fail('packages must preserve current then previous order and versions.')
  }
  if (value.product !== 'Microsoft Edge') fail(`${label}.product is invalid.`)
  assertExactKeys(value.source, ['kind', 'url'], `${label}.source`)
  if (value.source.kind !== 'official-microsoft-pkg') fail(`${label}.source.kind is invalid.`)
  assertMicrosoftUrl(value.source.url)
  assertExactKeys(value.package, ['bytes', 'sha256', 'signature'], `${label}.package`)
  assertInteger(value.package.bytes, `${label}.package.bytes`, { minimum: 1 })
  assertHash(value.package.sha256, `${label}.package.sha256`)
  if (value.source.url !== expected.packageUrl
    || value.package.bytes !== expected.packageBytes
    || value.package.sha256 !== expected.packageSha256) {
    fail(`${label} official package identity is invalid.`)
  }
  assertPackageSignature(value.package.signature, `${label}.package.signature`)
  assertExactKeys(
    value.expandedApp,
    [
      'appPath',
      'inventory',
      'manifest',
      'executable',
      'framework',
      'relativeSymlinkCount',
      'architectures',
      'signature',
    ],
    `${label}.expandedApp`,
  )
  for (const field of ['appPath', 'inventory', 'manifest', 'executable', 'framework']) {
    assertHashEvidence(value.expandedApp[field], `${label}.expandedApp.${field}`)
  }
  if (value.expandedApp.relativeSymlinkCount !== 9
    || value.expandedApp.architectures.length !== 2
    || value.expandedApp.architectures[0] !== 'arm64'
    || value.expandedApp.architectures[1] !== 'x86_64') {
    fail(`${label}.expandedApp architectures or symlink closure is invalid.`)
  }
  assertExpandedSignature(value.expandedApp.signature, `${label}.expandedApp.signature`)
}

function assertPackages(packages) {
  if (!Array.isArray(packages) || packages.length > EXPECTED_ROWS.length) fail('packages are invalid.')
  packages.forEach((value, index) => assertPackage(value, EXPECTED_ROWS[index], index))
}

function assertAuthorityRow(value, expected, verifiedPackage, index) {
  const label = `rows[${index}]`
  assertExactKeys(
    value,
    ['rank', 'version', 'registration', 'versionProbe', 'session', 'helpers', 'appleSystemPolicy', 'invariance', 'exit'],
    label,
  )
  if (value.rank !== expected.rank || value.version !== expected.version) {
    fail('authority rows must preserve current then previous order and versions.')
  }
  assertExactKeys(value.registration, ['status', 'bundleIdentifier', 'exactPath'], `${label}.registration`)
  assertPassed(value.registration.status, `${label}.registration.status`)
  if (value.registration.bundleIdentifier !== 'com.microsoft.edgemac') {
    fail(`${label}.registration.bundleIdentifier is invalid.`)
  }
  assertHashEvidence(value.registration.exactPath, `${label}.registration.exactPath`)
  if (value.registration.exactPath.bytes !== verifiedPackage.expandedApp.appPath.bytes
    || value.registration.exactPath.sha256 !== verifiedPackage.expandedApp.appPath.sha256) {
    fail(`${label} registration is not bound to the verified app path.`)
  }
  assertExactKeys(value.versionProbe, ['status', 'observedVersion'], `${label}.versionProbe`)
  assertPassed(value.versionProbe.status, `${label}.versionProbe.status`)
  if (value.versionProbe.observedVersion !== expected.version) fail(`${label} version probe is invalid.`)
  assertExactKeys(value.session, ['status', 'isolatedProfile', 'deterministicLocalPage'], `${label}.session`)
  if (value.session.status !== 'passed'
    || value.session.isolatedProfile !== true
    || value.session.deterministicLocalPage !== true) {
    fail(`${label} session is invalid.`)
  }
  if (!Array.isArray(value.helpers)
    || value.helpers.length !== EXPECTED_HELPERS.length
    || value.helpers.some((helper, helperIndex) => helper.kind !== EXPECTED_HELPERS[helperIndex])) {
    fail(`${label} helper order is invalid.`)
  }
  const helperPathHashes = new Set()
  value.helpers.forEach((helper, helperIndex) => {
    const helperLabel = `${label}.helpers[${helperIndex}]`
    assertExactKeys(helper, ['kind', 'status', 'bundleIdentifier', 'exactPath', 'appManifestSha256'], helperLabel)
    assertPassed(helper.status, `${helperLabel}.status`)
    assertString(helper.bundleIdentifier, `${helperLabel}.bundleIdentifier`, /^com\.microsoft\.[A-Za-z0-9._-]+$/, 256)
    assertHashEvidence(helper.exactPath, `${helperLabel}.exactPath`)
    if (helperPathHashes.has(helper.exactPath.sha256)
      || helper.exactPath.sha256 === verifiedPackage.expandedApp.appPath.sha256) {
      fail(`${label} must contain distinct helper path identities.`)
    }
    helperPathHashes.add(helper.exactPath.sha256)
    if (helper.appManifestSha256 !== verifiedPackage.expandedApp.manifest.sha256) {
      fail(`${helperLabel} is not bound to the verified app manifest.`)
    }
  })
  assertExactKeys(
    value.appleSystemPolicy,
    ['status', 'bounded', 'denialCount', 'evidence', 'inventorySha256'],
    `${label}.appleSystemPolicy`,
  )
  if (value.appleSystemPolicy.status !== 'passed'
    || value.appleSystemPolicy.bounded !== true
    || value.appleSystemPolicy.denialCount !== 0) {
    fail(`${label} AppleSystemPolicy result is invalid.`)
  }
  assertHashEvidence(value.appleSystemPolicy.evidence, `${label}.appleSystemPolicy.evidence`)
  if (value.appleSystemPolicy.inventorySha256 !== verifiedPackage.expandedApp.inventory.sha256) {
    fail(`${label} AppleSystemPolicy evidence is not bound to the verified inventory.`)
  }
  assertExactKeys(
    value.invariance,
    ['status', 'preManifestSha256', 'postManifestSha256', 'signatureStatus'],
    `${label}.invariance`,
  )
  if (value.invariance.status !== 'passed'
    || value.invariance.signatureStatus !== 'valid'
    || value.invariance.preManifestSha256 !== value.invariance.postManifestSha256) {
    fail(`${label} manifest drift or signature failure is present.`)
  }
  assertHash(value.invariance.preManifestSha256, `${label}.invariance.preManifestSha256`)
  assertHash(value.invariance.postManifestSha256, `${label}.invariance.postManifestSha256`)
  if (value.invariance.preManifestSha256 !== verifiedPackage.expandedApp.manifest.sha256) {
    fail(`${label} invariance is not bound to the verified app manifest.`)
  }
  assertExactKeys(value.exit, ['status', 'residualProcessCount'], `${label}.exit`)
  if (value.exit.status !== 'passed' || value.exit.residualProcessCount !== 0) {
    fail(`${label} exit is invalid.`)
  }
}

function assertRows(rows, packages) {
  if (!Array.isArray(rows) || rows.length > EXPECTED_ROWS.length || rows.length > packages.length) {
    fail('authority rows are invalid.')
  }
  rows.forEach((value, index) => {
    assertAuthorityRow(value, EXPECTED_ROWS[index], packages[index], index)
    if (packages[index].rank !== value.rank || packages[index].version !== value.version) {
      fail(`rows[${index}] is not bound to its verified package.`)
    }
  })
}

function assertCleanup(cleanup, terminalStatus) {
  assertExactKeys(
    cleanup,
    ['status', 'residualProcessCount', 'ownedCommandCount', 'temporaryPayloadCount'],
    'cleanup',
  )
  for (const field of ['residualProcessCount', 'ownedCommandCount', 'temporaryPayloadCount']) {
    assertInteger(cleanup[field], `cleanup.${field}`)
  }
  const survivorCount = cleanup.residualProcessCount
    + cleanup.ownedCommandCount
    + cleanup.temporaryPayloadCount
  if (terminalStatus === 'lifecycle-failed') {
    if (cleanup.status === 'failed' && survivorCount > 0) return
    fail('lifecycle-failed result must retain a nonzero cleanup survivor.')
  }
  if (cleanup.status === 'passed' && survivorCount === 0) return
  fail('terminal cleanup is incomplete.')
}

function assertPrivacy(privacy) {
  const fields = [
    'personalIdentifiersRetained',
    'rawLogsRetained',
    'arbitraryPathsRetained',
    'environmentDumpRetained',
    'commandTextRetained',
  ]
  assertExactKeys(privacy, fields, 'privacy')
  if (fields.some((field) => privacy[field] !== false)) fail('privacy boundary is not closed.')
}

function assertFailure(failure) {
  assertExactKeys(failure, ['phase', 'code', 'evidence'], 'failure')
  if (!FAILURE_PHASES.has(failure.phase)) fail('failure.phase is invalid.')
  assertString(failure.code, 'failure.code', ERROR_CODE_PATTERN, 64)
  assertHashEvidence(failure.evidence, 'failure.evidence')
}

function assertFailureClassification(status, failure, packages, rows) {
  if (!FAILURE_PHASES_BY_STATUS[status].has(failure.phase)) {
    fail('terminal failure classification is inconsistent with its phase.')
  }
  const frontier = {
    'preflight-unavailable': [0, 0],
    'baseline-unavailable': [0, 0],
    'baseline-failed': [0, 0],
    'package-current-unavailable': [0, 0],
    'package-current-integrity': [0, 0],
    'package-previous-unavailable': [1, 1],
    'package-previous-integrity': [1, 1],
    'row-current-failed': [1, 0],
    'row-current-integrity': [1, 0],
    'row-previous-failed': [2, 1],
    'row-previous-integrity': [2, 1],
    'cleanup-lifecycle': [2, 2],
  }[failure.phase]
  if (packages.length !== frontier[0] || rows.length !== frontier[1]) {
    fail('terminal result contains claims beyond its failure frontier.')
  }
}

export function validatePhysicalMacosAuthorityResult(result) {
  assertPlainDataTree(result, 'root')
  const serialized = JSON.stringify(result)
  if (Buffer.byteLength(serialized, 'utf8') > PHYSICAL_MACOS_AUTHORITY_RESULT_MAX_BYTES) {
    fail('exceeds the maximum byte size.')
  }
  assertExactKeys(
    result,
    ['schemaVersion', 'validationKind', 'status', 'run', 'environment', 'provisioning', 'baseline', 'packages', 'rows', 'cleanup', 'privacy', 'failure'],
    'root',
  )
  if (result.schemaVersion !== 1) fail('schemaVersion is invalid.')
  if (result.validationKind !== 'schema-only') fail('validationKind must remain schema-only.')
  if (!STATUS_VALUES.has(result.status)) fail('status is invalid.')
  assertRun(result.run)
  assertPackages(result.packages)
  assertRows(result.rows, result.packages)
  if (result.status === 'passed') {
    assertEnvironment(result.environment)
    assertProvisioning(result.provisioning)
    assertBaseline(result.baseline)
  } else {
    if (result.environment !== null) assertEnvironment(result.environment)
    if (result.provisioning !== null) assertProvisioning(result.provisioning)
    if (result.baseline !== null) assertBaseline(result.baseline)
    if (result.environment === null
      && (result.provisioning !== null || result.baseline !== null
        || result.packages.length !== 0 || result.rows.length !== 0)) {
      fail('unobserved stages must not contain authority claims.')
    }
    if (result.provisioning === null
      && (result.baseline !== null || result.packages.length !== 0 || result.rows.length !== 0)) {
      fail('unobserved stages must not contain authority claims.')
    }
    if (result.baseline === null && (result.packages.length !== 0 || result.rows.length !== 0)) {
      fail('unobserved stages must not contain authority claims.')
    }
  }
  assertCleanup(result.cleanup, result.status)
  assertPrivacy(result.privacy)
  if (result.status === 'passed') {
    if (result.failure !== null) fail('passed result must not contain a failure.')
    if (result.packages.length !== 2 || result.rows.length !== 2) {
      fail('passed result must contain both complete ordered rows.')
    }
  } else {
    if (result.failure === null) fail('terminal failure must contain bounded evidence.')
    assertFailure(result.failure)
    assertFailureClassification(result.status, result.failure, result.packages, result.rows)
  }
  return result
}
