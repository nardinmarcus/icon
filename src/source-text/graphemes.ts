import { splitGraphemes } from 'unicode-segmenter/grapheme'
import policyData from '../../fixtures/source-text/grapheme-policy.v1.json'
import { IconError } from '../core/IconError'
import { deepFreeze } from '../core/freeze'

export type GraphemeSourceOptions = {
  hasRegisteredGlyph(scalar: string): boolean
}

type AllowedScript = typeof policyData.scriptPolicy.allowedScripts[number]

type ScriptRange = {
  script: AllowedScript
  start: number
  end: number
}

export const sourceTextGraphemePolicy = deepFreeze(policyData)

const allowedScripts = new Set<AllowedScript>(sourceTextGraphemePolicy.scriptPolicy.allowedScripts)
const allowedScriptRanges: readonly ScriptRange[] = Object.freeze([
  { script: 'Common', start: 0x0030, end: 0x0039 },
  { script: 'Latin', start: 0x0041, end: 0x005a },
  { script: 'Latin', start: 0x0061, end: 0x007a },
  { script: 'Latin', start: 0x00c0, end: 0x00d6 },
  { script: 'Latin', start: 0x00d8, end: 0x00f6 },
  { script: 'Latin', start: 0x00f8, end: 0x00ff },
  { script: 'Greek', start: 0x0391, end: 0x03a1 },
  { script: 'Greek', start: 0x03a3, end: 0x03a9 },
  { script: 'Greek', start: 0x03b1, end: 0x03c9 },
  { script: 'Cyrillic', start: 0x0410, end: 0x044f },
  { script: 'Hiragana', start: 0x3041, end: 0x3096 },
  { script: 'Katakana', start: 0x30a1, end: 0x30fa },
  { script: 'Bopomofo', start: 0x3105, end: 0x312f },
  { script: 'Han', start: 0x4e00, end: 0x9fff },
  { script: 'Hangul', start: 0xac00, end: 0xd7a3 },
])

function invalidScalar(codeUnit: number): never {
  throw new IconError('source-text.invalid-scalar', 'Text must contain only Unicode scalar values.', {
    codePoint: `U+${codeUnit.toString(16).toUpperCase().padStart(4, '0')}`,
  })
}

function assertOnlyUnicodeScalars(value: string): void {
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index)
    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      const next = value.charCodeAt(index + 1)
      if (index + 1 >= value.length || next < 0xdc00 || next > 0xdfff) invalidScalar(codeUnit)
      index += 1
    } else if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
      invalidScalar(codeUnit)
    }
  }
}

function allowedScriptFor(codePoint: number): AllowedScript | undefined {
  const range = allowedScriptRanges.find(({ start, end }) => codePoint >= start && codePoint <= end)
  return range && allowedScripts.has(range.script) ? range.script : undefined
}

export function normalizeGraphemePolicyText(value: string): string {
  assertOnlyUnicodeScalars(value)

  const text = value.normalize('NFC')
  const graphemes = [...splitGraphemes(text)]
  if (graphemes.length < sourceTextGraphemePolicy.graphemeClusterBounds.minimum) {
    throw new IconError('source-text.empty', 'Text must contain at least one grapheme cluster.')
  }
  if (graphemes.length > sourceTextGraphemePolicy.graphemeClusterBounds.maximum) {
    throw new IconError('source-text.too-long', 'Text must contain at most 12 grapheme clusters.')
  }

  for (const grapheme of graphemes) {
    const scalars = [...grapheme]
    if (scalars.length !== 1) {
      throw new IconError(
        'source-text.multiscalar-grapheme',
        'Each grapheme cluster must normalize to exactly one Unicode scalar.',
      )
    }
    const codePoint = scalars[0].codePointAt(0)!
    if (!allowedScriptFor(codePoint)) {
      throw new IconError('source-text.unsupported-script', 'Text contains a script outside the Unicode 17 allowlist.', {
        codePoint: `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`,
      })
    }
  }

  return text
}

export function assertGraphemesHaveRegisteredGlyphs(text: string, options: GraphemeSourceOptions): void {
  for (const grapheme of splitGraphemes(text)) {
    for (const scalar of [...grapheme]) {
      if (!options.hasRegisteredGlyph(scalar)) {
        const codePoint = scalar.codePointAt(0)!
        throw new IconError('source-text.missing-glyph', 'The selected registered font does not provide this glyph.', {
          codePoint: `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`,
        })
      }
    }
  }
}

export function countGraphemeClusters(value: string): number {
  return [...splitGraphemes(value.normalize('NFC'))].length
}

export function normalizeGraphemeSourceText(value: string, options: GraphemeSourceOptions): string {
  const text = normalizeGraphemePolicyText(value)
  assertGraphemesHaveRegisteredGlyphs(text, options)
  return text
}
