import { canonicalJson } from '../core/canonical-json'
import { IconError } from '../core/IconError'
import { sha256Hex, textBytes } from '../export/artifact'
import { encodeIco } from '../export/ico'
import {
  artifactIdentityForNode,
  createDeliveryProjectIdentity,
  doctorArtifactProjectionFromManifest,
  verifyDeliveryManifestRevision,
  type DeliveryManifestRevision,
} from '../export/delivery-manifest'
import type { ProjectDocument } from '../model/types'
import { renderProjectPng } from '../render/raster'
import { fixtureCatalog } from '../platforms/fixtures'
import type { ArtifactDefinition } from '../platforms/fixtures/schema'
import { inspectWindowsWin32Ico } from '../platforms/windows-win32/ico-structure'
import {
  serializeWindowsWin32IntegrationReadme,
  serializeWindowsWin32ResourceHeader,
  serializeWindowsWin32ResourceScript,
} from '../platforms/windows-win32/integration-files'
import type {
  WindowsWin32CandidateArtifactNode,
  WindowsWin32CandidateDeliveryPlan,
} from '../platforms/windows-win32/types'

export type WindowsWin32CandidateDoctorIssue = Readonly<{
  schemaVersion: 1
  issueId: string
  severity: 'info'
  target: 'windows-win32'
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

export type WindowsWin32CandidateDoctorReport = Readonly<{
  schemaVersion: 7
  project: Readonly<{
    name: string
    schemaVersion: 10
    identity: string
    sourceSha256: string
    enabledTargets: readonly string[]
    windowsWin32OverrideFields: readonly string[]
  }>
  candidate: Readonly<{
    target: 'windows-win32'
    status: 'governed-dormant'
    supported: false
    defaultEnabled: false
    officialWindowsToolchainAcceptance: 'pending'
  }>
  status: 'passed'
  fixtures: readonly Readonly<{
    target: 'windows-win32'
    profile: 'mvp'
    spec: Readonly<{ id: string; version: string; hash: string; checkedAt: string; sources: readonly string[] }>
    contract: Readonly<{ id: string; version: string; hash: string; checkedAt: string }>
  }>[]
  resolvedScopes: readonly Readonly<{
    target: 'windows-win32'
    scope: 'win32-application-icon'
    delivery: 'mvp'
    overrideFields: readonly string[]
  }>[]
  issues: readonly WindowsWin32CandidateDoctorIssue[]
  artifacts: ReturnType<typeof doctorArtifactProjectionFromManifest>
  deliveryManifest: DeliveryManifestRevision
}>

const windowsWin32DoctorPropertyOrder: Array<string | number> = [
  'schemaVersion', 'project', 'name', 'identity', 'sourceSha256', 'enabledTargets',
  'windowsWin32OverrideFields', 'candidate', 'target', 'status', 'supported',
  'defaultEnabled', 'officialWindowsToolchainAcceptance', 'fixtures', 'profile',
  'spec', 'id', 'version', 'hash', 'checkedAt', 'sources', 'contract',
  'resolvedScopes', 'scope', 'delivery', 'overrideFields', 'issues', 'issueId',
  'severity', 'ruleId', 'classification', 'enforcement', 'title', 'summary',
  'appliesTo', 'affectedArtifacts', 'artifactId', 'path', 'sourceDetails',
  'sourceId', 'sourceUrl', 'locator', 'documentVersion', 'nextAction', 'fixture',
  'artifacts', 'mediaType', 'byteLength', 'sha256', 'sourceRuleIds',
  'deliveryManifest', 'attemptId', 'revision', 'projectIdentity',
  'dependencyIdentity', 'isFinal', 'targets', 'failure', 'phase', 'code',
  'entries', 'artifactIdentity', 'variantId', 'provenanceRefs', 'kind',
  'licenseRefs', 'spdxId', 'url', 'text', 'corpusId', 'corpusVersion',
  'corpusHash', 'textId', 'archivePath', 'textSha256', 'fixtureRefs', 'ruleRefs',
]

export function serializeWindowsWin32CandidateDoctorReport(
  report: WindowsWin32CandidateDoctorReport,
): Uint8Array {
  return textBytes(`${JSON.stringify(report, windowsWin32DoctorPropertyOrder, 2)}\n`)
}

function strictWindowsWin32DoctorProjection(report: WindowsWin32CandidateDoctorReport): unknown {
  return JSON.parse(new TextDecoder().decode(serializeWindowsWin32CandidateDoctorReport(report)))
}

function closedObject(
  value: unknown,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[],
  location: string,
): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail('windows-win32.doctor.closed-report', `Windows Win32 Doctor ${location} is not an object.`)
  }
  const record = value as Record<string, unknown>
  const allowed = new Set([...requiredKeys, ...optionalKeys])
  if (
    requiredKeys.some((key) => !Object.hasOwn(record, key))
    || Object.keys(record).some((key) => !allowed.has(key))
  ) {
    fail('windows-win32.doctor.closed-report', `Windows Win32 Doctor ${location} has an open field set.`)
  }
  return record
}

