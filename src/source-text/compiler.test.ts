/// <reference types="node" />

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Font, Glyph } from 'opentype.js/dist/opentype.mjs'
import { describe, expect, it } from 'vitest'
import registryData from '../../fixtures/source-text/font-registry.v2.json'
import { sha256Hex } from '../export/artifact'
import { sourceTextCatalog, type LoadedSourceTextFont, type SourceTextFontSummary } from './catalog'
import { createSourceTextCompiler, type CanonicalOutlineCommand, type SourceTextRasterPlan } from './compiler'

function visiblePixels(plan: SourceTextRasterPlan): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(plan.width * plan.height * 4)
  const offset = (512 * plan.width + 512) * 4
  pixels.set([255, 255, 255, 255], offset)
  return pixels
}

function glyph(index: number): Glyph {
  return {
    index,
    advanceWidth: 110,
    path: {
      commands: [
        { type: 'M', x: 0, y: 0 },
        { type: 'L', x: 100, y: 0 },
        { type: 'L', x: 100, y: 100 },
        { type: 'L', x: 0, y: 100 },
        { type: 'Z' },
      ],
    },
    getBoundingBox: () => ({ x1: 0, y1: 0, x2: 100, y2: 100 }),
  }
}

function fakeLoadedFont(): LoadedSourceTextFont {
  const glyphs: Record<string, Glyph> = { A: glyph(1), V: glyph(2) }
  const font: Font = {
    names: {},
    unitsPerEm: 1000,
    charToGlyphIndex: (character) => (glyphs[character] ?? glyph(3)).index,
    charToGlyph: (character) => glyphs[character] ?? glyph(3),
    getKerningValue: (left, right) => left.index === 1 && right.index === 2 ? -10 : 0,
  }
  return Object.freeze({
    summary: Object.freeze({
      id: 'fake',
      family: 'Fake',
      style: 'Regular' as const,
      version: '1.0',
      fingerprint: 'a'.repeat(64),
      byteLength: 1,
      copyright: 'Test',
      license: 'OFL-1.1' as const,
    }),
    font,
    bytes: new Uint8Array([1]),
  })
}

async function loadFixtureFont(_url: string, summary: SourceTextFontSummary): Promise<Uint8Array> {
  const assetPath = registryData.fonts.find((font) => font.id === summary.id)?.assetPath
  if (!assetPath) throw new Error(`Missing fixture font: ${summary.id}`)
  return new Uint8Array(await readFile(resolve('fixtures/source-text', assetPath)))
}

