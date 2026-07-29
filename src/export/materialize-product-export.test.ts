/// <reference types="node" />

// @vitest-environment node

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { zipSync } from 'fflate'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { canonicalJson } from '../core/canonical-json'
import { doctorConfirmationKey, doctorRecipeHashFromScopes } from '../diagnostics/confirmation'
import type { Target } from '../model/types'
import { fixtureCatalog } from '../platforms/fixtures'
import { foregroundEffectsFixture } from '../render/effects'
import type { DeliveryManifestRevision } from './delivery-manifest'

type ReportArtifact = {
  target: string
  path: string
  mediaType: string
  byteLength: number
  sha256: string
  sourceRuleIds: string[]
}

type TestReport = {
  schemaVersion: number
  exportedAt: string
  status: string
  issues: Array<{
    issueId?: string
    severity: string
    target?: string
    ruleId?: string
    enforcement?: string
    fixture?: { id: string; version: string; hash: string }
    confirmation?: {
      acknowledged?: boolean
      key?: string
      recipeHash?: string
      target?: string
      fixtureHash?: string
      ruleId?: string
    }
  }>
  fixtures: Array<{
    target: string
    profile: string
    spec: { id: string; version: string; hash: string }
    contract: { id: string; version: string; hash: string }
  }>
  renderingFixtures: Array<{ id: string; version: string; hash: string }>
  vectorEligibility: Record<'foreground' | 'background' | 'monochrome', string>
  resolvedScopes: Array<{
    target: 'android' | 'ios' | 'web'
    scope: string
    delivery: string
    recipe: {
      background: { kind: 'solid'; color: { red: number; green: number; blue: number; alpha: number } }
      foreground: { scale: number; positionX: number; positionY: number; padding: number; trim: boolean; effect: 'none' }
    }
  }>
  artifacts: ReportArtifact[]
  deliveryManifest?: DeliveryManifestRevision
}

const root = process.cwd()
const materializer = path.join(root, 'tests/toolchains/materialize-product-export.mjs')
const androidStructureVerifier = path.join(root, 'tests/toolchains/android/verify-structure.mjs')
const fixtureRoot = path.join(root, 'fixtures/sample-projects/android-toolchain')
const encoder = new TextEncoder()
let workspace = ''
let artifactEntries: Record<string, Uint8Array>
let reportArtifacts: ReportArtifact[]
let mvpArtifactEntries: Record<string, Uint8Array>
let mvpReportArtifacts: ReportArtifact[]

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function createReport(): TestReport {
  const bundle = fixtureCatalog.get('android')
  const recipe = {
    background: { kind: 'solid' as const, color: { red: 11, green: 107, blue: 211, alpha: 255 } },
    foreground: { scale: 0.73, positionX: 0, positionY: 0, padding: 0, trim: false, effect: 'none' as const },
  }
  return {
    schemaVersion: 7,
    exportedAt: '2026-07-18T00:00:00.000Z',
    status: 'passed',
    issues: [],
    renderingFixtures: [{
      id: foregroundEffectsFixture.fixtureId,
      version: foregroundEffectsFixture.fixtureVersion,
      hash: foregroundEffectsFixture.fixtureHash,
    }],
    fixtures: [{
      target: 'android',
      profile: 'slice1',
      spec: { id: bundle.spec.fixtureId, version: bundle.spec.fixtureVersion, hash: bundle.spec.fixtureHash },
      contract: {
        id: bundle.artifacts.fixtureId,
        version: bundle.artifacts.fixtureVersion,
        hash: bundle.artifacts.fixtureHash,
      },
    }],
    vectorEligibility: { foreground: 'eligible', background: 'eligible', monochrome: 'eligible' },
    resolvedScopes: [
      { target: 'android', scope: 'adaptive', delivery: 'slice1', recipe },
      { target: 'android', scope: 'monochrome', delivery: 'slice1', recipe },
    ],
    artifacts: reportArtifacts.map((artifact) => ({ ...artifact, sourceRuleIds: [...artifact.sourceRuleIds] })),
  }
}

function createMvpReport(): TestReport {
  const report = createReport()
  report.fixtures[0].profile = 'mvp'
  report.resolvedScopes = ['adaptive', 'monochrome', 'legacy', 'play-store'].map((scope) => ({
    target: 'android' as const,
    scope,
    delivery: 'mvp',
    recipe: report.resolvedScopes[0].recipe,
  }))
  report.artifacts = mvpReportArtifacts.map((artifact) => ({
    ...artifact,
    sourceRuleIds: [...artifact.sourceRuleIds],
  }))
  return report
}

