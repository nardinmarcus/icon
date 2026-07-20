import type { Color } from '../model/types'
import { foregroundEffectsFixture, type ForegroundEffectPlan } from './effects'

function alphaChannel(pixels: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const alpha = new Uint8ClampedArray(width * height)
  for (let index = 0; index < alpha.length; index += 1) alpha[index] = pixels[index * 4 + 3]
  return alpha
}

function boxBlurAlpha(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
): Uint8ClampedArray {
  const span = radius * 2 + 1
  const horizontal = new Uint8ClampedArray(source.length)
  for (let y = 0; y < height; y += 1) {
    let sum = 0
    for (let x = 0; x <= radius && x < width; x += 1) sum += source[y * width + x]
    for (let x = 0; x < width; x += 1) {
      horizontal[y * width + x] = Math.round(sum / span)
      const leaving = x - radius
      const entering = x + radius + 1
      if (leaving >= 0) sum -= source[y * width + leaving]
      if (entering < width) sum += source[y * width + entering]
    }
  }

  const output = new Uint8ClampedArray(source.length)
  for (let x = 0; x < width; x += 1) {
    let sum = 0
    for (let y = 0; y <= radius && y < height; y += 1) sum += horizontal[y * width + x]
    for (let y = 0; y < height; y += 1) {
      output[y * width + x] = Math.round(sum / span)
      const leaving = y - radius
      const entering = y + radius + 1
      if (leaving >= 0) sum -= horizontal[leaving * width + x]
      if (entering < height) sum += horizontal[entering * width + x]
    }
  }
  return output
}

function sourceOver(output: Uint8ClampedArray, source: Uint8ClampedArray): void {
  for (let offset = 0; offset < output.length; offset += 4) {
    const sourceAlpha = source[offset + 3]
    if (sourceAlpha === 0) continue
    const backgroundAlpha = output[offset + 3]
    const inverse = 255 - sourceAlpha
    const outputAlpha = sourceAlpha + backgroundAlpha * inverse / 255
    for (let channel = 0; channel < 3; channel += 1) {
      output[offset + channel] = Math.round((
        source[offset + channel] * sourceAlpha
        + output[offset + channel] * backgroundAlpha * inverse / 255
      ) / outputAlpha)
    }
    output[offset + 3] = Math.round(outputAlpha)
  }
}

function shadowBehind(
  source: Uint8ClampedArray,
  shadowAlpha: Uint8ClampedArray,
  width: number,
  height: number,
  color: Color,
  offsetX: number,
  offsetY: number,
): Uint8ClampedArray {
  const output = new Uint8ClampedArray(source.length)
  for (let y = 0; y < height; y += 1) {
    const sourceY = y - offsetY
    if (sourceY < 0 || sourceY >= height) continue
    for (let x = 0; x < width; x += 1) {
      const sourceX = x - offsetX
      if (sourceX < 0 || sourceX >= width) continue
      const alpha = Math.round(shadowAlpha[sourceY * width + sourceX] * color.alpha / 255)
      if (alpha === 0) continue
      const offset = (y * width + x) * 4
      output[offset] = color.red
      output[offset + 1] = color.green
      output[offset + 2] = color.blue
      output[offset + 3] = alpha
    }
  }
  sourceOver(output, source)
  return output
}

function diagonalCastAlpha(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  length: number,
): Uint8ClampedArray {
  const alpha = alphaChannel(source, width, height)
  const output = new Uint8ClampedArray(alpha.length)
  const processDiagonal = (startX: number, startY: number) => {
    const values: number[] = []
    const positions: number[] = []
    let head = 0
    let x = startX
    let y = startY
    let position = 0
    while (x < width && y < height) {
      const previousPosition = position - 1
      if (previousPosition >= 0) {
        const previousAlpha = alpha[(y - 1) * width + x - 1]
        while (values.length > head && values.at(-1)! <= previousAlpha) {
          values.pop()
          positions.pop()
        }
        values.push(previousAlpha)
        positions.push(previousPosition)
      }
      while (positions.length > head && positions[head] < position - length) head += 1
      output[y * width + x] = values.length > head ? values[head] : 0
      x += 1
      y += 1
      position += 1
    }
  }

  for (let x = 0; x < width; x += 1) processDiagonal(x, 0)
  for (let y = 1; y < height; y += 1) processDiagonal(0, y)
  return output
}

function applyScore(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  plan: Extract<ForegroundEffectPlan, { kind: 'score' }>,
): Uint8ClampedArray {
  let minY = height
  let maxY = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (source[(y * width + x) * 4 + 3] > 0) {
        minY = Math.min(minY, y)
        maxY = Math.max(maxY, y)
      }
    }
  }
  if (maxY < minY) return Uint8ClampedArray.from(source)

  const output = Uint8ClampedArray.from(source)
  const centerY = Math.floor((minY + maxY + 1) / 2)
  for (let y = Math.max(minY, centerY - plan.bandThickness); y < Math.min(maxY + 1, centerY + plan.bandThickness); y += 1) {
    const color = y < centerY ? plan.highlightColor : plan.shadowColor
    const mix = color.alpha / 255
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4
      if (source[offset + 3] === 0) continue
      output[offset] = Math.round(source[offset] * (1 - mix) + color.red * mix)
      output[offset + 1] = Math.round(source[offset + 1] * (1 - mix) + color.green * mix)
      output[offset + 2] = Math.round(source[offset + 2] * (1 - mix) + color.blue * mix)
    }
  }
  return output
}

export function applyForegroundEffect(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  plan: ForegroundEffectPlan,
): Uint8ClampedArray {
  if (source.length !== width * height * 4) throw new Error('Foreground effect source dimensions are invalid.')
  if (!Number.isSafeInteger(width * height) || width * height > foregroundEffectsFixture.maxWorkspacePixels) {
    throw new Error(`Foreground effect workspace exceeds ${foregroundEffectsFixture.maxWorkspacePixels} pixels.`)
  }
  if (plan.kind === 'drop-shadow') {
    const blurred = boxBlurAlpha(alphaChannel(source, width, height), width, height, plan.blurRadius)
    return shadowBehind(source, blurred, width, height, plan.color, plan.offsetX, plan.offsetY)
  }
  if (plan.kind === 'cast-shadow') {
    return shadowBehind(source, diagonalCastAlpha(source, width, height, plan.length), width, height, plan.color, 0, 0)
  }
  return applyScore(source, width, height, plan)
}
