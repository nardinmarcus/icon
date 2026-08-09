/// <reference types="node" />

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Font, Glyph } from 'opentype.js/dist/opentype.mjs'
import { describe, expect, it, vi } from 'vitest'
import registryData from '../../fixtures/source-text/font-registry.v1.json'
import { sourceTextCatalog } from './catalog'

const { parseFont } = vi.hoisted(() => ({ parseFont: vi.fn() }))

vi.mock('opentype.js/dist/opentype.mjs', () => ({ parse: parseFont }))

const registeredFont = registryData.fonts[0]

async function loadRegisteredFontBytes(): Promise<Uint8Array> {
  return new Uint8Array(await readFile(resolve('fixtures/source-text', registeredFont.assetPath)))
}

function fakeFont(missingCodePoints: ReadonlySet<number> = new Set()) {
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
        fontFamily: { en: registeredFont.family },
        fontSubfamily: { en: registeredFont.style },
        postScriptName: { en: registeredFont.postScriptName },
        version: { en: registeredFont.versionString },
      },
    },
    unitsPerEm: registeredFont.unitsPerEm,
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

    const missingA = fakeFont(new Set([0x41, 0x5a]))
    parseFont.mockReturnValueOnce(missingA.font)
    await expect(sourceTextCatalog.load(registeredFont.id, {
      loadFontBytes: loadRegisteredFontBytes,
    })).rejects.toMatchObject({
      code: 'source-text.integrity',
      details: { issues: [`${registeredFont.id}: cmap is missing U+0041.`] },
    })
    expect(missingA.charToGlyphIndex).toHaveBeenCalledTimes(34)
    expect(missingA.charToGlyphIndex).toHaveBeenLastCalledWith('A')
    expect(missingA.charToGlyphIndex).not.toHaveBeenCalledWith('Z')
    expect(missingA.charToGlyph).not.toHaveBeenCalled()
  })
})
