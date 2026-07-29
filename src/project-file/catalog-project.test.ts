import { describe, expect, it } from 'vitest'
import { sha256Hex, textBytes } from '../export/artifact'
import { decodeCanonicalRgbaPng, encodeRgbaPng } from '../export/png'
import { packageZip, unpackZip } from '../export/zip'
import { createSafeSvgImporter, type SafeSvgDecoder } from '../import/safe-svg'
import { createDefaultProject } from '../model/project'
import { compileCatalogSource, createCatalogSourceCompiler, type CatalogIconRecord } from '../source-icons/compiler'
import {
  openIconProject as openIconProjectDefault,
  saveIconProject as saveIconProjectDefault,
  type ProjectSaveOptions,
} from './icon-project'
import { projectFileV10Schema } from './schema'

const testSafeSvgRenderer: SafeSvgDecoder = async (_source, width, height) => ({
  width,
  height,
  rgba: Uint8ClampedArray.from({ length: width * height * 4 }, (_, index) => {
    const pixel = Math.floor(index / 4)
    const x = pixel % width
    const y = Math.floor(pixel / width)
    return x >= 4 && x < width - 4 && y >= 4 && y < height - 4
      ? [18, 52, 86, 255][index % 4]
      : 0
  }),
})

function openIconProject(bytes: Uint8Array) {
  return openIconProjectDefault(bytes, { safeSvgRenderer: testSafeSvgRenderer })
}

function saveIconProject(
  project: Parameters<typeof saveIconProjectDefault>[0],
  options: ProjectSaveOptions = {},
) {
  return saveIconProjectDefault(project, { ...options, safeSvgRenderer: testSafeSvgRenderer })
}

