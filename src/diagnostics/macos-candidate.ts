import { IconError } from '../core/IconError'
import {
  artifactIdentityForNode,
  createDeliveryProjectIdentity,
  doctorArtifactProjectionFromManifest,
  verifyDeliveryManifestRevision,
  type DeliveryManifestRevision,
} from '../export/delivery-manifest'
import { decodeCanonicalRgbaPng } from '../export/png'
import { sha256Hex } from '../export/artifact'
import type { ProjectDocument } from '../model/types'
import { renderProjectPng } from '../render/raster'
import { serializeMacosContents } from '../platforms/macos/contents'
import { serializeMacosCandidateIntegrationReadme } from '../platforms/macos/integration-readme'
import { fixtureCatalog } from '../platforms/fixtures'
import type { ArtifactDefinition } from '../platforms/fixtures/schema'
import type {
  MacosCandidateArtifactNode,
  MacosCandidateDeliveryPlan,
} from '../platforms/macos/types'

export type MacosCandidateDoctorIssue = Readonly<{
  schemaVersion: 1
  issueId: string
  severity: 'info'
  target: 'macos'
  ruleId: string
  classification: 'deterministic'
  enforcement: 'integration-doc'
  title: string
  summary: string
  appliesTo: readonly string[]
  affectedArtifacts: readonly Readonly<{ artifactId: string; path: string }>[]
  sourceDetails: readonly Readonly<{
    sourceId: string
    title: string
    sourceUrl: string
    locator: string
    documentVersion: string
    checkedAt: string
  }>[]
  nextAction: string
  fixture: Readonly<{ id: string; version: string; hash: string }>
}>

export type MacosCandidateDoctorReport = Readonly<{
  schemaVersion: 7
  project: Readonly<{
    name: string
    schemaVersion: 10
    identity: string
    sourceSha256: string
    enabledTargets: readonly string[]
    macosOverrideFields: readonly string[]
  }>
  candidate: Readonly<{
    target: 'macos'
    status: 'governed-dormant'
    supported: false
    defaultEnabled: false
    officialXcodeAcceptance: 'pending'
  }>
  status: 'passed'
  fixtures: readonly Readonly<{
    target: 'macos'
    profile: 'mvp'
    spec: Readonly<{ id: string; version: string; hash: string; checkedAt: string; sources: readonly string[] }>
    contract: Readonly<{ id: string; version: string; hash: string; checkedAt: string }>
  }>[]
  resolvedScopes: readonly Readonly<{
    target: 'macos'
    scope: 'appicon'
    delivery: 'mvp'
    overrideFields: readonly string[]
  }>[]
  issues: readonly MacosCandidateDoctorIssue[]
  artifacts: ReturnType<typeof doctorArtifactProjectionFromManifest>
  deliveryManifest: DeliveryManifestRevision
}>

function fail(ruleId: string, message: string): never {
  throw new IconError(ruleId, message, { target: 'macos' })
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && left.every((byte, index) => byte === right[index])
}

