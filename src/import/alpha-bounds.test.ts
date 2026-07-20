import { describe, expect, it } from 'vitest'
import { findAlphaBounds } from './alpha-bounds'

describe('canonical alpha bounds', () => {
  it('returns half-open pixel bounds for every non-zero alpha value', () => {
    const rgba = new Uint8ClampedArray(4 * 3 * 4)
    rgba[(0 * 4 + 3) * 4 + 3] = 1
    rgba[(2 * 4 + 1) * 4 + 3] = 255

    expect(findAlphaBounds(rgba, 4, 3)).toEqual({ minX: 1, minY: 0, width: 3, height: 3 })
  })

  it('ignores RGB values when alpha is zero and reports an empty work copy', () => {
    const rgba = new Uint8ClampedArray([255, 255, 255, 0])
    expect(findAlphaBounds(rgba, 1, 1)).toBeUndefined()
  })

  it('rejects dimensions that do not describe the canonical RGBA work copy', () => {
    expect(() => findAlphaBounds(new Uint8ClampedArray(3), 1, 1)).toThrow(RangeError)
  })
})
