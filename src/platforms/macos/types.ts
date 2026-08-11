import type { ArtifactNode, PlatformAdapter } from '../../export/artifact'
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

export type MacosCandidateFixtureBundle = Omit<MacosAppIconFixtureBundle, 'spec'> & Readonly<{
  spec: Extract<PlatformSpecDocument, { fixtureId: 'macos-appicon-spec' }>
}>

export type MacosFormalFixtureBundle = Omit<MacosAppIconFixtureBundle, 'spec'> & Readonly<{
  spec: Extract<PlatformSpecDocument, { fixtureId: 'macos-appicon-delivery' }>
}>

export type MacosCandidateArtifactNode = ArtifactNode<'macos'>
export type MacosFormalArtifactNode = ArtifactNode<'macos'>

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

export type MacosDeliveryPlan = Omit<MacosCandidateDeliveryPlan, 'fixtures'> & Readonly<{
  fixtures: MacosFormalFixtureBundle
}>

export type MacosCandidateAdapter = PlatformAdapter<'macos', MacosCandidateDeliveryPlan>
export type MacosPlatformAdapter = PlatformAdapter<'macos', MacosDeliveryPlan>