export async function validateMacosCandidateArtifacts(
  project: ProjectDocument,
  nodes: readonly MacosCandidateArtifactNode[],
  plan: MacosCandidateDeliveryPlan,
): Promise<void> {
  if (!project.enabledTargets.includes('macos')) {
    fail('macos.appicon.complete-size-set', 'The macOS candidate is not explicitly enabled.')
  }
  const expected: Array<Readonly<{
    definition: MacosCandidateDeliveryPlan['definitions'][number]
    variant: NonNullable<MacosCandidateDeliveryPlan['definitions'][number]['variants']>[number] | undefined
  }>> = []
  for (const definition of plan.definitions) {
    if (definition.variants) {
      for (const variant of definition.variants) expected.push({ definition, variant })
    } else {
      expected.push({ definition, variant: undefined })
    }
  }
  const expectedKeys = expected.map(({ definition, variant }) => (
    variant ? `${definition.artifactId}:${variant.variantId}` : definition.artifactId
  )).sort()
  const actualKeys = nodes.map((node) => (
    node.variantId ? `${node.artifactId}:${node.variantId}` : node.artifactId
  )).sort()
  if (JSON.stringify(actualKeys) !== JSON.stringify(expectedKeys)) {
    fail('macos.appicon.complete-size-set', 'The macOS candidate Artifact set is not closed.')
  }
  if (nodes.some((node) => /layer|composer|\.icon$/i.test(node.relativePath))) {
    fail('macos.appicon.no-layered-composer-output', 'Layered Icon Composer output is outside this Target Slice.')
  }
  for (const { definition, variant } of expected) {
    const node = nodes.find((candidate) => (
      candidate.artifactId === definition.artifactId && candidate.variantId === variant?.variantId
    ))
    if (!node) fail('macos.appicon.complete-size-set', 'A required macOS AppIcon Artifact is missing.')
    const expectedPath = variant?.path ?? definition.pathTemplate
    if (
      node.relativePath !== expectedPath
      || node.mediaType !== definition.mediaType
      || node.byteLength !== node.bytes.byteLength
      || node.sha256 !== await sha256Hex(node.bytes)
      || JSON.stringify(node.sourceRuleIds) !== JSON.stringify(definition.sourceRuleIds)
      || node.fixture.specId !== plan.fixtures.spec.fixtureId
      || node.fixture.specVersion !== plan.fixtures.spec.fixtureVersion
      || node.fixture.specHash !== plan.fixtures.spec.fixtureHash
      || node.fixture.contractId !== plan.fixtures.artifacts.fixtureId
      || node.fixture.contractVersion !== plan.fixtures.artifacts.fixtureVersion
      || node.fixture.contractHash !== plan.fixtures.artifacts.fixtureHash
      || node.fixture.profile !== plan.profile
    ) {
      fail('macos.appicon.complete-size-set', `macOS candidate Artifact metadata differs from its contract: ${expectedPath}.`)
    }
    if (variant) {
      const decoded = decodeCanonicalRgbaPng(node.bytes)
      if (decoded.width !== variant.widthPx || decoded.height !== variant.heightPx) {
        fail('macos.appicon.complete-size-set', `macOS AppIcon dimensions differ from ${variant.variantId}.`)
      }
      const rendered = renderProjectPng(plan.renderProject, { size: variant.widthPx, safeZoneRatio: 1 })
      if (!equalBytes(node.bytes, rendered)) {
        fail('macos.appicon.complete-size-set', `macOS AppIcon bytes differ from the immutable RenderProject: ${variant.variantId}.`)
      }
    }
    if (definition.artifactId === 'macos-appicon-contents') {
      const expectedContents = new TextEncoder().encode(serializeMacosContents(plan))
      if (!equalBytes(node.bytes, expectedContents)) {
        fail('macos.appicon.contents-file-reference', 'macOS Contents.json differs from the fixture slots.')
      }
    }
    if (definition.artifactId === 'macos-integration-readme') {
      const expectedReadme = new TextEncoder().encode(serializeMacosCandidateIntegrationReadme())
      if (!equalBytes(node.bytes, expectedReadme)) {
        fail('macos.appicon.asset-catalog-integration', 'macOS integration guidance differs from the fixture-bound copy.')
      }
    }
  }
}

export function evaluateMacosCandidateDoctorIssues(
  plan: MacosCandidateDeliveryPlan,
  nodes: readonly MacosCandidateArtifactNode[],
): readonly MacosCandidateDoctorIssue[] {
  const rules = plan.fixtures.spec.rules.filter((rule) => rule.enforcement === 'integration-doc')
  return Object.freeze(rules.map((rule) => Object.freeze({
    schemaVersion: 1 as const,
    issueId: `macos:${rule.ruleId}`,
    severity: 'info' as const,
    target: 'macos' as const,
    ruleId: rule.ruleId,
    classification: 'deterministic' as const,
    enforcement: 'integration-doc' as const,
    title: rule.presentation.title,
    summary: rule.summary,
    appliesTo: Object.freeze([...rule.appliesTo]),
    affectedArtifacts: Object.freeze(nodes
      .filter((node) => node.sourceRuleIds.includes(rule.ruleId))
      .map((node) => Object.freeze({ artifactId: node.artifactId, path: node.relativePath }))),
    sourceDetails: Object.freeze(rule.sourceIds.map((sourceId) => {
      const source = plan.fixtures.spec.sources.find((candidate) => candidate.sourceId === sourceId)
      if (!source) fail('macos.appicon.contents-file-reference', `Unknown macOS Doctor source: ${sourceId}.`)
      return Object.freeze({
        sourceId,
        title: source.title,
        sourceUrl: source.sourceUrl,
        locator: source.locator,
        documentVersion: source.documentVersion,
        checkedAt: source.checkedAt,
      })
    })),
    nextAction: rule.presentation.nextAction,
    fixture: Object.freeze({
      id: plan.fixtures.spec.fixtureId,
      version: plan.fixtures.spec.fixtureVersion,
      hash: plan.fixtures.spec.fixtureHash,
    }),
  })))
}

