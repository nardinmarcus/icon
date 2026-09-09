import { textBytes } from '../../export/artifact'
import { renderProjectPng } from '../../render/raster'
import type { DeliveryRenderObservation } from '../../performance/metrics'
import { serializeMacosContents } from './contents'
import type {
  MacosAppIconArtifactDraft,
  MacosAppIconCompilationPlan,
} from './types'

function createMacosAppIconArtifactDraft(input: Readonly<{
  artifactId: string
  variantId?: string
  relativePath: string
  mediaType: string
  sourceRuleIds: readonly string[]
  bytes: Uint8Array
}>): MacosAppIconArtifactDraft {
  return Object.freeze({
    artifactId: input.artifactId,
    ...(input.variantId ? { variantId: input.variantId } : {}),
    relativePath: input.relativePath,
    mediaType: input.mediaType,
    sourceRuleIds: Object.freeze([...input.sourceRuleIds]),
    bytes: input.bytes.slice(),
  })
}

export function* compileMacosAppIconDrafts(
  plan: MacosAppIconCompilationPlan,
  signal?: AbortSignal,
  observation?: DeliveryRenderObservation,
): IterableIterator<MacosAppIconArtifactDraft> {
  for (const definition of plan.definitions) {
    signal?.throwIfAborted()
    if (definition.artifactId === 'macos-integration-readme') continue
    if (definition.artifactId === 'macos-appicon-contents') {
      yield createMacosAppIconArtifactDraft({
        artifactId: definition.artifactId,
        relativePath: definition.pathTemplate,
        mediaType: definition.mediaType,
        sourceRuleIds: definition.sourceRuleIds,
        bytes: textBytes(serializeMacosContents(plan)),
      })
      continue
    }
    if (definition.artifactId === 'macos-appicon-images' && definition.kind === 'raster') {
      for (const variant of definition.variants ?? []) {
        signal?.throwIfAborted()
        yield createMacosAppIconArtifactDraft({
          artifactId: definition.artifactId,
          variantId: variant.variantId,
          relativePath: variant.path,
          mediaType: definition.mediaType,
          sourceRuleIds: definition.sourceRuleIds,
          bytes: renderProjectPng(
            plan.renderProject,
            {
              size: variant.widthPx,
              safeZoneRatio: 1,
            },
            observation?.raster({
              target: 'macos',
              artifactId: definition.artifactId,
              ...(variant.variantId ? { variantId: variant.variantId } : {}),
            }),
          ),
        })
      }
      continue
    }
    throw new Error(`Unsupported macOS candidate Artifact: ${definition.artifactId}.`)
  }
}
