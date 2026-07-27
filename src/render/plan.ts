import { IconError } from '../core/IconError'
import { canonicalSvgViewportBounds } from '../model/svg-viewport'
import type {
  Color,
  ImportedRaster,
  ImportedSafeSvg,
  ImportedSource,
  ImportedSvg,
  SharedRecipe,
} from '../model/types'
import { createForegroundEffectPlan, type ForegroundEffectPlan } from './effects'

export type RenderTransform = Readonly<{
  scale: number
  translateX: number
  translateY: number
}>

type RenderableSource = ImportedSvg | ImportedSafeSvg | ImportedRaster

const renderProjectBrand: unique symbol = Symbol('resolved-render-project')

export type RenderProject = Readonly<{
  source: ImportedSource
  recipe: SharedRecipe
  [renderProjectBrand]: true
}>

export function createRenderProject(source: ImportedSource, recipe: SharedRecipe): RenderProject {
  return Object.freeze({ source, recipe, [renderProjectBrand]: true as const })
}

export type RenderPlanLayer = Readonly<
  | {
      kind: 'solid'
      role: 'background'
      color: Color
    }
  | {
      kind: 'linear-gradient'
      role: 'background'
      startColor: Color
      endColor: Color
      startX: number
      startY: number
      endX: number
      endY: number
    }
  | {
      kind: 'image'
      role: 'background'
      image: ImportedRaster
      transform: RenderTransform
    }
  | {
      kind: 'source'
      role: 'foreground' | 'monochrome'
      source: RenderableSource
      transform: RenderTransform
      monochrome: boolean
      effect: ForegroundEffectPlan | undefined
    }
>

export type RenderPlan = Readonly<{
  viewport: Readonly<{ width: number; height: number }>
  clip: RenderClip | undefined
  layers: readonly RenderPlanLayer[]
}>

export type RenderClipRequest = Readonly<
  | {
      kind: 'circle'
      coverageSampleGrid: number
    }
  | {
      kind: 'superellipse'
      exponent: number
      coverageSampleGrid: number
    }
>

export type RenderClip = Readonly<
  | {
      kind: 'circle'
      centerX: number
      centerY: number
      radius: number
      coverageSampleGrid: number
    }
  | {
      kind: 'superellipse'
      centerX: number
      centerY: number
      radiusX: number
      radiusY: number
      exponent: number
      coverageSampleGrid: number
    }
>

export type RenderPlanRequest = Readonly<{
  size: number
  safeZoneRatio: number
  composition?: 'composite' | 'foreground' | 'background'
  monochrome?: boolean
  clip?: RenderClipRequest
}>

function finitePositive(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new IconError('render.invalid-plan', `${label} must be a finite positive number.`)
  }
  return value
}

function finitePositiveInteger(value: number, label: string): number {
  const result = finitePositive(value, label)
  if (!Number.isInteger(result)) {
    throw new IconError('render.invalid-plan', `${label} must be an integer.`)
  }
  return result
}

function canonicalZero(value: number): number {
  return Object.is(value, -0) ? 0 : value
}

function canonicalRenderableSource(source: ImportedSource): RenderableSource {
  return source.kind === 'text' || source.kind === 'catalog' ? source.canonicalAsset : source
}

function resolveClip(request: RenderClipRequest | undefined, size: number): RenderClip | undefined {
  if (!request) return undefined
  const coverageSampleGrid = finitePositiveInteger(request.coverageSampleGrid, 'Clip coverage sample grid')
  const centerX = size / 2
  const centerY = size / 2

  if (request.kind === 'circle') {
    return Object.freeze({
      kind: 'circle',
      centerX,
      centerY,
      radius: size / 2,
      coverageSampleGrid,
    })
  }

  const exponent = finitePositive(request.exponent, 'Superellipse exponent')
  return Object.freeze({
    kind: 'superellipse',
    centerX,
    centerY,
    radiusX: size / 2,
    radiusY: size / 2,
    exponent,
    coverageSampleGrid,
  })
}

function sourceBounds(source: RenderableSource, trim: boolean): Readonly<{
  minX: number
  minY: number
  width: number
  height: number
}> {
  if (trim) {
    if (source.kind === 'path-only-svg') {
      if (!source.filledBounds) {
        throw new IconError('render.empty-trim', 'Trim requires at least one source contour with a visible filled region.')
      }
      return source.filledBounds
    }
    if (!source.alphaBounds) {
      throw new IconError('render.empty-trim', 'Trim requires at least one source pixel with non-zero alpha.')
    }
    return source.alphaBounds
  }
  return source.kind === 'path-only-svg'
    ? canonicalSvgViewportBounds(source.viewBox)
    : { minX: 0, minY: 0, width: source.width, height: source.height }
}