export async function createMacosCandidateDoctorReport(
  project: ProjectDocument,
  plan: MacosCandidateDeliveryPlan,
  manifest: DeliveryManifestRevision,
  issues: readonly MacosCandidateDoctorIssue[],
): Promise<MacosCandidateDoctorReport> {
  const fixture = plan.fixtures
  return Object.freeze({
    schemaVersion: 7 as const,
    project: Object.freeze({
      name: project.name,
      schemaVersion: project.schemaVersion,
      identity: await createDeliveryProjectIdentity(project),
      sourceSha256: project.source.sha256,
      enabledTargets: Object.freeze([...project.enabledTargets]),
      macosOverrideFields: plan.scope.overrideFields,
    }),
    candidate: Object.freeze({
      target: 'macos' as const,
      status: 'governed-dormant' as const,
      supported: false as const,
      defaultEnabled: false as const,
      officialXcodeAcceptance: 'pending' as const,
    }),
    status: 'passed' as const,
    fixtures: Object.freeze([Object.freeze({
      target: 'macos' as const,
      profile: 'mvp' as const,
      spec: Object.freeze({
        id: fixture.spec.fixtureId,
        version: fixture.spec.fixtureVersion,
        hash: fixture.spec.fixtureHash,
        checkedAt: fixture.spec.checkedAt,
        sources: Object.freeze(fixture.spec.sources.map((source) => source.sourceUrl)),
      }),
      contract: Object.freeze({
        id: fixture.artifacts.fixtureId,
        version: fixture.artifacts.fixtureVersion,
        hash: fixture.artifacts.fixtureHash,
        checkedAt: fixture.artifacts.checkedAt,
      }),
    })]),
    resolvedScopes: Object.freeze([Object.freeze({
      target: 'macos' as const,
      scope: 'appicon' as const,
      delivery: 'mvp' as const,
      overrideFields: plan.scope.overrideFields,
    })]),
    issues: Object.freeze([...issues]),
    artifacts: doctorArtifactProjectionFromManifest(manifest),
    deliveryManifest: manifest,
  })
}

