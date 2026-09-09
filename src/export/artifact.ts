import { IconError } from '../core/IconError'
import type { Target } from '../model/types'
import type { TargetDeliveryPlan } from '../platforms/delivery-plan'
import type { ArtifactDefinition, PlatformFixtureBundle } from '../platforms/fixtures/schema'
import type { DeliveryRenderObservation } from '../performance/metrics'

export type ArtifactNode<TargetName extends string = Target> = Readonly<{
  artifactId: string
  variantId?: string
  target: TargetName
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

export type AuxiliaryArtifactNode = Readonly<{
  artifactId: string
  scope: 'export'
  relativePath: string
  mediaType: string
  bytes: Uint8Array
  byteLength: number
  sha256: string
  sourceRuleIds: readonly string[]
  fixture: Readonly<{
    authorityId: string
    authorityVersion: string
    authorityHash: string
    profile: string
  }>
}>

export type StagedArtifactNode = ArtifactNode | AuxiliaryArtifactNode

export type CompilerDependencyDeclaration = Readonly<{
  id: string
  version: string
  contract: string
}>

export function isPlatformArtifact(node: StagedArtifactNode): node is ArtifactNode {
  return 'target' in node
}

export function isAuxiliaryArtifact(node: StagedArtifactNode): node is AuxiliaryArtifactNode {
  return !isPlatformArtifact(node)
}

export function artifactArchivePath(node: StagedArtifactNode): string {
  return isPlatformArtifact(node) ? `${node.target}/${node.relativePath}` : node.relativePath
}

type AdapterArtifactTarget<TargetName extends string> = TargetName extends 'macos' | 'windows-win32' ? TargetName : TargetName extends Target ? Target : TargetName

export type PlatformAdapter<
  TargetName extends string = Target,
  Plan extends { target: TargetName } = TargetName extends Target ? TargetDeliveryPlan<TargetName> : never,
> = Readonly<{
  target: TargetName
  renderer: CompilerDependencyDeclaration
  encoders: readonly CompilerDependencyDeclaration[]
  render(
    plan: Plan,
    signal?: AbortSignal,
    observation?: DeliveryRenderObservation,
  ): Promise<readonly ArtifactNode<AdapterArtifactTarget<TargetName>>[]>
}>

export function assertArtifactPath(relativePath: string): void {
  if (
    !relativePath ||
    relativePath.startsWith('/') ||
    relativePath.endsWith('/') ||
    relativePath.includes('\\') ||
    relativePath.split('/').some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new IconError('artifact.unsafe-path', `Unsafe artifact path: ${relativePath}.`)
  }
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', Uint8Array.from(bytes).buffer)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function createArtifactNode<TargetName extends Target>(input: Readonly<{
  target: TargetName
  definition: ArtifactDefinition
  variantId?: string
  relativePath?: string
  bytes: Uint8Array
  fixtures: PlatformFixtureBundle
  profile: string
}>): Promise<ArtifactNode<TargetName>> {
  const relativePath = input.relativePath ?? input.definition.pathTemplate
  assertArtifactPath(relativePath)
  const bytes = input.bytes.slice()
  return Object.freeze({
    artifactId: input.definition.artifactId,
    ...(input.variantId ? { variantId: input.variantId } : {}),
    target: input.target,
    relativePath,
    mediaType: input.definition.mediaType,
    bytes,
    byteLength: bytes.byteLength,
    sha256: await sha256Hex(bytes),
    sourceRuleIds: Object.freeze([...input.definition.sourceRuleIds]),
    fixture: Object.freeze({
      specId: input.fixtures.spec.fixtureId,
      specVersion: input.fixtures.spec.fixtureVersion,
      specHash: input.fixtures.spec.fixtureHash,
      contractId: input.fixtures.artifacts.fixtureId,
      contractVersion: input.fixtures.artifacts.fixtureVersion,
      contractHash: input.fixtures.artifacts.fixtureHash,
      profile: input.profile,
    }),
  })
}

export async function createAuxiliaryArtifactNode(input: Readonly<{
  artifactId: string
  relativePath: string
  mediaType: string
  bytes: Uint8Array
  sourceRuleIds: readonly string[]
  fixture: AuxiliaryArtifactNode['fixture']
}>): Promise<AuxiliaryArtifactNode> {
  assertArtifactPath(input.relativePath)
  const bytes = input.bytes.slice()
  return Object.freeze({
    artifactId: input.artifactId,
    scope: 'export' as const,
    relativePath: input.relativePath,
    mediaType: input.mediaType,
    bytes,
    byteLength: bytes.byteLength,
    sha256: await sha256Hex(bytes),
    sourceRuleIds: Object.freeze([...input.sourceRuleIds]),
    fixture: Object.freeze({ ...input.fixture }),
  })
}

export function textBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value)
}
