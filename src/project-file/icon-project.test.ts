import { describe, expect, it } from 'vitest'
import { deepFreeze } from '../core/freeze'
import { createDefaultProject, snapshotProject } from '../model/project'
import { importPathOnlySvg } from '../import/svg'
import { sha256Hex } from '../export/artifact'
import { packageZip, unpackZip } from '../export/zip'
import { openIconProject, saveIconProject } from './icon-project'
import { createRasterImporter } from '../import/raster'
import { encodeRgbaPng } from '../export/png'
import type { ImportedRaster, ImportedSource, ImportedText, ProjectDocument, SourceOrigin } from '../model/types'
import { sourceExampleCatalog } from '../source-examples/catalog'
import { formalMacosFixture } from '../platforms/macos/formal-fixture'
import { formalWindowsWin32Fixture } from '../platforms/windows-win32/formal-fixture'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v20H2z" fill="#fff"/></svg>'

async function project() {
  return createDefaultProject(await importPathOnlySvg({ name: 'Round trip.svg', text: svg, byteLength: svg.length }))
}

async function backgroundRaster(): Promise<ImportedRaster> {
  const width = 2
  const height = 2
  const rgba = new Uint8ClampedArray([
    255, 0, 0, 255,
    0, 255, 0, 255,
    0, 0, 255, 255,
    255, 255, 255, 255,
  ])
  return createRasterImporter(async () => ({ width, height, rgba })).importRaster({
    name: 'Override background.png',
    mediaType: 'image/png',
    bytes: encodeRgbaPng(width, height, rgba),
  })
}

async function projectWithOverrideImages(): Promise<ProjectDocument> {
  const base = await project()
  const image = await backgroundRaster()
  const background = () => ({
    kind: 'image' as const,
    image,
    fit: 'cover' as const,
    positionX: 0.25,
    positionY: -0.25,
  })
  return snapshotProject({
    ...base,
    overrides: {
      android: {
        recipe: { background: background(), foreground: { effect: 'score' } },
        subconfigs: {
          monochrome: { recipe: { foreground: { trim: true } } },
          legacy: { shape: 'squircle', recipe: { background: background(), foreground: { padding: 0.1 } } },
          playStore: { recipe: { background: background(), foreground: { scale: 0.8 } } },
        },
      },
      ios: {
        recipe: { background: background(), foreground: { positionX: 0.1 } },
        appearances: {
          dark: { enabled: true, recipe: { background: background(), foreground: { effect: 'drop-shadow' } } },
          tinted: { enabled: false, recipe: { background: background(), foreground: { trim: true } } },
        },
      },
      web: {
        recipe: { background: background(), foreground: { padding: 0.2 } },
        subconfigs: {
          maskable: { recipe: { background: background(), foreground: { positionY: 0.15 } } },
        },
      },
    },
  })
}

function overrideImages(value: ProjectDocument): readonly ImportedRaster[] {
  const backgrounds = [
    value.overrides.android?.recipe?.background,
    value.overrides.android?.subconfigs?.legacy?.recipe.background,
    value.overrides.android?.subconfigs?.playStore?.recipe.background,
    value.overrides.ios?.recipe?.background,
    value.overrides.ios?.appearances?.dark?.recipe.background,
    value.overrides.ios?.appearances?.tinted?.recipe.background,
    value.overrides.web?.recipe?.background,
    value.overrides.web?.subconfigs?.maskable?.recipe.background,
  ]
  return backgrounds.map((background) => {
    if (background?.kind !== 'image') throw new Error('Expected every override scope to contain an image background.')
    return background.image
  })
}

async function textSource(): Promise<ImportedText> {
  const rgba = new Uint8ClampedArray([
    0, 0, 0, 0,
    0, 0, 0, 255,
  ])
  const bytes = encodeRgbaPng(2, 1, rgba)
  const canonicalAsset = await createRasterImporter(async () => ({ width: 2, height: 1, rgba })).importRaster({
    name: 'Hello.png',
    mediaType: 'image/png',
    bytes,
  })
  return deepFreeze({
    kind: 'text' as const,
    name: 'Hello',
    intent: {
      text: 'Hello',
      letterSpacing: 0,
      font: { id: 'abeezee-regular', version: '1.003', fingerprint: 'a'.repeat(64) },
    },
    compilation: {
      registryId: 'builtin-fonts',
      registryVersion: '1.0.0',
      registryHash: `sha256-${'b'.repeat(64)}`,
      rendererId: 'text-renderer',
      rendererVersion: '1.0.0',
      rendererHash: `sha256-${'c'.repeat(64)}`,
    },
    canonicalAsset,
    sha256: canonicalAsset.sha256,
  })
}

