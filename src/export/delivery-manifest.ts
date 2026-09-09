import { canonicalJson } from '../core/canonical-json'
import { deepFreeze } from '../core/freeze'
import { IconError } from '../core/IconError'
import type { ProjectDocument, Target } from '../model/types'
import type { TargetDeliveryPlan } from '../platforms/delivery-plan'
import { isSupportedTarget, orderSupportedTargets } from '../platforms/supported-targets'
import { foregroundEffectsFixture } from '../render/effects'
import {
  artifactArchivePath,
  assertArtifactPath,
  sha256Hex,
  textBytes,
  type CompilerDependencyDeclaration,
  type PlatformAdapter,
  type StagedArtifactNode,
} from './artifact'

export type DeliveryDependencyKind = 'compiler' | 'fixture' | 'renderer' | 'registry' | 'encoder'

export type DeliveryDependencyIdentity = Readonly<{
  kind: DeliveryDependencyKind
  id: string
  version: string
  hash: string
}>

export type DeliveryDependencySnapshot = Readonly<{
  identity: string
  compiler: DeliveryDependencyIdentity
  fixtures: readonly DeliveryDependencyIdentity[]
  renderers: readonly DeliveryDependencyIdentity[]
  registries: readonly DeliveryDependencyIdentity[]
  encoders: readonly DeliveryDependencyIdentity[]
}>

export type DeliveryProvenanceReference = Readonly<{
  kind: 'source' | 'registry' | 'resolver' | 'renderer' | 'font' | 'asset'
  id: string
  version?: string
  hash: string
  sourceUrl?: string
}>

export type DeliveryLicenseTextReference = Readonly<
  | { status: 'unavailable' }
  | {
      status: 'included'
      corpusId: string
      corpusVersion: string
      corpusHash: string
      textId: string
      archivePath: string
      textSha256: string
    }
>

export type DeliveryLicenseReference = Readonly<
  | { status: 'unavailable' }
  | { status: 'declared'; name: string }
  | {
      status: 'known'
      spdxId?: string
      name: string
      url: string
      text: DeliveryLicenseTextReference
    }
>

export type DeliveryFixtureReference = Readonly<{
  kind: 'platform-spec' | 'artifact-contract' | 'authority'
  id: string
  version: string
  hash: string
  profile: string
}>

export type GovernedCandidateTarget = 'macos' | 'windows-win32'
export type DeliveryManifestPlatformTarget = Target | GovernedCandidateTarget

export type MacosGovernedCandidateStatus = Readonly<{
  status: 'governed-dormant'
  supported: false
  defaultEnabled: false
  officialXcodeAcceptance: 'pending'
}>

export type WindowsWin32GovernedCandidateStatus = Readonly<{
  status: 'governed-dormant'
  supported: false
  defaultEnabled: false
  officialWindowsToolchainAcceptance: 'pending'
}>

export type GovernedCandidateStatus = MacosGovernedCandidateStatus | WindowsWin32GovernedCandidateStatus

export type DeliveryManifestEntry = Readonly<{
  target: DeliveryManifestPlatformTarget | 'export'
  artifactIdentity: string
  artifactId: string
  variantId?: string
  path: string
  mediaType: string
  byteLength: number
  sha256: string
  provenanceRefs: readonly DeliveryProvenanceReference[]
  licenseRefs: readonly DeliveryLicenseReference[]
  fixtureRefs: readonly DeliveryFixtureReference[]
  ruleRefs: readonly string[]
}>

type DeliveryManifestStateFields = Readonly<{
  status: 'pending' | 'ready' | 'failed'
  failure?: Readonly<{
    phase: string
    code: string
  }>
}>

export type DeliveryManifestTargetState =
  | (DeliveryManifestStateFields & Readonly<{
  target: Target
  candidate?: never
  }>)
  | (DeliveryManifestStateFields & Readonly<{
    target: 'macos'
    candidate: MacosGovernedCandidateStatus
  }>)
  | (DeliveryManifestStateFields & Readonly<{
    target: 'windows-win32'
    candidate: WindowsWin32GovernedCandidateStatus
  }>)