function linearGradientLayer(
  background: Extract<SharedRecipe['background'], { kind: 'linear-gradient' }>,
  width: number,
  height: number,
): Extract<RenderPlanLayer, { kind: 'linear-gradient' }> {
  if (!Number.isFinite(background.angleDegrees) || background.angleDegrees < 0 || background.angleDegrees >= 360) {
    throw new IconError('render.invalid-plan', 'Linear gradient angle must be at least 0 and less than 360 degrees.')
  }
  const radians = background.angleDegrees * Math.PI / 180
  const unitX = Math.cos(radians)
  const unitY = Math.sin(radians)
  const halfLength = (Math.abs(width * unitX) + Math.abs(height * unitY)) / 2
  const centerX = width / 2
  const centerY = height / 2
  return Object.freeze({
    kind: 'linear-gradient' as const,
    role: 'background' as const,
    startColor: background.startColor,
    endColor: background.endColor,
    startX: centerX - unitX * halfLength,
    startY: centerY - unitY * halfLength,
    endX: centerX + unitX * halfLength,
    endY: centerY + unitY * halfLength,
  })
}

function backgroundImageLayer(
  background: Extract<SharedRecipe['background'], { kind: 'image' }>,
  width: number,
  height: number,
): Extract<RenderPlanLayer, { kind: 'image' }> {
  const imageWidth = finitePositiveInteger(background.image.width, 'Background image width')
  const imageHeight = finitePositiveInteger(background.image.height, 'Background image height')
  if (
    !Number.isFinite(background.positionX)
    || background.positionX < -1
    || background.positionX > 1
    || !Number.isFinite(background.positionY)
    || background.positionY < -1
    || background.positionY > 1
  ) {
    throw new IconError('render.invalid-plan', 'Background image position must use normalized values from -1 to 1.')
  }
  if (background.fit !== 'cover' && background.fit !== 'contain') {
    throw new IconError('render.invalid-plan', 'Background image fit must be cover or contain.')
  }
  const scale = background.fit === 'cover'
    ? Math.max(width / imageWidth, height / imageHeight)
    : Math.min(width / imageWidth, height / imageHeight)
  const scaledWidth = imageWidth * scale
  const scaledHeight = imageHeight * scale
  const alignmentX = (background.positionX + 1) / 2
  const alignmentY = (background.positionY + 1) / 2
  return Object.freeze({
    kind: 'image' as const,
    role: 'background' as const,
    image: background.image,
    transform: Object.freeze({
      scale,
      translateX: canonicalZero((width - scaledWidth) * alignmentX),
      translateY: canonicalZero((height - scaledHeight) * alignmentY),
    }),
  })
}

export function createRenderPlan(project: RenderProject, request: RenderPlanRequest): RenderPlan {
  const size = finitePositiveInteger(request.size, 'Render size')
  const safeZoneRatio = finitePositive(request.safeZoneRatio, 'Safe-zone ratio')
  const foreground = project.recipe.foreground
  const foregroundScale = finitePositive(foreground.scale, 'Foreground scale')
  if (!Number.isFinite(foreground.positionX) || !Number.isFinite(foreground.positionY)) {
    throw new IconError('render.invalid-plan', 'Foreground position must use finite normalized values.')
  }
  if (!Number.isFinite(foreground.padding) || foreground.padding < 0 || foreground.padding >= 0.5) {
    throw new IconError('render.invalid-plan', 'Foreground padding must be at least 0 and less than 0.5.')
  }
  if (!['none', 'drop-shadow', 'cast-shadow', 'score'].includes(foreground.effect)) {
    throw new IconError('render.invalid-plan', 'Foreground effect is not supported.')
  }
  const composition = request.composition ?? 'composite'
  const layers: RenderPlanLayer[] = []

  if (composition !== 'foreground') {
    const background = project.recipe.background
    layers.push(background.kind === 'solid'
      ? Object.freeze({
          kind: 'solid' as const,
          role: 'background' as const,
          color: background.color,
        })
      : background.kind === 'linear-gradient'
        ? linearGradientLayer(background, size, size)
        : backgroundImageLayer(background, size, size))
  }

  if (composition !== 'background') {
    const source = canonicalRenderableSource(project.source)
    const bounds = sourceBounds(source, foreground.trim)
    const contentSize = size * safeZoneRatio
    const scale = contentSize * (1 - foreground.padding * 2) * foregroundScale / Math.max(bounds.width, bounds.height)
    const monochrome = request.monochrome ?? false
    layers.push(Object.freeze({
      kind: 'source',
      role: monochrome ? 'monochrome' : 'foreground',
      source,
      transform: Object.freeze({
        scale,
        translateX: size / 2 + foreground.positionX * contentSize / 2 - scale * (bounds.minX + bounds.width / 2),
        translateY: size / 2 + foreground.positionY * contentSize / 2 - scale * (bounds.minY + bounds.height / 2),
      }),
      monochrome,
      effect: monochrome ? undefined : createForegroundEffectPlan(foreground.effect, size),
    }))
  }

  return Object.freeze({
    viewport: Object.freeze({ width: size, height: size }),
    clip: resolveClip(request.clip, size),
    layers: Object.freeze(layers),
  })
}
