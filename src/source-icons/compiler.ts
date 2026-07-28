import { IconError } from '../core/IconError'
import { deepFreeze } from '../core/freeze'
import { sha256Hex, textBytes } from '../export/artifact'
import { safeSvgImporter } from '../import/safe-svg'
import { importVerifiedCatalogPathOnlySvg, recolorPathOnlySvg } from '../import/svg'
import type { CatalogLicense, Color, ImportedCatalog } from '../model/types'
import type { createSafeSvgImporter } from '../import/safe-svg'
import { catalogLicenseMetadataMatchesIncludedText } from './license-corpus-manifest'
import { canonicalizeVerifiedTwemojiSvg } from './catalog-safe-svg'
import { assertMonochromeCatalogSafeSvg } from './catalog-monochrome-integrity'

export type CatalogIconRecord = Readonly<{
  provider: string
  collectionId: string
  collectionName: string
  iconId: string
  name: string
  variant: string
  nativeVariants: readonly string[]
  colorMode: 'monochrome' | 'preserve-palette'
  geometryMode?: 'path-only' | 'safe-svg'
  registryId: string
  registryVersion: string
  registryHash: string
  resolverId: string
  resolverVersion: string
  resolverHash: string
  rawAssetSha256: string
  rawSvg: string
  author: string
  license: CatalogLicense
  sourceUrl: string
  attribution?: string
  brand: boolean
}>

type SafeSvgImporter = ReturnType<typeof createSafeSvgImporter>

function colorHex(color: Color): string {
  return `#${[color.red, color.green, color.blue, color.alpha]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`
}

function recolorMonochromeSafeSvg(rawSvg: string, color: Color): string {
  const document = new DOMParser().parseFromString(rawSvg, 'image/svg+xml')
  if (document.getElementsByTagNameNS('*', 'parsererror').length > 0) {
    throw new IconError('catalog.safe-svg-parse', 'Catalog monochrome SVG is not well-formed XML.')
  }
  const root = document.documentElement
  const rootPresentationAttributes = [
    'opacity', 'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width',
    'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
  ] as const
  const inheritedPresentation = rootPresentationAttributes.flatMap((name) => {
    const value = root.getAttribute(name)
    root.removeAttribute(name)
    return value === null ? [] : [[name, value] as const]
  })
  if (inheritedPresentation.length > 0) {
    const group = document.createElementNS(root.namespaceURI, 'g')
    for (const [name, value] of inheritedPresentation) group.setAttribute(name, value)
    for (const child of [...root.children].filter((element) => element.localName !== 'defs')) group.append(child)
    root.append(group)
  }
  const elements = [root, ...Array.from(root.getElementsByTagName('*'))]
  for (const element of elements) {
    for (const attribute of ['class', 'aria-hidden', 'data-slot', 'clip-rule']) element.removeAttribute(attribute)
  }
  const paint = colorHex(color)
  for (const element of elements) {
    for (const attribute of ['fill', 'stroke'] as const) {
      const value = element.getAttribute(attribute)
      if (value !== null && value.trim().toLowerCase() !== 'none') element.setAttribute(attribute, paint)
    }
  }
  return root.outerHTML
}

export function createCatalogSourceCompiler(
  dependencies: Readonly<{ safeSvgImporter?: SafeSvgImporter }> = {},
) {
  const safeImporter = dependencies.safeSvgImporter ?? safeSvgImporter
  return Object.freeze({
    async compileCatalogSource(
      record: CatalogIconRecord,
      options: Readonly<{ color?: Color }>,
    ): Promise<ImportedCatalog> {
      const nativeVariants = [...record.nativeVariants]
      if (
        nativeVariants.length === 0
        || new Set(nativeVariants).size !== nativeVariants.length
        || nativeVariants.some((variant) => !variant)
        || !nativeVariants.includes(record.variant)
      ) {
        throw new IconError('catalog.native-variants', 'Catalog native variants must be unique and include the selected variant.')
      }
      if (record.license.status === 'known' && !catalogLicenseMetadataMatchesIncludedText(record.license)) {
        throw new IconError(
          'catalog.license-metadata-binding',
          'Catalog license metadata must match its included license text.',
        )
      }
      const rawBytes = textBytes(record.rawSvg)
      if (await sha256Hex(rawBytes) !== record.rawAssetSha256) {
        throw new IconError('catalog.asset-integrity', 'Catalog asset bytes do not match the pinned record.')
      }
      const consumerSvg = record.provider === 'twemoji'
        ? canonicalizeVerifiedTwemojiSvg(record.rawSvg)
        : record.rawSvg
      const consumerBytes = textBytes(consumerSvg)
      const color = record.colorMode === 'monochrome'
        ? options.color ?? { red: 0, green: 0, blue: 0, alpha: 255 }
        : undefined
      const canonicalAsset = record.colorMode === 'monochrome'
        ? record.geometryMode === 'safe-svg'
          ? await (() => {
              const recolored = recolorMonochromeSafeSvg(consumerSvg, color as Color)
              return safeImporter.importSafeSvg({
                name: record.name,
                text: recolored,
                byteLength: textBytes(recolored).byteLength,
              })
            })()
          : await recolorPathOnlySvg(await importVerifiedCatalogPathOnlySvg({
              name: record.name,
              text: consumerSvg,
              byteLength: consumerBytes.byteLength,
            }), color as Color)
        : await safeImporter.importSafeSvg({
            name: record.name,
            text: consumerSvg,
            byteLength: consumerBytes.byteLength,
          })
      const intent = record.colorMode === 'monochrome'
        ? {
            provider: record.provider,
            collectionId: record.collectionId,
            iconId: record.iconId,
            variant: record.variant,
            colorMode: 'monochrome' as const,
            color: color as Color,
          }
        : {
            provider: record.provider,
            collectionId: record.collectionId,
            iconId: record.iconId,
            variant: record.variant,
            colorMode: 'preserve-palette' as const,
          }
      if (record.colorMode === 'monochrome' && canonicalAsset.kind === 'safe-svg') {
        assertMonochromeCatalogSafeSvg({
          normalizedSource: canonicalAsset.normalizedSource,
          width: canonicalAsset.width,
          height: canonicalAsset.height,
          color: color as Color,
          rgba: canonicalAsset.rgba,
        })
      }
      return deepFreeze({
        kind: 'catalog' as const,
        name: record.name,
        intent,
        provenance: {
          collectionName: record.collectionName,
          nativeVariants,
          registryId: record.registryId,
          registryVersion: record.registryVersion,
          registryHash: record.registryHash,
          resolverId: record.resolverId,
          resolverVersion: record.resolverVersion,
          resolverHash: record.resolverHash,
          rawAssetSha256: record.rawAssetSha256,
          normalizedAssetSha256: canonicalAsset.sha256,
          author: record.author,
          license: record.license,
          sourceUrl: record.sourceUrl,
          ...(record.attribution ? { attribution: record.attribution } : {}),
          brand: record.brand,
        },
        canonicalAsset,
        sha256: canonicalAsset.sha256,
      })
    },
  })
}

export const catalogSourceCompiler = createCatalogSourceCompiler()
export const compileCatalogSource = catalogSourceCompiler.compileCatalogSource
