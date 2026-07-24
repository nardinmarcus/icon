import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import {
  PHYSICAL_MACOS_AUTHORITY_RESULT_MAX_BYTES,
  validatePhysicalMacosAuthorityResult,
} from '../../scripts/physical-macos-authority-result.mjs'

const sha256 = `sha256-${'a'.repeat(64)}`
const otherSha256 = `sha256-${'b'.repeat(64)}`
const identitySha256 = `sha256-${'c'.repeat(64)}`
const manifestSha256 = `sha256-${'d'.repeat(64)}`
const inventorySha256 = `sha256-${'e'.repeat(64)}`
const expectedPackages = Object.freeze({
  '150.0.4078.83': Object.freeze({
    url: 'https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/a746c1d3-7688-46d9-93de-9ececc350dfe/MicrosoftEdge-150.0.4078.83.pkg',
    bytes: 418_604_041,
    sha256: 'sha256-846f6322d16b23ee8da31bf61651b768aafa29ea7889f9586221e1bfc3a9bb6c',
  }),
  '149.0.4022.98': Object.freeze({
    url: 'https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/351963e1-f6ca-4391-a0a5-fb84132a0d98/MicrosoftEdge-149.0.4022.98.pkg',
    bytes: 412_487_785,
    sha256: 'sha256-0165f110a529d2ed8ce98ed82ef4b19c39ae6b0485b88ccd5797e710f6b9b9d5',
  }),
})

function hashEvidence(overrides = {}) {
  return { bytes: 1, sha256, ...overrides }
}

function packageRow(rank, version) {
  const expected = expectedPackages[version]
  return {
    rank,
    product: 'Microsoft Edge',
    version,
    source: {
      kind: 'official-microsoft-pkg',
      url: expected.url,
    },
    package: {
      bytes: expected.bytes,
      sha256: expected.sha256,
      signature: {
        status: 'valid',
        teamIdentifier: 'UBF8T346G9',
        authorityChainSha256: otherSha256,
      },
    },
    expandedApp: {
      appPath: hashEvidence({ sha256: identitySha256 }),
      inventory: hashEvidence({ sha256: inventorySha256 }),
      manifest: hashEvidence({ sha256: manifestSha256 }),
      executable: hashEvidence(),
      framework: hashEvidence(),
      relativeSymlinkCount: 9,
      architectures: ['arm64', 'x86_64'],
      signature: {
        status: 'valid',
        teamIdentifier: 'UBF8T346G9',
        authorityChainSha256: otherSha256,
        deepStrict: true,
        nestedBundleCount: 7,
      },
    },
  }
}

function authorityRow(rank, version) {
  return {
    rank,
    version,
    registration: {
      status: 'passed',
      bundleIdentifier: 'com.microsoft.edgemac',
      exactPath: hashEvidence({ sha256: identitySha256 }),
    },
    versionProbe: { status: 'passed', observedVersion: version },
    session: { status: 'passed', isolatedProfile: true, deterministicLocalPage: true },
    helpers: ['gpu', 'network', 'renderer', 'storage', 'utility'].map((kind, index) => ({
      kind,
      status: 'passed',
      bundleIdentifier: `com.microsoft.edgemac.helper.${kind}`,
      exactPath: hashEvidence({ sha256: `sha256-${String(index + 1).repeat(64)}` }),
      appManifestSha256: manifestSha256,
    })),
    appleSystemPolicy: {
      status: 'passed',
      bounded: true,
      denialCount: 0,
      evidence: hashEvidence(),
      inventorySha256,
    },
    invariance: {
      status: 'passed',
      preManifestSha256: manifestSha256,
      postManifestSha256: manifestSha256,
      signatureStatus: 'valid',
    },
    exit: { status: 'passed', residualProcessCount: 0 },
  }
}