function manifestTarget(value: string): Target {
  if (value === 'android' || value === 'ios' || value === 'web') return value
  throw new Error(`Unexpected materializer fixture target: ${value}.`)
}

function attachDeliveryManifest(report: Pick<TestReport, 'artifacts' | 'deliveryManifest' | 'fixtures'>): void {
  const targets = report.fixtures.map(({ target }) => manifestTarget(target))
  const content = {
    schemaVersion: 1 as const,
    attemptId: 'materializer-contract-attempt',
    revision: 1,
    projectIdentity: `sha256-${'a'.repeat(64)}`,
    dependencyIdentity: `sha256-${'b'.repeat(64)}`,
    isFinal: true,
    targets: targets.map((target) => ({ target, status: 'ready' as const })),
    entries: report.artifacts.map((artifact, index) => ({
      target: manifestTarget(artifact.target),
      artifactIdentity: `${artifact.target}:materializer-fixture:fixture-${index}`,
      artifactId: 'materializer-fixture',
      variantId: `fixture-${index}`,
      path: artifact.path,
      mediaType: artifact.mediaType,
      byteLength: artifact.byteLength,
      sha256: artifact.sha256,
      provenanceRefs: [{
        kind: 'source' as const,
        id: 'materializer-test-source',
        hash: `sha256-${'c'.repeat(64)}`,
      }],
      licenseRefs: [{ status: 'unavailable' as const }],
      fixtureRefs: (() => {
        const fixture = report.fixtures.find(({ target }) => target === artifact.target)
        if (!fixture) throw new Error(`Missing materializer fixture for ${artifact.target}.`)
        return [
          {
            kind: 'platform-spec' as const,
            id: fixture.spec.id,
            version: fixture.spec.version,
            hash: fixture.spec.hash,
            profile: fixture.profile,
          },
          {
            kind: 'artifact-contract' as const,
            id: fixture.contract.id,
            version: fixture.contract.version,
            hash: fixture.contract.hash,
            profile: fixture.profile,
          },
        ]
      })(),
      ruleRefs: [...artifact.sourceRuleIds],
    })),
  }
  report.deliveryManifest = {
    ...content,
    identity: `sha256-${sha256(encoder.encode(canonicalJson(content)))}`,
  }
}

async function writeExport(
  report: TestReport,
  additions: Readonly<Record<string, Uint8Array>> = {},
): Promise<string> {
  if (!report.deliveryManifest) attachDeliveryManifest(report)
  return writeRawExport(report, { ...artifactEntries, ...additions })
}

async function writeRawExport(
  report: unknown,
  entries: Readonly<Record<string, Uint8Array>>,
): Promise<string> {
  const zipPath = path.join(workspace, 'product.zip')
  await writeFile(zipPath, zipSync({
    ...entries,
    'icon-doctor.json': encoder.encode(`${JSON.stringify(report, null, 2)}\n`),
  }))
  return zipPath
}

