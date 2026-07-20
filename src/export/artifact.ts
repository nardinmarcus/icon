import { IconError } from '../core/IconError'
import type { Target } from '../model/types'
import type { TargetDeliveryPlan } from '../platforms/delivery-plan'
import type { ArtifactDefinition, PlatformFixtureBundle } from '../platforms/fixtures/schema'

export type ArtifactNode = Readonly<{
  artifactId: string
  variantId?: string
  target: Target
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

export type PlatformAdapter<TargetName extends Target = Target> = Readonly<{
  target: TargetName
  render(
    plan: Extract<TargetDeliveryPlan, { target: TargetName }>,
    signal?: AbortSignal,
  ): Promise<readonly ArtifactNode[]>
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

export async function createArtifactNode(input: Readonly<{
  target: Target
  definition: ArtifactDefinition
  variantId?: string
  relativePath?: string
  bytes: Uint8Array
  fixtures: PlatformFixtureBundle
  profile: string
}>): Promise<ArtifactNode> {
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

export function textBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value)
}
