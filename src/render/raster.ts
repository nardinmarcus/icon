import { IconError } from '../core/IconError'
import { encodeRgbaPng } from '../export/png'
import { quantizePathAlpha } from '../model/path-paint'
import { canonicalSvgViewportEdges } from '../model/svg-viewport'
import type { Color } from '../model/types'
import type { DeliveryRasterObservation } from '../performance/metrics'
import { rasterizeSafeSvgScene } from '../import/safe-svg-scene'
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

type RenderCanvasContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

// The canonical renderer draws into 2D canvases. Inside the Extras compile
// worker there is no document, so canvas acquisition falls back to
// OffscreenCanvas with the identical context options; the document path is
// unchanged and pixel-identical within the same engine.
function createRenderContext(width: number, height: number, willReadFrequently = false): RenderCanvasContext {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { alpha: true, colorSpace: 'srgb', willReadFrequently })
    if (!context) throw new IconError('render.canvas-unavailable', '2D canvas is unavailable.')
    return context
  }
  if (typeof OffscreenCanvas === 'undefined') {
    throw new IconError('render.canvas-unavailable', '2D canvas is unavailable.')
  }
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d', { alpha: true, colorSpace: 'srgb', willReadFrequently })
  if (!context) throw new IconError('render.canvas-unavailable', '2D canvas is unavailable.')
  return context
}

function rasterCanvas(
  image: Readonly<{ width: number; height: number; rgba: Uint8ClampedArray }>,
  monochrome: boolean,
): RenderCanvasContext {
  const sourceContext = createRenderContext(image.width, image.height)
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
  return sourceContext
}

function drawTransformedImage(
  context: RenderCanvasContext,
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

  const imageContext = createRenderContext(width, height)
  imageContext.putImageData(new ImageData(pixels, width, height, { colorSpace: 'srgb' }), 0, 0)
  context.drawImage(imageContext.canvas, 0, 0)
}

// Safe SVG sources carry an import-time work copy rasterized at their
// intrinsic viewport (24×24 for typical catalog icons). Upscaling that copy
// by the layout scale blurs every edge, so the renderer re-rasterizes the
// normalized SVG at the output resolution and compensates the transform.
// The layout (translate, effective size) is unchanged. Without a document
// (Extras worker) or when the scene exceeds its effect budget at the higher
// resolution, the import-time work copy is used as before.
const MAX_SAFE_SVG_RENDER_EDGE = 2048
const SAFE_SVG_RENDER_CACHE_LIMIT = 8
const safeSvgRenderCache = new Map<string, Readonly<{ width: number; height: number; rgba: Uint8ClampedArray }>>()

type DrawableImage = Readonly<{ width: number; height: number; rgba: Uint8ClampedArray }>

function resolveSourceImage(
  source: SourceLayer['source'],
  transform: RenderTransform,
): Readonly<{ image: DrawableImage; transform: RenderTransform }> | undefined {
  if (source.kind === 'path-only-svg') return undefined
  if (source.kind !== 'safe-svg' || transform.scale <= 1 || typeof document === 'undefined') {
    return { image: source, transform }
  }
  const factor = Math.min(
    Math.ceil(transform.scale),
    Math.floor(MAX_SAFE_SVG_RENDER_EDGE / Math.max(source.width, source.height)),
  )
  if (factor <= 1) return { image: source, transform }
  const width = source.width * factor
  const height = source.height * factor
  const key = `${source.sha256}:${width}x${height}`
  let image = safeSvgRenderCache.get(key)
  if (!image) {
    try {
      image = rasterizeSafeSvgScene(source.normalizedSource, width, height)
    } catch {
      return { image: source, transform }
    }
    safeSvgRenderCache.set(key, image)
    if (safeSvgRenderCache.size > SAFE_SVG_RENDER_CACHE_LIMIT) {
      safeSvgRenderCache.delete(safeSvgRenderCache.keys().next().value as string)
    }
  }
  return { image, transform: { ...transform, scale: transform.scale / factor } }
}

function drawImage(context: RenderCanvasContext, layer: ImageLayer): void {
  drawTransformedImage(context, layer.image, layer.transform)
}

function drawSource(context: RenderCanvasContext, layer: SourceLayer): void {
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

  const resolved = resolveSourceImage(source, transform) ?? { image: source, transform }
  const sourceCanvas = rasterCanvas(resolved.image, layer.monochrome)
  context.drawImage(
    sourceCanvas.canvas,
    resolved.transform.translateX,
    resolved.transform.translateY,
    resolved.image.width * resolved.transform.scale,
    resolved.image.height * resolved.transform.scale,
  )
}

function drawEffectSource(context: RenderCanvasContext, layer: SourceLayer): void {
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
  const effectContext = createRenderContext(context.canvas.width, context.canvas.height, true)
  if (layer.source.kind === 'path-only-svg') drawSource(effectContext, layer)
  else {
    const resolved = resolveSourceImage(layer.source, layer.transform) ?? { image: layer.source, transform: layer.transform }
    drawTransformedImage(effectContext, resolved.image, resolved.transform)
  }
  const source = effectContext.getImageData(0, 0, effectContext.canvas.width, effectContext.canvas.height, { colorSpace: 'srgb' }).data
  const pixels = applyForegroundEffect(source, effectContext.canvas.width, effectContext.canvas.height, layer.effect)
  const imagePixels = new Uint8ClampedArray(pixels.buffer as ArrayBuffer, pixels.byteOffset, pixels.byteLength)
  effectContext.putImageData(new ImageData(imagePixels, effectContext.canvas.width, effectContext.canvas.height, { colorSpace: 'srgb' }), 0, 0)
  context.drawImage(effectContext.canvas, 0, 0)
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
  const context = createRenderContext(plan.viewport.width, plan.viewport.height, true)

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
  observation?: DeliveryRasterObservation,
): Uint8Array {
  const plan = createRenderPlan(project, {
    size: options.size,
    safeZoneRatio: options.safeZoneRatio,
    composition: 'foreground',
    monochrome: options.monochrome,
  })
  const settle = observation?.begin(plan.viewport.width, plan.viewport.height)
  try {
    const bytes = encodeRgbaPng(plan.viewport.width, plan.viewport.height, renderPlanPixels(plan))
    settle?.(true)
    return bytes
  } catch (caught) {
    settle?.(false)
    throw caught
  }
}

export function renderBackgroundPng(
  project: RenderProject,
  options: Readonly<{ size: number; safeZoneRatio: number }>,
  observation?: DeliveryRasterObservation,
): Uint8Array {
  const plan = createRenderPlan(project, {
    size: options.size,
    safeZoneRatio: options.safeZoneRatio,
    composition: 'background',
  })
  const settle = observation?.begin(plan.viewport.width, plan.viewport.height)
  try {
    const bytes = encodeRgbaPng(plan.viewport.width, plan.viewport.height, renderPlanPixels(plan))
    settle?.(true)
    return bytes
  } catch (caught) {
    settle?.(false)
    throw caught
  }
}

export function renderProjectPng(
  project: RenderProject,
  options: RasterRenderOptions,
  observation?: DeliveryRasterObservation,
): Uint8Array {
  const plan = createRenderPlan(project, {
    size: options.size,
    safeZoneRatio: options.safeZoneRatio,
    clip: options.clip,
  })
  const settle = observation?.begin(plan.viewport.width, plan.viewport.height)
  try {
    const bytes = encodeRgbaPng(plan.viewport.width, plan.viewport.height, renderPlanPixels(plan))
    settle?.(true)
    return bytes
  } catch (caught) {
    settle?.(false)
    throw caught
  }
}
