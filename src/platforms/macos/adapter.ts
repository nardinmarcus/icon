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
import { renderProjectPng } from '../../render/raster'
import { serializeMacosContents } from './contents'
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

export const macosCandidateAdapter: MacosCandidateAdapter = Object.freeze({
  target: 'macos',
  renderer: macosCandidateRendererDeclaration,
  encoders: Object.freeze([pngEncoderDeclaration, textEncoderDeclaration]),
  async render(plan, signal) {
    signal?.throwIfAborted()
    const nodes: MacosCandidateArtifactNode[] = []
    for (const definition of plan.definitions) {
      signal?.throwIfAborted()
      if (definition.artifactId === 'macos-appicon-contents') {
        nodes.push(await createMacosCandidateArtifactNode({
          plan,
          artifactId: definition.artifactId,
          relativePath: definition.pathTemplate,
          mediaType: definition.mediaType,
          sourceRuleIds: definition.sourceRuleIds,
          bytes: textBytes(serializeMacosContents(plan)),
        }))
        continue
      }
      if (definition.artifactId === 'macos-appicon-images' && definition.kind === 'raster') {
        for (const variant of definition.variants ?? []) {
          nodes.push(await createMacosCandidateArtifactNode({
            plan,
            artifactId: definition.artifactId,
            variantId: variant.variantId,
            relativePath: variant.path,
            mediaType: definition.mediaType,
            sourceRuleIds: definition.sourceRuleIds,
            bytes: renderProjectPng(plan.renderProject, {
              size: variant.widthPx,
              safeZoneRatio: 1,
            }),
          }))
        }
        continue
      }
      if (definition.artifactId === 'macos-integration-readme') {
        nodes.push(await createMacosCandidateArtifactNode({
          plan,
          artifactId: definition.artifactId,
          relativePath: definition.pathTemplate,
          mediaType: definition.mediaType,
          sourceRuleIds: definition.sourceRuleIds,
          bytes: textBytes(serializeMacosCandidateIntegrationReadme()),
        }))
        continue
      }
      throw new Error(`Unsupported macOS candidate Artifact: ${definition.artifactId}.`)
    }
    return Object.freeze(nodes)
  },
})
