import { createArtifactNode, textBytes, type ArtifactNode, type PlatformAdapter } from '../../export/artifact'
import {
  icoEncoderDeclaration,
  pngEncoderDeclaration,
  textEncoderDeclaration,
  webRendererDeclaration,
} from '../../export/compiler-dependencies'
import { encodeIco } from '../../export/ico'
import { renderProjectPng } from '../../render/raster'
import { webIntegrationReadme } from './integration-readme'

export const webAdapter: PlatformAdapter<'web'> = Object.freeze({
  target: 'web',
  renderer: webRendererDeclaration,
  encoders: Object.freeze([pngEncoderDeclaration, icoEncoderDeclaration, textEncoderDeclaration]),
  async render(plan, signal, observation): Promise<readonly ArtifactNode[]> {
    signal?.throwIfAborted()
    const { definitions, fixtures, profile, renderProjects } = plan
    if (fixtures.spec.platform !== 'web') throw new Error('Expected Web fixture.')
    const manifestIcons = fixtures.spec.spec.manifestFragment.icons
    const safeZoneDiameter = fixtures.spec.spec.maskableSafeZone.radiusOfMinimumDimensionRatio * 2
    const regularProject = renderProjects.regular
    const maskableProject = renderProjects.maskable

    // Attempt-8 (issue #204): sequential raster loop with the scheduler's
    // inter-raster drain (hooked only for non-eager targets). Node order and
    // contents are unchanged.
    const nodes: ArtifactNode[] = []
    let rasterIndex = 0
    for (const definition of definitions) {
      let bytes: Uint8Array
      if (definition.artifactId === 'web-favicon') {
        const frames = definition.frames
        if (!frames) throw new Error('Web favicon frames are missing from the artifact contract.')
        if (rasterIndex > 0) await observation?.drainBetweenRasters?.()
        rasterIndex += 1
        bytes = encodeIco(frames.map(({ widthPx, heightPx }) => ({
          width: widthPx,
          height: heightPx,
          png: renderProjectPng(
            regularProject,
            { size: widthPx, safeZoneRatio: 1 },
            observation?.raster({
              target: 'web',
              artifactId: definition.artifactId,
              frame: `${widthPx}x${heightPx}`,
            }),
          ),
        })))
      } else if (definition.kind === 'raster') {
        if (rasterIndex > 0) await observation?.drainBetweenRasters?.()
        rasterIndex += 1
        bytes = renderProjectPng(
          definition.artifactId.includes('maskable') ? maskableProject : regularProject,
          {
            size: definition.widthPx ?? 0,
            safeZoneRatio: definition.artifactId.includes('maskable') ? safeZoneDiameter : 1,
          },
          observation?.raster({
            target: 'web',
            artifactId: definition.artifactId,
          }),
        )
      } else if (definition.artifactId === 'web-manifest-icons-fragment') {
        bytes = textBytes(
          `${JSON.stringify({ icons: manifestIcons }, null, 2)}\n`,
        )
      } else if (definition.artifactId === 'web-integration-readme') {
        bytes = textBytes(webIntegrationReadme)
      } else {
        throw new Error(`Unsupported Slice 1 Web artifact: ${definition.artifactId}.`)
      }
      nodes.push(await createArtifactNode({ target: 'web', definition, bytes, fixtures, profile }))
    }
    return nodes
  },
})
