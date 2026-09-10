import { describe, expect, it, vi } from 'vitest'
import policy from '../../fixtures/source-text/grapheme-policy.v1.json'
import {
  assertGraphemesHaveRegisteredGlyphs,
  countGraphemeClusters,
  normalizeGraphemePolicyText,
  normalizeGraphemeSourceText,
} from './graphemes'

describe('normalizeGraphemeSourceText Unicode 17 B1 policy', () => {
  it('binds the project-owned conservative allowlist to the frozen Unicode authority', () => {
    expect(policy).toMatchObject({
      schemaVersion: 1,
      fixtureVersion: '1.1.0',
      checkedAt: '2026-09-10',
      unicodeVersion: '17.0.0',
      uax29Revision: 47,
      sources: {
        unicodeScriptProperty: {
          sourceUrl: 'https://www.unicode.org/Public/17.0.0/ucd/Scripts.txt',
          documentVersion: 'Scripts-17.0.0.txt',
          sha256: '9f5e50d3abaee7d6ce09480f325c706f485ae3240912527e651954d2d6b035bf',
        },
        unicodeTextSegmentation: {
          sourceUrl: 'https://www.unicode.org/reports/tr29/tr29-47.html',
          documentVersion: 'Revision 47',
          sha256: '130d4e0d3f9da41bf9ad84bf580b3b92edc83886457cbc5a53b432761fd2c6ed',
        },
        segmentationDependency: {
          package: 'unicode-segmenter',
          version: '0.17.3',
          sourceTag: 'unicode-segmenter@0.17.3',
          sourceCommit: 'd9d3c4ea8a95c70b0a124b71e45e4eb93228808f',
        },
      },
      normalization: 'NFC',
      graphemeClusterBounds: { minimum: 1, maximum: 12 },
      scriptPolicy: {
        id: 'unicode17-b1-conservative-script-allowlist',
        mode: 'allowlist',
        unknownScripts: 'reject',
        actualFontBoundShaping: 'deferred',
      },
    })
    expect(policy.scriptPolicy.allowedScripts).toEqual([
      'Common',
      'Latin',
      'Greek',
      'Cyrillic',
      'Han',
      'Hiragana',
      'Katakana',
      'Bopomofo',
      'Hangul',
    ])
  })

  it.each(policy.acceptedScriptVectors)('accepts $label', ({ input, normalized }) => {
    const hasRegisteredGlyph = vi.fn((scalar: string) => scalar === normalized)

    expect(normalizeGraphemeSourceText(input, { hasRegisteredGlyph })).toBe(normalized)
    expect(hasRegisteredGlyph).toHaveBeenCalledOnce()
    expect(hasRegisteredGlyph).toHaveBeenCalledWith(normalized)
  })

  it('accepts Greek final sigma U+03C2 at the conservative Greek boundary', () => {
    const hasRegisteredGlyph = vi.fn(() => true)

    expect(normalizeGraphemeSourceText('\u03c2', { hasRegisteredGlyph })).toBe('\u03c2')
    expect(hasRegisteredGlyph).toHaveBeenCalledOnce()
    expect(hasRegisteredGlyph).toHaveBeenCalledWith('\u03c2')
  })

  it.each([
    { label: 'one EGC', input: 'A', expectedCalls: 1 },
    { label: 'twelve EGCs', input: 'A'.repeat(12), expectedCalls: 12 },
  ])('accepts the $label boundary', ({ input, expectedCalls }) => {
    const hasRegisteredGlyph = vi.fn(() => true)

    expect(normalizeGraphemeSourceText(input, { hasRegisteredGlyph })).toBe(input)
    expect(hasRegisteredGlyph).toHaveBeenCalledTimes(expectedCalls)
  })

  it('rejects thirteen EGCs before registered glyph lookup', () => {
    const hasRegisteredGlyph = vi.fn(() => true)

    expect(() => normalizeGraphemeSourceText('A'.repeat(13), { hasRegisteredGlyph })).toThrow(
      expect.objectContaining({ code: 'source-text.too-long' }),
    )
    expect(hasRegisteredGlyph).not.toHaveBeenCalled()
  })

  it('accepts multiple allowlisted EGCs and checks every registered glyph', () => {
    const input = 'A\u03a9\u042f\u4e00'
    const hasRegisteredGlyph = vi.fn<(scalar: string) => boolean>(() => true)

    expect(normalizeGraphemeSourceText(input, { hasRegisteredGlyph })).toBe(input)
    expect(hasRegisteredGlyph.mock.calls.map(([scalar]) => scalar)).toEqual(['A', '\u03a9', '\u042f', '\u4e00'])
  })

  it('rejects an emoji multi-scalar grapheme cluster', () => {
    const hasRegisteredGlyph = vi.fn(() => true)

    expect(() => normalizeGraphemeSourceText('\ud83d\udc69\u200d\ud83d\udcbb', { hasRegisteredGlyph })).toThrow(
      expect.objectContaining({ code: 'source-text.multiscalar-grapheme' }),
    )
    expect(hasRegisteredGlyph).not.toHaveBeenCalled()
  })

  it('rejects multiline input', () => {
    const hasRegisteredGlyph = vi.fn(() => true)

    expect(() => normalizeGraphemeSourceText('A\nA', { hasRegisteredGlyph })).toThrow(
      expect.objectContaining({ code: 'source-text.unsupported-script' }),
    )
  })

  it('rejects a registered-font missing glyph at the glyph boundary', () => {
    const hasRegisteredGlyph = vi.fn(() => false)

    expect(() => normalizeGraphemeSourceText('A', { hasRegisteredGlyph })).toThrow(
      expect.objectContaining({ code: 'source-text.missing-glyph' }),
    )
    expect(hasRegisteredGlyph).toHaveBeenCalledOnce()
    expect(hasRegisteredGlyph).toHaveBeenCalledWith('A')
  })

  it.each(policy.rejectedScriptVectors)('rejects $label before glyph lookup', ({ input }) => {
    const hasRegisteredGlyph = vi.fn(() => true)

    expect(() => normalizeGraphemeSourceText(input, { hasRegisteredGlyph })).toThrow(
      expect.objectContaining({ code: 'source-text.unsupported-script' }),
    )
    expect(hasRegisteredGlyph).not.toHaveBeenCalled()
  })

  it.each(policy.rejectedScalarVectors)('rejects $label before policy classification and glyph lookup', ({ codeUnit }) => {
    const input = String.fromCharCode(codeUnit)
    const hasRegisteredGlyph = vi.fn(() => true)

    expect(() => normalizeGraphemeSourceText(input, { hasRegisteredGlyph })).toThrow(
      expect.objectContaining({ code: 'source-text.invalid-scalar' }),
    )
    expect(hasRegisteredGlyph).not.toHaveBeenCalled()
  })

  it.each(policy.rejectedEmojiVectors)('deterministically rejects emoji: $label', ({ input, expectedCode }) => {
    const hasRegisteredGlyph = vi.fn(() => true)

    expect(countGraphemeClusters(input)).toBe(1)
    expect(() => normalizeGraphemeSourceText(input, { hasRegisteredGlyph })).toThrow(
      expect.objectContaining({ code: expectedCode }),
    )
    expect(hasRegisteredGlyph).not.toHaveBeenCalled()
  })

  it('counts grapheme clusters rather than UTF-16 code units', () => {
    expect(countGraphemeClusters('中文字ABC')).toBe(6)
    expect(countGraphemeClusters('가')).toBe(1)
    expect(countGraphemeClusters('é')).toBe(1)
    expect(countGraphemeClusters('👍')).toBe(1)
    expect(countGraphemeClusters('')).toBe(0)
  })

  it('splits the policy-only normalization from the font-bound glyph check', () => {
    expect(normalizeGraphemePolicyText('中文字')).toBe('中文字')
    expect(() => normalizeGraphemePolicyText('A\nA')).toThrow(
      expect.objectContaining({ code: 'source-text.unsupported-script' }),
    )
    expect(() => assertGraphemesHaveRegisteredGlyphs('中文', { hasRegisteredGlyph: () => false })).toThrow(
      expect.objectContaining({ code: 'source-text.missing-glyph' }),
    )
    expect(() => assertGraphemesHaveRegisteredGlyphs('中文', { hasRegisteredGlyph: () => true })).not.toThrow()
  })
})