describe('sourceTextCompiler', () => {
  it('lays out cmap glyphs manually with advance and kerning, then fits the visible outline', async () => {
    let captured: SourceTextRasterPlan | undefined
    const compiler = createSourceTextCompiler({
      loadFont: async () => fakeLoadedFont(),
      rasterize: (plan) => {
        captured = plan
        return visiblePixels(plan)
      },
    })
    const source = await compiler.compile({ text: 'AV', fontId: 'fake' })

    expect(captured).toMatchObject({ width: 1024, height: 1024, colorSpace: 'srgb', fill: '#ffffffff' })
    expect(captured?.commands.slice(0, 6)).toEqual([
      { type: 'M', x: 96, y: 720 },
      { type: 'L', x: 512, y: 720 },
      { type: 'L', x: 512, y: 304 },
      { type: 'L', x: 96, y: 304 },
      { type: 'Z' },
      { type: 'M', x: 512, y: 720 },
    ])
    expect(source).toMatchObject({
      kind: 'text',
      name: 'AV',
      intent: { text: 'AV', letterSpacing: 0, font: { id: 'fake', version: '1.0', fingerprint: 'a'.repeat(64) } },
      canonicalAsset: {
        kind: 'raster',
        width: 1024,
        height: 1024,
        originalMediaType: 'image/png',
        alphaBounds: { minX: 512, minY: 512, width: 1, height: 1 },
      },
    })
    expect(source.sha256).toBe(source.canonicalAsset.sha256)
    await expect(sha256Hex(source.canonicalAsset.normalizedPng)).resolves.toBe(source.sha256)
    expect(source).not.toHaveProperty('outlineSha')
  })

  it('compiles an actual pinned TTF through cmap and glyph outline commands', async () => {
    let commandCount = 0
    const compiler = createSourceTextCompiler({
      loadFont: (id) => sourceTextCatalog.load(id, { loadFontBytes: loadFixtureFont }),
      rasterize: (plan) => {
        commandCount = plan.commands.length
        return visiblePixels(plan)
      },
    })
    const source = await compiler.compile({ text: 'Icon12', fontId: 'abeezee' })
    expect(commandCount).toBeGreaterThan(10)
    expect(source.intent.font).toEqual({
      id: 'abeezee',
      version: '1.003',
      fingerprint: registryData.fonts[0].sha256,
    })
    expect(source.compilation).toEqual({
      registryId: 'source-text-fonts',
      registryVersion: '2.0.0',
      registryHash: registryData.fixtureHash,
      rendererId: 'source-text-renderer',
      rendererVersion: '1.1.0',
      rendererHash: 'sha256-69675c5942257325043c972e9084c8dce63c4a5211e3d3daf89f3ddc2cb5fb2a',
    })
  })

  it('accepts representative CJK, kana, and combining text through the registered CJK font', async () => {
    const compiler = createSourceTextCompiler({
      loadFont: (id) => sourceTextCatalog.load(id, { loadFontBytes: loadFixtureFont }),
      rasterize: visiblePixels,
    })
    await expect(compiler.compile({ text: '中文字ABC', fontId: 'noto-sans-sc-regular' }))
      .resolves.toMatchObject({ name: '中文字ABC', intent: { letterSpacing: 0 } })
    await expect(compiler.compile({ text: '文字あ', fontId: 'noto-sans-kr-regular' }))
      .resolves.toMatchObject({ name: '文字あ' })
    await expect(compiler.compile({ text: 'é', fontId: 'noto-sans-sc-regular' }))
      .resolves.toMatchObject({ name: 'é' })
  })

  it('rejects unsupported glyphs from the selected font without replacing error state', async () => {
    const compiler = createSourceTextCompiler({
      loadFont: (id) => sourceTextCatalog.load(id, { loadFontBytes: loadFixtureFont }),
      rasterize: visiblePixels,
    })
    // ZCOOL KuaiLe covers only GB2312-class Han: Greek fails closed per font.
    await expect(compiler.compile({ text: '中文字', fontId: 'zcool-kuaile-regular' })).resolves.toMatchObject({ name: '中文字' })
    await expect(compiler.compile({ text: 'Ω', fontId: 'zcool-kuaile-regular' })).rejects.toMatchObject({
      code: 'source-text.missing-glyph',
    })
    // Hangul has exactly one governing font.
    await expect(compiler.compile({ text: '가', fontId: 'noto-sans-kr-regular' })).resolves.toMatchObject({ name: '가' })
    await expect(compiler.compile({ text: '가', fontId: 'noto-sans-sc-regular' })).rejects.toMatchObject({
      code: 'source-text.missing-glyph',
    })
  })

  it('applies governed letter spacing deterministically and rejects ungoverned values', async () => {
    const capturedPlans: SourceTextRasterPlan[] = []
    const compiler = createSourceTextCompiler({
      loadFont: async () => fakeLoadedFont(),
      rasterize: (plan) => {
        capturedPlans.push(plan)
        return visiblePixels(plan)
      },
    })
    const spaced = await compiler.compile({ text: 'AV', fontId: 'fake', letterSpacing: 0.1 })
    const compact = await compiler.compile({ text: 'AV', fontId: 'fake' })
    expect(spaced.intent.letterSpacing).toBe(0.1)
    expect(compact.intent.letterSpacing).toBe(0)
    // Deterministic: identical inputs produce identical bytes.
    await expect(compiler.compile({ text: 'AV', fontId: 'fake', letterSpacing: 0.1 }))
      .resolves.toMatchObject({ sha256: spaced.sha256 })
    await expect(compiler.compile({ text: 'AV', fontId: 'fake', letterSpacing: 0.07 }))
      .rejects.toMatchObject({ code: 'source-text.invalid-letter-spacing' })
    // The first glyph keeps its position; governed letter spacing shifts only later glyphs.
    const xOf = (command: CanonicalOutlineCommand): number => ('x' in command ? command.x : Number.NaN)
    const [spacedPlan, compactPlan] = capturedPlans
    expect(xOf(spacedPlan.commands[0])).toBe(xOf(compactPlan.commands[0]))
    expect(xOf(spacedPlan.commands[5])).toBeGreaterThan(xOf(compactPlan.commands[5]))
  })

  it('reuses one verified font load across successive drafts in the same session', async () => {
    let fontLoads = 0
    const compiler = createSourceTextCompiler({
      loadFont: async () => {
        fontLoads += 1
        return fakeLoadedFont()
      },
      rasterize: visiblePixels,
    })

    await expect(compiler.compile({ text: 'A', fontId: 'fake' })).resolves.toMatchObject({ intent: { text: 'A' } })
    await expect(compiler.compile({ text: 'V', fontId: 'fake' })).resolves.toMatchObject({ intent: { text: 'V' } })
    expect(fontLoads).toBe(1)
  })

  it('evicts a failed font load so the next draft can retry', async () => {
    let fontLoads = 0
    const compiler = createSourceTextCompiler({
      loadFont: async () => {
        fontLoads += 1
        if (fontLoads === 1) throw new Error('temporary font failure')
        return fakeLoadedFont()
      },
      rasterize: visiblePixels,
    })

    await expect(compiler.compile({ text: 'A', fontId: 'fake' })).rejects.toThrow('temporary font failure')
    await expect(compiler.compile({ text: 'V', fontId: 'fake' })).resolves.toMatchObject({ intent: { text: 'V' } })
    expect(fontLoads).toBe(2)
  })

  it('uses latest-wins semantics for overlapping injected font loads', async () => {
    const releases: Array<() => void> = []
    const compiler = createSourceTextCompiler({
      loadFont: async () => {
        await new Promise<void>((resolvePromise) => releases.push(resolvePromise))
        return fakeLoadedFont()
      },
      rasterize: visiblePixels,
    })
    const first = compiler.compile({ text: 'A', fontId: 'fake-slow' })
    const second = compiler.compile({ text: 'V', fontId: 'fake-fast' })
    await Promise.resolve()
    releases[1]()
    await expect(second).resolves.toMatchObject({ intent: { text: 'V' } })
    releases[0]()
    await expect(first).rejects.toMatchObject({ code: 'source-text.superseded' })
  })

  it('rejects rasterizer failures, invalid lengths, and transparent output atomically', async () => {
    const failure = createSourceTextCompiler({
      loadFont: async () => fakeLoadedFont(),
      rasterize: async () => { throw new Error('renderer failed') },
    })
    await expect(failure.compile({ text: 'A', fontId: 'fake' })).rejects.toThrow('renderer failed')

    const wrongSize = createSourceTextCompiler({
      loadFont: async () => fakeLoadedFont(),
      rasterize: () => new Uint8ClampedArray(4),
    })
    await expect(wrongSize.compile({ text: 'A', fontId: 'fake' })).rejects.toMatchObject({ code: 'source-text.raster-size' })

    const transparent = createSourceTextCompiler({
      loadFont: async () => fakeLoadedFont(),
      rasterize: (plan) => new Uint8ClampedArray(plan.width * plan.height * 4),
    })
    await expect(transparent.compile({ text: 'A', fontId: 'fake' })).rejects.toMatchObject({ code: 'source-text.empty-raster' })
  })
})