export type DeliveryManifestRevision = Readonly<{
  schemaVersion: 1
  attemptId: string
  revision: number
  identity: string
  projectIdentity: string
  dependencyIdentity: string
  isFinal: boolean
  targets: readonly DeliveryManifestTargetState[]
  entries: readonly DeliveryManifestEntry[]
}>

export type DoctorArtifactProjection = Readonly<{
  target: string
  path: string
  mediaType: string
  byteLength: number
  sha256: string
  sourceRuleIds: readonly string[]
}>

function normalizeSha256(value: string): string {
  if (typeof value !== 'string') {
    throw new IconError('delivery.identity-hash', 'Missing SHA-256 identity.')
  }
  const normalized = value.startsWith('sha256-') ? value : `sha256-${value}`
  if (!/^sha256-[a-f0-9]{64}$/.test(normalized)) {
    throw new IconError('delivery.identity-hash', `Invalid SHA-256 identity: ${value}.`)
  }
  return normalized
}

type GovernedCandidateArtifactNode = Readonly<{
  artifactId: string
  variantId?: string
  target: GovernedCandidateTarget
  relativePath: string
  mediaType: string
  bytes: Uint8Array
  byteLength: number
  sha256: string
  sourceRuleIds: readonly string[]
  fixture: Readonly<{
    specId: string
    specVersion: string
    specHash: string
    contractId: string
    contractVersion: string
    contractHash: string
    profile: string
  }>
}>

type DeliveryManifestStagedNode = StagedArtifactNode | GovernedCandidateArtifactNode

function isDeliveryPlatformArtifact(
  node: DeliveryManifestStagedNode,
): node is Exclude<DeliveryManifestStagedNode, { scope: 'export' }> {
  return 'target' in node
}

async function canonicalHash(value: unknown): Promise<string> {
  return `sha256-${await sha256Hex(textBytes(canonicalJson(value)))}`
}

async function declaredIdentity(
  kind: DeliveryDependencyKind,
  declaration: CompilerDependencyDeclaration,
): Promise<DeliveryDependencyIdentity> {
  const snapshot = {
    id: declaration.id,
    version: declaration.version,
    contract: declaration.contract,
  }
  return deepFreeze({
    kind,
    id: snapshot.id,
    version: snapshot.version,
    hash: await canonicalHash(snapshot),
  })
}

function recordedIdentity(
  kind: DeliveryDependencyKind,
  id: string,
  version: string,
  hash: string,
): DeliveryDependencyIdentity {
  return deepFreeze({ kind, id, version, hash: normalizeSha256(hash) })
}

function uniqueIdentities(
  identities: readonly DeliveryDependencyIdentity[],
): readonly DeliveryDependencyIdentity[] {
  const unique = new Map<string, DeliveryDependencyIdentity>()
  for (const identity of identities) {
    const key = [identity.kind, identity.id, identity.version, identity.hash].join('\u0000')
    unique.set(key, identity)
  }
  return Object.freeze([...unique.values()].sort((left, right) => (
    [left.kind, left.id, left.version, left.hash].join('\u0000')
      .localeCompare([right.kind, right.id, right.version, right.hash].join('\u0000'))
  )))
}

