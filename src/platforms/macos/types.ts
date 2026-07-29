import type { CompilerDependencyDeclaration } from '../../export/artifact'
import type { SharedRecipe } from '../../model/types'
import type { RenderProject } from '../../render/plan'
import type {
  ArtifactDefinition,
  PlatformFixtureBundle,
  PlatformSpecDocument,
} from '../fixtures/schema'

export type MacosCandidateFixtureBundle = Omit<PlatformFixtureBundle, 'platform' | 'spec'> & Readonly<{
  platform: 'macos'
  spec: Extract<PlatformSpecDocument, { platform: 'macos' }>
}>

export type MacosCandidateArtifactNode = Readonly<{
  artifactId: string
  variantId?: string
  target: 'macos'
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
    profile: 'mvp'
  }>
}>

export type MacosCandidateDeliveryPlan = Readonly<{
  target: 'macos'
  profile: 'mvp'
  fixtures: MacosCandidateFixtureBundle
  definitions: readonly ArtifactDefinition[]
  renderProject: RenderProject
  scope: Readonly<{
    scope: 'appicon'
    delivery: 'mvp'
    overrideFields: readonly string[]
    recipe: SharedRecipe
  }>
}>

export type MacosCandidateAdapter = Readonly<{
  target: 'macos'
  renderer: CompilerDependencyDeclaration
  encoders: readonly CompilerDependencyDeclaration[]
  render(
    plan: MacosCandidateDeliveryPlan,
    signal?: AbortSignal,
  ): Promise<readonly MacosCandidateArtifactNode[]>
}>