function sampleOrigin(source: ImportedSource): SourceOrigin {
  return {
    kind: 'sample',
    sampleId: 'orbit',
    sampleName: 'Orbit',
    registryId: 'source-examples',
    registryVersion: '1.0.0',
    registryHash: `sha256-${'f'.repeat(64)}`,
    assetSha256: source.sha256,
    license: 'Icon project original sample',
  }
}

describe('.icon-project', () => {
  it('saves stable user intent and reopens the normalized source losslessly', async () => {
    const input = await project()
    const first = await saveIconProject(input)
    const second = await saveIconProject(input)
    expect(first.filename).toBe('Round-trip.icon-project')
    expect(first.bytes).toEqual(second.bytes)

    const opened = await openIconProject(first.bytes)
    expect(opened).toEqual({ mode: 'editable', project: input, fixtureDifferences: [] })
    const entries = unpackZip(first.bytes)
    expect(Object.keys(entries).sort()).toEqual(['assets/source.svg', 'project.json'])
    expect(new TextDecoder().decode(entries['project.json']).endsWith('\n')).toBe(true)
    expect(JSON.parse(new TextDecoder().decode(entries['project.json']))).toMatchObject({
      schemaVersion: 11,
      sourceOrigin: { kind: 'upload' },
      recipe: {
        background: { kind: 'solid', color: { red: 11, green: 107, blue: 211, alpha: 255 } },
        foreground: { scale: 48 / 66, positionX: 0, positionY: 0, padding: 0, trim: false, effect: 'none' },
      },
      renderingBaselines: [{ fixtureId: 'foreground-effects', fixtureVersion: '1.0.0', kind: 'rendering' }],
    })
  })

  it('round-trips applied Recipe Preset provenance by value with stable Save bytes', async () => {
    const base = await project()
    const provenance = {
      presetId: 'soft-depth',
      presetVersion: '1.2.0',
      presetFingerprint: 'a'.repeat(64),
    }
    const input = snapshotProject({
      ...base,
      enabledTargets: ['ios'],
      appliedRecipePreset: provenance,
    })

    expect(input.appliedRecipePreset).not.toBe(provenance)
    const first = await saveIconProject(input)
    const second = await saveIconProject(input)
    expect(first.bytes).toEqual(second.bytes)
    const document = JSON.parse(new TextDecoder().decode(unpackZip(first.bytes)['project.json'])) as {
      appliedRecipePreset: typeof provenance
    }
    expect(document.appliedRecipePreset).toEqual(provenance)

    const opened = await openIconProject(first.bytes)
    expect(opened).toEqual({ mode: 'editable', project: input, fixtureDifferences: [] })
    if (opened.mode !== 'editable') throw new Error('Expected editable Recipe Preset provenance.')
    expect(opened.project.appliedRecipePreset).not.toBe(input.appliedRecipePreset)
    expect(opened.project.enabledTargets).toEqual(['ios'])
  })

  it('round-trips governed reserved target identities without enabling them for new projects', async () => {
    const base = await project()
    expect(base.enabledTargets).toEqual(['android', 'ios', 'web'])
    const input = snapshotProject({
      ...base,
      enabledTargets: ['web', 'macos', 'windows-win32'],
    })

    const saved = await saveIconProject(input)
    const opened = await openIconProject(saved.bytes)
    expect(opened).toEqual({ mode: 'editable', project: input, fixtureDifferences: [] })
    if (opened.mode !== 'editable') throw new Error('Expected editable governed target identities.')
    expect(opened.project.enabledTargets).toEqual(['web', 'macos', 'windows-win32'])
    expect((await saveIconProject(opened.project)).bytes).toEqual(saved.bytes)
  })

  it('persists the formal macOS fixture baseline only when macOS delivery is explicitly enabled', async () => {
    const base = await project()
    const input = snapshotProject({ ...base, enabledTargets: ['macos'] })

    const saved = await saveIconProject(input)
    const document = JSON.parse(new TextDecoder().decode(unpackZip(saved.bytes)['project.json'])) as {
      fixtureBaselines: readonly { platform: string; fixtureId: string }[]
    }
    expect(document.fixtureBaselines.filter((fixture) => fixture.platform === 'macos')).toMatchObject([
      { platform: 'macos', fixtureId: formalMacosFixture.spec.fixtureId },
      { platform: 'macos', fixtureId: formalMacosFixture.artifacts.fixtureId },
    ])
    expect(await openIconProject(saved.bytes)).toEqual({ mode: 'editable', project: input, fixtureDifferences: [] })
  })

  it('persists the formal Windows Win32 fixture baseline only when Windows is explicitly enabled', async () => {
    const base = await project()
    const withoutWindows = snapshotProject({ ...base, enabledTargets: ['ios'] })
    const disabled = JSON.parse(new TextDecoder().decode(unpackZip((await saveIconProject(withoutWindows)).bytes)['project.json'])) as {
      fixtureBaselines: readonly { platform: string }[]
    }
    expect(disabled.fixtureBaselines.some((fixture) => fixture.platform === 'windows-win32')).toBe(false)

    const input = snapshotProject({ ...base, enabledTargets: ['windows-win32'] })
    const saved = await saveIconProject(input)
    const document = JSON.parse(new TextDecoder().decode(unpackZip(saved.bytes)['project.json'])) as {
      fixtureBaselines: readonly { platform: string; fixtureId: string }[]
    }
    expect(document.fixtureBaselines.filter((fixture) => fixture.platform === 'windows-win32')).toMatchObject([
      { platform: 'windows-win32', fixtureId: formalWindowsWin32Fixture.spec.fixtureId },
      { platform: 'windows-win32', fixtureId: formalWindowsWin32Fixture.artifacts.fixtureId },
    ])
    expect(document.fixtureBaselines.some((fixture) => fixture.fixtureId === 'windows-win32-ico-spec')).toBe(false)
    expect(await openIconProject(saved.bytes)).toEqual({ mode: 'editable', project: input, fixtureDifferences: [] })
  })

  it('rebuilds path filled bounds while round-tripping Trim without persisting derived geometry', async () => {
    const base = await project()
    const input = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        foreground: { ...base.recipe.foreground, trim: true },
      },
    })
    const saved = await saveIconProject(input)
    const entries = unpackZip(saved.bytes)
    const documentText = new TextDecoder().decode(entries['project.json'])
    expect(documentText).not.toContain('filledBounds')

    const opened = await openIconProject(saved.bytes)
    expect(opened).toEqual({ mode: 'editable', project: input, fixtureDifferences: [] })
    if (opened.mode !== 'editable' || opened.project.source.kind !== 'path-only-svg') {
      throw new Error('Expected an editable path-only project.')
    }
    expect(opened.project.source.filledBounds).toEqual({ minX: 2, minY: 2, width: 20, height: 20 })
    expect(opened.project.recipe.foreground.trim).toBe(true)
  })

  it('rejects persisted Trim intent when a path-only source has no filled region', async () => {
    const emptySvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2L22 22" fill="#fff"/></svg>'
    const emptySource = await importPathOnlySvg({ name: 'Empty.svg', text: emptySvg, byteLength: emptySvg.length })
    const emptyProject = createDefaultProject(emptySource)
    await expect(saveIconProject(snapshotProject({
      ...emptyProject,
      recipe: {
        ...emptyProject.recipe,
        foreground: { ...emptyProject.recipe.foreground, trim: true },
      },
    }))).rejects.toMatchObject({ code: 'project.empty-vector-trim' })

    const saved = await saveIconProject(emptyProject)
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      recipe: { foreground: { trim: boolean } }
    }
    document.recipe.foreground.trim = true
    await expect(openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
    }))).rejects.toMatchObject({ code: 'project.empty-vector-trim' })
  })

  it('migrates schema 1 through 9 with exact enabled targets and only saves schema 11', async () => {
    const input = snapshotProject({
      ...await project(),
      enabledTargets: ['web', 'android'],
    })
    if (input.recipe.background.kind !== 'solid') throw new Error('Expected a solid default background.')
    const legacyForeground = Object.fromEntries(
      Object.entries(input.recipe.foreground).filter(([key]) => key !== 'effect'),
    )
    const current = await saveIconProject(input)
    const entries = unpackZip(current.bytes)
    for (const schemaVersion of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      const legacy = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
        schemaVersion: number
        recipe: Record<string, unknown>
        renderingBaselines?: unknown
        sourceOrigin?: unknown
        overrides?: unknown
      }
      legacy.schemaVersion = schemaVersion
      if (schemaVersion <= 7) delete legacy.overrides
      if (schemaVersion <= 5) delete legacy.sourceOrigin
      if (schemaVersion <= 4) {
        delete legacy.renderingBaselines
        legacy.recipe = schemaVersion === 1
          ? {
              background: input.recipe.background.color,
              foregroundScale: input.recipe.foreground.scale,
            }
          : schemaVersion === 2
            ? {
                background: input.recipe.background.color,
                foreground: legacyForeground,
              }
            : { background: input.recipe.background, foreground: legacyForeground }
      }
      const legacyBytes = packageZip({
        ...entries,
        'project.json': new TextEncoder().encode(JSON.stringify(legacy)),
      })

      const opened = await openIconProject(legacyBytes)
      expect(opened.mode).toBe('editable')
      if (opened.mode !== 'editable') throw new Error('Expected migrated editable project.')
      expect(opened.project).toEqual(input)

      const resavedProject = await saveIconProject(opened.project)
      expect(resavedProject.bytes).toEqual(current.bytes)
      const resaved = unpackZip(resavedProject.bytes)
      const document = JSON.parse(new TextDecoder().decode(resaved['project.json'])) as { schemaVersion: number }
      expect(document.schemaVersion).toBe(11)
    }
  })

  it('rejects a changed embedded asset instead of returning a project', async () => {
    const saved = await saveIconProject(await project())
    const entries = unpackZip(saved.bytes)
    const corrupt = packageZip({ ...entries, 'assets/source.svg': new TextEncoder().encode('<svg/>') })
    await expect(openIconProject(corrupt)).rejects.toMatchObject({ code: 'project.asset-integrity' })
  })

  it('round-trips a current linear gradient as user intent', async () => {
    const base = await project()
    const input = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        background: {
          kind: 'linear-gradient',
          startColor: { red: 255, green: 0, blue: 0, alpha: 255 },
          endColor: { red: 0, green: 0, blue: 255, alpha: 255 },
          angleDegrees: 90,
        },
      },
    })
    const saved = await saveIconProject(input)
    const opened = await openIconProject(saved.bytes)

    expect(opened).toEqual({ mode: 'editable', project: input, fixtureDifferences: [] })
    const document = JSON.parse(new TextDecoder().decode(unpackZip(saved.bytes)['project.json'])) as {
      schemaVersion: number
      recipe: { background: unknown }
    }
    expect(document.schemaVersion).toBe(11)
    expect(document.recipe.background).toEqual(input.recipe.background)

    const entries = unpackZip(saved.bytes)
    const legacy = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      schemaVersion: number
      recipe: { foreground: Record<string, unknown> }
      renderingBaselines?: unknown
      sourceOrigin?: unknown
      overrides?: unknown
    }
    legacy.schemaVersion = 3
    delete legacy.recipe.foreground.effect
    delete legacy.renderingBaselines
    delete legacy.sourceOrigin
    delete legacy.overrides
    const migrated = await openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(legacy)),
    }))
    expect(migrated).toEqual({ mode: 'editable', project: input, fixtureDifferences: [] })
  })

  it('round-trips effect intent and reports a changed rendering baseline', async () => {
    const base = await project()
    const input = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        foreground: { ...base.recipe.foreground, effect: 'score' },
      },
    })
    const saved = await saveIconProject(input)
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      recipe: { foreground: { effect: string } }
      renderingBaselines: Array<{ fixtureHash: string }>
    }
    expect(document.recipe.foreground.effect).toBe('score')
    expect(await openIconProject(saved.bytes)).toEqual({ mode: 'editable', project: input, fixtureDifferences: [] })

    document.renderingBaselines[0].fixtureHash = `sha256-${'f'.repeat(64)}`
    const changed = await openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
    }))
    expect(changed.mode).toBe('editable')
    if (changed.mode !== 'editable') throw new Error('Expected editable project.')
    expect(changed.fixtureDifferences).toEqual(['foreground-effects'])
  })

  it('round-trips sample identity while keeping the embedded source authoritative across registry drift', async () => {
    const source = await importPathOnlySvg({ name: 'Orbit.svg', text: svg, byteLength: svg.length })
    const input = createDefaultProject(source, sampleOrigin(source))
    const saved = await saveIconProject(input)
    expect(await openIconProject(saved.bytes)).toEqual({
      mode: 'editable',
      project: input,
      fixtureDifferences: ['source-examples'],
    })

    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      sourceOrigin: {
        assetSha256: string
        sampleId: string
        registryVersion: string
        registryHash: string
      }
    }
    expect(document.sourceOrigin.assetSha256).toBe(source.sha256)
    document.sourceOrigin.sampleId = 'retired-orbit'
    document.sourceOrigin.registryVersion = '9.0.0'
    document.sourceOrigin.registryHash = `sha256-${'e'.repeat(64)}`
    const drifted = await openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
    }))
    expect(drifted.mode).toBe('editable')
    if (drifted.mode !== 'editable') throw new Error('Expected an editable historical sample project.')
    expect(drifted.project.source).toEqual(source)
    expect(drifted.project.sourceOrigin).toMatchObject({
      kind: 'sample',
      sampleId: 'retired-orbit',
      registryVersion: '9.0.0',
    })
    expect(drifted.fixtureDifferences).toEqual(['source-examples'])
  })

  it('round-trips a current bundled sample without provenance drift', async () => {
    const selected = await sourceExampleCatalog.select('orbit')
    const input = createDefaultProject(selected.source, selected.origin)
    const saved = await saveIconProject(input)

    expect(await openIconProject(saved.bytes)).toEqual({ mode: 'editable', project: input, fixtureDifferences: [] })
  })

  it('rejects sample identity that does not match the embedded source asset', async () => {
    const source = await importPathOnlySvg({ name: 'Orbit.svg', text: svg, byteLength: svg.length })
    const saved = await saveIconProject(createDefaultProject(source, sampleOrigin(source)))
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      sourceOrigin: { assetSha256: string }
    }
    document.sourceOrigin.assetSha256 = '0'.repeat(64)

    await expect(openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
    }))).rejects.toMatchObject({ code: 'project.invalid-document' })
  })

  it('round-trips text intent, compilation provenance, and one embedded canonical PNG without recompiling', async () => {
    const source = await textSource()
    const input = createDefaultProject(source, { kind: 'text' })
    const saved = await saveIconProject(input)
    const entries = unpackZip(saved.bytes)

    expect(Object.keys(entries).sort()).toEqual(['assets/source.png', 'project.json'])
    expect(entries['assets/source.png']).toEqual(source.canonicalAsset.normalizedPng)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      schemaVersion: number
      source: Record<string, unknown>
      sourceOrigin: SourceOrigin
    }
    expect(document).toMatchObject({
      schemaVersion: 11,
      sourceOrigin: { kind: 'text' },
      source: {
        kind: 'text',
        name: 'Hello',
        intent: source.intent,
        compilation: source.compilation,
        width: 2,
        height: 1,
        asset: { path: 'assets/source.png', mediaType: 'image/png', sha256: source.sha256 },
      },
    })
    expect(await openIconProject(saved.bytes)).toEqual({ mode: 'editable', project: input, fixtureDifferences: [] })
  })

  it('rejects a fully transparent Text canonical raster at the project trust boundary', async () => {
    const source = await textSource()
    const saved = await saveIconProject(createDefaultProject(source, { kind: 'text' }))
    const entries = unpackZip(saved.bytes)
    const transparentPng = encodeRgbaPng(source.canonicalAsset.width, source.canonicalAsset.height, new Uint8ClampedArray(8))
    const transparentSha256 = await sha256Hex(transparentPng)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      source: {
        originalByteLength: number
        sha256: string
        asset: { byteLength: number; sha256: string }
      }
    }
    document.source.originalByteLength = transparentPng.byteLength
    document.source.sha256 = transparentSha256
    document.source.asset.byteLength = transparentPng.byteLength
    document.source.asset.sha256 = transparentSha256

    const transparentProject = packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
      'assets/source.png': transparentPng,
    })
    await expect(openIconProject(transparentProject)).rejects.toMatchObject({ code: 'project.text-empty-raster' })
  })

  it('rejects text/source-origin and canonical hash mismatches', async () => {
    const source = await textSource()
    const saved = await saveIconProject(createDefaultProject(source, { kind: 'text' }))
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      source: { sha256: string }
      sourceOrigin: SourceOrigin
    }

    document.sourceOrigin = { kind: 'upload' }
    await expect(openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
    }))).rejects.toMatchObject({ code: 'project.invalid-document' })

    document.sourceOrigin = { kind: 'text' }
    document.source.sha256 = '0'.repeat(64)
    await expect(openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
    }))).rejects.toMatchObject({ code: 'project.invalid-document' })
  })

  it('keeps runtime Text source, origin, and canonical hash atomic', async () => {
    const source = await textSource()
    expect(() => createDefaultProject(source, { kind: 'upload' })).toThrow('Text source identity')
    expect(() => createDefaultProject({ ...source, sha256: '0'.repeat(64) }, { kind: 'text' })).toThrow(
      'canonical rendered asset',
    )
    expect(() => createDefaultProject(source.canonicalAsset, { kind: 'text' })).toThrow('Text source identity')
  })

  it('embeds one canonical background image and restores its fit and position', async () => {
    const width = 4
    const height = 2
    const rgba = new Uint8ClampedArray(width * height * 4)
    for (let index = 0; index < rgba.length; index += 4) {
      rgba[index] = index % 8 === 0 ? 255 : 0
      rgba[index + 2] = index % 8 === 0 ? 0 : 255
      rgba[index + 3] = 255
    }
    const bytes = encodeRgbaPng(width, height, rgba)
    const image = await createRasterImporter(async () => ({ width, height, rgba })).importRaster({
      name: 'Wide background.png',
      mediaType: 'image/png',
      bytes,
    })
    const base = await project()
    const input = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        background: { kind: 'image', image, fit: 'contain', positionX: 0.5, positionY: -0.25 },
      },
    })

    const saved = await saveIconProject(input)
    const entries = unpackZip(saved.bytes)
    expect(Object.keys(entries).sort()).toEqual(['assets/background.png', 'assets/source.svg', 'project.json'])
    expect(entries['assets/background.png']).toEqual(image.normalizedPng)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      recipe: { background: Record<string, unknown> }
    }
    expect(document.recipe.background).toMatchObject({
      kind: 'image',
      fit: 'contain',
      positionX: 0.5,
      positionY: -0.25,
      image: {
        name: 'Wide background',
        width,
        height,
        asset: { path: 'assets/background.png', mediaType: 'image/png', sha256: image.sha256 },
      },
    })
    const opened = await openIconProject(saved.bytes)
    expect(opened).toEqual({ mode: 'editable', project: input, fixtureDifferences: [] })

    const legacyDocument = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      schemaVersion: number
      recipe: { foreground: Record<string, unknown> }
      renderingBaselines?: unknown
      sourceOrigin?: unknown
      overrides?: unknown
    }
    legacyDocument.schemaVersion = 4
    delete legacyDocument.recipe.foreground.effect
    delete legacyDocument.renderingBaselines
    delete legacyDocument.sourceOrigin
    delete legacyDocument.overrides
    const migrated = await openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(legacyDocument)),
    }))
    expect(migrated).toEqual({ mode: 'editable', project: input, fixtureDifferences: [] })

    const invalidDocument = structuredClone(document)
    invalidDocument.recipe.background.fit = 'stretch'
    const invalid = packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(invalidDocument)),
    })
    await expect(openIconProject(invalid)).rejects.toMatchObject({ code: 'project.invalid-document' })

    const corrupt = packageZip({ ...entries, 'assets/background.png': new Uint8Array([1, 2, 3]) })
    await expect(openIconProject(corrupt)).rejects.toMatchObject({ code: 'project.asset-integrity' })
  })

  it('round-trips strict override nodes with distinct canonical assets and no binary aliases', async () => {
    const input = await projectWithOverrideImages()
    const saved = await saveIconProject(input)
    const entries = unpackZip(saved.bytes)
    const expectedPaths = [
      'assets/overrides/android/background.png',
      'assets/overrides/android/legacy/background.png',
      'assets/overrides/android/play-store/background.png',
      'assets/overrides/ios/background.png',
      'assets/overrides/ios/dark/background.png',
      'assets/overrides/ios/tinted/background.png',
      'assets/overrides/web/background.png',
      'assets/overrides/web/maskable/background.png',
    ]
    expect(Object.keys(entries).filter((path) => path.startsWith('assets/overrides/')).sort()).toEqual(expectedPaths)

    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      overrides: {
        android: {
          recipe: { background: { image: { asset: { path: string } } } }
          subconfigs: {
            monochrome: { recipe: { foreground: { trim: boolean } } }
            legacy: { shape: string; recipe: { background: { image: { asset: { path: string } } } } }
            playStore: { recipe: { background: { image: { asset: { path: string } } } } }
          }
        }
        ios: {
          recipe: { background: { image: { asset: { path: string } } } }
          appearances: {
            dark: { enabled: boolean; recipe: { background: { image: { asset: { path: string } } } } }
            tinted: { enabled: boolean; recipe: { background: { image: { asset: { path: string } } } } }
          }
        }
        web: {
          recipe: { background: { image: { asset: { path: string } } } }
          subconfigs: { maskable: { recipe: { background: { image: { asset: { path: string } } } } } }
        }
      }
    }
    expect([
      document.overrides.android.recipe.background.image.asset.path,
      document.overrides.android.subconfigs.legacy.recipe.background.image.asset.path,
      document.overrides.android.subconfigs.playStore.recipe.background.image.asset.path,
      document.overrides.ios.recipe.background.image.asset.path,
      document.overrides.ios.appearances.dark.recipe.background.image.asset.path,
      document.overrides.ios.appearances.tinted.recipe.background.image.asset.path,
      document.overrides.web.recipe.background.image.asset.path,
      document.overrides.web.subconfigs.maskable.recipe.background.image.asset.path,
    ].sort()).toEqual(expectedPaths)
    expect(document.overrides.android.subconfigs.monochrome.recipe.foreground.trim).toBe(true)
    expect(document.overrides.android.subconfigs.legacy.shape).toBe('squircle')
    expect(document.overrides.ios.appearances.dark.enabled).toBe(true)
    expect(document.overrides.ios.appearances.tinted.enabled).toBe(false)

    const opened = await openIconProject(saved.bytes)
    expect(opened).toEqual({ mode: 'editable', project: input, fixtureDifferences: [] })
    if (opened.mode !== 'editable') throw new Error('Expected an editable override project.')
    const inputImages = overrideImages(input)
    const reopenedImages = overrideImages(opened.project)
    for (let index = 0; index < reopenedImages.length; index += 1) {
      expect(reopenedImages[index]).not.toBe(inputImages[index])
      expect(reopenedImages[index].normalizedPng).not.toBe(inputImages[index].normalizedPng)
      expect(reopenedImages[index].rgba).not.toBe(inputImages[index].rgba)
      expect(reopenedImages[index].normalizedPng).toEqual(inputImages[index].normalizedPng)
    }
    expect(new Set(reopenedImages.map((image) => image.normalizedPng)).size).toBe(reopenedImages.length)
    expect(new Set(reopenedImages.map((image) => image.rgba)).size).toBe(reopenedImages.length)
  })

  it('rejects missing, wrongly routed, changed, and non-canonical override image assets', async () => {
    const saved = await saveIconProject(await projectWithOverrideImages())
    const entries = unpackZip(saved.bytes)
    const path = 'assets/overrides/ios/dark/background.png'

    const missingEntries = { ...entries }
    delete missingEntries[path]
    await expect(openIconProject(packageZip(missingEntries))).rejects.toMatchObject({ code: 'project.entry-set' })

    const wrongPathDocument = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      overrides: { ios: { appearances: { dark: { recipe: { background: { image: { asset: { path: string } } } } } } } }
    }
    wrongPathDocument.overrides.ios.appearances.dark.recipe.background.image.asset.path =
      'assets/overrides/ios/night/background.png'
    await expect(openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(wrongPathDocument)),
    }))).rejects.toMatchObject({ code: 'project.invalid-document' })

    await expect(openIconProject(packageZip({
      ...entries,
      [path]: new Uint8Array([1, 2, 3]),
    }))).rejects.toMatchObject({ code: 'project.asset-integrity' })

    const nonCanonicalBytes = new Uint8Array(entries[path].byteLength + 1)
    nonCanonicalBytes.set(entries[path])
    const nonCanonicalDocument = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      overrides: {
        ios: {
          appearances: {
            dark: { recipe: { background: { image: { asset: { byteLength: number; sha256: string } } } } }
          }
        }
      }
    }
    const nonCanonicalAsset = nonCanonicalDocument.overrides.ios.appearances.dark.recipe.background.image.asset
    nonCanonicalAsset.byteLength = nonCanonicalBytes.byteLength
    nonCanonicalAsset.sha256 = await sha256Hex(nonCanonicalBytes)
    await expect(openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(nonCanonicalDocument)),
      [path]: nonCanonicalBytes,
    }))).rejects.toMatchObject({ code: 'project.asset-normalization' })
  })

  it('validates override image hashes and canonical PNG bytes before saving', async () => {
    const hashMismatch = await projectWithOverrideImages()
    overrideImages(hashMismatch)[0].normalizedPng[0] ^= 0xff
    await expect(saveIconProject(hashMismatch)).rejects.toMatchObject({ code: 'project.background-integrity' })

    const base = await project()
    const image = await backgroundRaster()
    const nonCanonicalBytes = new Uint8Array(image.normalizedPng.byteLength + 1)
    nonCanonicalBytes.set(image.normalizedPng)
    const nonCanonicalImage = deepFreeze({
      ...image,
      normalizedPng: nonCanonicalBytes,
      sha256: await sha256Hex(nonCanonicalBytes),
    })
    const nonCanonicalProject = snapshotProject({
      ...base,
      overrides: {
        android: {
          recipe: {
            background: {
              kind: 'image',
              image: nonCanonicalImage,
              fit: 'cover',
              positionX: 0,
              positionY: 0,
            },
          },
        },
      },
    })
    await expect(saveIconProject(nonCanonicalProject)).rejects.toMatchObject({
      code: 'project.background-normalization',
    })
  })

  it('rejects unknown fields inside strict override nodes', async () => {
    const saved = await saveIconProject(await projectWithOverrideImages())
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      overrides: { android: { recipe: Record<string, unknown> } }
    }
    document.overrides.android.recipe.unknown = true
    await expect(openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
    }))).rejects.toMatchObject({ code: 'project.invalid-document' })
  })

  it('round-trips a recipe-only Legacy override without materializing the fixture default shape', async () => {
    const base = await project()
    const input = snapshotProject({
      ...base,
      overrides: {
        android: {
          subconfigs: {
            legacy: { recipe: { foreground: { scale: 0.9 } } },
          },
        },
      },
    })

    const saved = await saveIconProject(input)
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      overrides: { android: { subconfigs: { legacy: Record<string, unknown> } } }
    }
    expect(document.overrides.android.subconfigs.legacy).toEqual({
      recipe: { foreground: { scale: 0.9 } },
    })
    await expect(openIconProject(saved.bytes)).resolves.toEqual({
      mode: 'editable',
      project: input,
      fixtureDifferences: [],
    })
  })

  it('opens a future schema as read-only and exposes only safe embedded assets', async () => {
    const bytes = packageZip({
      'project.json': new TextEncoder().encode(JSON.stringify({ schemaVersion: 12, name: 'From the future', unknown: true })),
      'assets/source.svg': new TextEncoder().encode(svg),
      'assets/background.png': new Uint8Array([1, 2, 3]),
      'notes.txt': new TextEncoder().encode('not an asset'),
    })
    const opened = await openIconProject(bytes)
    expect(opened.mode).toBe('read-only')
    if (opened.mode !== 'read-only') throw new Error('Expected read-only project.')
    expect(opened.schemaVersion).toBe(12)
    expect(opened.name).toBe('From the future')
    expect(opened.reason).toBe('This project uses schema 12; this app supports schema 11.')
    expect(Object.keys(opened.assets).sort()).toEqual(['assets/background.png', 'assets/source.svg'])
    expect(Array.from(opened.assets['assets/source.svg'])).toEqual(Array.from(new TextEncoder().encode(svg)))
    expect(Object.isFrozen(deepFreeze(opened))).toBe(true)
  })

  it('rejects unknown fields in the current public schema', async () => {
    const saved = await saveIconProject(await project())
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as Record<string, unknown>
    document.unknown = true
    const changed = packageZip({ ...entries, 'project.json': new TextEncoder().encode(JSON.stringify(document)) })
    await expect(openIconProject(changed)).rejects.toMatchObject({ code: 'project.invalid-document' })
  })

  it.each([
    {
      label: 'an ungoverned target identity',
      mutate(document: Record<string, unknown>) {
        document.enabledTargets = ['android', 'desktop-linux']
      },
    },
    {
      label: 'a duplicate governed target identity',
      mutate(document: Record<string, unknown>) {
        document.enabledTargets = ['android', 'android']
      },
    },
    {
      label: 'forged Recipe Preset provenance',
      mutate(document: Record<string, unknown>) {
        document.appliedRecipePreset = {
          presetId: 'soft-depth',
          presetVersion: '1.2.0',
          presetFingerprint: 'not-a-sha256',
        }
      },
    },
  ])('rejects schema 10 tampering with $label', async ({ mutate }) => {
    const saved = await saveIconProject(await project())
    const entries = unpackZip(saved.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as Record<string, unknown>
    mutate(document)

    await expect(openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(document)),
    }))).rejects.toMatchObject({ code: 'project.invalid-document' })
  })

  it('round-trips a normalized raster work copy without embedding original bytes', async () => {
    const rgba = new Uint8ClampedArray([
      255, 0, 0, 255,
      0, 255, 0, 255,
      0, 0, 255, 255,
      255, 255, 255, 255,
    ])
    const inputBytes = encodeRgbaPng(2, 2, rgba)
    const source = await createRasterImporter(async () => ({ width: 2, height: 2, rgba })).importRaster({
      name: 'Raster.png',
      mediaType: 'image/png',
      bytes: inputBytes,
    })
    const input = createDefaultProject(source)
    const saved = await saveIconProject(input)
    const entries = unpackZip(saved.bytes)
    expect(Object.keys(entries).sort()).toEqual(['assets/source.png', 'project.json'])
    const opened = await openIconProject(saved.bytes)
    expect(opened.mode).toBe('editable')
    if (opened.mode !== 'editable') throw new Error('Expected editable raster project.')
    expect(opened.fixtureDifferences).toEqual([])
    expect(JSON.stringify(opened.project)).toBe(JSON.stringify(input))

    const invalidDocument = JSON.parse(new TextDecoder().decode(entries['project.json'])) as {
      sourceOrigin: SourceOrigin
    }
    invalidDocument.sourceOrigin = sampleOrigin(source)
    await expect(openIconProject(packageZip({
      ...entries,
      'project.json': new TextEncoder().encode(JSON.stringify(invalidDocument)),
    }))).rejects.toMatchObject({ code: 'project.invalid-document' })
  })
})