export async function createDeliveryDependencySnapshot(input: Readonly<{
  project: ProjectDocument
  plans: readonly TargetDeliveryPlan[]
  adapters: readonly PlatformAdapter[]
  compiler: CompilerDependencyDeclaration
  packageEncoder: CompilerDependencyDeclaration
  targetRegistry: CompilerDependencyDeclaration
}>): Promise<DeliveryDependencySnapshot> {
  const compiler = await declaredIdentity('compiler', input.compiler)
  const sourceIdentities = sourceDependencyIdentities(input.project)
  const fixtures = uniqueIdentities([
    ...input.plans.flatMap((plan) => [
      recordedIdentity(
        'fixture',
        plan.fixtures.spec.fixtureId,
        plan.fixtures.spec.fixtureVersion,
        plan.fixtures.spec.fixtureHash,
      ),
      recordedIdentity(
        'fixture',
        plan.fixtures.artifacts.fixtureId,
        plan.fixtures.artifacts.fixtureVersion,
        plan.fixtures.artifacts.fixtureHash,
      ),
    ]),
    recordedIdentity(
      'fixture',
      foregroundEffectsFixture.fixtureId,
      foregroundEffectsFixture.fixtureVersion,
      foregroundEffectsFixture.fixtureHash,
    ),
  ])
  const enabledTargets = orderSupportedTargets(input.project.enabledTargets.filter(isSupportedTarget))
  const activeAdapters = enabledTargets.map((target) => {
    const adapter = input.adapters.find((candidate) => candidate.target === target)
    if (!adapter) throw new IconError('export.adapter-missing', `No adapter is registered for ${target}.`)
    return adapter
  })
  const renderers = uniqueIdentities([
    ...(await Promise.all(activeAdapters.map((adapter) => declaredIdentity('renderer', adapter.renderer)))),
    ...sourceIdentities.renderers,
  ])
  const encoders = uniqueIdentities([
    ...(await Promise.all(activeAdapters.flatMap((adapter) => (
      adapter.encoders.map((encoder) => declaredIdentity('encoder', encoder))
    )))),
    await declaredIdentity('encoder', input.packageEncoder),
  ])
  const registries = uniqueIdentities([
    ...sourceIdentities.registries,
    await declaredIdentity('registry', input.targetRegistry),
  ])
  const content = { compiler, fixtures, renderers, registries, encoders }
  return deepFreeze({ identity: await canonicalHash(content), ...content })
}

async function projectIdentityProjection(value: unknown): Promise<unknown> {
  if (ArrayBuffer.isView(value)) {
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    return {
      type: value.constructor.name,
      byteLength: bytes.byteLength,
      sha256: `sha256-${await sha256Hex(bytes)}`,
    }
  }
  if (Array.isArray(value)) return Promise.all(value.map(projectIdentityProjection))
  if (value && typeof value === 'object') {
    const projected: Record<string, unknown> = {}
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const child = (value as Record<string, unknown>)[key]
      if (child !== undefined) projected[key] = await projectIdentityProjection(child)
    }
    return projected
  }
  return value
}

export async function createDeliveryProjectIdentity(project: ProjectDocument): Promise<string> {
  return canonicalHash(await projectIdentityProjection(project))
}

function sourceProvenanceReferences(project: ProjectDocument): readonly DeliveryProvenanceReference[] {
  const source = project.source
  const references: DeliveryProvenanceReference[] = [{
    kind: 'source',
    id: source.kind,
    hash: normalizeSha256(source.sha256),
  }]
  if (project.sourceOrigin.kind === 'sample') {
    references.push({
      kind: 'registry',
      id: project.sourceOrigin.registryId,
      version: project.sourceOrigin.registryVersion,
      hash: normalizeSha256(project.sourceOrigin.registryHash),
    })
  }
  if (source.kind === 'text') {
    references.push(
      {
        kind: 'registry',
        id: source.compilation.registryId,
        version: source.compilation.registryVersion,
        hash: normalizeSha256(source.compilation.registryHash),
      },
      {
        kind: 'renderer',
        id: source.compilation.rendererId,
        version: source.compilation.rendererVersion,
        hash: normalizeSha256(source.compilation.rendererHash),
      },
      {
        kind: 'font',
        id: source.intent.font.id,
        version: source.intent.font.version,
        hash: normalizeSha256(source.intent.font.fingerprint),
      },
    )
  }
  if (source.kind === 'catalog') {
    references.push(
      {
        kind: 'registry',
        id: source.provenance.registryId,
        version: source.provenance.registryVersion,
        hash: normalizeSha256(source.provenance.registryHash),
        sourceUrl: source.provenance.sourceUrl,
      },
      {
        kind: 'resolver',
        id: source.provenance.resolverId,
        version: source.provenance.resolverVersion,
        hash: normalizeSha256(source.provenance.resolverHash),
      },
      {
        kind: 'asset',
        id: 'catalog-raw-asset',
        hash: normalizeSha256(source.provenance.rawAssetSha256),
      },
      {
        kind: 'asset',
        id: 'catalog-normalized-asset',
        hash: normalizeSha256(source.provenance.normalizedAssetSha256),
      },
    )
  }
  return deepFreeze(references)
}

