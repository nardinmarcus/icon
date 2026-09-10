import { createArtifactNode, textBytes, type ArtifactNode, type PlatformAdapter } from '../../export/artifact'
import {
  iosRendererDeclaration,
  pngEncoderDeclaration,
  textEncoderDeclaration,
} from '../../export/compiler-dependencies'
import { renderIosAppearancePng, type IosAppearance } from './appearance'
import { serializeIosContents } from './contents'
import { serializeIosIntegrationReadme } from './integration-readme'

export const iosAdapter: PlatformAdapter<'ios'> = Object.freeze({
  target: 'ios',
  renderer: iosRendererDeclaration,
  encoders: Object.freeze([pngEncoderDeclaration, textEncoderDeclaration]),
  async render(plan, signal, observation): Promise<readonly ArtifactNode[]> {
    signal?.throwIfAborted()
    const { definitions, fixtures, profile, renderProjects } = plan
    if (fixtures.spec.platform !== 'ios') throw new Error('Expected iOS fixture.')
    const assetCatalog = fixtures.spec.spec.assetCatalog

    // Attempt-8 (issue #204): sequential raster loop with the scheduler's
    // inter-raster drain (hooked only for non-eager targets). Node order and
    // contents are unchanged.
    const nodes: ArtifactNode[] = []
    let rasterIndex = 0
    for (const definition of definitions) {
      let bytes: Uint8Array
      if (definition.artifactId === 'ios-contents-json') {
        bytes = textBytes(serializeIosContents(definitions, fixtures))
      } else if (definition.kind === 'raster' && definition.appearance) {
        const appearance = definition.appearance as IosAppearance
        const renderProject = renderProjects[appearance]
        if (!renderProject) throw new Error(`Missing enabled iOS ${appearance} RenderProject.`)
        if (rasterIndex > 0) await observation?.drainBetweenRasters?.()
        rasterIndex += 1
        bytes = renderIosAppearancePng(
          renderProject,
          appearance,
          fixtures,
          assetCatalog.masterWidthPx,
          observation?.raster({
            target: 'ios',
            artifactId: definition.artifactId,
          }),
        )
      } else if (definition.artifactId === 'ios-integration-readme') {
        bytes = textBytes(serializeIosIntegrationReadme())
      } else {
        throw new Error(`Unsupported MVP iOS artifact: ${definition.artifactId}.`)
      }
      nodes.push(await createArtifactNode({ target: 'ios', definition, bytes, fixtures, profile }))
    }
    return nodes
  },
})
