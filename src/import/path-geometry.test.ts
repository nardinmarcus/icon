import { describe, expect, it } from 'vitest'
import type { ImportedPath } from '../model/types'
import { computePathFilledBounds as computeWithViewBox } from './path-geometry'

const defaultViewBox = { minX: -1_000, minY: -1_000, width: 2_000, height: 2_000 }

function computePathFilledBounds(paths: readonly ImportedPath[]) {
  return computeWithViewBox(paths, defaultViewBox)
}

function path(
  d: string,
  fillRule: ImportedPath['fillRule'] = 'nonzero',
  alpha = 255,
  opacity = 1,
): ImportedPath {
  return {
    d,
    fill: { red: 255, green: 255, blue: 255, alpha },
    fillRule,
    opacity,
  }
}

describe('canonical path filled-region bounds', () => {
  it('uses analytic curve and corrected arc extrema from pinned Skia PathOps', async () => {
    await expect(computePathFilledBounds([path('M0 0 Q50 100 100 0 Z')])).resolves.toEqual({
      minX: 0,
      minY: 0,
      width: 100,
      height: 50,
    })
    await expect(computePathFilledBounds([path('M0 0 C0 100 100 100 100 0 Z')])).resolves.toEqual({
      minX: 0,
      minY: 0,
      width: 100,
      height: 75,
    })

    const rotated = await computePathFilledBounds([path('M10 50 A40 20 45 0 1 90 50 L10 50 Z')])
    expect(rotated).toBeDefined()
    expect(rotated?.minX).toBeCloseTo(0.0103597082, 8)
    expect(rotated?.minY).toBeCloseTo(0.0172643661, 8)
    expect(rotated?.width).toBeCloseTo(89.9896402918, 8)
    expect(rotated?.height).toBeCloseTo(49.9827356339, 8)

    await expect(computePathFilledBounds([path('M0 0 A1 1 0 0 0 10 0 L0 0 Z')])).resolves.toEqual({
      minX: 0,
      minY: 0,
      width: 10,
      height: 5,
    })
  })

  it('honors evenodd and nonzero overlap cancellation before measuring', async () => {
    const clockwise = 'M0 0 H10 V10 H0 Z'
    const counterClockwise = 'M0 0 V10 H10 V0 Z'
    await expect(computePathFilledBounds([path(`${clockwise} ${clockwise}`, 'evenodd')])).resolves.toBeUndefined()
    await expect(computePathFilledBounds([path(`${clockwise} ${counterClockwise}`, 'nonzero')])).resolves.toBeUndefined()
    await expect(computePathFilledBounds([path(`${clockwise} ${clockwise}`, 'nonzero')])).resolves.toEqual({
      minX: 0,
      minY: 0,
      width: 10,
      height: 10,
    })
    await expect(computePathFilledBounds([
      path('M0 0 L10 10 L0 10 L10 0 Z', 'evenodd'),
    ])).resolves.toEqual({ minX: 0, minY: 0, width: 10, height: 10 })
  })

  it('filters exact zero-area contours without dropping implicitly closed fills', async () => {
    await expect(computePathFilledBounds([path('M0 0 L10 10')])).resolves.toBeUndefined()
    await expect(computePathFilledBounds([path('M0 0 L10 10 L0 0')])).resolves.toBeUndefined()
    await expect(computePathFilledBounds([path('M0 0')])).resolves.toBeUndefined()
    await expect(computePathFilledBounds([path('M0 0 L10 0 L5 10')])).resolves.toEqual({
      minX: 0,
      minY: 0,
      width: 10,
      height: 10,
    })

    const sliver = await computePathFilledBounds([path('M0 0 L1 0 L1 1e-5')])
    expect(sliver?.width).toBe(1)
    expect(sliver?.height).toBeGreaterThan(0)
  })

  it('excludes a far empty contour before per-contour bounds union', async () => {
    await expect(computePathFilledBounds([
      path('M100 100 L200 200 M10 20 H30 V50 H10 Z'),
    ])).resolves.toEqual({ minX: 10, minY: 20, width: 20, height: 30 })
  })

  it('unions independently painted paths and ignores fully transparent paint', async () => {
    await expect(computePathFilledBounds([
      path('M-100 -100 H100 V100 H-100 Z', 'nonzero', 0),
      path('M-50 -50 H50 V50 H-50 Z', 'nonzero', 255, 0),
      path('M10 20 H30 V50 H10 Z'),
      path('M-5 0 H5 V10 H-5 Z'),
    ])).resolves.toEqual({ minX: -5, minY: 0, width: 35, height: 50 })
  })

  it('intersects actual fill geometry with the root SVG viewport', async () => {
    const viewBox = { minX: 0, minY: 0, width: 100, height: 100 }
    await expect(computeWithViewBox([
      path('M-100 -100 H200 V200 H-100 Z'),
    ], viewBox)).resolves.toEqual({ minX: 0, minY: 0, width: 100, height: 100 })
    await expect(computeWithViewBox([
      path('M-100 -100 H-10 V-10 H-100 Z'),
    ], viewBox)).resolves.toBeUndefined()
    await expect(computeWithViewBox([
      path('M-10 -10 H110 V110 H-10 Z M0 0 H100 V100 H0 Z', 'evenodd'),
    ], viewBox)).resolves.toBeUndefined()
    await expect(computeWithViewBox([
      path('M-20 40 H20 V60 H-20 Z'),
    ], viewBox)).resolves.toEqual({ minX: 0, minY: 40, width: 20, height: 20 })
  })

  it('uses the same 8-bit alpha threshold as Canvas and VectorDrawable output', async () => {
    await expect(computePathFilledBounds([
      path('M0 0 H10 V10 H0 Z', 'nonzero', 1, 0.49),
    ])).resolves.toBeUndefined()
    await expect(computePathFilledBounds([
      path('M0 0 H10 V10 H0 Z', 'nonzero', 1, 0.5),
    ])).resolves.toEqual({ minX: 0, minY: 0, width: 10, height: 10 })
  })
})