export async function validateMacosCandidateDoctorReport(
  report: MacosCandidateDoctorReport,
): Promise<void> {
  await verifyDeliveryManifestRevision(report.deliveryManifest)
  const fixture = fixtureCatalog.get('macos')
  if (fixture.spec.platform !== 'macos') fail('macos.doctor.closed-report', 'The macOS fixture is unavailable.')
  const candidateState = report.deliveryManifest.targets[0]
  const expectedArtifacts: Array<Readonly<{
    definition: ArtifactDefinition
    variant: NonNullable<ArtifactDefinition['variants']>[number] | undefined
  }>> = []
  for (const definition of fixture.artifacts.artifacts) {
    if (definition.variants) {
      for (const variant of definition.variants) expectedArtifacts.push({ definition, variant })
    } else {
      expectedArtifacts.push({ definition, variant: undefined })
    }
  }
  const expectedEntries = expectedArtifacts.map(({ definition, variant }) => ({
    target: 'macos',
    artifactIdentity: [
      'macos',
      definition.artifactId,
      ...(variant ? [variant.variantId] : []),
    ].join(':'),
    artifactId: definition.artifactId,
    ...(variant ? { variantId: variant.variantId } : {}),
    path: variant?.path ?? definition.pathTemplate,
    mediaType: definition.mediaType,
    fixtureRefs: [
      {
        kind: 'platform-spec',
        id: fixture.spec.fixtureId,
        version: fixture.spec.fixtureVersion,
        hash: fixture.spec.fixtureHash,
        profile: 'mvp',
      },
      {
        kind: 'artifact-contract',
        id: fixture.artifacts.fixtureId,
        version: fixture.artifacts.fixtureVersion,
        hash: fixture.artifacts.fixtureHash,
        profile: 'mvp',
      },
    ],
    ruleRefs: definition.sourceRuleIds,
  })).sort((left, right) => (
    left.path.localeCompare(right.path) || left.artifactIdentity.localeCompare(right.artifactIdentity)
  ))
  const actualEntries = report.deliveryManifest.entries.map((entry) => ({
    target: entry.target,
    artifactIdentity: entry.artifactIdentity,
    artifactId: entry.artifactId,
    ...('variantId' in entry && entry.variantId ? { variantId: entry.variantId } : {}),
    path: entry.path,
    mediaType: entry.mediaType,
    fixtureRefs: entry.fixtureRefs,
    ruleRefs: entry.ruleRefs,
  }))
  const expectedIssues = fixture.spec.rules
    .filter((rule) => rule.enforcement === 'integration-doc')
    .map((rule) => ({
      schemaVersion: 1,
      issueId: `macos:${rule.ruleId}`,
      severity: 'info',
      target: 'macos',
      ruleId: rule.ruleId,
      classification: 'deterministic',
      enforcement: 'integration-doc',
      title: rule.presentation.title,
      summary: rule.summary,
      appliesTo: rule.appliesTo,
      affectedArtifacts: report.deliveryManifest.entries
        .filter((entry) => entry.ruleRefs.includes(rule.ruleId))
        .map((entry) => ({ artifactId: entry.artifactId, path: entry.path })),
      sourceDetails: rule.sourceIds.map((sourceId) => {
        const source = fixture.spec.sources.find((candidate) => candidate.sourceId === sourceId)
        if (!source) fail('macos.doctor.closed-report', `Unknown macOS Doctor source: ${sourceId}.`)
        return {
          sourceId,
          title: source.title,
          sourceUrl: source.sourceUrl,
          locator: source.locator,
          documentVersion: source.documentVersion,
          checkedAt: source.checkedAt,
        }
      }),
      nextAction: rule.presentation.nextAction,
      fixture: {
        id: fixture.spec.fixtureId,
        version: fixture.spec.fixtureVersion,
        hash: fixture.spec.fixtureHash,
      },
    }))
  const expectedFixtureReport = [{
    target: 'macos',
    profile: 'mvp',
    spec: {
      id: fixture.spec.fixtureId,
      version: fixture.spec.fixtureVersion,
      hash: fixture.spec.fixtureHash,
      checkedAt: fixture.spec.checkedAt,
      sources: fixture.spec.sources.map((source) => source.sourceUrl),
    },
    contract: {
      id: fixture.artifacts.fixtureId,
      version: fixture.artifacts.fixtureVersion,
      hash: fixture.artifacts.fixtureHash,
      checkedAt: fixture.artifacts.checkedAt,
    },
  }]
  if (
    report.schemaVersion !== 7
    || report.status !== 'passed'
    || report.candidate.target !== 'macos'
    || report.candidate.status !== 'governed-dormant'
    || report.candidate.supported !== false
    || report.candidate.defaultEnabled !== false
    || report.candidate.officialXcodeAcceptance !== 'pending'
    || report.deliveryManifest.isFinal !== true
    || candidateState?.target !== 'macos'
    || !('candidate' in candidateState)
    || candidateState.status !== 'ready'
    || JSON.stringify({ target: candidateState.target, ...candidateState.candidate }) !== JSON.stringify(report.candidate)
    || JSON.stringify(actualEntries) !== JSON.stringify(expectedEntries)
    || report.deliveryManifest.projectIdentity !== report.project.identity
    || report.project.schemaVersion !== 10
    || !report.project.enabledTargets.includes('macos')
    || JSON.stringify(report.fixtures) !== JSON.stringify(expectedFixtureReport)
    || report.resolvedScopes.length !== 1
    || report.resolvedScopes[0]?.target !== 'macos'
    || report.resolvedScopes[0]?.scope !== 'appicon'
    || report.resolvedScopes[0]?.delivery !== 'mvp'
    || new Set(report.resolvedScopes[0]?.overrideFields).size !== report.resolvedScopes[0]?.overrideFields.length
    || report.resolvedScopes[0]?.overrideFields.some((field, index, fields) => (
      !/^macos\.recipe\.(background|foreground\.[a-zA-Z]+)$/.test(field)
      || (index > 0 && fields[index - 1].localeCompare(field) > 0)
    ))
    || JSON.stringify(report.artifacts) !== JSON.stringify(doctorArtifactProjectionFromManifest(report.deliveryManifest))
    || JSON.stringify(report.issues) !== JSON.stringify(expectedIssues)
  ) {
    fail('macos.doctor.closed-report', 'The macOS candidate Doctor report is not closed.')
  }
  const identities = new Set(report.deliveryManifest.entries.map((entry) => entry.artifactIdentity))
  if (identities.size !== report.deliveryManifest.entries.length) {
    fail('macos.doctor.closed-report', 'The macOS candidate Doctor report repeats Artifact identities.')
  }
}

export function macosCandidateArtifactIdentity(node: MacosCandidateArtifactNode): string {
  return artifactIdentityForNode(node)
}
