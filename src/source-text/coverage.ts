import { z } from 'zod'
import coverageData from '../../fixtures/source-text/coverage.v1.json'
import { IconError } from '../core/IconError'
import { deepFreeze } from '../core/freeze'

export const sourceTextCoverageSchema = z.object({
  schemaVersion: z.literal(1),
  fixtureId: z.literal('source-text-coverage'),
  fixtureVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  fixtureHash: z.string().regex(/^sha256-[a-f0-9]{64}$/),
  normalization: z.literal('NFC'),
  minimumCodePoints: z.literal(1),
  maximumCodePoints: z.literal(12),
  allowedRanges: z.tuple([
    z.object({ start: z.literal(32), end: z.literal(126) }).strict(),
  ]),
  leadingOrTrailingSpace: z.literal('reject'),
  emptyOrWhitespaceOnly: z.literal('reject'),
  unsupportedCodePoint: z.literal('reject'),
}).strict()

export const sourceTextCoverage = deepFreeze(sourceTextCoverageSchema.parse(coverageData))

export function normalizeSourceText(value: string): string {
  const text = value.normalize(sourceTextCoverage.normalization)
  const codePoints = Array.from(text)
  if (codePoints.length < sourceTextCoverage.minimumCodePoints) {
    throw new IconError('source-text.empty', 'Text must contain at least one character.')
  }
  if (codePoints.length > sourceTextCoverage.maximumCodePoints) {
    throw new IconError('source-text.too-long', 'Text must contain at most 12 characters.')
  }
  if (text.startsWith(' ') || text.endsWith(' ')) {
    throw new IconError('source-text.edge-space', 'Text cannot start or end with a space.')
  }
  if (text.trim().length === 0) {
    throw new IconError('source-text.whitespace', 'Text cannot contain only whitespace.')
  }
  for (const character of codePoints) {
    const codePoint = character.codePointAt(0)!
    if (codePoint < 32 || codePoint > 126) {
      throw new IconError('source-text.unsupported-code-point', 'Text supports printable ASCII only.', {
        codePoint: `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`,
      })
    }
  }
  return text
}
