import type { ArtifactDefinition, PlatformFixtureBundle } from '../fixtures/schema'
import type { IosAppearance } from './appearance'

const appearanceOrder: readonly IosAppearance[] = Object.freeze(['any', 'dark', 'tinted'])

type IosContentsImage = Readonly<{
  appearances?: readonly [Readonly<{ appearance: 'luminosity'; value: 'dark' | 'tinted' }>]
  filename: string
  idiom: 'universal'
  platform: 'ios'
  size: string
}>

export type IosContentsDocument = Readonly<{
  images: readonly IosContentsImage[]
  info: Readonly<{ author: 'icon'; version: 1 }>
}>

function filename(relativePath: string): string {
  const value = relativePath.split('/').at(-1)
  if (!value) throw new Error(`Invalid iOS artifact path: ${relativePath}.`)
  return value
}

export function createIosContentsDocument(
  definitions: readonly ArtifactDefinition[],
  fixtures: PlatformFixtureBundle,
): IosContentsDocument {
  if (fixtures.spec.platform !== 'ios') throw new Error('Expected iOS fixture.')
  const catalog = fixtures.spec.spec.assetCatalog
  const rasterByAppearance = new Map(
    definitions
      .filter((definition) => definition.kind === 'raster' && definition.appearance)
      .map((definition) => [definition.appearance as IosAppearance, definition]),
  )
  const images = appearanceOrder.flatMap((appearance): readonly IosContentsImage[] => {
    const definition = rasterByAppearance.get(appearance)
    if (!definition) return []
    if (!definition.widthPx || !definition.heightPx) {
      throw new Error(`iOS ${appearance} appearance requires fixed raster dimensions.`)
    }
    const selector = {
      filename: filename(definition.pathTemplate),
      idiom: catalog.idiom,
      platform: catalog.platform,
      size: `${definition.widthPx}x${definition.heightPx}`,
    }
    return [Object.freeze(appearance === 'any'
      ? selector
      : {
          appearances: Object.freeze([
            Object.freeze({ appearance: 'luminosity' as const, value: appearance }),
          ] as const),
          ...selector,
        })]
  })

  return Object.freeze({
    images: Object.freeze(images),
    info: Object.freeze({ author: 'icon' as const, version: catalog.contentsFormatVersion }),
  })
}

export function serializeIosContents(
  definitions: readonly ArtifactDefinition[],
  fixtures: PlatformFixtureBundle,
): string {
  return `${JSON.stringify(createIosContentsDocument(definitions, fixtures), null, 2)}\n`
}
