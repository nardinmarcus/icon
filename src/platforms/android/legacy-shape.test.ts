import { describe, expect, it } from 'vitest'
import { fixtureCatalog } from '../fixtures'
import { resolveAndroidLegacyClip } from './legacy-shape'

describe('Android Legacy shape fixture mapping', () => {
  it('keeps square unmasked and resolves Circle/Squircle from the versioned fixture', () => {
    const fixtures = fixtureCatalog.get('android')

    expect(resolveAndroidLegacyClip(fixtures, 'square')).toBeUndefined()
    expect(resolveAndroidLegacyClip(fixtures, 'circle')).toEqual({
      kind: 'circle',
      coverageSampleGrid: 4,
    })
    expect(resolveAndroidLegacyClip(fixtures, 'squircle')).toEqual({
      kind: 'superellipse',
      exponent: 4,
      coverageSampleGrid: 4,
    })
  })
})