function sourceLicenseReferences(project: ProjectDocument): readonly DeliveryLicenseReference[] {
  if (project.sourceOrigin.kind === 'sample') {
    return deepFreeze([{ status: 'declared' as const, name: project.sourceOrigin.license }])
  }
  if (project.source.kind !== 'catalog') {
    return deepFreeze([{ status: 'unavailable' as const }])
  }
  const license = project.source.provenance.license
  if (license.status === 'unavailable') return deepFreeze([{ status: 'unavailable' as const }])
  return deepFreeze([{
    status: 'known' as const,
    ...(license.spdxId ? { spdxId: license.spdxId } : {}),
    name: license.name,
    url: license.url,
    text: license.text.status === 'unavailable'
      ? { status: 'unavailable' as const }
      : { ...license.text },
  }])
}

function sourceDependencyIdentities(project: ProjectDocument): Readonly<{
  registries: readonly DeliveryDependencyIdentity[]
  renderers: readonly DeliveryDependencyIdentity[]
}> {
  const provenance = sourceProvenanceReferences(project)
  const registries: DeliveryDependencyIdentity[] = []
  const renderers: DeliveryDependencyIdentity[] = []
  for (const reference of provenance) {
    if (reference.kind === 'renderer') {
      if (!reference.version) {
        throw new IconError('delivery.dependency-version', `Renderer ${reference.id} has no version.`)
      }
      renderers.push(recordedIdentity('renderer', reference.id, reference.version, reference.hash))
    }
    if (reference.kind === 'registry' || reference.kind === 'resolver' || reference.kind === 'font') {
      if (!reference.version) {
        throw new IconError('delivery.dependency-version', `Registry dependency ${reference.id} has no version.`)
      }
      registries.push(recordedIdentity(
        'registry',
        reference.kind === 'font' ? `font:${reference.id}` : reference.id,
        reference.version,
        reference.hash,
      ))
    }
  }
  for (const license of sourceLicenseReferences(project)) {
    if (license.status === 'known' && license.text.status === 'included') {
      registries.push(recordedIdentity(
        'registry',
        license.text.corpusId,
        license.text.corpusVersion,
        license.text.corpusHash,
      ))
    }
  }
  return deepFreeze({
    registries: uniqueIdentities(registries),
    renderers: uniqueIdentities(renderers),
  })
}

export function artifactIdentityForNode(node: DeliveryManifestStagedNode): string {
  const target = isDeliveryPlatformArtifact(node) ? node.target : node.scope
  return [target, node.artifactId, ...('variantId' in node && node.variantId ? [node.variantId] : [])].join(':')
}

function fixtureReferences(node: DeliveryManifestStagedNode): readonly DeliveryFixtureReference[] {
  if (isDeliveryPlatformArtifact(node)) {
    return deepFreeze([
      {
        kind: 'platform-spec' as const,
        id: node.fixture.specId,
        version: node.fixture.specVersion,
        hash: normalizeSha256(node.fixture.specHash),
        profile: node.fixture.profile,
      },
      {
        kind: 'artifact-contract' as const,
        id: node.fixture.contractId,
        version: node.fixture.contractVersion,
        hash: normalizeSha256(node.fixture.contractHash),
        profile: node.fixture.profile,
      },
    ])
  }
  return deepFreeze([{
    kind: 'authority' as const,
    id: node.fixture.authorityId,
    version: node.fixture.authorityVersion,
    hash: normalizeSha256(node.fixture.authorityHash),
    profile: node.fixture.profile,
  }])
}

