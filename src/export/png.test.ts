import { describe, expect, it } from 'vitest'
import { encodeIco, inspectIco } from './ico'
import { encodeRgbaPng, inspectPng } from './png'

function solidPixels(size: number): Uint8Array {
  const pixels = new Uint8Array(size * size * 4)
  for (let index = 0; index < pixels.length; index += 4) {
    pixels.set([11, 107, 211, 255], index)
  }
  return pixels
}

describe('binary icon encoders', () => {
  it('writes a deterministic decodable sRGB RGBA PNG', () => {
    const first = encodeRgbaPng(16, 16, solidPixels(16))
    const second = encodeRgbaPng(16, 16, solidPixels(16))
    expect(first).toEqual(second)
    expect(inspectPng(first)).toMatchObject({ width: 16, height: 16, bitDepth: 8, colorType: 6 })
  })

  it('writes ICO entries whose declarations match their complete PNG payloads', () => {
    const icon = encodeIco([
      { width: 16, height: 16, png: encodeRgbaPng(16, 16, solidPixels(16)) },
      { width: 32, height: 32, png: encodeRgbaPng(32, 32, solidPixels(32)) },
    ])
    expect(inspectIco(icon)).toEqual([
      { width: 16, height: 16 },
      { width: 32, height: 32 },
    ])
  })

  it('rejects a PNG whose compressed payload is mutated', () => {
    const png = encodeRgbaPng(16, 16, solidPixels(16))
    const broken = png.slice()
    broken[broken.length - 20] ^= 1
    expect(() => inspectPng(broken)).toThrow()
  })
})