function closedArray(value: unknown, location: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    fail('windows-win32.doctor.closed-report', `Windows Win32 Doctor ${location} is not an array.`)
  }
  return value
}

function assertClosedWindowsWin32DoctorShape(report: unknown): void {
  const root = closedObject(report, [
    'schemaVersion', 'project', 'candidate', 'status', 'fixtures', 'resolvedScopes',
    'issues', 'artifacts', 'deliveryManifest',
  ], [], 'report')
  closedObject(root.project, [
    'name', 'schemaVersion', 'identity', 'sourceSha256', 'enabledTargets', 'windowsWin32OverrideFields',
  ], [], 'project')
  closedObject(root.candidate, [
    'target', 'status', 'supported', 'defaultEnabled', 'officialWindowsToolchainAcceptance',
  ], [], 'candidate')

  for (const value of closedArray(root.fixtures, 'fixtures')) {
    const fixture = closedObject(value, ['target', 'profile', 'spec', 'contract'], [], 'fixture')
    closedObject(fixture.spec, ['id', 'version', 'hash', 'checkedAt', 'sources'], [], 'fixture spec')
    closedObject(fixture.contract, ['id', 'version', 'hash', 'checkedAt'], [], 'fixture contract')
  }
  for (const value of closedArray(root.resolvedScopes, 'resolvedScopes')) {
    closedObject(value, ['target', 'scope', 'delivery', 'overrideFields'], [], 'resolved scope')
  }
  for (const value of closedArray(root.issues, 'issues')) {
    const issue = closedObject(value, [
      'schemaVersion', 'issueId', 'severity', 'target', 'ruleId', 'classification',
      'enforcement', 'title', 'summary', 'appliesTo', 'affectedArtifacts',
      'sourceDetails', 'nextAction', 'fixture',
    ], [], 'issue')
    for (const affected of closedArray(issue.affectedArtifacts, 'affectedArtifacts')) {
      closedObject(affected, ['artifactId', 'path'], [], 'affected Artifact')
    }
    for (const source of closedArray(issue.sourceDetails, 'sourceDetails')) {
      closedObject(source, [
        'sourceId', 'title', 'sourceUrl', 'locator', 'documentVersion', 'checkedAt',
      ], [], 'source detail')
    }
    closedObject(issue.fixture, ['id', 'version', 'hash'], [], 'issue fixture')
  }
  for (const artifact of closedArray(root.artifacts, 'artifacts')) {
    closedObject(artifact, [
      'target', 'path', 'mediaType', 'byteLength', 'sha256', 'sourceRuleIds',
    ], [], 'Artifact projection')
  }

  const manifest = closedObject(root.deliveryManifest, [
    'schemaVersion', 'attemptId', 'revision', 'projectIdentity', 'dependencyIdentity',
    'isFinal', 'targets', 'entries', 'identity',
  ], [], 'Delivery Manifest')
  for (const value of closedArray(manifest.targets, 'Manifest targets')) {
    const state = closedObject(value, ['target', 'status'], ['candidate', 'failure'], 'Manifest target')
    if (state.candidate !== undefined) {
      if (state.target === 'windows-win32') {
        closedObject(state.candidate, [
          'status', 'supported', 'defaultEnabled', 'officialWindowsToolchainAcceptance',
        ], [], 'Windows Manifest candidate')
      } else if (state.target === 'macos') {
        closedObject(state.candidate, [
          'status', 'supported', 'defaultEnabled', 'officialXcodeAcceptance',
        ], [], 'macOS Manifest candidate')
      } else {
        fail('windows-win32.doctor.closed-report', 'Windows Win32 Doctor has an unknown Manifest candidate.')
      }
    }
    if (state.failure !== undefined) closedObject(state.failure, ['phase', 'code'], [], 'Manifest failure')
  }
  for (const value of closedArray(manifest.entries, 'Manifest entries')) {
    const entry = closedObject(value, [
      'target', 'artifactIdentity', 'artifactId', 'path', 'mediaType', 'byteLength',
      'sha256', 'provenanceRefs', 'licenseRefs', 'fixtureRefs', 'ruleRefs',
    ], ['variantId'], 'Manifest entry')
    for (const reference of closedArray(entry.provenanceRefs, 'provenanceRefs')) {
      closedObject(reference, ['kind', 'id', 'hash'], ['version', 'sourceUrl'], 'provenance reference')
    }
    for (const value of closedArray(entry.licenseRefs, 'licenseRefs')) {
      const reference = closedObject(value, ['status'], [
        'spdxId', 'name', 'url', 'text',
      ], 'license reference')
      if (reference.status === 'unavailable') {
        closedObject(reference, ['status'], [], 'unavailable license reference')
      } else if (reference.status === 'declared') {
        closedObject(reference, ['status', 'name'], [], 'declared license reference')
      } else if (reference.status === 'known') {
        const known = closedObject(reference, ['status', 'name', 'url', 'text'], ['spdxId'], 'known license reference')
        const text = closedObject(known.text, ['status'], [
          'corpusId', 'corpusVersion', 'corpusHash', 'textId', 'archivePath', 'textSha256',
        ], 'license text reference')
        if (text.status === 'unavailable') {
          closedObject(text, ['status'], [], 'unavailable license text')
        } else if (text.status === 'included') {
          closedObject(text, [
            'status', 'corpusId', 'corpusVersion', 'corpusHash', 'textId', 'archivePath', 'textSha256',
          ], [], 'included license text')
        } else {
          fail('windows-win32.doctor.closed-report', 'Windows Win32 Doctor has an unknown license text status.')
        }
      } else {
        fail('windows-win32.doctor.closed-report', 'Windows Win32 Doctor has an unknown license status.')
      }
    }
    for (const reference of closedArray(entry.fixtureRefs, 'fixtureRefs')) {
      closedObject(reference, ['kind', 'id', 'version', 'hash', 'profile'], [], 'fixture reference')
    }
  }
}

