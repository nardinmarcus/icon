import { describe, expect, it } from 'vitest'
import { applyForegroundEffect } from './foreground-effects'

function pixel(red: number, green: number, blue: number, alpha: number): number[] {
  return [red, green, blue, alpha]
}

describe('deterministic foreground effect compositor', () => {
  it('places a fixed box-blurred drop shadow beneath the unchanged source', () => {
    const source = new Uint8ClampedArray(3 * 3 * 4)
    source.set(pixel(255, 255, 255, 255), (1 * 3 + 1) * 4)
    const output = applyForegroundEffect(source, 3, 3, {
      kind: 'drop-shadow',
      offsetX: 1,
      offsetY: 1,
      blurRadius: 1,
      color: { red: 0, green: 0, blue: 0, alpha: 255 },
    })

    expect(Array.from(output)).toEqual([
      ...pixel(0, 0, 0, 0), ...pixel(0, 0, 0, 0), ...pixel(0, 0, 0, 0),
      ...pixel(0, 0, 0, 0), ...pixel(255, 255, 255, 255), ...pixel(0, 0, 0, 28),
      ...pixel(0, 0, 0, 0), ...pixel(0, 0, 0, 28), ...pixel(0, 0, 0, 28),
    ])
  })

  it('builds a bounded down-right cast in one directional pass', () => {
    const source = new Uint8ClampedArray(4 * 4 * 4)
    source.set(pixel(255, 255, 255, 255), (1 * 4 + 1) * 4)
    const output = applyForegroundEffect(source, 4, 4, {
      kind: 'cast-shadow',
      length: 2,
      color: { red: 0, green: 0, blue: 0, alpha: 255 },
    })
    const alphaAt = (x: number, y: number) => output[(y * 4 + x) * 4 + 3]

    expect(Array.from(output.slice((1 * 4 + 1) * 4, (1 * 4 + 1) * 4 + 4))).toEqual(pixel(255, 255, 255, 255))
    expect(alphaAt(2, 2)).toBe(255)
    expect(alphaAt(3, 3)).toBe(255)
    expect(alphaAt(3, 2)).toBe(0)
    expect(alphaAt(0, 0)).toBe(0)
  })

  it('scores only visible pixels and preserves the complete alpha channel', () => {
    const source = new Uint8ClampedArray(2 * 4 * 4)
    for (let y = 0; y < 4; y += 1) source.set(pixel(100, 100, 100, 128), (y * 2 + 1) * 4)
    const output = applyForegroundEffect(source, 2, 4, {
      kind: 'score',
      bandThickness: 1,
      highlightColor: { red: 255, green: 255, blue: 255, alpha: 255 },
      shadowColor: { red: 0, green: 0, blue: 0, alpha: 255 },
    })

    expect(Array.from(output.filter((_, index) => index % 4 === 3))).toEqual(
      Array.from(source.filter((_, index) => index % 4 === 3)),
    )
    expect(Array.from(output.slice((1 * 2 + 1) * 4, (1 * 2 + 1) * 4 + 4))).toEqual(pixel(255, 255, 255, 128))
    expect(Array.from(output.slice((2 * 2 + 1) * 4, (2 * 2 + 1) * 4 + 4))).toEqual(pixel(0, 0, 0, 128))
    expect(Array.from(output.slice((1 * 2) * 4, (1 * 2) * 4 + 4))).toEqual(pixel(0, 0, 0, 0))
  })

  it('returns an empty score unchanged and rejects an oversized workspace', () => {
    const empty = new Uint8ClampedArray(16)
    expect(applyForegroundEffect(empty, 2, 2, {
      kind: 'score',
      bandThickness: 1,
      highlightColor: { red: 255, green: 255, blue: 255, alpha: 255 },
      shadowColor: { red: 0, green: 0, blue: 0, alpha: 255 },
    })).toEqual(empty)

    const tooWide = 1_048_577
    expect(() => applyForegroundEffect(new Uint8ClampedArray(tooWide * 4), tooWide, 1, {
      kind: 'cast-shadow',
      length: 1,
      color: { red: 0, green: 0, blue: 0, alpha: 255 },
    })).toThrow('workspace exceeds')
  })
})