async function catalogSource(
  rawSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M 2 12 L 12 2 L 22 12 L 22 22 L 2 22 Z"/></svg>',
  geometryMode?: CatalogIconRecord['geometryMode'],
) {
  const record: CatalogIconRecord = {
    provider: 'material-symbols',
    collectionId: 'material-symbols',
    collectionName: 'Material Symbols',
    iconId: 'home',
    name: 'Home',
    variant: 'filled',
    nativeVariants: ['filled', 'outline', 'round'],
    colorMode: 'monochrome',
    ...(geometryMode ? { geometryMode } : {}),
    registryId: 'material-symbols-400',
    registryVersion: '0.45.9',
    registryHash: `sha256-${'1'.repeat(64)}`,
    resolverId: 'icon-catalog-safe-svg-v1',
    resolverVersion: '1.0.0',
    resolverHash: `sha256-${'2'.repeat(64)}`,
    rawAssetSha256: await sha256Hex(textBytes(rawSvg)),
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
  const compiler = geometryMode === 'safe-svg'
    ? createCatalogSourceCompiler({
      safeSvgImporter: createSafeSvgImporter(testSafeSvgRenderer),
    })
    : { compileCatalogSource }
  return compiler.compileCatalogSource(record, { color: { red: 18, green: 52, blue: 86, alpha: 255 } })
}

describe('Catalog project container', () => {
  it('round-trips the exact self-contained Source without consulting a catalog', async () => {
    const source = await catalogSource()
    const project = createDefaultProject(source, { kind: 'catalog' })

    const saved = await saveIconProject(project)
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      schemaVersion: number
      source: { kind: string; provenance: { rawAssetSha256: string } }
      sourceOrigin: { kind: string }
    }
    expect(document).toMatchObject({
      schemaVersion: 10,
      source: {
        kind: 'catalog',
        provenance: { rawAssetSha256: source.provenance.rawAssetSha256 },
      },
      sourceOrigin: { kind: 'catalog' },
    })

    const opened = await openIconProject(saved.bytes)
    expect(opened).toMatchObject({
      mode: 'editable',
      project: {
        schemaVersion: 10,
        source: {
          kind: 'catalog',
          intent: source.intent,
          provenance: source.provenance,
          canonicalAsset: { sha256: source.canonicalAsset.sha256 },
          sha256: source.sha256,
        },
      },
    })
  })

  it('accepts a self-contained monochrome safe-SVG Catalog Source in the v10 project container', async () => {
    const source = await catalogSource(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M 8 12 H 16"/></svg>',
      'safe-svg',
    )
    expect(source.canonicalAsset.kind).toBe('safe-svg')

    const saved = await saveIconProject(createDefaultProject(source, { kind: 'catalog' }), {
      verifyRoundTrip: false,
    })
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json']))

    expect(projectFileV10Schema.parse(document)).toMatchObject({
      source: {
        kind: 'catalog',
        intent: { colorMode: 'monochrome' },
        canonicalAsset: { kind: 'safe-svg' },
      },
    })
  })

  it('rejects monochrome safe-SVG intent color drift at the Open boundary', async () => {
    const source = await catalogSource(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>',
      'safe-svg',
    )
    const saved = await saveIconProject(createDefaultProject(source, { kind: 'catalog' }), {
      verifyRoundTrip: false,
    })
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      source: { intent: { color: { red: number; green: number; blue: number; alpha: number } } }
    }
    document.source.intent.color = { red: 101, green: 67, blue: 33, alpha: 255 }

    await expect(openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
    }))).rejects.toMatchObject({ code: 'project.catalog-monochrome-color' })
  })

  it('rejects a self-consistent monochrome safe SVG painted with another color', async () => {
    const source = await catalogSource(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>',
      'safe-svg',
    )
    const saved = await saveIconProject(createDefaultProject(source, { kind: 'catalog' }), { verifyRoundTrip: false })
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      source: {
        sha256: string
        provenance: { normalizedAssetSha256: string }
        canonicalAsset: { asset: { byteLength: number; sha256: string } }
      }
    }
    const changedSvg = new TextEncoder().encode(
      new TextDecoder().decode(entries['assets/source.svg']).replace('#123456ff', '#654321ff'),
    )
    const changedHash = await sha256Hex(changedSvg)
    document.source.sha256 = changedHash
    document.source.provenance.normalizedAssetSha256 = changedHash
    document.source.canonicalAsset.asset.byteLength = changedSvg.byteLength
    document.source.canonicalAsset.asset.sha256 = changedHash

    await expect(openIconProject(packageZip({
      ...entries,
      'assets/source.svg': changedSvg,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
    }))).rejects.toMatchObject({ code: 'project.catalog-monochrome-color' })
  })

  it('discards a self-consistent monochrome render work copy painted with another color', async () => {
    const source = await catalogSource(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>',
      'safe-svg',
    )
    const saved = await saveIconProject(createDefaultProject(source, { kind: 'catalog' }), { verifyRoundTrip: false })
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      source: { canonicalAsset: { renderAsset: { byteLength: number; sha256: string } } }
    }
    const changedPixels = Uint8Array.from({ length: 24 * 24 * 4 }, (_, index) => (
      [101, 67, 33, 255][index % 4]
    ))
    const changedPng = encodeRgbaPng(24, 24, changedPixels)
    document.source.canonicalAsset.renderAsset.byteLength = changedPng.byteLength
    document.source.canonicalAsset.renderAsset.sha256 = await sha256Hex(changedPng)

    const opened = await openIconProject(packageZip({
      ...entries,
      'assets/source.render.png': changedPng,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
    }))
    if (opened.mode !== 'editable' || opened.project.source.kind !== 'catalog') {
      throw new Error('Expected an editable Catalog project.')
    }
    expect(opened.project.source.canonicalAsset.kind).toBe('safe-svg')
    if (opened.project.source.canonicalAsset.kind !== 'safe-svg' || source.canonicalAsset.kind !== 'safe-svg') {
      throw new Error('Expected a safe SVG Catalog asset.')
    }
    expect(opened.project.source.canonicalAsset.normalizedPng).toEqual(source.canonicalAsset.normalizedPng)
    expect(opened.project.source.canonicalAsset.normalizedPng).not.toEqual(changedPng)
  })

  it.each([
    ['different geometry', (rgba: Uint8Array) => {
      const shifted = new Uint8Array(rgba.byteLength)
      shifted.set(rgba.subarray(0, rgba.byteLength - 4), 4)
      return shifted
    }],
    ['different alpha coverage', (rgba: Uint8Array) => {
      const changed = rgba.slice()
      const visible = changed.findIndex((_value, index) => index % 4 === 3 && changed[index] > 0)
      if (visible < 0) throw new Error('Expected visible Catalog render pixels.')
      changed[visible] = changed[visible] === 255 ? 254 : changed[visible] + 1
      return changed
    }],
  ] as const)('discards a self-consistent monochrome render work copy with %s', async (_label, mutate) => {
    const source = await catalogSource(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>',
      'safe-svg',
    )
    const saved = await saveIconProject(createDefaultProject(source, { kind: 'catalog' }), { verifyRoundTrip: false })
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      source: { canonicalAsset: { renderAsset: { byteLength: number; sha256: string } } }
    }
    const decoded = decodeCanonicalRgbaPng(entries['assets/source.render.png'])
    const changedPng = encodeRgbaPng(decoded.width, decoded.height, mutate(Uint8Array.from(decoded.rgba)))
    document.source.canonicalAsset.renderAsset.byteLength = changedPng.byteLength
    document.source.canonicalAsset.renderAsset.sha256 = await sha256Hex(changedPng)

    const opened = await openIconProject(packageZip({
      ...entries,
      'assets/source.render.png': changedPng,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
    }))
    if (opened.mode !== 'editable' || opened.project.source.kind !== 'catalog') {
      throw new Error('Expected an editable Catalog project.')
    }
    if (opened.project.source.canonicalAsset.kind !== 'safe-svg' || source.canonicalAsset.kind !== 'safe-svg') {
      throw new Error('Expected a safe SVG Catalog asset.')
    }
    expect(opened.project.source.canonicalAsset.normalizedPng).toEqual(source.canonicalAsset.normalizedPng)
    expect(opened.project.source.canonicalAsset.normalizedPng).not.toEqual(changedPng)
  })

  it('regenerates a Catalog render work copy before Save instead of persisting mutable pixels', async () => {
    const source = await catalogSource(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>',
      'safe-svg',
    )
    if (source.canonicalAsset.kind !== 'safe-svg') throw new Error('Expected a safe SVG Catalog asset.')
    const changedPixels = new Uint8ClampedArray(source.canonicalAsset.rgba.byteLength).fill(255)
    const changedPng = encodeRgbaPng(source.canonicalAsset.width, source.canonicalAsset.height, changedPixels)
    const changedSource = {
      ...source,
      canonicalAsset: {
        ...source.canonicalAsset,
        rgba: changedPixels,
        normalizedPng: changedPng,
      },
    }

    const saved = await saveIconProject(createDefaultProject(changedSource, { kind: 'catalog' }), {
      verifyRoundTrip: false,
    })
    const entries = unpackZip(saved.bytes)
    expect(entries['assets/source.render.png']).toEqual(source.canonicalAsset.normalizedPng)
    expect(entries['assets/source.render.png']).not.toEqual(changedPng)
  })

  it('round-trips a bounded Catalog path above the direct-upload geometry budget', async () => {
    const d = `M0 0${'L1 1'.repeat(347)}`
    const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${d}"/></svg>`
    const source = await catalogSource(rawSvg)
    const saved = await saveIconProject(createDefaultProject(source, { kind: 'catalog' }), {
      verifyRoundTrip: false,
    })

    await expect(openIconProject(saved.bytes)).resolves.toMatchObject({
      mode: 'editable',
      project: { source: { kind: 'catalog', canonicalAsset: { sha256: source.canonicalAsset.sha256 } } },
    })
  })

  it('rejects a license label bound to a different included license text', async () => {
    const source = await catalogSource()
    const saved = await saveIconProject(createDefaultProject(source, { kind: 'catalog' }))
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      source: {
        provenance: {
          license: {
            text: {
              textId: string
              archivePath: string
            }
          }
        }
      }
    }
    document.source.provenance.license.text.textId = 'cc-by-4.0'
    document.source.provenance.license.text.archivePath = 'LICENSES/CC-BY-4.0.txt'

    const parsed = projectFileV10Schema.safeParse(document)
    expect(parsed.success).toBe(false)
    if (parsed.success) throw new Error('Expected mismatched license metadata to fail schema validation.')
    expect(parsed.error.issues).toContainEqual(expect.objectContaining({
      message: 'Catalog license metadata must match its included license text.',
    }))
    await expect(openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
    }))).rejects.toMatchObject({ code: 'project.invalid-document' })
  })

  it('rejects unavailable text for a license with a canonical included corpus', async () => {
    const source = await catalogSource()
    const saved = await saveIconProject(createDefaultProject(source, { kind: 'catalog' }))
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      source: { provenance: { license: { text: unknown } } }
    }
    document.source.provenance.license.text = { status: 'unavailable' }

    expect(projectFileV10Schema.safeParse(document).success).toBe(false)
    await expect(openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
    }))).rejects.toMatchObject({ code: 'project.invalid-document' })
  })

  it('rejects Catalog manifest fields that can inject forged license lines', async () => {
    const source = await catalogSource()
    const saved = await saveIconProject(createDefaultProject(source, { kind: 'catalog' }))
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      source: { provenance: { author: string } }
    }
    document.source.provenance.author = 'Google\nLicense: MIT'

    expect(projectFileV10Schema.safeParse(document).success).toBe(false)
    await expect(openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
    }))).rejects.toMatchObject({ code: 'project.invalid-document' })
  })
})