const doctorStringFields = new Set([
  'name', 'identity', 'sourceSha256', 'target', 'status', 'issueId', 'severity',
  'ruleId', 'classification', 'enforcement', 'title', 'summary', 'artifactId',
  'path', 'sourceId', 'sourceUrl', 'locator', 'documentVersion', 'nextAction',
  'mediaType', 'sha256', 'attemptId', 'projectIdentity', 'dependencyIdentity',
  'artifactIdentity', 'variantId', 'kind', 'spdxId', 'url', 'corpusId',
  'corpusVersion', 'corpusHash', 'textId', 'archivePath', 'textSha256',
  'profile', 'id', 'version', 'hash', 'checkedAt', 'scope', 'delivery', 'phase', 'code',
  'officialWindowsToolchainAcceptance',
])
const doctorNumberFields = new Set(['schemaVersion', 'byteLength', 'revision'])
const doctorBooleanFields = new Set([
  'supported', 'defaultEnabled', 'isFinal',
])
const doctorStringArrayFields = new Set([
  'enabledTargets', 'windowsWin32OverrideFields', 'sources', 'overrideFields',
  'appliesTo', 'sourceRuleIds', 'ruleRefs',
])

function assertClosedWindowsWin32DoctorLeafTypes(value: unknown, location = 'report'): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail('windows-win32.doctor.closed-report', `Windows Win32 Doctor ${location} is not a typed object.`)
  }
  for (const [key, child] of Object.entries(value)) {
    const childLocation = `${location}.${key}`
    if (doctorStringFields.has(key)) {
      if (typeof child !== 'string') {
        fail('windows-win32.doctor.closed-report', `Windows Win32 Doctor ${childLocation} is not a string.`)
      }
      continue
    }
    if (doctorNumberFields.has(key)) {
      if (typeof child !== 'number' || !Number.isSafeInteger(child)) {
        fail('windows-win32.doctor.closed-report', `Windows Win32 Doctor ${childLocation} is not a safe integer.`)
      }
      continue
    }
    if (doctorBooleanFields.has(key)) {
      if (typeof child !== 'boolean') {
        fail('windows-win32.doctor.closed-report', `Windows Win32 Doctor ${childLocation} is not a boolean.`)
      }
      continue
    }
    if (doctorStringArrayFields.has(key)) {
      if (!Array.isArray(child) || child.some((item) => typeof item !== 'string')) {
        fail('windows-win32.doctor.closed-report', `Windows Win32 Doctor ${childLocation} is not a string array.`)
      }
      continue
    }
    if (Array.isArray(child)) {
      for (const [index, item] of child.entries()) {
        assertClosedWindowsWin32DoctorLeafTypes(item, `${childLocation}[${index}]`)
      }
      continue
    }
    if (child && typeof child === 'object') {
      assertClosedWindowsWin32DoctorLeafTypes(child, childLocation)
      continue
    }
    fail('windows-win32.doctor.closed-report', `Windows Win32 Doctor ${childLocation} has no governed type.`)
  }
}

