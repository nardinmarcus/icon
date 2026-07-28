import { describe, expect, it } from 'vitest'
import { sha256Hex, textBytes } from '../export/artifact'
import { createSafeSvgImporter } from '../import/safe-svg'
import { compileCatalogSource, createCatalogSourceCompiler, type CatalogIconRecord } from './compiler'

async function materialRecord(rawSvg: string): Promise<CatalogIconRecord & { nativeVariants: readonly string[] }> {
  const bytes = textBytes(rawSvg)
  return {
    provider: 'material-symbols',
    collectionId: 'material-symbols',
    collectionName: 'Material Symbols',
    iconId: 'home',
    name: 'Home',
    variant: 'filled',
    nativeVariants: ['filled', 'outline', 'round'],
    colorMode: 'monochrome',
    registryId: 'material-symbols-400',
    registryVersion: '0.45.9',
    registryHash: `sha256-${'1'.repeat(64)}`,
    resolverId: 'icon-catalog-safe-svg-v1',
    resolverVersion: '1.0.0',
    resolverHash: `sha256-${'2'.repeat(64)}`,
    rawAssetSha256: await sha256Hex(bytes),
    rawSvg,
    author: 'Google',
    license: {
      status: 'known',
      spdxId: 'Apache-2.0',
      name: 'Apache License 2.0',
      url: 'https://www.apache.org/licenses/LICENSE-2.0',
      text: {
        status: 'included',
        corpusId: 'icon-source-licenses',
        corpusVersion: '1.0.0',
        corpusHash: `sha256-${'4'.repeat(64)}`,
        textId: 'apache-2.0',
        archivePath: 'LICENSES/Apache-2.0.txt',
        textSha256: '5'.repeat(64),
      },
    },
    sourceUrl: 'https://fonts.google.com/icons',
    brand: false,
  }
}

