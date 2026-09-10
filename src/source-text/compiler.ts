import type { Font, Glyph, PathCommand } from 'opentype.js/dist/opentype.mjs'
import { IconError } from '../core/IconError'
import { deepFreeze } from '../core/freeze'
import { sha256Hex } from '../export/artifact'
import { encodeRgbaPng } from '../export/png'
import { findAlphaBounds } from '../import/alpha-bounds'
import type { ImportedText } from '../model/types'
import { sourceTextCatalog, sourceTextRenderer, type LoadedSourceTextFont } from './catalog'
import { assertGraphemesHaveRegisteredGlyphs, normalizeGraphemePolicyText } from './graphemes'

export type SourceTextCompileInput = Readonly<{
  text: string
  fontId: string
  letterSpacing?: number
}>

export type CanonicalOutlineCommand =
  | Readonly<{ type: 'M' | 'L'; x: number; y: number }>
  | Readonly<{ type: 'Q'; x1: number; y1: number; x: number; y: number }>
  | Readonly<{ type: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }>
  | Readonly<{ type: 'Z' }>

export type SourceTextRasterPlan = Readonly<{
  width: 1024
  height: 1024
  colorSpace: 'srgb'
  fill: '#ffffffff'
  commands: readonly CanonicalOutlineCommand[]
}>

export type SourceTextCompilerDependencies = Readonly<{
  loadFont?: (fontId: string) => Promise<LoadedSourceTextFont>
  rasterize?: (plan: SourceTextRasterPlan) => Uint8ClampedArray | Promise<Uint8ClampedArray>
}>

type PositionedCommand = Readonly<{ command: PathCommand; offsetX: number }>
type Bounds = { minX: number; minY: number; maxX: number; maxY: number }

function assertFinite(value: number, description: string): number {
  if (!Number.isFinite(value)) throw new IconError('source-text.invalid-outline', `Font contains a non-finite ${description}.`)
  return value
}

function advanceWidth(glyph: Glyph): number {
  const width = glyph.advanceWidth
  if (width === undefined || !Number.isFinite(width) || width < 0) {
    throw new IconError('source-text.invalid-advance', 'Font contains an invalid glyph advance width.')
  }
  return width
}

function positionGlyphs(font: Font, text: string, spacingUnits: number): Readonly<{ commands: PositionedCommand[]; bounds: Bounds }> {
  const commands: PositionedCommand[] = []
  const bounds: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  let cursorX = 0
  let previous: Glyph | undefined

  const characters = Array.from(text)
  for (const [index, character] of characters.entries()) {
    const glyph = font.charToGlyph(character)
    if (glyph.index === 0) {
      throw new IconError('source-text.missing-glyph', `Selected font does not contain ${character}.`)
    }
    if (previous) cursorX += assertFinite(font.getKerningValue(previous, glyph), 'kerning value')
    if (glyph.path.commands.length > 0) {
      const box = glyph.getBoundingBox()
      bounds.minX = Math.min(bounds.minX, assertFinite(box.x1, 'glyph bound') + cursorX)
      bounds.minY = Math.min(bounds.minY, assertFinite(box.y1, 'glyph bound'))
      bounds.maxX = Math.max(bounds.maxX, assertFinite(box.x2, 'glyph bound') + cursorX)
      bounds.maxY = Math.max(bounds.maxY, assertFinite(box.y2, 'glyph bound'))
      for (const command of glyph.path.commands) commands.push({ command, offsetX: cursorX })
    }
    cursorX += advanceWidth(glyph)
    if (index < characters.length - 1) cursorX += spacingUnits
    previous = glyph
  }

  if (commands.length === 0 || !Number.isFinite(bounds.minX) || bounds.maxX <= bounds.minX || bounds.maxY <= bounds.minY) {
    throw new IconError('source-text.empty-outline', 'Text does not produce a visible font outline.')
  }
  return { commands, bounds }
}

function rounded(value: number): number {
  return Number(value.toFixed(sourceTextRenderer.outline.coordinateDecimals))
}

function canonicalCommands(font: Font, text: string, spacingUnits: number): readonly CanonicalOutlineCommand[] {
  const positioned = positionGlyphs(font, text, spacingUnits)
  const { width, height, padding } = sourceTextRenderer.canvas
  const availableWidth = width - padding * 2
  const availableHeight = height - padding * 2
  const sourceWidth = positioned.bounds.maxX - positioned.bounds.minX
  const sourceHeight = positioned.bounds.maxY - positioned.bounds.minY
  const scale = Math.min(availableWidth / sourceWidth, availableHeight / sourceHeight)
  const left = padding + (availableWidth - sourceWidth * scale) / 2
  const top = padding + (availableHeight - sourceHeight * scale) / 2
  const x = (value: number, offsetX: number) => rounded(left + (assertFinite(value, 'outline coordinate') + offsetX - positioned.bounds.minX) * scale)
  const y = (value: number) => rounded(top + (positioned.bounds.maxY - assertFinite(value, 'outline coordinate')) * scale)

  return deepFreeze(positioned.commands.map(({ command, offsetX }): CanonicalOutlineCommand => {
    switch (command.type) {
      case 'M':
      case 'L':
        return { type: command.type, x: x(command.x, offsetX), y: y(command.y) }
      case 'Q':
        return { type: 'Q', x1: x(command.x1, offsetX), y1: y(command.y1), x: x(command.x, offsetX), y: y(command.y) }
      case 'C':
        return {
          type: 'C',
          x1: x(command.x1, offsetX),
          y1: y(command.y1),
          x2: x(command.x2, offsetX),
          y2: y(command.y2),
          x: x(command.x, offsetX),
          y: y(command.y),
        }
      case 'Z':
        return { type: 'Z' }
    }
  }))
}