function manifestEntries(
  project: ProjectDocument,
  nodes: readonly DeliveryManifestStagedNode[],
): readonly DeliveryManifestEntry[] {
  const provenanceRefs = sourceProvenanceReferences(project)
  const licenseRefs = sourceLicenseReferences(project)
  const targetOrder = new Map(
    orderSupportedTargets(project.enabledTargets.filter(isSupportedTarget))
      .map((target, index) => [target, index]),
  )
  const entries = nodes.map((node): DeliveryManifestEntry => deepFreeze({
    target: isDeliveryPlatformArtifact(node) ? node.target : node.scope,
    artifactIdentity: artifactIdentityForNode(node),
    artifactId: node.artifactId,
    ...('variantId' in node && node.variantId ? { variantId: node.variantId } : {}),
    path: node.relativePath,
    mediaType: node.mediaType,
    byteLength: node.byteLength,
    sha256: normalizeSha256(node.sha256).slice('sha256-'.length),
    provenanceRefs,
    licenseRefs,
    fixtureRefs: fixtureReferences(node),
    ruleRefs: Object.freeze([...node.sourceRuleIds]),
  }))
  entries.sort((left, right) => {
    const leftOrder = left.target === 'export' || left.target === 'macos' || left.target === 'windows-win32'
      ? (left.target === 'export' ? Number.MAX_SAFE_INTEGER : -1)
      : (targetOrder.get(left.target) ?? -1)
    const rightOrder = right.target === 'export' || right.target === 'macos' || right.target === 'windows-win32'
      ? (right.target === 'export' ? Number.MAX_SAFE_INTEGER : -1)
      : (targetOrder.get(right.target) ?? -1)
    return leftOrder - rightOrder
      || left.path.localeCompare(right.path)
      || left.artifactIdentity.localeCompare(right.artifactIdentity)
  })
  const identities = new Set<string>()
  const paths = new Set<string>()
  for (const entry of entries) {
    const archivePath = deliveryManifestArchivePath(entry)
    if (identities.has(entry.artifactIdentity)) {
      throw new IconError('delivery.manifest-artifact-identity', `Duplicate Artifact identity: ${entry.artifactIdentity}.`)
    }
    if (paths.has(archivePath)) {
      throw new IconError('delivery.manifest-path', `Duplicate delivery path: ${archivePath}.`)
    }
    identities.add(entry.artifactIdentity)
    paths.add(archivePath)
  }
  return Object.freeze(entries)
}

export async function createDeliveryManifestRevision(input: Readonly<{
  attemptId: string
  revision: number
  projectIdentity: string
  dependencyIdentity: string
  project: ProjectDocument
  isFinal: boolean
  targets: readonly DeliveryManifestTargetState[]
  nodes: readonly DeliveryManifestStagedNode[]
}>): Promise<DeliveryManifestRevision> {
  const targets = deepFreeze(input.targets.map((state): DeliveryManifestTargetState => {
    if (state.target === 'macos' && 'candidate' in state) {
      return {
        target: state.target,
        candidate: { ...(state.candidate as MacosGovernedCandidateStatus) },
        status: state.status,
        ...(state.failure ? { failure: { ...state.failure } } : {}),
      }
    }
    if (state.target === 'windows-win32' && 'candidate' in state) {
      return {
        target: state.target,
        candidate: { ...(state.candidate as WindowsWin32GovernedCandidateStatus) },
        status: state.status,
        ...(state.failure ? { failure: { ...state.failure } } : {}),
      }
    }
    return {
      target: state.target,
      status: state.status,
      ...(state.failure ? { failure: { ...state.failure } } : {}),
    }
  }))
  const content = {
    schemaVersion: 1 as const,
    attemptId: input.attemptId,
    revision: input.revision,
    projectIdentity: normalizeSha256(input.projectIdentity),
    dependencyIdentity: normalizeSha256(input.dependencyIdentity),
    isFinal: input.isFinal,
    targets,
    entries: manifestEntries(input.project, input.nodes),
  }
  const manifest = deepFreeze({ ...content, identity: await canonicalHash(content) })
  await verifyDeliveryManifestRevision(manifest)
  return manifest
}

