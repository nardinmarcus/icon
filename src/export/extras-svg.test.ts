// @vitest-environment jsdom

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { IconError } from '../core/IconError'
import { quantizePathAlpha } from '../model/path-paint'
import { canonicalSvgViewportEdges } from '../model/svg-viewport'
import type {
  Color,
  GeometryBounds,
  ImportedCatalog,
  ImportedPath,
  ImportedRaster,
  ImportedSafeSvg,
  ImportedSource,
  ImportedSvg,
  ImportedText,
  ProjectDocument,
  SourceOrigin,
  ViewBox,
} from '../model/types'
import { createRenderPlan, createRenderProject } from '../render/plan'
import { sha256Hex } from './artifact'
import { encodeRgbaPng } from './png'
import {
  extrasSvgEligibilityDeclaration,
  extrasSvgSerializerDeclaration,
  resolveExtrasSvgEligibility,
  serializeExtrasSvg,
} from './extras-svg'

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const clipId = 'extras-svg-source-viewport-v1'
const eligibilityContract =
  'resolved-shared-project:path-only-or-catalog-path-only:solid-background:no-pixel-effects:bounded-trim:no-android-reuse-v1'
const serializerContract =
  'path-only-typed-plan:solid-background:canonical-viewport-clip:rgba8-alpha-quantized:fixed-viewbox:utf8:no-live-or-external-resources-v1'

const defaultViewBox: ViewBox = { minX: 0, minY: 0, width: 24, height: 24 }
const defaultPaths: readonly ImportedPath[] = [{
  d: 'M 2 3 H 22 V 21 H 2 Z',
  fill: { red: 17, green: 34, blue: 51, alpha: 255 },
  fillRule: 'nonzero',
  opacity: 1,
}]
const defaultFilledBounds: GeometryBounds = { minX: 2, minY: 3, width: 20, height: 18 }

const expectedR01Svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><clipPath id="extras-svg-source-viewport-v1"><rect x="0" y="0" width="24" height="24"/></clipPath></defs><rect x="0" y="0" width="512" height="512" fill="#010203ff"/><g clip-path="url(#extras-svg-source-viewport-v1)" transform="matrix(21.333333333333332 0 0 21.333333333333332 0 0)"><path d="M 2 3 H 22 V 21 H 2 Z" fill="#112233ff" fill-rule="nonzero"/></g></svg>\n'

function numberText(value: number): string {
  return String(Object.is(value, -0) ? 0 : value)
}

function colorHex(color: Color): string {
  return `#${[color.red, color.green, color.blue, color.alpha]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`
}

function escapeXmlAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function canonicalPathSource(viewBox: ViewBox, paths: readonly ImportedPath[]): string {
  const viewBoxText = [viewBox.minX, viewBox.minY, viewBox.width, viewBox.height].map(numberText).join(' ')
  const pathText = paths.map((path) => (
    `<path d="${escapeXmlAttribute(path.d)}" fill="${colorHex(path.fill)}" fill-rule="${path.fillRule}" opacity="${numberText(path.opacity)}"/>`
  )).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBoxText}">${pathText}</svg>`
}

async function pathSource(input: Readonly<{
  name?: string
  viewBox?: ViewBox
  paths?: readonly ImportedPath[]
  filledBounds?: GeometryBounds | null
}> = {}): Promise<ImportedSvg> {
  const viewBox = input.viewBox ?? defaultViewBox
  const paths = input.paths ?? defaultPaths
  const normalizedSource = canonicalPathSource(viewBox, paths)
  return {
    kind: 'path-only-svg',
    name: input.name ?? 'Phase A source',
    byteLength: encoder.encode(normalizedSource).byteLength,
    viewBox,
    paths,
    filledBounds: input.filledBounds === null ? undefined : input.filledBounds ?? defaultFilledBounds,
    normalizedSource,
    sha256: await sha256Hex(encoder.encode(normalizedSource)),
  }
}

