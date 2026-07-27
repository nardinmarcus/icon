import { describe, expect, it } from 'vitest'
import { sha256Hex, textBytes } from '../export/artifact'
import { packageZip, unpackZip } from '../export/zip'
import { createDefaultProject } from '../model/project'
import { compileCatalogSource, type CatalogIconRecord } from '../source-icons/compiler'
import { openIconProject, saveIconProject } from './icon-project'
import { projectFileV9Schema } from './schema'

async function catalogSource(
  rawSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M 2 12 L 12 2 L 22 12 L 22 22 L 2 22 Z"/></svg>',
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
  return compileCatalogSource(record, { color: { red: 18, green: 52, blue: 86, alpha: 255 } })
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
      schemaVersion: 9,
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
        schemaVersion: 9,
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

    const parsed = projectFileV9Schema.safeParse(document)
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

    expect(projectFileV9Schema.safeParse(document).success).toBe(false)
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

    expect(projectFileV9Schema.safeParse(document).success).toBe(false)
    await expect(openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
    }))).rejects.toMatchObject({ code: 'project.invalid-document' })
  })
})
