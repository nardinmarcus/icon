/// <reference types="node" />

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Font, Glyph } from 'opentype.js/dist/opentype.mjs'
import { describe, expect, it, vi } from 'vitest'
import registryData from '../../fixtures/source-text/font-registry.v2.json'
import { sourceTextCatalog } from './catalog'

const { parseFont } = vi.hoisted(() => ({ parseFont: vi.fn() }))

vi.mock('opentype.js/dist/opentype.mjs', () => ({ parse: parseFont }))

const registeredFont = registryData.fonts[0]

async function loadRegisteredFontBytes(): Promise<Uint8Array> {
  return new Uint8Array(await readFile(resolve('fixtures/source-text', registeredFont.assetPath)))
}

function fakeFont(entry = registeredFont, missingCodePoints: ReadonlySet<number> = new Set()) {
  const charToGlyphIndex = vi.fn((character: string) => {
    const codePoint = character.codePointAt(0)
    return codePoint !== undefined && missingCodePoints.has(codePoint) ? 0 : 1
  })
  const charToGlyph = vi.fn((): Glyph => {
    throw new Error('Coverage must not materialize a glyph.')
  })
  const font: Font = {
    names: {
      windows: {
        fontFamily: { en: entry.family },
        fontSubfamily: { en: entry.style },
        postScriptName: { en: entry.postScriptName },
        version: { en: entry.versionString },
      },
    },
    unitsPerEm: entry.unitsPerEm,
    charToGlyphIndex,
    charToGlyph,
    getKerningValue: () => 0,
  }
  return { font, charToGlyphIndex, charToGlyph }
}

describe('source text catalog coverage', () => {
  it('checks complete declared coverage and stops at the first missing code point without materializing glyphs', async () => {
    const complete = fakeFont()
    parseFont.mockReturnValueOnce(complete.font)
    await expect(sourceTextCatalog.load(registeredFont.id, {
      loadFontBytes: loadRegisteredFontBytes,
    })).resolves.toMatchObject({ summary: { id: registeredFont.id } })
    expect(complete.charToGlyphIndex).toHaveBeenCalledTimes(95)
    expect(complete.charToGlyphIndex).toHaveBeenNthCalledWith(1, ' ')
    expect(complete.charToGlyphIndex).toHaveBeenLastCalledWith('~')
    expect(complete.charToGlyph).not.toHaveBeenCalled()

    const missingA = fakeFont(registeredFont, new Set([0x41, 0x5a]))
    parseFont.mockReturnValueOnce(missingA.font)
    await expect(sourceTextCatalog.load(registeredFont.id, {
      loadFontBytes: loadRegisteredFontBytes,
    })).rejects.toMatchObject({
      code: 'source-text.integrity',
      details: { issues: [`${registeredFont.id}: cmap is missing advertised U+0041.`] },
    })
    expect(missingA.charToGlyphIndex).toHaveBeenCalledTimes(34)
    expect(missingA.charToGlyphIndex).toHaveBeenLastCalledWith('A')
    expect(missingA.charToGlyphIndex).not.toHaveBeenCalledWith('Z')
    expect(missingA.charToGlyph).not.toHaveBeenCalled()
  })

  it('verifies advertised Han coverage claims by exact count over the claimed range', async () => {
    const zcool = registryData.fonts.find((font) => font.id === 'zcool-kuaile-regular')!
    const claim = zcool.coverage.claims[0]
    expect(claim).toMatchObject({ script: 'Han', codePoints: 6766 })

    function advertisementFont(hanCodePoints: number) {
      const advertised = new Set<number>(
        zcool.coverage.ranges.flatMap(({ start, end }) =>
          Array.from({ length: end - start + 1 }, (_, offset) => start + offset),
        ),
      )
      for (let index = 0; index < hanCodePoints; index += 1) advertised.add(claim.range.start + index)
      // fakeFont treats anything outside `advertised` as a missing glyph.
      return fakeFont(zcool, { has: (codePoint: number) => !advertised.has(codePoint) } as ReadonlySet<number>)
    }

    async function loadZcoolBytes(): Promise<Uint8Array> {
      return new Uint8Array(await readFile(resolve('fixtures/source-text', zcool.assetPath)))
    }

    // Exact advertised Han count passes the claim check.
    const exact = advertisementFont(claim.codePoints)
    parseFont.mockReturnValueOnce(exact.font)
    await expect(sourceTextCatalog.load(zcool.id, { loadFontBytes: loadZcoolBytes }))
      .resolves.toMatchObject({ summary: { id: zcool.id } })
    // 95 ASCII range checks plus one index check per code point in the claimed Han range.
    expect(exact.charToGlyphIndex).toHaveBeenCalledTimes(95 + (claim.range.end - claim.range.start + 1))
    expect(exact.charToGlyph).not.toHaveBeenCalled()

    // One advertised Han glyph short fails closed.
    const short = advertisementFont(claim.codePoints - 1)
    parseFont.mockReturnValueOnce(short.font)
    await expect(sourceTextCatalog.load(zcool.id, { loadFontBytes: loadZcoolBytes }))
      .rejects.toMatchObject({
        code: 'source-text.integrity',
        details: { issues: [`${zcool.id}: Han coverage claim does not match the font (expected 6766, found 6765).`] },
      })
  })
})