function passedResult(overrides = {}) {
  return {
    schemaVersion: 1,
    validationKind: 'schema-only',
    status: 'passed',
    run: {
      id: 'issue62-physical-20260724t080000z',
      startedAt: '2026-07-24T08:00:00.000Z',
      finishedAt: '2026-07-24T08:30:00.000Z',
      executorCount: 1,
      zeroRetry: true,
    },
    environment: {
      authorityKind: 'physical-mac-dedicated-apfs-startup-volume',
      architecture: 'arm64',
      hardwareClass: 'apple-silicon',
      macOS: { version: '13.7.8', build: '22H730' },
      safari: { version: '18.6' },
      startupVolume: {
        dedicated: true,
        freshInstall: true,
        identity: hashEvidence(),
      },
      security: {
        sip: 'enabled',
        gatekeeper: 'enabled',
        startupPolicy: 'full-security',
      },
    },
    provisioning: {
      macOSInstaller: {
        source: 'apple-softwareupdate',
        product: 'macOS Ventura',
        version: '13.7.8',
        bytes: 12_205_110_272,
        sha256,
        signature: { status: 'valid', authorityChainSha256: otherSha256 },
      },
    },
    baseline: {
      edgeApplicationCount: 0,
      launchServicesRegistrationCount: 0,
      edgeProcessCount: 0,
      query: hashEvidence(),
    },
    packages: [
      packageRow('current', '150.0.4078.83'),
      packageRow('previous', '149.0.4022.98'),
    ],
    rows: [
      authorityRow('current', '150.0.4078.83'),
      authorityRow('previous', '149.0.4022.98'),
    ],
    cleanup: {
      status: 'passed',
      residualProcessCount: 0,
      ownedCommandCount: 0,
      temporaryPayloadCount: 0,
    },
    privacy: {
      personalIdentifiersRetained: false,
      rawLogsRetained: false,
      arbitraryPathsRetained: false,
      environmentDumpRetained: false,
      commandTextRetained: false,
    },
    failure: null,
    ...overrides,
  }
}

test('accepts one complete ordered physical-mac authority pass', () => {
  const result = passedResult()
  assert.equal(validatePhysicalMacosAuthorityResult(result), result)
})

test('fails closed on extra fields, accessors, proxies, oversized input, and privacy-risk keys', () => {
  assert.throws(
    () => validatePhysicalMacosAuthorityResult(passedResult({ hostname: 'private' })),
    /exact fields|privacy/i,
  )

  const accessor = passedResult()
  Object.defineProperty(accessor.run, 'id', { get: () => 'issue62-hidden', enumerable: true })
  assert.throws(() => validatePhysicalMacosAuthorityResult(accessor), /plain data|exact fields/i)
  assert.throws(() => validatePhysicalMacosAuthorityResult(new Proxy(passedResult(), {})), /plain data/i)

  const oversized = passedResult()
  oversized.failure = { phase: 'preflight-unavailable', code: 'X'.repeat(PHYSICAL_MACOS_AUTHORITY_RESULT_MAX_BYTES), evidence: hashEvidence() }
  oversized.status = 'failed'
  assert.throws(() => validatePhysicalMacosAuthorityResult(oversized), /maximum byte size/i)

  const privacyRisk = passedResult()
  privacyRisk.environment.macOS = { ...privacyRisk.environment.macOS, hardwareUuid: 'forbidden' }
  assert.throws(() => validatePhysicalMacosAuthorityResult(privacyRisk), /privacy|exact fields/i)
})

test('binds the clean baseline and exact official installer and package identities', () => {
  const dirtyBaseline = passedResult()
  dirtyBaseline.baseline.launchServicesRegistrationCount = 1
  assert.throws(() => validatePhysicalMacosAuthorityResult(dirtyBaseline), /zero Edge baseline/i)

  const wrongInstaller = passedResult()
  wrongInstaller.provisioning.macOSInstaller.source = 'mirror'
  assert.throws(() => validatePhysicalMacosAuthorityResult(wrongInstaller), /Apple Software Update/i)

  const queryUrl = passedResult()
  queryUrl.packages[0].source.url += '?token=secret'
  assert.throws(() => validatePhysicalMacosAuthorityResult(queryUrl), /official Microsoft package URL/i)

  const wrongOfficialPackage = passedResult()
  wrongOfficialPackage.packages[0].package.sha256 = sha256
  assert.throws(() => validatePhysicalMacosAuthorityResult(wrongOfficialPackage), /official package identity/i)

  const swapped = passedResult()
  swapped.packages.reverse()
  assert.throws(() => validatePhysicalMacosAuthorityResult(swapped), /current.*previous/i)

  const changedIdentity = passedResult()
  changedIdentity.packages[1].expandedApp.architectures = ['arm64']
  assert.throws(() => validatePhysicalMacosAuthorityResult(changedIdentity), /architectures/i)

  const wrongSystem = passedResult()
  wrongSystem.environment.macOS.version = '14.7.7'
  assert.throws(() => validatePhysicalMacosAuthorityResult(wrongSystem), /Ventura 13\.7\.8/i)

  const wrongBuild = passedResult()
  wrongBuild.environment.macOS.build = '22H999'
  assert.throws(() => validatePhysicalMacosAuthorityResult(wrongBuild), /22H730/i)
})

