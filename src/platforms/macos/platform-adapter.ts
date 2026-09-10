import {
  assertArtifactPath,
  sha256Hex,
  textBytes,
} from '../../export/artifact'
import {
  macosFormalRendererDeclaration,
  pngEncoderDeclaration,
  textEncoderDeclaration,
} from '../../export/compiler-dependencies'
import { compileMacosAppIconDrafts } from './appicon-kernel'
import { serializeMacosFormalIntegrationReadme } from './integration-readme'
import type {
  MacosDeliveryPlan,
  MacosFormalArtifactNode,
  MacosPlatformAdapter,
} from './types'

async function createMacosFormalArtifactNode(input: Readonly<{
  plan: MacosDeliveryPlan
  artifactId: string
  variantId?: string
  relativePath: string
  mediaType: string
  sourceRuleIds: readonly string[]
  bytes: Uint8Array
}>): Promise<MacosFormalArtifactNode> {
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
      profile: 'mvp',
    }),
  })
}

function rethrowFormalMacosFixtureError(caught: unknown): never {
  if (caught instanceof Error && caught.message === 'Expected macOS AppIcon fixture.') {
    throw new Error('Expected formal macOS fixture.')
  }
  throw caught
}

export const macosPlatformAdapter: MacosPlatformAdapter = Object.freeze({
  target: 'macos',
  renderer: macosFormalRendererDeclaration,
  encoders: Object.freeze([pngEncoderDeclaration, textEncoderDeclaration]),
  async render(plan, signal, observation) {
    const nodes: MacosFormalArtifactNode[] = []
    try {
      for (const draft of compileMacosAppIconDrafts(plan, signal, observation)) {
        signal?.throwIfAborted()
        nodes.push(await createMacosFormalArtifactNode({ plan, ...draft }))
        // Attempt-8 (issue #204): remaining-target renders await the scheduler's
        // inter-raster drain after each raster unit so consecutive rasters
        // never share one unbreakable main-thread task (the diagnosed ~1 s
        // compile freeze). The generator performs the raster work of draft N+1
        // at the next iteration boundary, so this drain lands between rasters.
        await observation?.drainBetweenRasters?.()
      }
    } catch (caught) {
      rethrowFormalMacosFixtureError(caught)
    }
    for (const definition of plan.definitions) {
      signal?.throwIfAborted()
      if (definition.artifactId === 'macos-integration-readme') {
        nodes.push(await createMacosFormalArtifactNode({
          plan,
          artifactId: definition.artifactId,
          relativePath: definition.pathTemplate,
          mediaType: definition.mediaType,
          sourceRuleIds: definition.sourceRuleIds,
          bytes: textBytes(serializeMacosFormalIntegrationReadme()),
        }))
      }
    }
    return Object.freeze(nodes)
  },
})
