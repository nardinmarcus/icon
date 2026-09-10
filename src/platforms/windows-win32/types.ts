import type { CompilerDependencyDeclaration } from '../../export/artifact'
import type { DeliveryRenderObservation } from '../../performance/metrics'
import type { SharedRecipe } from '../../model/types'
import type { RenderProject } from '../../render/plan'
import type { ArtifactDefinition, PlatformFixtureBundle, PlatformSpecDocument } from '../fixtures/schema'

export type WindowsWin32CandidateFixtureBundle = Omit<PlatformFixtureBundle, 'platform' | 'spec'> & Readonly<{
  platform: 'windows-win32'
  spec: Extract<PlatformSpecDocument, { platform: 'windows-win32'; fixtureId: 'windows-win32-ico-spec' }>
}>

export type WindowsWin32DeliveryFixtureBundle = Omit<PlatformFixtureBundle, 'platform' | 'spec'> & Readonly<{
  platform: 'windows-win32'
  spec: Extract<PlatformSpecDocument, { platform: 'windows-win32'; fixtureId: 'windows-win32-delivery' }>
}>

export type WindowsWin32CandidateArtifactNode = Readonly<{
  artifactId: string
  target: 'windows-win32'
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

export type WindowsWin32CandidateDeliveryPlan = Readonly<{
  target: 'windows-win32'
  profile: 'mvp'
  fixtures: WindowsWin32CandidateFixtureBundle
  definitions: readonly ArtifactDefinition[]
  renderProject: RenderProject
  scope: WindowsWin32DeliveryScope
}>

export type WindowsWin32DeliveryPlan = Readonly<{
  target: 'windows-win32'
  profile: 'mvp'
  fixtures: WindowsWin32DeliveryFixtureBundle
  definitions: readonly ArtifactDefinition[]
  renderProject: RenderProject
  scope: WindowsWin32DeliveryScope
}>

export type WindowsWin32DeliveryScope = Readonly<{
  scope: 'win32-application-icon'
  delivery: 'mvp'
  overrideFields: readonly string[]
  recipe: SharedRecipe
}>

export type WindowsWin32CandidateAdapter = Readonly<{
  target: 'windows-win32'
  renderer: CompilerDependencyDeclaration
  encoders: readonly CompilerDependencyDeclaration[]
  render(
    plan: WindowsWin32CandidateDeliveryPlan,
    signal?: AbortSignal,
  ): Promise<readonly WindowsWin32CandidateArtifactNode[]>
}>

export type WindowsWin32DeliveryArtifactNode = WindowsWin32CandidateArtifactNode

export type WindowsWin32PlatformAdapter = Readonly<{
  target: 'windows-win32'
  renderer: CompilerDependencyDeclaration
  encoders: readonly CompilerDependencyDeclaration[]
  render(
    plan: WindowsWin32DeliveryPlan,
    signal?: AbortSignal,
    observation?: DeliveryRenderObservation,
  ): Promise<readonly WindowsWin32DeliveryArtifactNode[]>
}>
