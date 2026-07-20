import type { PixelBounds } from '../model/types'

export function findAlphaBounds(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): PixelBounds | undefined {
  if (rgba.byteLength !== width * height * 4) {
    throw new RangeError('RGBA bytes must match the supplied dimensions.')
  }

  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let index = 3; index < rgba.length; index += 4) {
    if (rgba[index] === 0) continue
    const pixel = (index - 3) / 4
    const x = pixel % width
    const y = Math.floor(pixel / width)
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }

  return maxX < minX || maxY < minY
    ? undefined
    : Object.freeze({ minX, minY, width: maxX - minX + 1, height: maxY - minY + 1 })
}