test('requires every passed row gate, helper kind, invariant hash, and terminal cleanup', () => {
  const missingHelper = passedResult()
  missingHelper.rows[0].helpers.pop()
  assert.throws(() => validatePhysicalMacosAuthorityResult(missingHelper), /helper order/i)

  const denied = passedResult()
  denied.rows[0].appleSystemPolicy.denialCount = 1
  assert.throws(() => validatePhysicalMacosAuthorityResult(denied), /AppleSystemPolicy/i)

  const drifted = passedResult()
  drifted.rows[1].invariance.postManifestSha256 = otherSha256
  assert.throws(() => validatePhysicalMacosAuthorityResult(drifted), /manifest drift/i)

  const unrelatedManifest = passedResult()
  unrelatedManifest.rows[0].invariance.preManifestSha256 = sha256
  unrelatedManifest.rows[0].invariance.postManifestSha256 = sha256
  assert.throws(() => validatePhysicalMacosAuthorityResult(unrelatedManifest), /verified app manifest/i)

  const unrelatedRegistration = passedResult()
  unrelatedRegistration.rows[0].registration.exactPath.sha256 = otherSha256
  assert.throws(() => validatePhysicalMacosAuthorityResult(unrelatedRegistration), /verified app path/i)

  const unrelatedPolicy = passedResult()
  unrelatedPolicy.rows[0].appleSystemPolicy.inventorySha256 = otherSha256
  assert.throws(() => validatePhysicalMacosAuthorityResult(unrelatedPolicy), /inventory/i)

  const duplicateHelper = passedResult()
  duplicateHelper.rows[0].helpers[1].exactPath = duplicateHelper.rows[0].helpers[0].exactPath
  assert.throws(() => validatePhysicalMacosAuthorityResult(duplicateHelper), /distinct helper/i)

  const survivor = passedResult()
  survivor.cleanup.ownedCommandCount = 1
  assert.throws(() => validatePhysicalMacosAuthorityResult(survivor), /terminal cleanup/i)
})

test('accepts bounded non-pass terminal classifications but never composes them into passed', () => {
  const unavailable = passedResult({
    status: 'unavailable',
    environment: null,
    provisioning: null,
    baseline: null,
    packages: [],
    rows: [],
    failure: { phase: 'preflight-unavailable', code: 'INSTALLER_UNAVAILABLE', evidence: hashEvidence() },
  })
  assert.equal(validatePhysicalMacosAuthorityResult(unavailable), unavailable)

  const integrityFailed = passedResult({
    status: 'integrity-failed',
    packages: [],
    rows: [],
    failure: { phase: 'package-current-integrity', code: 'PACKAGE_HASH_MISMATCH', evidence: hashEvidence() },
  })
  assert.equal(validatePhysicalMacosAuthorityResult(integrityFailed), integrityFailed)

  const failed = passedResult({
    status: 'failed',
    packages: [packageRow('current', '150.0.4078.83')],
    rows: [],
    failure: { phase: 'row-current-failed', code: 'SESSION_FAILED', evidence: hashEvidence() },
  })
  assert.equal(validatePhysicalMacosAuthorityResult(failed), failed)

  const relabelled = structuredClone(unavailable)
  relabelled.status = 'integrity-failed'
  assert.throws(() => validatePhysicalMacosAuthorityResult(relabelled), /classification/i)

  const baselineUnavailable = passedResult({
    status: 'unavailable',
    baseline: null,
    packages: [],
    rows: [],
    failure: { phase: 'baseline-unavailable', code: 'BASELINE_QUERY_UNAVAILABLE', evidence: hashEvidence() },
  })
  assert.equal(validatePhysicalMacosAuthorityResult(baselineUnavailable), baselineUnavailable)
  baselineUnavailable.status = 'failed'
  assert.throws(() => validatePhysicalMacosAuthorityResult(baselineUnavailable), /classification/i)

  const packageUnavailable = passedResult({
    status: 'unavailable',
    packages: [],
    rows: [],
    failure: { phase: 'package-current-unavailable', code: 'PACKAGE_UNAVAILABLE', evidence: hashEvidence() },
  })
  assert.equal(validatePhysicalMacosAuthorityResult(packageUnavailable), packageUnavailable)
  packageUnavailable.status = 'integrity-failed'
  assert.throws(() => validatePhysicalMacosAuthorityResult(packageUnavailable), /classification/i)

  const rowRelabelled = structuredClone(failed)
  rowRelabelled.status = 'integrity-failed'
  assert.throws(() => validatePhysicalMacosAuthorityResult(rowRelabelled), /classification/i)

  const passWithFailure = passedResult({
    failure: { phase: 'row-current-failed', code: 'SESSION_FAILED', evidence: hashEvidence() },
  })
  assert.throws(() => validatePhysicalMacosAuthorityResult(passWithFailure), /passed result.*failure/i)

  const failureWithoutEvidence = passedResult({ status: 'failed', packages: [], rows: [], failure: null })
  assert.throws(() => validatePhysicalMacosAuthorityResult(failureWithoutEvidence), /terminal failure/i)
})

