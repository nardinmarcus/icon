import { createArtifactNode, textBytes, type ArtifactNode, type PlatformAdapter } from '../../export/artifact'
import {
  androidRendererDeclaration,
  pngEncoderDeclaration,
  textEncoderDeclaration,
} from '../../export/compiler-dependencies'
import { renderBackgroundPng, renderForegroundPng, renderProjectPng } from '../../render/raster'
import { createRenderPlan } from '../../render/plan'
import { serializeAndroidIntegrationReadme } from './integration-readme'
import { resolveAndroidLegacyClip } from './legacy-shape'
import { serializeAdaptiveIcon, serializeBackgroundVector, serializeForegroundVector } from './vector-drawable'

export const androidAdapter: PlatformAdapter<'android'> = Object.freeze({
  target: 'android',
  renderer: androidRendererDeclaration,
  encoders: Object.freeze([pngEncoderDeclaration, textEncoderDeclaration]),
  async render(plan, signal, observation): Promise<readonly ArtifactNode[]> {
    signal?.throwIfAborted()
    const { definitions, fixtures, profile, renderProjects, vectorEligibility: eligibility } = plan
    if (fixtures.spec.platform !== 'android') throw new Error('Expected Android fixture.')
    const legacySpec = fixtures.spec.spec.legacy
    const baseProject = renderProjects.base
    const monochromeProject = renderProjects.monochrome
    const foregroundVectorEligible = eligibility.foreground === 'eligible'
    const backgroundVectorEligible = eligibility.background === 'eligible'
    const monochromeVectorEligible = eligibility.monochrome === 'eligible'
    const canvas = fixtures.spec.spec.adaptive.layerCanvasDp
    const logoSize = fixtures.spec.spec.adaptive.guaranteedSafeZoneDp
    const safeZoneRatio = logoSize / canvas
    const foregroundVectorPlan = foregroundVectorEligible
      ? createRenderPlan(baseProject, { size: canvas, safeZoneRatio, composition: 'foreground' })
      : undefined
    const monochromeVectorPlan = monochromeVectorEligible
      ? createRenderPlan(monochromeProject, { size: canvas, safeZoneRatio, composition: 'foreground', monochrome: true })
      : undefined
    const backgroundVectorPlan = backgroundVectorEligible
      ? createRenderPlan(baseProject, { size: canvas, safeZoneRatio, composition: 'background' })
      : undefined

    // Attempt-8 (issue #204): sequential raster loop with the scheduler's
    // inter-raster drain (hooked only for non-eager targets) so remaining-
    // target renders cannot build one unbreakable main-thread task. Node
    // order, contents, and failure semantics are unchanged.
    const nodes: ArtifactNode[] = []
    let rasterIndex = 0
    for (const definition of definitions) {
      if (definition.kind === 'raster') {
        const variants = definition.variants?.length ? definition.variants : [undefined]
        for (const variant of variants) {
          if (rasterIndex > 0) await observation?.drainBetweenRasters?.()
          rasterIndex += 1
          const width = variant?.widthPx ?? definition.widthPx
          const height = variant?.heightPx ?? definition.heightPx
          if (!width || !height || width !== height) {
            throw new Error(`Android raster artifact must declare square dimensions: ${definition.artifactId}.`)
          }
          const rasterObservation = observation?.raster({
            target: 'android',
            artifactId: definition.artifactId,
            ...(variant ? { variantId: variant.variantId } : {}),
          })
          let bytes: Uint8Array
          if (definition.artifactId === 'android-legacy-launcher') {
            bytes = renderProjectPng(renderProjects.legacy, {
              size: width,
              safeZoneRatio: 1,
              clip: resolveAndroidLegacyClip(fixtures, plan.legacyShape),
            }, rasterObservation)
          } else if (definition.artifactId === 'android-round-launcher') {
            bytes = renderProjectPng(renderProjects.legacy, {
              size: width,
              safeZoneRatio: 1,
              clip: resolveAndroidLegacyClip(fixtures, legacySpec.roundResourceShape),
            }, rasterObservation)
          } else if (definition.artifactId === 'android-play-store-icon') {
            bytes = renderProjectPng(
              renderProjects.playStore,
              { size: width, safeZoneRatio: 1 },
              rasterObservation,
            )
          } else if (definition.artifactId === 'android-adaptive-background-raster') {
            bytes = renderBackgroundPng(baseProject, { size: width, safeZoneRatio }, rasterObservation)
          } else if (
            definition.artifactId === 'android-adaptive-foreground-raster'
            || definition.artifactId === 'android-adaptive-monochrome-raster'
          ) {
            const monochrome = definition.artifactId === 'android-adaptive-monochrome-raster'
            bytes = renderForegroundPng(monochrome ? monochromeProject : baseProject, {
              size: width,
              safeZoneRatio,
              monochrome,
            }, rasterObservation)
          } else {
            throw new Error(`Unsupported Android raster artifact: ${definition.artifactId}.`)
          }
          nodes.push(await createArtifactNode({
            target: 'android',
            definition,
            ...(variant ? { variantId: variant.variantId, relativePath: variant.path } : {}),
            bytes,
            fixtures,
            profile,
          }))
        }
        continue
      }
      let content: string
      if (definition.artifactId === 'android-adaptive-foreground-vector') {
        if (!foregroundVectorPlan) throw new Error('Foreground vector plan is unavailable.')
        content = serializeForegroundVector(foregroundVectorPlan)
      } else if (definition.artifactId === 'android-adaptive-background-vector') {
        if (!backgroundVectorPlan) throw new Error('Background vector plan is unavailable.')
        content = serializeBackgroundVector(backgroundVectorPlan)
      } else if (definition.artifactId === 'android-adaptive-monochrome-vector') {
        if (!monochromeVectorPlan) throw new Error('Monochrome vector plan is unavailable.')
        content = serializeForegroundVector(monochromeVectorPlan)
      } else if (
        definition.artifactId === 'android-adaptive-icon-xml'
        || definition.artifactId === 'android-round-adaptive-icon-xml'
      ) {
        content = serializeAdaptiveIcon({
          background: backgroundVectorEligible ? 'drawable' : 'mipmap',
          foreground: foregroundVectorEligible ? 'drawable' : 'mipmap',
          monochrome: monochromeVectorEligible ? 'drawable' : 'mipmap',
        })
      } else if (definition.artifactId === 'android-integration-readme') {
        content = serializeAndroidIntegrationReadme(eligibility, profile)
      } else {
        throw new Error(`Unsupported Android ${profile} artifact: ${definition.artifactId}.`)
      }
      nodes.push(await createArtifactNode({
        target: 'android',
        definition,
        bytes: textBytes(content),
        fixtures,
        profile,
      }))
    }
    return nodes
  },
})
