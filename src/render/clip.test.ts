import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { RenderClip, RenderPlan } from './plan'
import { renderPlanPixels } from './raster'

beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const pixels = new Uint8ClampedArray(this.width * this.height * 4)
    const context = {
      canvas: this,
      fillStyle: '',
      clearRect() {
        pixels.fill(0)
      },
      fillRect() {
        const match = /^rgba\((\d+) (\d+) (\d+) \/ ([0-9.]+)\)$/.exec(context.fillStyle)
        if (!match) throw new Error(`Unsupported test color: ${context.fillStyle}`)
        for (let offset = 0; offset < pixels.length; offset += 4) {
          pixels[offset] = Number(match[1])
          pixels[offset + 1] = Number(match[2])
          pixels[offset + 2] = Number(match[3])
          pixels[offset + 3] = Math.round(Number(match[4]) * 255)
        }
      },
      getImageData() {
        return { data: pixels }
      },
    }
    return context as unknown as CanvasRenderingContext2D
  })
})

afterAll(() => {
  vi.restoreAllMocks()
})

function solidPlan(clip: RenderClip | undefined): RenderPlan {
  return {
    viewport: { width: 4, height: 4 },
    clip,
    layers: [{
      kind: 'solid',
      role: 'background',
      color: { red: 10, green: 20, blue: 30, alpha: 255 },
    }],
  }
}

function channels(pixels: Uint8ClampedArray, channel: 0 | 1 | 2 | 3): number[][] {
  return Array.from({ length: 4 }, (_, y) =>
    Array.from({ length: 4 }, (_, x) => pixels[(y * 4 + x) * 4 + channel]))
}

describe('deterministic RenderPlan alpha clip', () => {
  it('returns the unchanged renderer bytes when no clip is requested', () => {
    const pixels = renderPlanPixels(solidPlan(undefined))

    expect(Array.from(pixels)).toEqual(Array.from({ length: 16 }, () => [10, 20, 30, 255]).flat())
  })

  it('applies a fixed 4x4 pixel-center coverage grid to a circle without changing RGB', () => {
    const pixels = renderPlanPixels(solidPlan({
      kind: 'circle',
      centerX: 2,
      centerY: 2,
      radius: 2,
      coverageSampleGrid: 4,
    }))

    expect(channels(pixels, 3)).toEqual([
      [96, 239, 239, 96],
      [239, 255, 255, 239],
      [239, 255, 255, 239],
      [96, 239, 239, 96],
    ])
    expect(channels(pixels, 0)).toEqual(Array.from({ length: 4 }, () => [10, 10, 10, 10]))
    expect(channels(pixels, 1)).toEqual(Array.from({ length: 4 }, () => [20, 20, 20, 20]))
    expect(channels(pixels, 2)).toEqual(Array.from({ length: 4 }, () => [30, 30, 30, 30]))
  })

  it('renders the exponent-4 superellipse with deterministic corner and center alpha', () => {
    const pixels = renderPlanPixels(solidPlan({
      kind: 'superellipse',
      centerX: 2,
      centerY: 2,
      radiusX: 2,
      radiusY: 2,
      exponent: 4,
      coverageSampleGrid: 4,
    }))

    expect(channels(pixels, 3)).toEqual([
      [207, 255, 255, 207],
      [255, 255, 255, 255],
      [255, 255, 255, 255],
      [207, 255, 255, 207],
    ])
    expect(pixels[3]).toBe(207)
    expect(pixels[(1 * 4 + 1) * 4 + 3]).toBe(255)
  })
})
