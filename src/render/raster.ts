import { IconError } from '../core/IconError'
import { encodeRgbaPng } from '../export/png'
import { quantizePathAlpha } from '../model/path-paint'
import { canonicalSvgViewportEdges } from '../model/svg-viewport'
import type { Color } from '../model/types'
import { foregroundEffectsFixture } from './effects'
import { applyForegroundEffect } from './foreground-effects'
import {
  createRenderPlan,
  type RenderClip,
  type RenderClipRequest,
  type RenderPlan,
  type RenderPlanLayer,
  type RenderProject,
  type RenderTransform,
} from './plan'

function cssColor(color: Color, opacity = 1): string {
  return `rgba(${color.red} ${color.green} ${color.blue} / ${(color.alpha / 255) * opacity})`
}

export type RasterRenderOptions = Readonly<{
  size: number
  safeZoneRatio: number
  clip?: RenderClipRequest
}>

type SourceLayer = Extract<RenderPlanLayer, { kind: 'source' }>
type ImageLayer = Extract<RenderPlanLayer, { kind: 'image' }>

function rasterCanvas(
  image: Readonly<{ width: number; height: number; rgba: Uint8ClampedArray }>,
  monochrome: boolean,
): HTMLCanvasElement {
  const sourceCanvas = document.createElement('canvas')
  sourceCanvas.width = image.width
  sourceCanvas.height = image.height
  const sourceContext = sourceCanvas.getContext('2d', { alpha: true, colorSpace: 'srgb' })
  if (!sourceContext) throw new IconError('render.canvas-unavailable', '2D canvas is unavailable.')
  const pixels = monochrome
    ? Uint8ClampedArray.from(image.rgba)
    : new Uint8ClampedArray(image.rgba.buffer as ArrayBuffer, image.rgba.byteOffset, image.rgba.byteLength)
  if (monochrome) {
    for (let index = 0; index < pixels.length; index += 4) {
      pixels[index] = 0
      pixels[index + 1] = 0
      pixels[index + 2] = 0
    }
  }
  sourceContext.putImageData(new ImageData(pixels, image.width, image.height, { colorSpace: 'srgb' }), 0, 0)
  return sourceCanvas
}

function drawTransformedImage(
  context: CanvasRenderingContext2D,
  image: Readonly<{ width: number; height: number; rgba: Uint8ClampedArray }>,
  transform: RenderTransform,
): void {
  const width = context.canvas.width
  const height = context.canvas.height
  const pixels = new Uint8ClampedArray(width * height * 4)
  const right = transform.translateX + image.width * transform.scale
  const bottom = transform.translateY + image.height * transform.scale
  const clampX = (value: number) => Math.max(0, Math.min(image.width - 1, value))
  const clampY = (value: number) => Math.max(0, Math.min(image.height - 1, value))

  for (let y = 0; y < height; y += 1) {
    const centerY = y + 0.5
    if (centerY < transform.translateY || centerY >= bottom) continue
    const sourceY = (centerY - transform.translateY) / transform.scale - 0.5
    const y0 = Math.floor(sourceY)
    const y1 = y0 + 1
    const fractionY = sourceY - y0
    for (let x = 0; x < width; x += 1) {
      const centerX = x + 0.5
      if (centerX < transform.translateX || centerX >= right) continue
      const sourceX = (centerX - transform.translateX) / transform.scale - 0.5
      const x0 = Math.floor(sourceX)
      const x1 = x0 + 1
      const fractionX = sourceX - x0
      const clampedX0 = clampX(x0)
      const clampedX1 = clampX(x1)
      const clampedY0 = clampY(y0)
      const clampedY1 = clampY(y1)
      let alpha = 0
      let red = 0
      let green = 0
      let blue = 0
      for (let sample = 0; sample < 4; sample += 1) {
        const rightSample = sample % 2 === 1
        const bottomSample = sample >= 2
        const sampleX = rightSample ? clampedX1 : clampedX0
        const sampleY = bottomSample ? clampedY1 : clampedY0
        const weightX = rightSample ? fractionX : 1 - fractionX
        const weightY = bottomSample ? fractionY : 1 - fractionY
        const weight = weightX * weightY
        const sourceOffset = (sampleY * image.width + sampleX) * 4
        const sampleAlpha = image.rgba[sourceOffset + 3] / 255
        const alphaWeight = sampleAlpha * weight
        alpha += alphaWeight
        red += image.rgba[sourceOffset] * alphaWeight
        green += image.rgba[sourceOffset + 1] * alphaWeight
        blue += image.rgba[sourceOffset + 2] * alphaWeight
      }
      const outputOffset = (y * width + x) * 4
      if (alpha > 0) {
        pixels[outputOffset] = red / alpha
        pixels[outputOffset + 1] = green / alpha
        pixels[outputOffset + 2] = blue / alpha
        pixels[outputOffset + 3] = alpha * 255
      }
    }
  }

  const imageCanvas = document.createElement('canvas')
  imageCanvas.width = width
  imageCanvas.height = height
  const imageContext = imageCanvas.getContext('2d', { alpha: true, colorSpace: 'srgb' })
  if (!imageContext) throw new IconError('render.canvas-unavailable', '2D canvas is unavailable.')
  imageContext.putImageData(new ImageData(pixels, width, height, { colorSpace: 'srgb' }), 0, 0)
  context.drawImage(imageCanvas, 0, 0)
}