test('represents unavailable and lifecycle-failed results without inventing unobserved passes', () => {
  const unavailable = passedResult({
    status: 'unavailable',
    environment: null,
    provisioning: null,
    baseline: null,
    packages: [],
    rows: [],
    failure: { phase: 'preflight-unavailable', code: 'SAFARI_18_6_UNAVAILABLE', evidence: hashEvidence() },
  })
  assert.equal(validatePhysicalMacosAuthorityResult(unavailable), unavailable)

  const lifecycleFailed = passedResult({
    status: 'lifecycle-failed',
    cleanup: {
      status: 'failed',
      residualProcessCount: 1,
      ownedCommandCount: 0,
      temporaryPayloadCount: 0,
    },
    failure: { phase: 'cleanup-lifecycle', code: 'RESIDUAL_PROCESS', evidence: hashEvidence() },
  })
  assert.equal(validatePhysicalMacosAuthorityResult(lifecycleFailed), lifecycleFailed)

  const falseLifecycle = passedResult({
    status: 'lifecycle-failed',
    failure: { phase: 'cleanup-lifecycle', code: 'CLEANUP_FAILED', evidence: hashEvidence() },
  })
  assert.throws(() => validatePhysicalMacosAuthorityResult(falseLifecycle), /lifecycle/i)

  const fabricatedPass = passedResult({ environment: null })
  assert.throws(() => validatePhysicalMacosAuthorityResult(fabricatedPass), /environment/i)
})

test('rejects normalized-but-nonexistent UTC timestamps', () => {
  const invalidDate = passedResult()
  invalidDate.run.startedAt = '2026-02-31T08:00:00.000Z'
  assert.throws(() => validatePhysicalMacosAuthorityResult(invalidDate), /exact UTC timestamp/i)
})

test('CLI prints only a fixed validation summary and never echoes rejected content', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'icon-physical-authority-'))
  try {
    const validPath = path.join(root, 'valid.json')
    writeFileSync(validPath, `${JSON.stringify(passedResult())}\n`, 'utf8')
    const valid = spawnSync(process.execPath, [
      'scripts/verify-physical-macos-authority-result.mjs',
      validPath,
    ], { encoding: 'utf8' })
    assert.equal(valid.status, 0, valid.stderr)
    assert.deepEqual(JSON.parse(valid.stdout), {
      schemaVersion: 1,
      validationKind: 'schema-only',
      resultStatus: 'passed',
      structurallyValid: true,
    })
    assert.equal(valid.stderr, '')

    const invalidPath = path.join(root, 'invalid.json')
    writeFileSync(invalidPath, '{"secret":"must-not-echo"}\n', 'utf8')
    const invalid = spawnSync(process.execPath, [
      'scripts/verify-physical-macos-authority-result.mjs',
      invalidPath,
    ], { encoding: 'utf8' })
    assert.equal(invalid.status, 1)
    assert.equal(invalid.stdout, '')
    assert.doesNotMatch(invalid.stderr, /must-not-echo/)
    assert.deepEqual(JSON.parse(invalid.stderr), {
      schemaVersion: 1,
      validationKind: 'schema-only',
      status: 'invalid',
      structurallyValid: false,
      error: 'Physical macOS authority result validation failed.',
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
