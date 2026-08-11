import type { CompilerDependencyDeclaration } from '../../export/artifact'
import type { SharedRecipe } from '../../model/types'
import type { RenderProject } from '../../render/plan'
import type {
  ArtifactDefinition,
  PlatformFixtureBundle,
  PlatformSpecDocument,
} from '../fixtures/schema'

export type MacosAppIconFixtureBundle = Omit<PlatformFixtureBundle, 'platform' | 'spec'> & Readonly<{
  platform: 'macos'
  spec: Extract<PlatformSpecDocument, { platform: 'macos' }>
}>

export type MacosCandidateFixtureBundle = MacosAppIconFixtureBundle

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

export type MacosAppIconCompilationPlan = Readonly<{
  fixtures: MacosAppIconFixtureBundle
  definitions: readonly ArtifactDefinition[]
  renderProject: RenderProject
}>

export type MacosAppIconArtifactDraft = Readonly<{
  artifactId: string
  variantId?: string
  relativePath: string
  mediaType: string
  sourceRuleIds: readonly string[]
  bytes: Uint8Array
}>

export type MacosCandidateDeliveryPlan = MacosAppIconCompilationPlan & Readonly<{
  target: 'macos'
  profile: 'mvp'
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