function drawImage(context: CanvasRenderingContext2D, layer: ImageLayer): void {
  drawTransformedImage(context, layer.image, layer.transform)
}

function drawSource(context: CanvasRenderingContext2D, layer: SourceLayer): void {
  const { source, transform } = layer

  if (source.kind === 'path-only-svg') {
    const { left, top, right, bottom } = canonicalSvgViewportEdges(source.viewBox)
    context.save()
    context.translate(transform.translateX, transform.translateY)
    context.scale(transform.scale, transform.scale)
    context.beginPath()
    context.rect(left, top, right - left, bottom - top)
    context.clip()
    for (const path of source.paths) {
      const alpha = quantizePathAlpha(path.fill.alpha, path.opacity)
      context.fillStyle = layer.monochrome
        ? cssColor({ red: 0, green: 0, blue: 0, alpha })
        : cssColor({ ...path.fill, alpha })
      context.fill(new Path2D(path.d), path.fillRule)
    }
    context.restore()
    return
  }

  const sourceCanvas = rasterCanvas(source, layer.monochrome)
  context.drawImage(
    sourceCanvas,
    transform.translateX,
    transform.translateY,
    source.width * transform.scale,
    source.height * transform.scale,
  )
}

function drawEffectSource(context: CanvasRenderingContext2D, layer: SourceLayer): void {
  if (!layer.effect) {
    drawSource(context, layer)
    return
  }
  const effectPixels = context.canvas.width * context.canvas.height
  if (!Number.isSafeInteger(effectPixels) || effectPixels > foregroundEffectsFixture.maxWorkspacePixels) {
    throw new IconError(
      'render.effect-workspace',
      `Foreground effect workspace exceeds ${foregroundEffectsFixture.maxWorkspacePixels} pixels.`,
    )
  }
  const effectCanvas = document.createElement('canvas')
  effectCanvas.width = context.canvas.width
  effectCanvas.height = context.canvas.height
  const effectContext = effectCanvas.getContext('2d', { alpha: true, colorSpace: 'srgb', willReadFrequently: true })
  if (!effectContext) throw new IconError('render.canvas-unavailable', '2D canvas is unavailable.')
  if (layer.source.kind === 'path-only-svg') drawSource(effectContext, layer)
  else drawTransformedImage(effectContext, layer.source, layer.transform)
  const source = effectContext.getImageData(0, 0, effectCanvas.width, effectCanvas.height, { colorSpace: 'srgb' }).data
  const pixels = applyForegroundEffect(source, effectCanvas.width, effectCanvas.height, layer.effect)
  const imagePixels = new Uint8ClampedArray(pixels.buffer as ArrayBuffer, pixels.byteOffset, pixels.byteLength)
  effectContext.putImageData(new ImageData(imagePixels, effectCanvas.width, effectCanvas.height, { colorSpace: 'srgb' }), 0, 0)
  context.drawImage(effectCanvas, 0, 0)
}

function sampleInsideClip(clip: RenderClip, x: number, y: number): boolean {
  if (clip.kind === 'circle') {
    const normalizedX = (x - clip.centerX) / clip.radius
    const normalizedY = (y - clip.centerY) / clip.radius
    return normalizedX * normalizedX + normalizedY * normalizedY <= 1
  }

  const normalizedX = Math.abs((x - clip.centerX) / clip.radiusX)
  const normalizedY = Math.abs((y - clip.centerY) / clip.radiusY)
  return normalizedX ** clip.exponent + normalizedY ** clip.exponent <= 1
}

