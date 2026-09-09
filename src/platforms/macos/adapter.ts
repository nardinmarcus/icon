import {
  assertArtifactPath,
  sha256Hex,
  textBytes,
} from '../../export/artifact'
import {
  macosCandidateRendererDeclaration,
  pngEncoderDeclaration,
  textEncoderDeclaration,
} from '../../export/compiler-dependencies'
import { compileMacosAppIconDrafts } from './appicon-kernel'
import { serializeMacosCandidateIntegrationReadme } from './integration-readme'
import type {
  MacosCandidateAdapter,
  MacosCandidateArtifactNode,
  MacosCandidateDeliveryPlan,
} from './types'

async function createMacosCandidateArtifactNode(input: Readonly<{
  plan: MacosCandidateDeliveryPlan
  artifactId: string
  variantId?: string
  relativePath: string
  mediaType: string
  sourceRuleIds: readonly string[]
  bytes: Uint8Array
}>): Promise<MacosCandidateArtifactNode> {
  assertArtifactPath(input.relativePath)
  const bytes = input.bytes.slice()
  const fixtures = input.plan.fixtures
  return Object.freeze({
    artifactId: input.artifactId,
    ...(input.variantId ? { variantId: input.variantId } : {}),
    target: 'macos' as const,
    relativePath: input.relativePath,
    mediaType: input.mediaType,
    bytes,
    byteLength: bytes.byteLength,
    sha256: await sha256Hex(bytes),
    sourceRuleIds: Object.freeze([...input.sourceRuleIds]),
    fixture: Object.freeze({
      specId: fixtures.spec.fixtureId,
      specVersion: fixtures.spec.fixtureVersion,
      specHash: fixtures.spec.fixtureHash,
      contractId: fixtures.artifacts.fixtureId,
      contractVersion: fixtures.artifacts.fixtureVersion,
      contractHash: fixtures.artifacts.fixtureHash,
      profile: 'mvp' as const,
    }),
  })
}

function rethrowMacosCandidateFixtureError(caught: unknown): never {
  if (caught instanceof Error && caught.message === 'Expected macOS AppIcon fixture.') {
    throw new Error('Expected macOS candidate fixture.')
  }
  throw caught
}

export const macosCandidateAdapter: MacosCandidateAdapter = Object.freeze({
  target: 'macos',
  renderer: macosCandidateRendererDeclaration,
  encoders: Object.freeze([pngEncoderDeclaration, textEncoderDeclaration]),
  async render(plan, signal, observation) {
    const nodes: MacosCandidateArtifactNode[] = []
    try {
      const drafts = compileMacosAppIconDrafts(plan, signal, observation)
      for (const draft of drafts) {
        signal?.throwIfAborted()
        nodes.push(await createMacosCandidateArtifactNode({ plan, ...draft }))
      }
    } catch (caught) {
      rethrowMacosCandidateFixtureError(caught)
    }
    for (const definition of plan.definitions) {
      signal?.throwIfAborted()
      if (definition.artifactId === 'macos-integration-readme') {
        nodes.push(await createMacosCandidateArtifactNode({
          plan,
          artifactId: definition.artifactId,
          relativePath: definition.pathTemplate,
          mediaType: definition.mediaType,
          sourceRuleIds: definition.sourceRuleIds,
          bytes: textBytes(serializeMacosCandidateIntegrationReadme()),
        }))
      }
    }
    return Object.freeze(nodes)
  },
})