export function deliveryManifestArchivePath(entry: DeliveryManifestEntry): string {
  return entry.target === 'export' ? entry.path : `${entry.target}/${entry.path}`
}

export function doctorArtifactProjectionFromManifest(
  manifest: DeliveryManifestRevision,
): readonly DoctorArtifactProjection[] {
  return Object.freeze(manifest.entries.map((entry) => Object.freeze({
    target: entry.target,
    path: entry.path,
    mediaType: entry.mediaType,
    byteLength: entry.byteLength,
    sha256: entry.sha256,
    sourceRuleIds: Object.freeze([...entry.ruleRefs]),
  })))
}

export type DeliveryManifestArtifactReader = (
  artifactIdentity: string,
) => StagedArtifactNode | undefined

export async function resolveFinalDeliveryManifestArtifacts(
  manifest: DeliveryManifestRevision,
  readArtifact: DeliveryManifestArtifactReader,
): Promise<readonly StagedArtifactNode[]> {
  await verifyDeliveryManifestRevision(manifest)
  if (!manifest.isFinal) {
    throw new IconError('delivery.manifest-final', 'Artifact consumers require a final Delivery Manifest revision.')
  }

  const nodes: StagedArtifactNode[] = []
  for (const entry of manifest.entries) {
    const node = readArtifact(entry.artifactIdentity)
    if (!node) {
      throw new IconError(
        'delivery.manifest-byte-reference',
        `Delivery Manifest Artifact bytes are unavailable: ${entry.artifactIdentity}.`,
      )
    }
    if (
      artifactIdentityForNode(node) !== entry.artifactIdentity
      || artifactArchivePath(node) !== deliveryManifestArchivePath(entry)
      || node.mediaType !== entry.mediaType
      || node.byteLength !== entry.byteLength
      || node.bytes.byteLength !== entry.byteLength
      || node.sha256 !== entry.sha256
      || (await sha256Hex(node.bytes)) !== entry.sha256
      || JSON.stringify(node.sourceRuleIds) !== JSON.stringify(entry.ruleRefs)
      || JSON.stringify(fixtureReferences(node)) !== JSON.stringify(entry.fixtureRefs)
    ) {
      throw new IconError(
        'delivery.manifest-artifact-integrity',
        `Resolved Artifact disagrees with the final Delivery Manifest: ${entry.artifactIdentity}.`,
      )
    }
    nodes.push(node)
  }
  return Object.freeze(nodes)
}

function hasExactOwnKeys(value: unknown, expectedKeys: readonly string[]): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const actualKeys = Object.keys(value).sort()
  return actualKeys.length === expectedKeys.length
    && actualKeys.every((key, index) => key === expectedKeys[index])
}