function fail(ruleId: string, message: string): never {
  throw new IconError(ruleId, message, { target: 'windows-win32' })
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && left.every((byte, index) => byte === right[index])
}

export async function validateWindowsWin32CandidateArtifacts(
  project: ProjectDocument,
  nodes: readonly WindowsWin32CandidateArtifactNode[],
  plan: WindowsWin32CandidateDeliveryPlan,
): Promise<void> {
  if (!project.enabledTargets.includes('windows-win32')) {
    fail('windows-win32.ico.closed-entry-set', 'The Windows Win32 candidate is not explicitly enabled.')
  }
  const expectedKeys = plan.definitions.map(({ artifactId }) => artifactId).sort()
  const actualKeys = nodes.map(({ artifactId }) => artifactId).sort()
  if (JSON.stringify(actualKeys) !== JSON.stringify(expectedKeys)) {
    fail('windows-win32.ico.closed-entry-set', 'The Windows Win32 candidate Artifact set is not closed.')
  }
  if (nodes.some((node) => /msix|winui/i.test(node.relativePath))) {
    fail('windows-win32.no-msix-winui-assets', 'MSIX and WinUI assets are outside this Target Slice.')
  }

  for (const definition of plan.definitions) {
    const node = nodes.find((candidate) => candidate.artifactId === definition.artifactId)
    if (!node) fail('windows-win32.ico.closed-entry-set', `Missing Windows Win32 Artifact: ${definition.artifactId}.`)
    if (
      node.relativePath !== definition.pathTemplate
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
      fail(
        'windows-win32.ico.closed-entry-set',
        `Windows Win32 candidate Artifact metadata differs from its contract: ${definition.pathTemplate}.`,
      )
    }
    if (definition.artifactId === 'windows-win32-ico') {
      inspectWindowsWin32Ico(node.bytes, plan.fixtures.spec.spec.ico.entries)
      const expectedIco = encodeIco(plan.fixtures.spec.spec.ico.entries.map((entry) => ({
        width: entry.widthPx,
        height: entry.heightPx,
        png: renderProjectPng(plan.renderProject, { size: entry.widthPx, safeZoneRatio: 1 }),
      })))
      if (!equalBytes(node.bytes, expectedIco)) {
        fail('windows-win32.ico.canonical-directory', 'Windows Win32 ICO bytes differ from the immutable RenderProject.')
      }
    }
    const expectedText = definition.artifactId === 'windows-win32-resource-header'
      ? serializeWindowsWin32ResourceHeader(plan)
      : definition.artifactId === 'windows-win32-resource-script'
        ? serializeWindowsWin32ResourceScript(plan)
        : definition.artifactId === 'windows-win32-integration-readme'
          ? serializeWindowsWin32IntegrationReadme(plan)
          : undefined
    if (expectedText !== undefined && !equalBytes(node.bytes, new TextEncoder().encode(expectedText))) {
      fail('windows-win32.resource.closed-integration', `Windows Win32 integration file differs: ${node.relativePath}.`)
    }
  }
}