function defaultRasterize(plan: SourceTextRasterPlan): Uint8ClampedArray {
  const canvas = document.createElement('canvas')
  canvas.width = plan.width
  canvas.height = plan.height
  const context = canvas.getContext('2d', { colorSpace: plan.colorSpace, willReadFrequently: true })
  if (!context) throw new IconError('source-text.canvas', 'Canvas 2D rendering is unavailable.')
  context.clearRect(0, 0, plan.width, plan.height)
  context.beginPath()
  for (const command of plan.commands) {
    switch (command.type) {
      case 'M': context.moveTo(command.x, command.y); break
      case 'L': context.lineTo(command.x, command.y); break
      case 'Q': context.quadraticCurveTo(command.x1, command.y1, command.x, command.y); break
      case 'C': context.bezierCurveTo(command.x1, command.y1, command.x2, command.y2, command.x, command.y); break
      case 'Z': context.closePath(); break
    }
  }
  context.fillStyle = plan.fill
  context.fill('nonzero')
  return new Uint8ClampedArray(context.getImageData(0, 0, plan.width, plan.height, { colorSpace: plan.colorSpace }).data)
}

export function createSourceTextCompiler(dependencies: SourceTextCompilerDependencies = {}) {
  let latestRequest = 0
  const loadFont = dependencies.loadFont ?? ((fontId: string) => sourceTextCatalog.load(fontId))
  const fontLoads = new Map<string, Promise<LoadedSourceTextFont>>()
  const rasterize = dependencies.rasterize ?? defaultRasterize

  function loadFontOnce(fontId: string): Promise<LoadedSourceTextFont> {
    const cached = fontLoads.get(fontId)
    if (cached) return cached
    const pending = Promise.resolve().then(() => loadFont(fontId))
    fontLoads.set(fontId, pending)
    void pending.catch(() => {
      if (fontLoads.get(fontId) === pending) fontLoads.delete(fontId)
    })
    return pending
  }

  return deepFreeze({
    async compile(input: SourceTextCompileInput): Promise<ImportedText> {
      const request = ++latestRequest
      const text = normalizeGraphemePolicyText(input.text)
      const loaded = await loadFontOnce(input.fontId)
      const letterSpacing = input.letterSpacing ?? sourceTextRenderer.layout.letterSpacing.default
      if (!sourceTextRenderer.layout.letterSpacing.values.includes(letterSpacing)) {
        throw new IconError('source-text.invalid-letter-spacing', 'Letter spacing must be one of the governed values.', {
          letterSpacing,
        })
      }
      assertGraphemesHaveRegisteredGlyphs(text, {
        hasRegisteredGlyph: (scalar) => loaded.font.charToGlyphIndex(scalar) !== 0,
      })
      const plan: SourceTextRasterPlan = deepFreeze({
        width: sourceTextRenderer.canvas.width,
        height: sourceTextRenderer.canvas.height,
        colorSpace: sourceTextRenderer.canvas.colorSpace,
        fill: sourceTextRenderer.canvas.fill,
        commands: canonicalCommands(loaded.font, text, letterSpacing * loaded.font.unitsPerEm),
      })
      const pixels = Uint8ClampedArray.from(await rasterize(plan))
      if (pixels.byteLength !== plan.width * plan.height * 4) {
        throw new IconError('source-text.raster-size', 'Text rasterizer returned an invalid RGBA byte count.')
      }
      const alphaBounds = findAlphaBounds(pixels, plan.width, plan.height)
      if (!alphaBounds) throw new IconError('source-text.empty-raster', 'Text rasterizer returned no visible pixels.')
      const normalizedPng = encodeRgbaPng(plan.width, plan.height, pixels)
      const sha256 = await sha256Hex(normalizedPng)
      if (request !== latestRequest) {
        throw new IconError('source-text.superseded', 'Text compilation was superseded by a newer request.')
      }
      return deepFreeze({
        kind: 'text',
        name: text,
        intent: {
          text,
          letterSpacing,
          font: {
            id: loaded.summary.id,
            version: loaded.summary.version,
            fingerprint: loaded.summary.fingerprint,
          },
        },
        compilation: {
          registryId: sourceTextCatalog.fixture.fixtureId,
          registryVersion: sourceTextCatalog.fixture.fixtureVersion,
          registryHash: sourceTextCatalog.fixture.fixtureHash,
          rendererId: sourceTextRenderer.fixtureId,
          rendererVersion: sourceTextRenderer.fixtureVersion,
          rendererHash: sourceTextRenderer.fixtureHash,
        },
        canonicalAsset: {
          kind: 'raster',
          name: text,
          byteLength: normalizedPng.byteLength,
          originalMediaType: 'image/png',
          width: plan.width,
          height: plan.height,
          rgba: pixels,
          alphaBounds,
          normalizedPng,
          sha256,
        },
        sha256,
      })
    },
  })
}

export const sourceTextCompiler = createSourceTextCompiler()
