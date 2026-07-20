import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { decodeCanonicalRgbaPng } from '../../export/png'
import type { Color, ImportedSvg } from '../../model/types'
import { createRenderProject } from '../../render/plan'
import { fixtureCatalog } from '../fixtures'
import { renderIosAppearancePixels, renderIosAppearancePng } from './appearance'

const source: ImportedSvg = Object.freeze({
  kind: 'path-only-svg',
  name: 'Empty.svg',
  byteLength: 0,
  viewBox: Object.freeze({ minX: 0, minY: 0, width: 1, height: 1 }),
  paths: Object.freeze([]),
  filledBounds: undefined,
  normalizedSource: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>',
  sha256: '0'.repeat(64),
})

function parseColor(value: string): readonly [number, number, number, number] {
  const match = /^rgba\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(value)
  if (!match) return [0, 0, 0, 0]
  return [Number(match[1]), Number(match[2]), Number(match[3]), Math.round(Number(match[4]) * 255)]
}

function project(color: Color) {
  return createRenderProject(source, {
    background: { kind: 'solid', color },
    foreground: { scale: 1, positionX: 0, positionY: 0, padding: 0, trim: false, effect: 'none' },
  })
}

beforeAll(() => {
  vi.stubGlobal('Path2D', class {})
  vi.stubGlobal('ImageData', class {})
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const pixels = new Uint8ClampedArray(this.width * this.height * 4)
    let fillStyle = 'rgba(0 0 0 / 0)'
    return {
      canvas: this,
      beginPath() {},
      clearRect() {
        pixels.fill(0)
      },
      clip() {},
      drawImage() {},
      fill() {},
      fillRect() {
        const color = parseColor(fillStyle)
        for (let offset = 0; offset < pixels.length; offset += 4) pixels.set(color, offset)
      },
      get fillStyle() {
        return fillStyle
      },
      set fillStyle(value: string | CanvasGradient | CanvasPattern) {
        fillStyle = typeof value === 'string' ? value : 'rgba(0 0 0 / 0)'
      },
      getImageData: () => ({ data: pixels }),
      putImageData() {},
      rect() {},
      restore() {},
      save() {},
      scale() {},
      translate() {},
    } as unknown as CanvasRenderingContext2D
  })
})

afterAll(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('iOS appearance rendering', () => {
  const fixtures = fixtureCatalog.get('ios')

  it('freezes the versioned Dark and Tinted pixel contract', () => {
    if (fixtures.spec.platform !== 'ios') throw new Error('Expected iOS fixture.')

    expect(fixtures.spec.fixtureVersion).toBe('1.1.2')
    expect(fixtures.spec.spec.appearanceRendering).toEqual({
      dark: { transform: 'identity', alphaPolicy: 'validate-only-requires-transparency' },
      tinted: {
        transform: 'final-composite-integer-luma',
        colorSpace: 'srgb',
        weights: { red: 54, green: 183, blue: 19 },
        divisor: 256,
        rounding: 'nearest',
        alpha: 'preserve',
      },
    })
  })

  it.each([
    { color: { red: 255, green: 0, blue: 0, alpha: 77 }, expected: 54 },
    { color: { red: 0, green: 255, blue: 0, alpha: 91 }, expected: 182 },
    { color: { red: 0, green: 0, blue: 255, alpha: 123 }, expected: 19 },
  ])('uses integer sRGB luma and preserves alpha for $color', ({ color, expected }) => {
    const rendered = renderIosAppearancePixels(project(color), 'tinted', fixtures, 1)

    expect([...rendered]).toEqual([expected, expected, expected, color.alpha])
  })

  it('keeps Any and Dark byte-for-byte untransformed', () => {
    const color = { red: 13, green: 117, blue: 229, alpha: 63 }

    expect([...renderIosAppearancePixels(project(color), 'any', fixtures, 1)]).toEqual([
      color.red,
      color.green,
      color.blue,
      color.alpha,
    ])
    expect([...renderIosAppearancePixels(project(color), 'dark', fixtures, 1)]).toEqual([
      color.red,
      color.green,
      color.blue,
      color.alpha,
    ])
  })

  it('encodes transformed Tinted pixels through the canonical PNG encoder', () => {
    const decoded = decodeCanonicalRgbaPng(renderIosAppearancePng(
      project({ red: 100, green: 150, blue: 200, alpha: 37 }),
      'tinted',
      fixtures,
      1,
    ))

    expect([...decoded.rgba]).toEqual([143, 143, 143, 37])
  })
})
