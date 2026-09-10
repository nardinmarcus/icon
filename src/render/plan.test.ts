import { describe, expect, it } from 'vitest'
import { createDefaultProject, snapshotProject } from '../model/project'
import type { ImportedCatalog, ImportedRaster, ImportedSvg, ImportedText, ProjectDocument } from '../model/types'
import { resolveAndroidVectorEligibility } from '../platforms/android/eligibility'
import { findAlphaBounds } from '../import/alpha-bounds'
import { createRenderPlan, createRenderProject, type RenderProject } from './plan'
import { renderPlanPixels } from './raster'

function source(): ImportedSvg {
  return {
    kind: 'path-only-svg',
    name: 'Offset source',
    byteLength: 1,
    viewBox: { minX: 10, minY: 20, width: 100, height: 50 },
    paths: [{
      d: 'M10 20h100v50z',
      fill: { red: 255, green: 255, blue: 255, alpha: 255 },
      fillRule: 'nonzero',
      opacity: 1,
    }],
    filledBounds: { minX: 10, minY: 20, width: 100, height: 50 },
    normalizedSource: '<svg/>',
    sha256: 'a'.repeat(64),
  }
}

function raster(alphaPixels: readonly (readonly [number, number])[]): ImportedRaster {
  const width = 10
  const height = 8
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (const [x, y] of alphaPixels) rgba[(y * width + x) * 4 + 3] = 255
  return {
    kind: 'raster',
    name: 'Transparent raster',
    byteLength: 1,
    originalMediaType: 'image/png',
    width,
    height,
    rgba,
    alphaBounds: findAlphaBounds(rgba, width, height),
    normalizedPng: new Uint8Array([1]),
    sha256: 'b'.repeat(64),
  }
}

function wideBackground(): ImportedRaster {
  const width = 4
  const height = 2
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let index = 3; index < rgba.length; index += 4) rgba[index] = 255
  return {
    kind: 'raster',
    name: 'Wide background',
    byteLength: 1,
    originalMediaType: 'image/png',
    width,
    height,
    rgba,
    alphaBounds: { minX: 0, minY: 0, width, height },
    normalizedPng: new Uint8Array([1]),
    sha256: 'c'.repeat(64),
  }
}