function runMaterializer(
  zipPath: string,
  profile = 'slice1',
  target = 'android',
  outputRoot = path.join(workspace, 'output'),
) {
  return spawnSync(process.execPath, [materializer, target, zipPath, outputRoot, profile], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
}

function runAndroidStructure(inputRoot: string, manifestPath: string, profile = 'slice1') {
  return spawnSync(process.execPath, [androidStructureVerifier, inputRoot, profile, manifestPath], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
}

function manifest(roundIcon = false): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application android:icon="@mipmap/ic_launcher"${roundIcon ? ' android:roundIcon="@mipmap/ic_launcher_round"' : ''} />
</manifest>
`
}

beforeAll(async () => {
  async function loadProfile(profile: 'slice1' | 'mvp') {
    const definitions = fixtureCatalog.resolveArtifacts('android', profile, {
      targetEnabled: true,
      vectorEligibility: { foreground: 'eligible', background: 'eligible', monochrome: 'eligible' },
    })
    const entries: Record<string, Uint8Array> = {}
    const artifacts: ReportArtifact[] = []
    for (const definition of definitions) {
      const paths = definition.variants?.map((variant) => variant.path) ?? [definition.pathTemplate]
      for (const relativePath of paths) {
        const bytes = new Uint8Array(await readFile(path.join(fixtureRoot, relativePath)))
        entries[`android/${relativePath}`] = bytes
        artifacts.push({
          target: 'android',
          path: relativePath,
          mediaType: definition.mediaType,
          byteLength: bytes.byteLength,
          sha256: sha256(bytes),
          sourceRuleIds: [...definition.sourceRuleIds],
        })
      }
    }
    return { entries, artifacts }
  }
  const slice1 = await loadProfile('slice1')
  artifactEntries = slice1.entries
  reportArtifacts = slice1.artifacts
  const mvp = await loadProfile('mvp')
  mvpArtifactEntries = mvp.entries
  mvpReportArtifacts = mvp.artifacts
})

beforeEach(async () => {
  const toolchainRoot = path.join(root, '.tmp/toolchains')
  await mkdir(toolchainRoot, { recursive: true })
  workspace = await mkdtemp(path.join(toolchainRoot, 'materializer-test-'))
})

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true })
})

describe('product export materializer contract boundary', () => {
  it('materializes the exact committed Android Slice 1 set', async () => {
    const result = runMaterializer(await writeExport(createReport()))
    expect(result.status, result.stderr).toBe(0)
    const evidence = JSON.parse(await readFile(path.join(workspace, 'output/.materialized.json'), 'utf8')) as {
      profile: string
      doctorStatus: string
      warnings: unknown[]
      files: unknown[]
    }
    expect(evidence.profile).toBe('slice1')
    expect(evidence.doctorStatus).toBe('passed')
    expect(evidence.warnings).toEqual([])
    expect(evidence.files).toHaveLength(5)
  })

  it('uses the final Delivery Manifest as authority and rejects Doctor projection drift', async () => {
    const report = createReport()
    attachDeliveryManifest(report)
    const accepted = runMaterializer(await writeExport(report))
    expect(accepted.status, accepted.stderr).toBe(0)

    const drifted = structuredClone(report)
    drifted.artifacts[0].sha256 = '0'.repeat(64)
    const rejected = runMaterializer(await writeExport(drifted))
    expect(rejected.status).toBe(1)
    expect(rejected.stderr).toContain('doctor.manifest-projection')
  })

  it('rejects a legacy Doctor Artifact inventory without Manifest authority', async () => {
    const result = runMaterializer(await writeRawExport(createReport(), artifactEntries))
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('requires a final Delivery Manifest')
  })

  it('materializes and structurally validates a self-consistent future Android MVP set', async () => {
    const report = createMvpReport()
    attachDeliveryManifest(report)
    const zipPath = await writeRawExport(report, mvpArtifactEntries)
    const materialized = runMaterializer(zipPath, 'mvp')
    expect(materialized.status, materialized.stderr).toBe(0)
    const outputRoot = path.join(workspace, 'output')
    const evidence = JSON.parse(await readFile(path.join(outputRoot, '.materialized.json'), 'utf8')) as {
      profile: string
      files: unknown[]
    }
    expect(evidence.profile).toBe('mvp')
    expect(evidence.files).toHaveLength(17)
    const structure = runAndroidStructure(
      outputRoot,
      path.join(root, 'tests/toolchains/android/project/app/src/main/AndroidManifest.xml'),
      'mvp',
    )
    expect(structure.status, structure.stderr).toBe(0)
  })

  it('rejects a caller profile that disagrees with Doctor', async () => {
    const result = runMaterializer(await writeExport(createReport()), 'mvp')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Expected android profile mvp, received slice1.')
  })

  it('rejects committed fixture identity drift', async () => {
    const report = createReport()
    report.fixtures[0].contract.hash = `sha256-${'0'.repeat(64)}`
    const result = runMaterializer(await writeExport(report))
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('contract hash differs from the committed fixture')
  })

  it('rejects Doctor fixture identity that disagrees with the final Manifest', async () => {
    const report = createReport()
    attachDeliveryManifest(report)
    report.fixtures[0].contract.hash = `sha256-${'0'.repeat(64)}`

    const result = runMaterializer(await writeRawExport(report, artifactEntries))

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('doctor.manifest-fixture')
  })

  it('rejects extra target fixtures and forged rendering fixture identity', async () => {
    const extraFixture = createReport()
    attachDeliveryManifest(extraFixture)
    extraFixture.fixtures.push({
      target: 'future-target',
      profile: 'mvp',
      spec: { id: 'future-spec', version: '1.0.0', hash: `sha256-${'5'.repeat(64)}` },
      contract: { id: 'future-contract', version: '1.0.0', hash: `sha256-${'6'.repeat(64)}` },
    })
    const extraResult = runMaterializer(await writeRawExport(extraFixture, artifactEntries))
    expect(extraResult.status).toBe(1)
    expect(extraResult.stderr).toContain('Doctor and Manifest target fixture sets differ')

    const forgedRenderingFixture = createReport()
    attachDeliveryManifest(forgedRenderingFixture)
    forgedRenderingFixture.renderingFixtures[0].hash = `sha256-${'7'.repeat(64)}`
    const forgedResult = runMaterializer(await writeRawExport(forgedRenderingFixture, artifactEntries))
    expect(forgedResult.status).toBe(1)
    expect(forgedResult.stderr).toContain('Doctor rendering fixture identity differs')
  })

  it('accepts only closed warning reports and rejects unconfirmed or mismatched status', async () => {
    const confirmed = createReport()
    confirmed.status = 'passed-with-warnings'
    const recipeHash = await doctorRecipeHashFromScopes(confirmed.resolvedScopes)
    const ruleId = 'android.launcher.adaptive.safe-zone'
    const key = await doctorConfirmationKey({
      recipeHash,
      target: 'android',
      fixtureHash: confirmed.fixtures[0].spec.hash,
      ruleId,
    })
    confirmed.issues = [{
      issueId: `android:${ruleId}`,
      severity: 'warning',
      target: 'android',
      ruleId,
      enforcement: 'doctor',
      fixture: {
        id: confirmed.fixtures[0].spec.id,
        version: confirmed.fixtures[0].spec.version,
        hash: confirmed.fixtures[0].spec.hash,
      },
      confirmation: {
        acknowledged: true,
        key,
        recipeHash,
        target: 'android',
        fixtureHash: confirmed.fixtures[0].spec.hash,
        ruleId,
      },
    }]
    const accepted = runMaterializer(await writeExport(confirmed))
    expect(accepted.status, accepted.stderr).toBe(0)
    const evidence = JSON.parse(await readFile(path.join(workspace, 'output/.materialized.json'), 'utf8')) as {
      doctorStatus: string
      warnings: Array<{ ruleId: string; confirmationKey: string; acknowledged: boolean }>
    }
    expect(evidence).toMatchObject({
      doctorStatus: 'passed-with-warnings',
      warnings: [{ ruleId, confirmationKey: key, acknowledged: true }],
    })

    for (const mutate of [
      (report: TestReport) => { report.issues[0].confirmation = { acknowledged: false } },
      (report: TestReport) => { report.status = 'passed' },
      (report: TestReport) => { report.issues = [{ severity: 'error' }] },
      (report: TestReport) => {
        if (report.issues[0].confirmation) report.issues[0].confirmation.key = `sha256-${'d'.repeat(64)}`
      },
      (report: TestReport) => {
        if (report.issues[0].confirmation) report.issues[0].confirmation.recipeHash = `sha256-${'e'.repeat(64)}`
      },
    ]) {
      const report = structuredClone(confirmed)
      mutate(report)
      const rejected = runMaterializer(await writeExport(report))
      expect(rejected.status).toBe(1)
      expect(rejected.stderr).toContain('doctor.report-confirmation-invalid')
    }
  }, 20_000)

  it('rejects a missing Doctor artifact before writing output', async () => {
    const report = createReport()
    report.artifacts.pop()
    const result = runMaterializer(await writeExport(report))
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('ZIP closure differs from the Delivery Manifest')
  })

  it('rejects an extra target ZIP entry outside the closed artifact set', async () => {
    const result = runMaterializer(
      await writeExport(createReport(), { 'android/unexpected.txt': encoder.encode('unexpected') }),
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('ZIP closure differs from the Delivery Manifest')
  })

  it('rejects changed bytes for a Manifest entry outside the requested materialization target', async () => {
    const report = createReport()
    const declaredBytes = encoder.encode('declared-web-artifact')
    report.artifacts.push({
      target: 'web',
      path: 'cross-target.txt',
      mediaType: 'text/plain',
      byteLength: declaredBytes.byteLength,
      sha256: sha256(declaredBytes),
      sourceRuleIds: ['web.fixture.rule'],
    })
    report.fixtures.push({
      target: 'web',
      profile: 'mvp',
      spec: { id: 'web-spec', version: '1.0.0', hash: `sha256-${'3'.repeat(64)}` },
      contract: { id: 'web-contract', version: '1.0.0', hash: `sha256-${'4'.repeat(64)}` },
    })
    attachDeliveryManifest(report)

    const result = runMaterializer(await writeRawExport(report, {
      ...artifactEntries,
      'web/cross-target.txt': encoder.encode('tampered-web-artifact'),
    }))

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('differs from the Delivery Manifest')
  })

  it('refuses to clear an output directory outside the toolchain sandbox', async () => {
    const outsideRoot = path.join(root, '.tmp', `materializer-outside-${path.basename(workspace)}`)
    const sentinel = path.join(outsideRoot, 'sentinel.txt')
    await mkdir(outsideRoot, { recursive: true })
    await writeFile(sentinel, 'keep')
    try {
      const result = runMaterializer(await writeExport(createReport()), 'slice1', 'android', outsideRoot)
      expect(result.status).toBe(1)
      expect(result.stderr).toContain('non-root descendant of .tmp/toolchains')
      await expect(readFile(sentinel, 'utf8')).resolves.toBe('keep')
    } finally {
      await rm(outsideRoot, { recursive: true, force: true })
    }
  })

  it('rejects a symlinked toolchain anchor before resolving an output back into the repository', async () => {
    const fakeRoot = path.join(workspace, 'repo')
    const fakeTmp = path.join(fakeRoot, '.tmp')
    const sentinel = path.join(fakeRoot, 'sentinel.txt')
    await mkdir(fakeTmp, { recursive: true })
    await writeFile(sentinel, 'keep')
    await symlink(workspace, path.join(fakeTmp, 'toolchains'), 'dir')
    const script = [
      "import { resetToolchainOutput } from './tests/toolchains/safe-output-root.mjs'",
      'await resetToolchainOutput(process.argv[1], process.argv[2])',
    ].join('; ')
    const result = spawnSync(
      process.execPath,
      ['--input-type=module', '--eval', script, fakeRoot, path.join(fakeTmp, 'toolchains/repo')],
      { cwd: root, encoding: 'utf8' },
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('output anchor must not be a symlink')
    await expect(readFile(sentinel, 'utf8')).resolves.toBe('keep')
  })

  it('rejects an iOS MVP appearance that is enabled but still reported preview-only', async () => {
    const bundle = fixtureCatalog.get('ios')
    const iosBytes = encoder.encode('ios-fixture')
    const report = {
      schemaVersion: 7,
      exportedAt: '2026-07-18T00:00:00.000Z',
      status: 'passed',
      issues: [],
      renderingFixtures: [{
        id: foregroundEffectsFixture.fixtureId,
        version: foregroundEffectsFixture.fixtureVersion,
        hash: foregroundEffectsFixture.fixtureHash,
      }],
      fixtures: [{
        target: 'ios',
        profile: 'mvp',
        spec: { id: bundle.spec.fixtureId, version: bundle.spec.fixtureVersion, hash: bundle.spec.fixtureHash },
        contract: {
          id: bundle.artifacts.fixtureId,
          version: bundle.artifacts.fixtureVersion,
          hash: bundle.artifacts.fixtureHash,
        },
      }],
      vectorEligibility: {},
      resolvedScopes: [
        { target: 'ios', scope: 'any', delivery: 'mvp' },
        { target: 'ios', scope: 'dark', delivery: 'preview-only', enabled: true },
      ],
      artifacts: [{
        target: 'ios',
        path: 'fixture.txt',
        mediaType: 'text/plain',
        byteLength: iosBytes.byteLength,
        sha256: sha256(iosBytes),
        sourceRuleIds: ['ios.fixture.rule'],
      }],
    }
    attachDeliveryManifest(report)
    const zipPath = await writeRawExport(report, { 'ios/fixture.txt': iosBytes })
    const result = runMaterializer(zipPath, 'mvp', 'ios')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('iOS dark enabled and delivery states disagree')
  })

  it('validates parsed adaptive children and rejects references hidden in comments', async () => {
    const zipPath = await writeExport(createReport())
    const materialized = runMaterializer(zipPath)
    expect(materialized.status, materialized.stderr).toBe(0)
    const outputRoot = path.join(workspace, 'output')
    const manifestPath = path.join(workspace, 'AndroidManifest.xml')
    await writeFile(manifestPath, manifest())
    const valid = runAndroidStructure(outputRoot, manifestPath)
    expect(valid.status, valid.stderr).toBe(0)

    await writeFile(
      path.join(outputRoot, 'res/mipmap-anydpi-v26/ic_launcher.xml'),
      `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <!-- <background android:drawable="@drawable/ic_launcher_background" />
  <foreground android:drawable="@drawable/ic_launcher_foreground" />
  <monochrome android:drawable="@drawable/ic_launcher_monochrome" /> -->
</adaptive-icon>
`,
    )
    const spoofed = runAndroidStructure(outputRoot, manifestPath)
    expect(spoofed.status).toBe(1)
    expect(spoofed.stderr).toContain('android.launcher.xml.reference-integrity')
  })

  it('rejects a Slice 1 prepared manifest that still references round resources', async () => {
    const materialized = runMaterializer(await writeExport(createReport()))
    expect(materialized.status, materialized.stderr).toBe(0)
    const manifestPath = path.join(workspace, 'AndroidManifest.xml')
    await writeFile(manifestPath, manifest(true))
    const result = runAndroidStructure(path.join(workspace, 'output'), manifestPath)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('android.launcher.round.resource-complete')
  })
})