export function evaluateWindowsWin32CandidateDoctorIssues(
  plan: WindowsWin32CandidateDeliveryPlan,
  nodes: readonly WindowsWin32CandidateArtifactNode[],
): readonly WindowsWin32CandidateDoctorIssue[] {
  return Object.freeze(plan.fixtures.spec.rules
    .filter((rule) => rule.enforcement === 'integration-doc')
    .map((rule) => Object.freeze({
      schemaVersion: 1 as const,
      issueId: `windows-win32:${rule.ruleId}`,
      severity: 'info' as const,
      target: 'windows-win32' as const,
      ruleId: rule.ruleId,
      classification: 'deterministic' as const,
      enforcement: 'integration-doc' as const,
      title: rule.presentation.title,
      summary: rule.summary,
      appliesTo: Object.freeze([...rule.appliesTo]),
      affectedArtifacts: Object.freeze(nodes
        .filter((node) => node.sourceRuleIds.includes(rule.ruleId))
        .map((node) => Object.freeze({ artifactId: node.artifactId, path: node.relativePath }))
        .sort((left, right) => left.path.localeCompare(right.path))),
      sourceDetails: Object.freeze(rule.sourceIds.map((sourceId) => {
        const source = plan.fixtures.spec.sources.find((candidate) => candidate.sourceId === sourceId)
        if (!source) fail('windows-win32.doctor.closed-report', `Unknown Windows Doctor source: ${sourceId}.`)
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

export async function createWindowsWin32CandidateDoctorReport(
  project: ProjectDocument,
  plan: WindowsWin32CandidateDeliveryPlan,
  manifest: DeliveryManifestRevision,
  issues: readonly WindowsWin32CandidateDoctorIssue[],
): Promise<WindowsWin32CandidateDoctorReport> {
  const fixture = plan.fixtures
  return Object.freeze({
    schemaVersion: 7 as const,
    project: Object.freeze({
      name: project.name,
      schemaVersion: project.schemaVersion,
      identity: await createDeliveryProjectIdentity(project),
      sourceSha256: project.source.sha256,
      enabledTargets: Object.freeze([...project.enabledTargets]),
      windowsWin32OverrideFields: plan.scope.overrideFields,
    }),
    candidate: Object.freeze({
      target: 'windows-win32' as const,
      status: 'governed-dormant' as const,
      supported: false as const,
      defaultEnabled: false as const,
      officialWindowsToolchainAcceptance: 'pending' as const,
    }),
    status: 'passed' as const,
    fixtures: Object.freeze([Object.freeze({
      target: 'windows-win32' as const,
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
      target: 'windows-win32' as const,
      scope: 'win32-application-icon' as const,
      delivery: 'mvp' as const,
      overrideFields: plan.scope.overrideFields,
    })]),
    issues: Object.freeze([...issues]),
    artifacts: doctorArtifactProjectionFromManifest(manifest),
    deliveryManifest: manifest,
  })
}

export async function validateWindowsWin32CandidateDoctorReport(
  report: WindowsWin32CandidateDoctorReport,
): Promise<void> {
  assertClosedWindowsWin32DoctorShape(report)
  assertClosedWindowsWin32DoctorLeafTypes(report)
  if (canonicalJson(report) !== canonicalJson(strictWindowsWin32DoctorProjection(report))) {
    fail('windows-win32.doctor.closed-report', 'The Windows Win32 Doctor report contains an unknown field.')
  }
  await verifyDeliveryManifestRevision(report.deliveryManifest)
  const fixture = fixtureCatalog.get('windows-win32')
  if (fixture.spec.platform !== 'windows-win32') {
    fail('windows-win32.doctor.closed-report', 'The Windows Win32 fixture is unavailable.')
  }
  const candidateState = report.deliveryManifest.targets[0]
  const expectedEntries = fixture.artifacts.artifacts.map((definition: ArtifactDefinition) => ({
    target: 'windows-win32',
    artifactIdentity: `windows-win32:${definition.artifactId}`,
    artifactId: definition.artifactId,
    path: definition.pathTemplate,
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
  })).sort((left, right) => left.path.localeCompare(right.path))
  const actualEntries = report.deliveryManifest.entries.map((entry) => ({
    target: entry.target,
    artifactIdentity: entry.artifactIdentity,
    artifactId: entry.artifactId,
    path: entry.path,
    mediaType: entry.mediaType,
    fixtureRefs: entry.fixtureRefs,
    ruleRefs: entry.ruleRefs,
  }))
  const expectedIssues = fixture.spec.rules
    .filter((rule) => rule.enforcement === 'integration-doc')
    .map((rule) => ({
      schemaVersion: 1,
      issueId: `windows-win32:${rule.ruleId}`,
      severity: 'info',
      target: 'windows-win32',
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
        if (!source) fail('windows-win32.doctor.closed-report', `Unknown Windows Doctor source: ${sourceId}.`)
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
    target: 'windows-win32',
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
  const expectedSourceHash = `sha256-${report.project.sourceSha256}`
  if (
    report.schemaVersion !== 7
    || report.status !== 'passed'
    || report.candidate.target !== 'windows-win32'
    || report.candidate.status !== 'governed-dormant'
    || report.candidate.supported !== false
    || report.candidate.defaultEnabled !== false
    || report.candidate.officialWindowsToolchainAcceptance !== 'pending'
    || report.deliveryManifest.isFinal !== true
    || report.deliveryManifest.targets.length !== 1
    || candidateState?.target !== 'windows-win32'
    || !('candidate' in candidateState)
    || candidateState.status !== 'ready'
    || canonicalJson({ target: candidateState.target, ...candidateState.candidate }) !== canonicalJson(report.candidate)
    || canonicalJson(actualEntries) !== canonicalJson(expectedEntries)
    || report.deliveryManifest.projectIdentity !== report.project.identity
    || report.project.schemaVersion !== 10
    || !/^[a-f0-9]{64}$/.test(report.project.sourceSha256)
    || !report.project.enabledTargets.includes('windows-win32')
    || report.deliveryManifest.entries.some((entry) => !entry.provenanceRefs.some((reference) => (
      reference.kind === 'source' && reference.hash === expectedSourceHash
    )))
    || canonicalJson(report.fixtures) !== canonicalJson(expectedFixtureReport)
    || report.resolvedScopes.length !== 1
    || report.resolvedScopes[0]?.target !== 'windows-win32'
    || report.resolvedScopes[0]?.scope !== 'win32-application-icon'
    || report.resolvedScopes[0]?.delivery !== 'mvp'
    || JSON.stringify(report.resolvedScopes[0]?.overrideFields) !== JSON.stringify(report.project.windowsWin32OverrideFields)
    || new Set(report.resolvedScopes[0]?.overrideFields).size !== report.resolvedScopes[0]?.overrideFields.length
    || report.resolvedScopes[0]?.overrideFields.some((field, index, fields) => (
      !/^windows-win32\.recipe\.(background|foreground\.[a-zA-Z]+)$/.test(field)
      || (index > 0 && fields[index - 1].localeCompare(field) > 0)
    ))
    || canonicalJson(report.artifacts) !== canonicalJson(doctorArtifactProjectionFromManifest(report.deliveryManifest))
    || canonicalJson(report.issues) !== canonicalJson(expectedIssues)
  ) {
    fail('windows-win32.doctor.closed-report', 'The Windows Win32 candidate Doctor report is not closed.')
  }
}

export function windowsWin32CandidateArtifactIdentity(node: WindowsWin32CandidateArtifactNode): string {
  return artifactIdentityForNode(node)
}