function textSource(): ImportedText {
  const canonicalAsset = raster([[3, 2]])
  return {
    kind: 'text',
    name: 'A',
    intent: {
      text: 'A',
      letterSpacing: 0,
      font: { id: 'abeezee-regular', version: '1.003', fingerprint: `sha256-${'a'.repeat(64)}` },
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
  }
}

function catalogSource(): ImportedCatalog {
  const canonicalAsset = source()
  return {
    kind: 'catalog',
    name: 'Home',
    intent: {
      provider: 'material-symbols',
      collectionId: 'material-symbols',
      iconId: 'home',
      variant: 'filled',
      colorMode: 'monochrome',
      color: { red: 255, green: 255, blue: 255, alpha: 255 },
    },
    provenance: {
      collectionName: 'Material Symbols',
      nativeVariants: ['filled', 'outline', 'round'],
      registryId: 'material-symbols-400',
      registryVersion: '0.45.9',
      registryHash: `sha256-${'1'.repeat(64)}`,
      resolverId: 'icon-catalog-safe-svg-v1',
      resolverVersion: '1.0.0',
      resolverHash: `sha256-${'2'.repeat(64)}`,
      rawAssetSha256: 'd'.repeat(64),
      normalizedAssetSha256: canonicalAsset.sha256,
      author: 'Google',
      license: {
        status: 'known',
        spdxId: 'Apache-2.0',
        name: 'Apache License 2.0',
        url: 'https://www.apache.org/licenses/LICENSE-2.0',
        text: { status: 'unavailable' },
      },
      sourceUrl: 'https://fonts.google.com/icons',
      brand: false,
    },
    canonicalAsset,
    sha256: canonicalAsset.sha256,
  }
}

function renderProject(project: ProjectDocument): RenderProject {
  return createRenderProject(project.source, project.recipe)
}

describe('RenderPlan scene builder', () => {
  it('requires callers to resolve a project recipe explicitly before rendering', () => {
    type ProjectDocumentBypassesResolution = ProjectDocument extends RenderProject ? true : false
    const bypassesResolution: ProjectDocumentBypassesResolution = false

    expect(bypassesResolution).toBe(false)
  })

  it('derives one ordered background and foreground scene from the shared recipe', () => {
    const project = snapshotProject({
      ...createDefaultProject(source()),
      recipe: {
        background: { kind: 'solid', color: { red: 1, green: 2, blue: 3, alpha: 255 } },
        foreground: { scale: 0.5, positionX: 0, positionY: 0, padding: 0, trim: false, effect: 'none' },
      },
    })
    const plan = createRenderPlan(renderProject(project), { size: 200, safeZoneRatio: 0.8 })

    expect(plan.layers[0]).toMatchObject({
      kind: 'solid',
      role: 'background',
      color: { red: 1, green: 2, blue: 3, alpha: 255 },
    })
    expect(plan.layers[1]).toMatchObject({
      kind: 'source',
      role: 'foreground',
      monochrome: false,
      transform: { scale: 0.8, translateX: 52, translateY: 64 },
    })
    expect(Object.isFrozen(plan)).toBe(true)
    expect(Object.isFrozen(plan.layers)).toBe(true)
  })

  it('derives foreground-only monochrome and platform-neutral clip jobs without changing the project', () => {
    const project = createDefaultProject(source())
    const plan = createRenderPlan(renderProject(project), {
      size: 120,
      safeZoneRatio: 1,
      composition: 'foreground',
      monochrome: true,
      clip: { kind: 'circle', coverageSampleGrid: 4 },
    })

    expect(plan.layers).toHaveLength(1)
    expect(plan.layers[0]).toMatchObject({ kind: 'source', role: 'monochrome', monochrome: true })
    expect(plan.clip).toEqual({
      kind: 'circle',
      centerX: 60,
      centerY: 60,
      radius: 60,
      coverageSampleGrid: 4,
    })
    expect(project.recipe.foreground.scale).toBe(48 / 66)
  })

  it('resolves exponent-4 superellipse geometry and leaves square jobs unclipped', () => {
    const project = createDefaultProject(source())
    const square = createRenderPlan(renderProject(project), { size: 120, safeZoneRatio: 1 })
    const squircle = createRenderPlan(renderProject(project), {
      size: 120,
      safeZoneRatio: 1,
      clip: { kind: 'superellipse', exponent: 4, coverageSampleGrid: 4 },
    })

    expect(square.clip).toBeUndefined()
    expect(squircle.clip).toEqual({
      kind: 'superellipse',
      centerX: 60,
      centerY: 60,
      radiusX: 60,
      radiusY: 60,
      exponent: 4,
      coverageSampleGrid: 4,
    })
  })

  it('unwraps text exactly once so RenderPlan exposes only its canonical raster asset', () => {
    const source = textSource()
    const project = createDefaultProject(source, { kind: 'text' })
    const plan = createRenderPlan(renderProject(project), { size: 120, safeZoneRatio: 1, composition: 'foreground' })
    const layer = plan.layers[0]

    if (project.source.kind !== 'text') throw new Error('Expected a Text project source.')
    expect(layer).toMatchObject({ kind: 'source', source: project.source.canonicalAsset })
    if (!layer || layer.kind !== 'source') throw new Error('Expected a source layer.')
    expect(layer.source.kind).toBe('raster')
    expect(layer.source).toBe(project.source.canonicalAsset)
    expect(layer.source).not.toBe(source.canonicalAsset)
  })

  it('unwraps a Catalog Source once and retains vector eligibility for every downstream renderer', () => {
    const source = catalogSource()
    const project = createDefaultProject(source, { kind: 'catalog' })
    const resolved = renderProject(project)
    const plan = createRenderPlan(resolved, { size: 120, safeZoneRatio: 1, composition: 'foreground' })
    const layer = plan.layers[0]

    if (project.source.kind !== 'catalog') throw new Error('Expected a Catalog project source.')
    expect(layer).toMatchObject({ kind: 'source', source: project.source.canonicalAsset })
    expect(resolveAndroidVectorEligibility(resolved)).toMatchObject({
      foreground: 'eligible',
      monochrome: 'eligible',
    })
  })

  it('resolves one effect plan for color while keeping monochrome effect-free', () => {
    const base = createDefaultProject(source())
    const project = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        foreground: { ...base.recipe.foreground, effect: 'drop-shadow' },
      },
    })
    const color = createRenderPlan(renderProject(project), { size: 100, safeZoneRatio: 1, composition: 'foreground' }).layers[0]
    const monochrome = createRenderPlan(renderProject(project), {
      size: 100,
      safeZoneRatio: 1,
      composition: 'foreground',
      monochrome: true,
    }).layers[0]

    expect(color).toMatchObject({
      kind: 'source',
      role: 'foreground',
      effect: { kind: 'drop-shadow', offsetX: 3, offsetY: 5, blurRadius: 4 },
    })
    expect(monochrome).toMatchObject({ kind: 'source', role: 'monochrome', effect: undefined })
  })

  it('rejects an oversized effect workspace before allocating a canvas', () => {
    const base = createDefaultProject(source())
    const project = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        foreground: { ...base.recipe.foreground, effect: 'score' },
      },
    })
    const plan = createRenderPlan(renderProject(project), { size: 1025, safeZoneRatio: 1 })
    expect(() => renderPlanPixels(plan)).toThrow('workspace exceeds 1048576 pixels')
  })

  it('resolves one platform-neutral linear gradient axis in viewport coordinates', () => {
    const base = createDefaultProject(source())
    const project = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        background: {
          kind: 'linear-gradient',
          startColor: { red: 255, green: 0, blue: 0, alpha: 255 },
          endColor: { red: 0, green: 0, blue: 255, alpha: 255 },
          angleDegrees: 45,
        },
      },
    })

    const plan = createRenderPlan(renderProject(project), { size: 100, safeZoneRatio: 1, composition: 'background' })
    const layer = plan.layers[0]
    expect(layer).toMatchObject({
      kind: 'linear-gradient',
      role: 'background',
      startColor: project.recipe.background.kind === 'linear-gradient' ? project.recipe.background.startColor : undefined,
      endColor: project.recipe.background.kind === 'linear-gradient' ? project.recipe.background.endColor : undefined,
    })
    if (!layer || layer.kind !== 'linear-gradient') throw new Error('Expected a linear gradient layer.')
    expect(layer.startX).toBeCloseTo(0, 12)
    expect(layer.startY).toBeCloseTo(0, 12)
    expect(layer.endX).toBeCloseTo(100, 12)
    expect(layer.endY).toBeCloseTo(100, 12)
  })

  it('resolves cover and contain background image alignment once in RenderPlan', () => {
    const base = createDefaultProject(source())
    const planFor = (fit: 'cover' | 'contain', positionX: number, positionY: number) => createRenderPlan(
      renderProject(snapshotProject({
        ...base,
        recipe: {
          ...base.recipe,
          background: { kind: 'image', image: wideBackground(), fit, positionX, positionY },
        },
      })),
      { size: 100, safeZoneRatio: 1, composition: 'background' },
    ).layers[0]

    expect(planFor('cover', 0, 0)).toMatchObject({
      kind: 'image',
      role: 'background',
      transform: { scale: 50, translateX: -50, translateY: 0 },
    })
    expect(planFor('cover', -1, 0)).toMatchObject({ transform: { translateX: 0 } })
    expect(planFor('cover', 1, 0)).toMatchObject({ transform: { translateX: -100 } })
    expect(planFor('contain', 0, 0)).toMatchObject({
      transform: { scale: 25, translateX: 0, translateY: 25 },
    })
    expect(planFor('contain', 0, -1)).toMatchObject({ transform: { translateY: 0 } })
    expect(planFor('contain', 0, 1)).toMatchObject({ transform: { translateY: 50 } })
  })

  it('rejects invalid background image fit and normalized position', () => {
    const base = createDefaultProject(source())
    const invalidPosition = {
      ...base,
      recipe: {
        ...base.recipe,
        background: { kind: 'image', image: wideBackground(), fit: 'cover', positionX: 2, positionY: 0 },
      },
    } as ProjectDocument
    expect(() => createRenderPlan(renderProject(invalidPosition), { size: 100, safeZoneRatio: 1 })).toThrow('normalized values')

    const invalidFit = {
      ...invalidPosition,
      recipe: {
        ...invalidPosition.recipe,
        background: { ...invalidPosition.recipe.background, positionX: 0, fit: 'stretch' },
      },
    } as unknown as ProjectDocument
    expect(() => createRenderPlan(renderProject(invalidFit), { size: 100, safeZoneRatio: 1 })).toThrow('cover or contain')
  })

  it('applies padding before scale and normalized position after fitting the source', () => {
    const base = createDefaultProject(source())
    const project = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        foreground: {
          scale: 1,
          positionX: 0.5,
          positionY: -0.5,
          padding: 0.1,
          trim: false,
          effect: 'none',
        },
      },
    })
    const plan = createRenderPlan(renderProject(project), { size: 200, safeZoneRatio: 0.8, composition: 'foreground' })
    const layer = plan.layers[0]
    if (layer?.kind !== 'source') throw new Error('Expected a source layer.')
    expect(layer.transform.scale).toBeCloseTo(1.28)
    expect(layer.transform.translateX).toBeCloseTo(63.2)
    expect(layer.transform.translateY).toBeCloseTo(2.4)
  })

  it('rejects invalid target job geometry before a backend allocates a canvas', () => {
    const project = createDefaultProject(source())
    expect(() => createRenderPlan(renderProject(project), { size: 0, safeZoneRatio: 1 })).toThrow('Render size')
    expect(() => createRenderPlan(renderProject(project), { size: 100.5, safeZoneRatio: 1 })).toThrow('integer')
    expect(() => createRenderPlan(renderProject(project), { size: 100, safeZoneRatio: Number.NaN })).toThrow('Safe-zone ratio')
  })

  it('trims raster work copies from the half-open non-zero alpha bounds', () => {
    const pixels: Array<readonly [number, number]> = []
    for (let y = 1; y <= 6; y += 1) {
      for (let x = 2; x <= 5; x += 1) pixels.push([x, y])
    }
    const base = createDefaultProject(raster(pixels))
    const project = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        foreground: { ...base.recipe.foreground, scale: 1, trim: true },
      },
    })
    const plan = createRenderPlan(renderProject(project), { size: 120, safeZoneRatio: 1, composition: 'foreground' })
    const layer = plan.layers[0]
    if (layer?.kind !== 'source') throw new Error('Expected a source layer.')

    expect(layer.transform).toEqual({ scale: 20, translateX: -20, translateY: -20 })
  })

  it('uses canonical path bounds and rejects empty Trim before backend rendering', () => {
    const empty = createDefaultProject(raster([]))
    const emptyTrim = snapshotProject({
      ...empty,
      recipe: { ...empty.recipe, foreground: { ...empty.recipe.foreground, trim: true } },
    })
    expect(() => createRenderPlan(renderProject(emptyTrim), { size: 100, safeZoneRatio: 1 })).toThrow('non-zero alpha')

    const vector = createDefaultProject(source())
    const vectorTrim = snapshotProject({
      ...vector,
      recipe: { ...vector.recipe, foreground: { ...vector.recipe.foreground, scale: 1, trim: true } },
    })
    const plan = createRenderPlan(renderProject(vectorTrim), { size: 100, safeZoneRatio: 1, composition: 'foreground' })
    expect(plan.layers[0]).toMatchObject({
      kind: 'source',
      transform: { scale: 1, translateX: -10, translateY: 5 },
    })

    const emptyVector = snapshotProject({
      ...vector,
      source: { ...source(), filledBounds: undefined },
    })
    const emptyVectorTrim = snapshotProject({
      ...emptyVector,
      recipe: { ...emptyVector.recipe, foreground: { ...emptyVector.recipe.foreground, trim: true } },
    })
    expect(() => createRenderPlan(renderProject(emptyVectorTrim), { size: 100, safeZoneRatio: 1 })).toThrow('visible filled region')
  })

  it('keeps Trim framing identical when fill covers a canonical fractional-origin viewport', () => {
    const canonicalSource: ImportedSvg = {
      ...source(),
      viewBox: {
        minX: 316_693_013.0978876,
        minY: 0,
        width: 26.122701628651797,
        height: 10,
      },
      paths: [{ ...source().paths[0], d: 'M316693024 0H316693056V10H316693024Z' }],
      filledBounds: { minX: 316_693_024, minY: 0, width: 32, height: 10 },
    }
    const base = createDefaultProject(canonicalSource)
    const planFor = (trim: boolean) => createRenderPlan(createRenderProject(
      canonicalSource,
      { ...base.recipe, foreground: { ...base.recipe.foreground, trim } },
    ), { size: 108, safeZoneRatio: 66 / 108, composition: 'foreground' })
    const untrimmed = planFor(false).layers[0]
    const trimmed = planFor(true).layers[0]
    if (untrimmed?.kind !== 'source' || trimmed?.kind !== 'source') throw new Error('Expected source layers.')

    expect(untrimmed.transform).toEqual(trimmed.transform)
  })
})