describe('Catalog Source compiler', () => {
  it('turns a verified monochrome catalog record into a self-contained recolored Source', async () => {
    const record = await materialRecord(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M 2 12 L 12 2 L 22 12 L 22 22 L 2 22 Z"/></svg>',
    )

    const source = await compileCatalogSource(record, {
      color: { red: 18, green: 52, blue: 86, alpha: 255 },
    })

    expect(source).toMatchObject({
      kind: 'catalog',
      name: 'Home',
      intent: {
        provider: 'material-symbols',
        collectionId: 'material-symbols',
        iconId: 'home',
        variant: 'filled',
        colorMode: 'monochrome',
        color: { red: 18, green: 52, blue: 86, alpha: 255 },
      },
      provenance: {
        registryId: 'material-symbols-400',
        registryVersion: '0.45.9',
        nativeVariants: ['filled', 'outline', 'round'],
        rawAssetSha256: record.rawAssetSha256,
        author: 'Google',
        license: { status: 'known', spdxId: 'Apache-2.0', text: { textId: 'apache-2.0' } },
        brand: false,
      },
      canonicalAsset: { kind: 'path-only-svg' },
    })
    if (source.canonicalAsset.kind !== 'path-only-svg') throw new Error('Expected a path-only Catalog asset.')
    expect(source.canonicalAsset.paths.map((path) => path.fill)).toEqual([
      { red: 18, green: 52, blue: 86, alpha: 255 },
    ])
    expect(source.sha256).toBe(source.canonicalAsset.sha256)
    expect(source.provenance.normalizedAssetSha256).toBe(source.canonicalAsset.sha256)
    expect(Object.isFrozen(source)).toBe(true)
  })

  it('preserves verified stroke geometry while recoloring a monochrome catalog Source', async () => {
    const record = {
      ...await materialRecord(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M 8 12 H 16"/></svg>',
      ),
      provider: 'lucide',
      collectionId: 'lucide',
      collectionName: 'Lucide',
      registryId: 'source-icons-open-source',
      registryVersion: '1.0.0',
      geometryMode: 'safe-svg' as const,
    }
    const renderer = async (_source: string, width: number, height: number) => ({
        width,
        height,
        rgba: Uint8ClampedArray.from({ length: width * height * 4 }, (_, index) => (
          [18, 52, 86, 255][index % 4]
        )),
      })
    const compiler = createCatalogSourceCompiler({
      safeSvgImporter: createSafeSvgImporter(renderer),
    })

    const source = await compiler.compileCatalogSource(record, {
      color: { red: 18, green: 52, blue: 86, alpha: 255 },
    })

    expect(source.canonicalAsset).toMatchObject({ kind: 'safe-svg', width: 24, height: 24 })
    expect(source.canonicalAsset.normalizedSource).toContain('stroke="#123456ff"')
    expect(source.canonicalAsset.normalizedSource).toContain('<circle')
    expect(source.canonicalAsset.normalizedSource).toContain('<path')
    expect(source.provenance.rawAssetSha256).toBe(record.rawAssetSha256)
    expect(source.provenance.normalizedAssetSha256).toBe(source.canonicalAsset.sha256)
  })

  it('rejects a monochrome safe-SVG renderer that returns visible pixels in another color', async () => {
    const record = {
      ...await materialRecord(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>',
      ),
      provider: 'lucide',
      collectionId: 'lucide',
      collectionName: 'Lucide',
      registryId: 'source-icons-open-source',
      registryVersion: '1.0.0',
      geometryMode: 'safe-svg' as const,
    }
    const compiler = createCatalogSourceCompiler({
      safeSvgImporter: createSafeSvgImporter(async (_source, width, height) => ({
        width,
        height,
        rgba: Uint8ClampedArray.from({ length: width * height * 4 }, (_, index) => (
          [101, 67, 33, 255][index % 4]
        )),
      })),
    })

    await expect(compiler.compileCatalogSource(record, {
      color: { red: 18, green: 52, blue: 86, alpha: 255 },
    })).rejects.toMatchObject({ code: 'project.catalog-monochrome-render-color' })
  })

  it('accepts low-alpha antialiasing within the measured premultiplied ceiling', async () => {
    const record = {
      ...await materialRecord(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>',
      ),
      provider: 'lucide',
      collectionId: 'lucide',
      collectionName: 'Lucide',
      registryId: 'source-icons-open-source',
      registryVersion: '1.0.0',
      geometryMode: 'safe-svg' as const,
    }
    const compiler = createCatalogSourceCompiler({
      safeSvgImporter: createSafeSvgImporter(async (_source, width, height) => {
        const rgba = new Uint8ClampedArray(width * height * 4)
        rgba.set([18, 52, 86, 255], 0)
        rgba.set([255, 0, 255, 1], 4)
        return { width, height, rgba }
      }),
    })

    await expect(compiler.compileCatalogSource(record, {
      color: { red: 18, green: 52, blue: 86, alpha: 255 },
    })).resolves.toMatchObject({ canonicalAsset: { kind: 'safe-svg' } })
  })

  it('accepts the measured cross-browser premultiplied ceiling and rejects the next channel unit', async () => {
    const record = {
      ...await materialRecord(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>',
      ),
      provider: 'heroicons',
      collectionId: 'heroicons',
      collectionName: 'Heroicons',
      registryId: 'source-icons-open-source',
      registryVersion: '1.0.0',
      geometryMode: 'safe-svg' as const,
    }
    const compilePixel = (pixel: readonly number[]) => createCatalogSourceCompiler({
      safeSvgImporter: createSafeSvgImporter(async (_source, width, height) => ({
        width,
        height,
        rgba: Uint8ClampedArray.from({ length: width * height * 4 }, (_, index) => pixel[index % 4]),
      })),
    }).compileCatalogSource(record, {
      color: { red: 18, green: 52, blue: 86, alpha: 255 },
    })

    await expect(compilePixel([33, 52, 86, 83])).resolves.toMatchObject({ canonicalAsset: { kind: 'safe-svg' } })
    await expect(compilePixel([25, 52, 86, 178])).rejects.toMatchObject({ code: 'project.catalog-monochrome-render-color' })
  })

  it('rejects catalog bytes that do not match the pinned record', async () => {
    const record = await materialRecord(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M 2 2 L 22 2 L 22 22 L 2 22 Z"/></svg>',
    )

    await expect(compileCatalogSource({ ...record, rawSvg: `${record.rawSvg} ` }, {}))
      .rejects.toThrow('Catalog asset bytes do not match the pinned record')
  })

  it('rejects license metadata bound to a different included license text', async () => {
    const record = await materialRecord(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M 2 2 L 22 2 L 22 22 L 2 22 Z"/></svg>',
    )
    if (record.license.status !== 'known' || record.license.text.status !== 'included') {
      throw new Error('Expected an included Catalog license fixture.')
    }

    await expect(compileCatalogSource({
      ...record,
      license: {
        ...record.license,
        text: { ...record.license.text, textId: 'cc-by-4.0', archivePath: 'LICENSES/CC-BY-4.0.txt' },
      },
    }, {})).rejects.toThrow('Catalog license metadata must match its included license text')
  })

  it('preserves a multicolor Emoji palette in an embedded canonical asset', async () => {
    const rawSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><g><rect width="4" height="4" fill="#ffcc4d"/><circle cx="1" cy="1" r="0.5" fill="#664500"/></g></svg>'
    const rawAssetSha256 = await sha256Hex(textBytes(rawSvg))
    const record: CatalogIconRecord & { nativeVariants: readonly string[] } = {
      provider: 'twemoji',
      collectionId: 'twemoji',
      collectionName: 'Twemoji',
      iconId: '1f600',
      name: 'Grinning face',
      variant: 'color',
      nativeVariants: ['color'],
      colorMode: 'preserve-palette',
      registryId: 'twemoji-svg',
      registryVersion: '17.0.3',
      registryHash: `sha256-${'3'.repeat(64)}`,
      resolverId: 'icon-catalog-safe-svg-v1',
      resolverVersion: '1.0.0',
      resolverHash: `sha256-${'2'.repeat(64)}`,
      rawAssetSha256,
      rawSvg,
      author: 'Twitter and other contributors',
      license: {
        status: 'known',
        spdxId: 'CC-BY-4.0',
        name: 'Creative Commons Attribution 4.0 International',
        url: 'https://creativecommons.org/licenses/by/4.0/',
        text: {
          status: 'included',
          corpusId: 'icon-source-licenses',
          corpusVersion: '1.0.0',
          corpusHash: `sha256-${'4'.repeat(64)}`,
          textId: 'cc-by-4.0',
          archivePath: 'LICENSES/CC-BY-4.0.txt',
          textSha256: '6'.repeat(64),
        },
      },
      sourceUrl: 'https://github.com/jdecked/twemoji',
      attribution: 'Copyright Twitter, Inc and other contributors.',
      brand: false,
    }

    const compiler = createCatalogSourceCompiler({
      safeSvgImporter: createSafeSvgImporter(async (_source, width, height) => ({
        width,
        height,
        rgba: new Uint8ClampedArray(width * height * 4).fill(255),
      })),
    })
    const source = await compiler.compileCatalogSource(record, {})

    expect(source).toMatchObject({
      kind: 'catalog',
      intent: { colorMode: 'preserve-palette' },
      canonicalAsset: {
        kind: 'safe-svg',
        width: 4,
        height: 4,
      },
      provenance: {
        rawAssetSha256,
        attribution: 'Copyright Twitter, Inc and other contributors.',
      },
    })
    expect(source.canonicalAsset.normalizedSource).toContain('#ffcc4d')
    expect(source.canonicalAsset.normalizedSource).toContain('#664500')
    expect(source.sha256).toBe(source.canonicalAsset.sha256)
  })
})