function applyClipAlpha(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  clip: RenderClip,
): Uint8ClampedArray {
  const grid = clip.coverageSampleGrid
  const sampleCount = grid * grid

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let covered = 0
      for (let sampleY = 0; sampleY < grid; sampleY += 1) {
        const pointY = y + (sampleY + 0.5) / grid
        for (let sampleX = 0; sampleX < grid; sampleX += 1) {
          const pointX = x + (sampleX + 0.5) / grid
          if (sampleInsideClip(clip, pointX, pointY)) covered += 1
        }
      }

      if (covered === sampleCount) continue
      const alphaOffset = (y * width + x) * 4 + 3
      pixels[alphaOffset] = Math.round(pixels[alphaOffset] * covered / sampleCount)
    }
  }

  return pixels
}

export function renderPlanPixels(plan: RenderPlan): Uint8ClampedArray {
  const effectPixels = plan.viewport.width * plan.viewport.height
  if (
    plan.layers.some((layer) => layer.kind === 'source' && layer.effect)
    && (!Number.isSafeInteger(effectPixels) || effectPixels > foregroundEffectsFixture.maxWorkspacePixels)
  ) {
    throw new IconError(
      'render.effect-workspace',
      `Foreground effect workspace exceeds ${foregroundEffectsFixture.maxWorkspacePixels} pixels.`,
    )
  }
  const canvas = document.createElement('canvas')
  canvas.width = plan.viewport.width
  canvas.height = plan.viewport.height
  const context = canvas.getContext('2d', { alpha: true, colorSpace: 'srgb', willReadFrequently: true })
  if (!context) throw new IconError('render.canvas-unavailable', '2D canvas is unavailable.')

  context.clearRect(0, 0, plan.viewport.width, plan.viewport.height)

  for (const layer of plan.layers) {
    if (layer.kind === 'solid') {
      context.fillStyle = cssColor(layer.color)
      context.fillRect(0, 0, plan.viewport.width, plan.viewport.height)
    } else if (layer.kind === 'linear-gradient') {
      const gradient = context.createLinearGradient(layer.startX, layer.startY, layer.endX, layer.endY)
      gradient.addColorStop(0, cssColor(layer.startColor))
      gradient.addColorStop(1, cssColor(layer.endColor))
      context.fillStyle = gradient
      context.fillRect(0, 0, plan.viewport.width, plan.viewport.height)
    } else if (layer.kind === 'image') {
      drawImage(context, layer)
    } else {
      drawEffectSource(context, layer)
    }
  }
  const pixels = context.getImageData(
    0,
    0,
    plan.viewport.width,
    plan.viewport.height,
    { colorSpace: 'srgb' },
  ).data
  return plan.clip
    ? applyClipAlpha(pixels, plan.viewport.width, plan.viewport.height, plan.clip)
    : pixels
}

export function renderProjectPixels(project: RenderProject, options: RasterRenderOptions): Uint8ClampedArray {
  return renderPlanPixels(createRenderPlan(project, {
    size: options.size,
    safeZoneRatio: options.safeZoneRatio,
    clip: options.clip,
  }))
}

export function renderForegroundPng(
  project: RenderProject,
  options: Readonly<{ size: number; safeZoneRatio: number; monochrome?: boolean }>,
): Uint8Array {
  const plan = createRenderPlan(project, {
    size: options.size,
    safeZoneRatio: options.safeZoneRatio,
    composition: 'foreground',
    monochrome: options.monochrome,
  })
  return encodeRgbaPng(plan.viewport.width, plan.viewport.height, renderPlanPixels(plan))
}

export function renderBackgroundPng(
  project: RenderProject,
  options: Readonly<{ size: number; safeZoneRatio: number }>,
): Uint8Array {
  const plan = createRenderPlan(project, {
    size: options.size,
    safeZoneRatio: options.safeZoneRatio,
    composition: 'background',
  })
  return encodeRgbaPng(plan.viewport.width, plan.viewport.height, renderPlanPixels(plan))
}

export function renderProjectPng(project: RenderProject, options: RasterRenderOptions): Uint8Array {
  return encodeRgbaPng(options.size, options.size, renderProjectPixels(project, options))
}