export async function verifyDeliveryManifestRevision(
  manifest: DeliveryManifestRevision,
): Promise<void> {
  if (
    !manifest
    || typeof manifest !== 'object'
    || manifest.schemaVersion !== 1
    || typeof manifest.attemptId !== 'string'
    || manifest.attemptId.length === 0
    || !Number.isSafeInteger(manifest.revision)
    || manifest.revision < 0
    || typeof manifest.isFinal !== 'boolean'
    || !Array.isArray(manifest.targets)
    || manifest.targets.length === 0
    || !Array.isArray(manifest.entries)
  ) {
    throw new IconError('delivery.manifest-schema', 'Delivery Manifest revision metadata is invalid.')
  }
  normalizeSha256(manifest.identity)
  normalizeSha256(manifest.projectIdentity)
  normalizeSha256(manifest.dependencyIdentity)
  const targets = new Set<DeliveryManifestPlatformTarget>()
  for (const state of manifest.targets) {
    if (
      !state
      || typeof state !== 'object'
      || (!isSupportedTarget(state.target) && state.target !== 'macos' && state.target !== 'windows-win32')
      || (state.status !== 'pending' && state.status !== 'ready' && state.status !== 'failed')
    ) {
      throw new IconError('delivery.manifest-target', 'Delivery Manifest target state is invalid.')
    }
    if (
      state.target === 'macos'
      && 'candidate' in state
      && (
        !hasExactOwnKeys(state.candidate, [
          'defaultEnabled',
          'officialXcodeAcceptance',
          'status',
          'supported',
        ])
        || state.candidate.status !== 'governed-dormant'
        || state.candidate.supported !== false
        || state.candidate.defaultEnabled !== false
        || state.candidate.officialXcodeAcceptance !== 'pending'
      )
    ) {
      throw new IconError(
        'delivery.manifest-candidate-target',
        'A governed candidate Manifest must preserve its dormant, unsupported status.',
      )
    }
    if (
      state.target === 'windows-win32'
      && 'candidate' in state
      && (
        !hasExactOwnKeys(state.candidate, [
          'defaultEnabled',
          'officialWindowsToolchainAcceptance',
          'status',
          'supported',
        ])
        || state.candidate.status !== 'governed-dormant'
        || state.candidate.supported !== false
        || state.candidate.defaultEnabled !== false
        || state.candidate.officialWindowsToolchainAcceptance !== 'pending'
      )
    ) {
      throw new IconError(
        'delivery.manifest-candidate-target',
        'A governed candidate Manifest must preserve its dormant, unsupported status.',
      )
    }
    if (
      isSupportedTarget(state.target)
      && state.target !== 'macos'
      && state.target !== 'windows-win32'
      && 'candidate' in state
    ) {
      throw new IconError(
        'delivery.manifest-candidate-target',
        'A Supported Target state cannot carry governed candidate status.',
      )
    }
    if (targets.has(state.target)) {
      throw new IconError('delivery.manifest-target', `Delivery Manifest repeats target ${state.target}.`)
    }
    if (state.status === 'failed' && !state.failure) {
      throw new IconError('delivery.manifest-failure', `Failed target ${state.target} has no failure reference.`)
    }
    if (
      state.failure
      && (
        typeof state.failure.phase !== 'string'
        || state.failure.phase.length === 0
        || typeof state.failure.code !== 'string'
        || state.failure.code.length === 0
      )
    ) {
      throw new IconError('delivery.manifest-failure', `Target ${state.target} has an invalid failure reference.`)
    }
    if (state.status !== 'failed' && state.failure) {
      throw new IconError('delivery.manifest-failure', `Non-failed target ${state.target} has a failure reference.`)
    }
    targets.add(state.target)
  }
  if (manifest.isFinal && manifest.targets.some(({ status }) => status !== 'ready')) {
    throw new IconError('delivery.manifest-final', 'A final Delivery Manifest requires every Enabled Target to be ready.')
  }
  const identities = new Set<string>()
  const paths = new Set<string>()
  for (const entry of manifest.entries) {
    if ('bytes' in entry) throw new IconError('delivery.manifest-bytes', 'Delivery Manifest entries cannot expose bytes.')
    if (
      (entry.target !== 'export' && !isSupportedTarget(entry.target) && entry.target !== 'macos' && entry.target !== 'windows-win32')
      || typeof entry.artifactIdentity !== 'string'
      || entry.artifactIdentity.length === 0
      || typeof entry.artifactId !== 'string'
      || entry.artifactId.length === 0
      || (entry.variantId !== undefined && (typeof entry.variantId !== 'string' || entry.variantId.length === 0))
      || typeof entry.mediaType !== 'string'
      || entry.mediaType.length === 0
      || !Array.isArray(entry.provenanceRefs)
      || entry.provenanceRefs.length === 0
      || !Array.isArray(entry.licenseRefs)
      || entry.licenseRefs.length === 0
      || !Array.isArray(entry.fixtureRefs)
      || entry.fixtureRefs.length === 0
      || !Array.isArray(entry.ruleRefs)
      || entry.ruleRefs.length === 0
      || entry.ruleRefs.some((rule: unknown) => typeof rule !== 'string' || rule.length === 0)
    ) {
      throw new IconError('delivery.manifest-entry', 'Delivery Manifest Artifact references are incomplete.')
    }
    if (entry.target !== 'export' && !targets.has(entry.target)) {
      throw new IconError('delivery.manifest-entry-target', `Manifest entry uses a non-enabled target: ${entry.target}.`)
    }
    const expectedArtifactIdentity = [
      entry.target,
      entry.artifactId,
      ...(entry.variantId ? [entry.variantId] : []),
    ].join(':')
    if (entry.artifactIdentity !== expectedArtifactIdentity) {
      throw new IconError(
        'delivery.manifest-artifact-identity',
        `Manifest Artifact identity is not canonical: ${entry.artifactIdentity}.`,
      )
    }
    if (!Number.isSafeInteger(entry.byteLength) || entry.byteLength < 0 || !/^[a-f0-9]{64}$/.test(entry.sha256)) {
      throw new IconError('delivery.manifest-entry', `Manifest entry metadata is invalid: ${entry.artifactIdentity}.`)
    }
    for (const reference of entry.provenanceRefs) {
      if (
        !reference.id
        || (
          reference.kind !== 'source'
          && reference.kind !== 'registry'
          && reference.kind !== 'resolver'
          && reference.kind !== 'renderer'
          && reference.kind !== 'font'
          && reference.kind !== 'asset'
        )
      ) {
        throw new IconError(
          'delivery.manifest-provenance',
          `Manifest provenance reference is invalid: ${entry.artifactIdentity}.`,
        )
      }
      normalizeSha256(reference.hash)
    }
    for (const reference of entry.fixtureRefs) {
      if (
        !reference.id
        || !reference.version
        || !reference.profile
        || (
          reference.kind !== 'platform-spec'
          && reference.kind !== 'artifact-contract'
          && reference.kind !== 'authority'
        )
      ) {
        throw new IconError('delivery.manifest-fixture', `Manifest fixture reference is invalid: ${entry.artifactIdentity}.`)
      }
      normalizeSha256(reference.hash)
    }
    for (const reference of entry.licenseRefs) {
      if (reference.status === 'declared' && !reference.name) {
        throw new IconError('delivery.manifest-license', `Manifest license reference is invalid: ${entry.artifactIdentity}.`)
      }
      if (reference.status === 'known') {
        if (
          !reference.name
          || !reference.url
          || !reference.text
          || (reference.text.status !== 'unavailable' && reference.text.status !== 'included')
        ) {
          throw new IconError('delivery.manifest-license', `Manifest license reference is invalid: ${entry.artifactIdentity}.`)
        }
        if (reference.text.status === 'included') {
          normalizeSha256(reference.text.corpusHash)
          normalizeSha256(reference.text.textSha256)
        }
      }
      if (reference.status !== 'unavailable' && reference.status !== 'declared' && reference.status !== 'known') {
        throw new IconError('delivery.manifest-license', `Manifest license reference is invalid: ${entry.artifactIdentity}.`)
      }
    }
    assertArtifactPath(entry.path)
    const archivePath = deliveryManifestArchivePath(entry)
    if (identities.has(entry.artifactIdentity) || paths.has(archivePath)) {
      throw new IconError('delivery.manifest-closure', `Duplicate Manifest Artifact or path: ${archivePath}.`)
    }
    identities.add(entry.artifactIdentity)
    paths.add(archivePath)
  }
  for (const state of manifest.targets) {
    if (state.status === 'failed' && manifest.entries.some((entry) => entry.target === state.target)) {
      throw new IconError('delivery.manifest-failure', `Failed target ${state.target} still publishes Artifacts.`)
    }
    if (manifest.isFinal && !manifest.entries.some((entry) => entry.target === state.target)) {
      throw new IconError('delivery.manifest-final', `Final target ${state.target} has no completed Artifact.`)
    }
  }
  const { identity, ...content } = manifest
  if (await canonicalHash(content) !== identity) {
    throw new IconError('delivery.manifest-identity', 'Delivery Manifest identity does not match its canonical facts.')
  }
}