async function rasterSource(name = 'Raster source'): Promise<ImportedRaster> {
  const rgba = new Uint8ClampedArray([17, 34, 51, 255])
  const normalizedPng = encodeRgbaPng(1, 1, rgba)
  return {
    kind: 'raster',
    name,
    byteLength: normalizedPng.byteLength,
    originalMediaType: 'image/png',
    width: 1,
    height: 1,
    rgba,
    alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
    normalizedPng,
    sha256: await sha256Hex(normalizedPng),
  }
}

async function safeSvgSource(): Promise<ImportedSafeSvg> {
  const normalizedSource = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g><path d="M 0 0 H 1 V 1 Z"/></g></svg>'
  const rgba = new Uint8ClampedArray([17, 34, 51, 255])
  return {
    kind: 'safe-svg',
    name: 'Safe SVG source',
    byteLength: encoder.encode(normalizedSource).byteLength,
    viewBox: { minX: 0, minY: 0, width: 1, height: 1 },
    elementCount: 3,
    width: 1,
    height: 1,
    normalizedSource,
    rgba,
    alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
    normalizedPng: encodeRgbaPng(1, 1, rgba),
    sha256: await sha256Hex(encoder.encode(normalizedSource)),
  }
}

async function textSource(): Promise<ImportedText> {
  const canonicalAsset = await rasterSource('Rendered text')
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

function catalogSource(canonicalAsset: ImportedSvg | ImportedSafeSvg): ImportedCatalog {
  return {
    kind: 'catalog',
    name: 'Catalog home',
    intent: {
      provider: 'material-symbols',
      collectionId: 'material-symbols',
      iconId: 'home',
      variant: 'filled',
      colorMode: 'monochrome',
      color: { red: 17, green: 34, blue: 51, alpha: 255 },
    },
    provenance: {
      collectionName: 'Material Symbols',
      nativeVariants: ['filled', 'outline'],
      registryId: 'material-symbols-400',
      registryVersion: '0.45.9',
      registryHash: `sha256-${'1'.repeat(64)}`,
      resolverId: 'icon-catalog-safe-svg-v1',
      resolverVersion: '1.0.0',
      resolverHash: `sha256-${'2'.repeat(64)}`,
      rawAssetSha256: '3'.repeat(64),
      normalizedAssetSha256: canonicalAsset.sha256,
      author: 'Google',
      license: { status: 'unavailable', text: { status: 'unavailable' } },
      sourceUrl: 'https://fonts.google.com/icons',
      brand: false,
    },
    canonicalAsset,
    sha256: canonicalAsset.sha256,
  }
}

function projectFor(source: ImportedSource, sourceOrigin: SourceOrigin = { kind: 'upload' }): ProjectDocument {
  return {
    schemaVersion: 11,
    name: 'Phase A SVG project',
    enabledTargets: ['android'],
    source,
    sourceOrigin,
    recipe: {
      background: { kind: 'solid', color: { red: 1, green: 2, blue: 3, alpha: 255 } },
      foreground: { scale: 1, positionX: 0, positionY: 0, padding: 0, trim: false, effect: 'none' },
    },
    overrides: {},
  }
}

function withForeground(
  project: ProjectDocument,
  foreground: Partial<ProjectDocument['recipe']['foreground']>,
): ProjectDocument {
  return {
    ...project,
    recipe: {
      ...project.recipe,
      foreground: { ...project.recipe.foreground, ...foreground },
    },
  }
}

function withBackground(
  project: ProjectDocument,
  background: ProjectDocument['recipe']['background'],
): ProjectDocument {
  return { ...project, recipe: { ...project.recipe, background } }
}

async function eligiblePlan(project: ProjectDocument) {
  const result = await resolveExtrasSvgEligibility(project)
  expect(result.status).toBe('eligible')
  if (result.status !== 'eligible') throw new Error(`Expected eligible SVG project, received ${result.reason.code}.`)
  return result.plan
}

async function serializeProject(project: ProjectDocument) {
  return serializeExtrasSvg(await eligiblePlan(project))
}

async function expectExtrasError(project: ProjectDocument): Promise<void> {
  let caught: unknown
  try {
    await resolveExtrasSvgEligibility(project)
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(IconError)
  if (!(caught instanceof IconError)) return
  expect(caught.code).toMatch(/^extras\.svg\./)
}

function expectedMatrix(project: ProjectDocument): string {
  const renderPlan = createRenderPlan(createRenderProject(project.source, project.recipe), {
    size: 512,
    safeZoneRatio: 1,
  })
  const sourceLayer = renderPlan.layers.find((layer) => layer.kind === 'source')
  if (!sourceLayer || sourceLayer.kind !== 'source') throw new Error('Expected a RenderPlan source layer.')
  const { scale, translateX, translateY } = sourceLayer.transform
  return `matrix(${numberText(scale)} 0 0 ${numberText(scale)} ${numberText(translateX)} ${numberText(translateY)})`
}

describe('Extras SVG Phase A eligibility and canonical serializer', () => {
  it('[R01] serializes one direct path-only project to the selected exact canonical bytes', async () => {
    const source = await pathSource()
    const artifact = await serializeProject(projectFor(source))

    expect(decoder.decode(artifact.bytes)).toBe(expectedR01Svg)
    expect(artifact).toMatchObject({
      format: 'svg',
      mediaType: 'image/svg+xml',
      byteLength: encoder.encode(expectedR01Svg).byteLength,
      provenance: {
        sourceKind: 'path-only-svg',
        sourceOrigin: 'upload',
        sourceIdentity: `sha256-${source.sha256}`,
      },
    })
  })

  it('[R02] closes Catalog wrapper, canonical asset, and normalized public provenance identities', async () => {
    const canonicalAsset = await pathSource()
    const source = catalogSource(canonicalAsset)
    const artifact = await serializeProject(projectFor(source, { kind: 'catalog' }))

    expect(artifact.provenance).toMatchObject({
      sourceKind: 'catalog-path-only-svg',
      sourceOrigin: 'catalog',
      sourceIdentity: `sha256-${canonicalAsset.sha256}`,
      catalog: {
        provider: 'material-symbols',
        collectionId: 'material-symbols',
        iconId: 'home',
        variant: 'filled',
        registryId: 'material-symbols-400',
        registryVersion: '0.45.9',
        registryHash: `sha256-${'1'.repeat(64)}`,
        resolverId: 'icon-catalog-safe-svg-v1',
        resolverVersion: '1.0.0',
        resolverHash: `sha256-${'2'.repeat(64)}`,
        rawAssetSha256: `sha256-${'3'.repeat(64)}`,
        normalizedAssetSha256: `sha256-${canonicalAsset.sha256}`,
      },
    })
  })

  it('[R03] keeps valid trimmed and untrimmed transforms aligned with the canonical RenderPlan', async () => {
    const source = await pathSource()
    const untrimmed = projectFor(source)
    const trimmed = withForeground(untrimmed, { trim: true })
    const [untrimmedSvg, trimmedSvg] = await Promise.all([
      serializeProject(untrimmed).then((artifact) => decoder.decode(artifact.bytes)),
      serializeProject(trimmed).then((artifact) => decoder.decode(artifact.bytes)),
    ])

    expect(untrimmedSvg).toContain(`transform="${expectedMatrix(untrimmed)}"`)
    expect(trimmedSvg).toContain(`transform="${expectedMatrix(trimmed)}"`)
    expect(untrimmedSvg).toContain(`<clipPath id="${clipId}">`)
    expect(trimmedSvg).toContain(`<clipPath id="${clipId}">`)
    expect(trimmedSvg).not.toBe(untrimmedSvg)
  })

  it('[R04] returns exact primary source reasons for raster, Text, Safe SVG, and Catalog Safe SVG', async () => {
    const safeSvg = await safeSvgSource()
    const cases = [
      [projectFor(await rasterSource()), 'extras.svg.source-raster'],
      [projectFor(await textSource(), { kind: 'text' }), 'extras.svg.source-text-raster'],
      [projectFor(safeSvg), 'extras.svg.source-safe-svg-unproven'],
      [projectFor(catalogSource(safeSvg), { kind: 'catalog' }), 'extras.svg.source-safe-svg-unproven'],
    ] as const

    for (const [project, code] of cases) {
      await expect(resolveExtrasSvgEligibility(project)).resolves.toMatchObject({
        status: 'ineligible',
        reason: { code, message: expect.any(String) },
      })
    }
  })

  it('[R05-R06] rejects image, gradient, and every foreground effect without producing bytes', async () => {
    const base = projectFor(await pathSource())
    const backgroundImage = await rasterSource('Background image')
    const cases = [
      [withBackground(base, { kind: 'image', image: backgroundImage, fit: 'cover', positionX: 0, positionY: 0 }), 'extras.svg.background-image'],
      [withBackground(base, {
        kind: 'linear-gradient',
        startColor: { red: 0, green: 0, blue: 0, alpha: 255 },
        endColor: { red: 255, green: 255, blue: 255, alpha: 255 },
        angleDegrees: 45,
      }), 'extras.svg.background-gradient-unproven'],
      ...(['drop-shadow', 'cast-shadow', 'score'] as const).map((effect) => [
        withForeground(base, { effect }),
        'extras.svg.foreground-effect',
      ] as const),
    ] as const

    for (const [project, code] of cases) {
      const result = await resolveExtrasSvgEligibility(project)
      expect(result).toMatchObject({ status: 'ineligible', reason: { code } })
      expect(result).not.toHaveProperty('bytes')
    }
  })

  it('[R07] applies integrity-first validation and the frozen product-reason precedence', async () => {
    const vector = projectFor(await pathSource())
    const image = await rasterSource('Background image')
    const imageBackground = { kind: 'image', image, fit: 'cover', positionX: 0, positionY: 0 } as const
    const gradientBackground = {
      kind: 'linear-gradient',
      startColor: { red: 0, green: 0, blue: 0, alpha: 255 },
      endColor: { red: 255, green: 255, blue: 255, alpha: 255 },
      angleDegrees: 45,
    } as const
    const cases = [
      [withForeground(withBackground(projectFor(await rasterSource()), imageBackground), { effect: 'score' }), 'extras.svg.source-raster'],
      [withForeground(withBackground(vector, imageBackground), { effect: 'score' }), 'extras.svg.background-image'],
      [withForeground(withBackground(vector, gradientBackground), { effect: 'score' }), 'extras.svg.background-gradient-unproven'],
    ] as const

    for (const [project, code] of cases) {
      await expect(resolveExtrasSvgEligibility(project)).resolves.toMatchObject({
        status: 'ineligible',
        reason: { code },
      })
    }
  })

  it('[R08-R10] fails closed on direct hash closure drift and adversarial normalized source text', async () => {
    const source = await pathSource()
    const maliciousFragments = [
      '<script>alert(1)</script>',
      '<image href="data:image/png;base64,AA=="/>',
      '<path href="https://example.com/external.svg#p"/>',
      '<path onload="alert(1)" style="fill:red"/>',
      '<animate attributeName="x"/>',
      '<foreignObject/>',
    ]
    const corrupted = [
      { ...source, sha256: 'f'.repeat(64) },
      ...maliciousFragments.map((fragment) => ({
        ...source,
        normalizedSource: source.normalizedSource.replace('</svg>', `${fragment}</svg>`),
      })),
    ]

    for (const candidate of corrupted) await expectExtrasError(projectFor(candidate))
  })

  it('[R09] fails closed on Catalog wrapper, canonical, provenance, and source-origin drift', async () => {
    const canonicalAsset = await pathSource()
    const source = catalogSource(canonicalAsset)
    const cases: readonly ProjectDocument[] = [
      projectFor({ ...source, sha256: 'f'.repeat(64) }, { kind: 'catalog' }),
      projectFor({
        ...source,
        provenance: { ...source.provenance, normalizedAssetSha256: 'e'.repeat(64) },
      }, { kind: 'catalog' }),
      projectFor({
        ...source,
        canonicalAsset: { ...canonicalAsset, sha256: 'd'.repeat(64) },
      }, { kind: 'catalog' }),
      projectFor(source, { kind: 'upload' }),
    ]

    for (const project of cases) await expectExtrasError(project)
  })

  it('[R11] rejects malformed vector structure, numeric recipe drift, invalid color, and invalid trim', async () => {
    const invalidCases: readonly (readonly [string, () => Promise<ProjectDocument>])[] = [
      ['path data', async () => projectFor(await pathSource({
        paths: [{ ...defaultPaths[0], d: 'M 0 0 R 1 1' }],
      }))],
      ['viewBox', async () => projectFor(await pathSource({
        viewBox: { minX: 0, minY: 0, width: 0, height: 24 },
      }))],
      ['fill alpha', async () => projectFor(await pathSource({
        paths: [{ ...defaultPaths[0], fill: { ...defaultPaths[0].fill, alpha: 256 } }],
      }))],
      ['opacity', async () => projectFor(await pathSource({
        paths: [{ ...defaultPaths[0], opacity: 2 }],
      }))],
      ['fill rule', async () => projectFor(await pathSource({
        paths: [{ ...defaultPaths[0], fillRule: 'inherit' } as unknown as ImportedPath],
      }))],
      ['foreground scale', async () => withForeground(projectFor(await pathSource()), { scale: Number.NaN })],
      ['render transform arithmetic overflow', async () => withForeground(
        projectFor(await pathSource()),
        { scale: Number.MAX_VALUE },
      )],
      ['background channel', async () => withBackground(projectFor(await pathSource()), {
        kind: 'solid',
        color: { red: -1, green: 2, blue: 3, alpha: 255 },
      })],
      ['missing trim bounds', async () => withForeground(projectFor(await pathSource({ filledBounds: null })), { trim: true })],
      ['outside trim bounds', async () => withForeground(projectFor(await pathSource({
        filledBounds: { minX: -1, minY: 0, width: 25, height: 24 },
      })), { trim: true })],
      ['unknown source', async () => projectFor({ kind: 'future-vector' } as unknown as ImportedSource)],
    ]

    for (const [, createProject] of invalidCases) await expectExtrasError(await createProject())

    const canonicalAsset = await pathSource({
      paths: defaultPaths.map((path) => ({ ...path, fill: { ...path.fill } })),
    })
    const binaryAsset = await safeSvgSource()
    const catalog = catalogSource(canonicalAsset)
    const unknownAsset = {
      ...canonicalAsset,
      kind: 'future-catalog-asset',
      rgba: binaryAsset.rgba,
      normalizedPng: binaryAsset.normalizedPng,
    }
    const unknownCatalog = {
      ...catalog,
      canonicalAsset: unknownAsset as unknown as ImportedCatalog['canonicalAsset'],
    }
    const callerPaths = unknownAsset.paths
    const callerFill = callerPaths[0].fill
    const callerVariants = unknownCatalog.provenance.nativeVariants
    const callerRgba = unknownAsset.rgba
    const callerPng = unknownAsset.normalizedPng
    const sourceBytesBefore = encoder.encode(unknownAsset.normalizedSource)
    const rgbaBefore = Uint8ClampedArray.from(callerRgba)
    const pngBefore = Uint8Array.from(callerPng)

    await expectExtrasError(projectFor(unknownCatalog, { kind: 'catalog' }))

    expect(unknownCatalog.canonicalAsset).toBe(unknownAsset)
    expect(unknownAsset.paths).toBe(callerPaths)
    expect(callerPaths[0].fill).toBe(callerFill)
    expect(unknownCatalog.provenance.nativeVariants).toBe(callerVariants)
    expect(unknownAsset.rgba).toBe(callerRgba)
    expect(unknownAsset.normalizedPng).toBe(callerPng)
    expect(encoder.encode(unknownAsset.normalizedSource)).toEqual(sourceBytesBefore)
    expect(callerRgba).toEqual(rgbaBefore)
    expect(callerPng).toEqual(pngBefore)
    expect([
      unknownCatalog,
      unknownAsset,
      callerPaths,
      callerFill,
      callerVariants,
      callerRgba,
      callerPng,
    ].every((value) => !Object.isFrozen(value))).toBe(true)

    ;(callerPaths as ImportedPath[]).push({ ...callerPaths[0], fill: { ...callerFill } })
    ;(callerFill as { red: number }).red = 255
    ;(callerVariants as string[]).push('sharp')
    callerRgba[0] = 255
    callerPng[0] ^= 0xff

    expect(callerPaths).toHaveLength(2)
    expect(callerFill.red).toBe(255)
    expect(callerVariants).toContain('sharp')
    expect(callerRgba[0]).toBe(255)
    expect(callerPng[0]).toBe(pngBefore[0] ^ 0xff)
  })

  it('[R12,R13,R14] canonicalizes viewport numbers, preserves path order, and emits one quantized RGBA fill', async () => {
    const paths: readonly ImportedPath[] = [
      {
        d: 'M -10.5 -5.25 H 0 V 0 Z',
        fill: { red: 17, green: 34, blue: 51, alpha: 128 },
        fillRule: 'evenodd',
        opacity: 0.5,
      },
      {
        d: 'M 0 0 H 10 V 5 Z',
        fill: { red: 68, green: 85, blue: 102, alpha: 255 },
        fillRule: 'nonzero',
        opacity: 1,
      },
    ]
    const viewBox = { minX: -10.5, minY: -5.25, width: 20.5, height: 10.25 }
    const source = await pathSource({
      name: `source-${clipId}-<&"`,
      viewBox,
      paths,
      filledBounds: { minX: -10.5, minY: -5.25, width: 20.5, height: 10.25 },
    })
    const svg = decoder.decode((await serializeProject(projectFor(source))).bytes)
    const edges = canonicalSvgViewportEdges(viewBox)
    const expectedClip = `<rect x="${numberText(edges.left)}" y="${numberText(edges.top)}" width="${numberText(edges.right - edges.left)}" height="${numberText(edges.bottom - edges.top)}"/>`
    const firstPath = `<path d="${paths[0].d}" fill="#112233${quantizePathAlpha(128, 0.5).toString(16).padStart(2, '0')}" fill-rule="evenodd"/>`
    const secondPath = `<path d="${paths[1].d}" fill="#445566ff" fill-rule="nonzero"/>`

    expect(svg).toContain(expectedClip)
    expect(svg.indexOf(firstPath)).toBeGreaterThan(-1)
    expect(svg.indexOf(secondPath)).toBeGreaterThan(svg.indexOf(firstPath))
    expect(svg).not.toContain('opacity=')
    expect(svg).not.toContain(source.name)

    const negativeZeroSource = await pathSource({
      viewBox: { minX: -0, minY: -0, width: 24, height: 24 },
    })
    const negativeZeroSvg = decoder.decode((await serializeProject(projectFor(negativeZeroSource))).bytes)
    expect(negativeZeroSvg).not.toMatch(/(?:^|[=" ])-0(?:[ "<]|$)/)
  })

  it('[R15,R18] repeats exact bytes and identities while closing the selected byte contract', async () => {
    const source = await pathSource()
    const project = projectFor(source)
    const plan = await eligiblePlan(project)
    const first = await serializeExtrasSvg(plan)
    const second = await serializeExtrasSvg(plan)
    const svg = decoder.decode(first.bytes)

    expect(first.bytes).not.toBe(second.bytes)
    expect(first.bytes).toEqual(second.bytes)
    expect(first.sha256).toBe(second.sha256)
    expect(first.artifactIdentity).toBe(second.artifactIdentity)
    expect(first.sha256).toBe(`sha256-${await sha256Hex(first.bytes)}`)
    expect(first.byteLength).toBe(first.bytes.byteLength)
    expect(first.byteLength).toBe(encoder.encode(svg).byteLength)
    expect(first.artifactIdentity).toMatch(/^sha256-[a-f0-9]{64}$/)
    expect(first.eligibilityIdentity.hash).toMatch(/^sha256-[a-f0-9]{64}$/)
    expect(first.serializerIdentity.hash).toMatch(/^sha256-[a-f0-9]{64}$/)
    expect(first.provenance.sourceIdentity).toBe(`sha256-${source.sha256}`)
    expect(first.bytes.slice(0, 3)).not.toEqual(new Uint8Array([0xef, 0xbb, 0xbf]))
    expect(svg.startsWith('<?xml')).toBe(false)
    expect(svg.endsWith('\n')).toBe(true)
    expect(svg.endsWith('\n\n')).toBe(false)
    expect(extrasSvgEligibilityDeclaration).toEqual({
      id: 'icon-extras-svg-eligibility',
      version: '1.0.0',
      contract: eligibilityContract,
    })
    expect(extrasSvgSerializerDeclaration).toEqual({
      id: 'icon-extras-svg-serializer',
      version: '1.0.0',
      contract: serializerContract,
    })
  })

  it('[R16] isolates the opaque plan from later project, collection, and binary-array mutation', async () => {
    const source = await pathSource()
    const overrideImage = await rasterSource('Mutable target override')
    const project: ProjectDocument = {
      ...projectFor(source),
      overrides: {
        android: {
          recipe: {
            background: { kind: 'image', image: overrideImage, fit: 'cover', positionX: 0, positionY: 0 },
          },
        },
      },
    }
    const plan = await eligiblePlan(project)
    const before = await serializeExtrasSvg(plan)

    ;(project as { name: string }).name = 'Mutated name'
    ;(project.enabledTargets as string[]).push('ios')
    ;(source.paths[0].fill as { red: number }).red = 255
    overrideImage.rgba[0] = 255
    overrideImage.normalizedPng[0] = 0

    const after = await serializeExtrasSvg(plan)
    expect(after.bytes).toEqual(before.bytes)
    expect(after.artifactIdentity).toBe(before.artifactIdentity)
    expect(after.provenance).toEqual(before.provenance)
  })

  it('[R17] keeps target metadata out of bytes while binding it into project and artifact identities', async () => {
    const source = await pathSource()
    const base = projectFor(source)
    const renamed = { ...base, name: 'Renamed project', enabledTargets: ['ios'] as const }
    const overridden: ProjectDocument = {
      ...base,
      overrides: { android: { recipe: { foreground: { scale: 0.75 } } } },
    }
    const artifacts = await Promise.all([base, renamed, overridden].map(serializeProject))

    expect(artifacts[1].bytes).toEqual(artifacts[0].bytes)
    expect(artifacts[2].bytes).toEqual(artifacts[0].bytes)
    expect(new Set(artifacts.map((artifact) => artifact.provenance.projectIdentity)).size).toBe(3)
    expect(new Set(artifacts.map((artifact) => artifact.artifactIdentity)).size).toBe(3)
  })

  it('[R19] parses to the fixed closed element set with only one serializer-owned local URL', async () => {
    const svg = decoder.decode((await serializeProject(projectFor(await pathSource()))).bytes)
    const document = new DOMParser().parseFromString(svg, 'image/svg+xml')
    const elements = [...document.querySelectorAll('*')]
    const attributeValues = elements.flatMap((element) => [...element.attributes].map((attribute) => ({
      name: attribute.name,
      value: attribute.value,
    })))

    expect(document.querySelector('parsererror')).toBeNull()
    expect(elements.map((element) => element.localName)).toEqual(['svg', 'defs', 'clipPath', 'rect', 'rect', 'g', 'path'])
    expect(document.querySelectorAll(`clipPath#${clipId}`)).toHaveLength(1)
    expect(attributeValues.filter(({ value }) => value.includes('url('))).toEqual([{
      name: 'clip-path',
      value: `url(#${clipId})`,
    }])
    expect(attributeValues.some(({ name }) => ['href', 'src', 'style'].includes(name) || name.startsWith('on'))).toBe(false)
    expect(document.querySelector('script,image,foreignObject,animate,animateTransform,set,use')).toBeNull()
  })

  it('[R20] keeps Extras SVG declarations and implementation independent of Android authority', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/export/extras-svg.ts'), 'utf8')

    expect(eligibilityContract).toContain('no-android-reuse-v1')
    expect(source).not.toMatch(/platforms\/android|VectorDrawable|resolveAndroidVectorEligibility|serialize(?:Foreground|Background)Vector/)
  })
})
