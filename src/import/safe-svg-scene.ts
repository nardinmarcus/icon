import { IconError } from '../core/IconError'
import { deepFreeze } from '../core/freeze'
import type { DecodedRaster } from './raster'

export type SceneMatrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number]
export type SceneColor = readonly [red: number, green: number, blue: number, alpha: number]

export type ScenePaint =
  | Readonly<{ kind: 'none' }>
  | Readonly<{ kind: 'solid'; color: SceneColor }>
  | Readonly<{ kind: 'gradient'; id: string }>

export type SceneStyle = Readonly<{
  fill: ScenePaint
  fillOpacity: number
  fillRule: CanvasFillRule
  stroke: ScenePaint
  strokeOpacity: number
  strokeWidth: number
  strokeLineCap: CanvasLineCap
  strokeLineJoin: CanvasLineJoin
  strokeMiterLimit: number
  strokeDash: readonly number[]
  strokeDashOffset: number
}>

type SceneNodeBase = Readonly<{
  transform: SceneMatrix
  opacity: number
  clipPath?: string
  mask?: string
}>

export type SceneGroup = SceneNodeBase & Readonly<{
  kind: 'group'
  children: readonly SceneNode[]
}>

type StyledSceneNode = SceneNodeBase & Readonly<{ style: SceneStyle }>

export type ScenePath = StyledSceneNode & Readonly<{ kind: 'path'; d: string }>
export type SceneRect = StyledSceneNode & Readonly<{ kind: 'rect'; x: number; y: number; width: number; height: number; rx: number; ry: number }>
export type SceneCircle = StyledSceneNode & Readonly<{ kind: 'circle'; cx: number; cy: number; r: number }>
export type SceneEllipse = StyledSceneNode & Readonly<{ kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number }>
export type SceneLine = StyledSceneNode & Readonly<{ kind: 'line'; x1: number; y1: number; x2: number; y2: number }>
export type ScenePolyline = StyledSceneNode & Readonly<{ kind: 'polyline'; points: readonly (readonly [number, number])[] }>
export type ScenePolygon = StyledSceneNode & Readonly<{ kind: 'polygon'; points: readonly (readonly [number, number])[] }>

export type SceneShape = ScenePath | SceneRect | SceneCircle | SceneEllipse | SceneLine | ScenePolyline | ScenePolygon
export type SceneNode = SceneGroup | SceneShape

export type SceneGradientStop = Readonly<{ offset: number; color: SceneColor }>
export type SceneLinearGradient = Readonly<{
  kind: 'linear-gradient'
  id: string
  transform: SceneMatrix
  x1: number
  y1: number
  x2: number
  y2: number
  stops: readonly SceneGradientStop[]
}>
export type SceneRadialGradient = Readonly<{
  kind: 'radial-gradient'
  id: string
  transform: SceneMatrix
  cx: number
  cy: number
  r: number
  fx: number
  fy: number
  fr: number
  stops: readonly SceneGradientStop[]
}>
export type SceneGradient = SceneLinearGradient | SceneRadialGradient

export type SceneClipPath = Readonly<{
  id: string
  transform: SceneMatrix
  children: readonly SceneNode[]
}>

export type SceneMask = Readonly<{
  id: string
  transform: SceneMatrix
  x: number
  y: number
  width: number
  height: number
  children: readonly SceneNode[]
}>

export type SafeSvgScene = Readonly<{
  width: number
  height: number
  viewBox: Readonly<{ minX: number; minY: number; width: number; height: number }>
  preserveAspectRatio: string
  root: SceneGroup
  gradients: Readonly<Record<string, SceneGradient>>
  clipPaths: Readonly<Record<string, SceneClipPath>>
  masks: Readonly<Record<string, SceneMask>>
}>

const identity: SceneMatrix = [1, 0, 0, 1, 0, 0]
const drawableNames = new Set(['g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'])
const MAX_EFFECT_DEPTH = 24
const MAX_EFFECT_COUNT = 128
const MAX_OFFSCREEN_PIXELS = 16_000_000

function fail(code: string, message: string): never {
  throw new IconError(code, message)
}

function number(value: string | null, fallback = 0): number {
  if (value === null) return fallback
  const parsed = Number(value.replace(/px$/, ''))
  if (!Number.isFinite(parsed)) fail('svg.scene-number', `Safe SVG scene contains an invalid number: ${value}.`)
  return parsed
}

function unitInterval(value: string | null, fallback = 1): number {
  const parsed = number(value, fallback)
  if (parsed < 0 || parsed > 1) fail('svg.scene-opacity', 'Safe SVG scene opacity must be between 0 and 1.')
  return parsed
}

function percentage(value: string | null, fallback: number): number {
  if (value === null) return fallback
  const parsed = value.endsWith('%') ? Number(value.slice(0, -1)) / 100 : Number(value)
  if (!Number.isFinite(parsed)) fail('svg.scene-percentage', `Safe SVG scene contains an invalid percentage: ${value}.`)
  return parsed
}

function matrixMultiply(left: SceneMatrix, right: SceneMatrix): SceneMatrix {
  return [
    left[0] * right[0] + left[2] * right[1],
    left[1] * right[0] + left[3] * right[1],
    left[0] * right[2] + left[2] * right[3],
    left[1] * right[2] + left[3] * right[3],
    left[0] * right[4] + left[2] * right[5] + left[4],
    left[1] * right[4] + left[3] * right[5] + left[5],
  ]
}

function parseTransform(value: string | null): SceneMatrix {
  if (!value) return identity
  let result = identity
  const functions = value.matchAll(/([A-Za-z]+)\(([^)]*)\)/g)
  for (const match of functions) {
    const values = match[2].trim().split(/[\s,]+/).filter(Boolean).map(Number)
    if (values.some((entry) => !Number.isFinite(entry))) fail('svg.scene-transform', 'Safe SVG transform contains an invalid number.')
    let next: SceneMatrix
    switch (match[1]) {
      case 'matrix':
        if (values.length !== 6) return fail('svg.scene-transform', 'matrix() requires six numbers.')
        next = values as unknown as SceneMatrix
        break
      case 'translate':
        if (values.length < 1 || values.length > 2) return fail('svg.scene-transform', 'translate() requires one or two numbers.')
        next = [1, 0, 0, 1, values[0], values[1] ?? 0]
        break
      case 'scale':
        if (values.length < 1 || values.length > 2) return fail('svg.scene-transform', 'scale() requires one or two numbers.')
        next = [values[0], 0, 0, values[1] ?? values[0], 0, 0]
        break
      case 'rotate': {
        if (values.length !== 1 && values.length !== 3) return fail('svg.scene-transform', 'rotate() requires one or three numbers.')
        const radians = values[0] * Math.PI / 180
        const rotation: SceneMatrix = [Math.cos(radians), Math.sin(radians), -Math.sin(radians), Math.cos(radians), 0, 0]
        next = values.length === 1
          ? rotation
          : matrixMultiply(matrixMultiply([1, 0, 0, 1, values[1], values[2]], rotation), [1, 0, 0, 1, -values[1], -values[2]])
        break
      }
      case 'skewX':
        if (values.length !== 1) return fail('svg.scene-transform', 'skewX() requires one number.')
        next = [1, 0, Math.tan(values[0] * Math.PI / 180), 1, 0, 0]
        break
      case 'skewY':
        if (values.length !== 1) return fail('svg.scene-transform', 'skewY() requires one number.')
        next = [1, Math.tan(values[0] * Math.PI / 180), 0, 1, 0, 0]
        break
      default:
        return fail('svg.scene-transform', `Unsupported safe SVG transform: ${match[1]}.`)
    }
    result = matrixMultiply(result, next)
  }
  return result
}

function parseColor(value: string): SceneColor {
  const normalized = value.toLowerCase()
  const named: Readonly<Record<string, SceneColor>> = {
    black: [0, 0, 0, 255],
    white: [255, 255, 255, 255],
    red: [255, 0, 0, 255],
    green: [0, 128, 0, 255],
    blue: [0, 0, 255, 255],
    transparent: [0, 0, 0, 0],
  }
  if (named[normalized]) return named[normalized]
  if (normalized.startsWith('#')) {
    const hex = normalized.slice(1)
    if (hex.length === 3 || hex.length === 4) {
      return [
        Number.parseInt(hex[0] + hex[0], 16),
        Number.parseInt(hex[1] + hex[1], 16),
        Number.parseInt(hex[2] + hex[2], 16),
        hex.length === 4 ? Number.parseInt(hex[3] + hex[3], 16) : 255,
      ]
    }
    if (hex.length === 6 || hex.length === 8) {
      return [
        Number.parseInt(hex.slice(0, 2), 16),
        Number.parseInt(hex.slice(2, 4), 16),
        Number.parseInt(hex.slice(4, 6), 16),
        hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) : 255,
      ]
    }
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(normalized)
  if (rgb) {
    const parts = rgb[1].split(/[\s,/]+/).filter(Boolean)
    if (parts.length === 3 || parts.length === 4) {
      const channels = parts.slice(0, 3).map((part) => part.endsWith('%') ? Math.round(Number(part.slice(0, -1)) * 2.55) : Number(part))
      const alpha = parts[3] === undefined ? 255 : Math.round((parts[3].endsWith('%') ? Number(parts[3].slice(0, -1)) / 100 : Number(parts[3])) * 255)
      if ([...channels, alpha].every((entry) => Number.isFinite(entry) && entry >= 0 && entry <= 255)) {
        return [channels[0], channels[1], channels[2], alpha]
      }
    }
  }
  return fail('svg.scene-color', `Unsupported safe SVG color: ${value}.`)
}

function parsePaint(value: string | null, fallback: ScenePaint): ScenePaint {
  if (value === null) return fallback
  if (value === 'none') return { kind: 'none' }
  const reference = /^url\(#([A-Za-z_][A-Za-z0-9_.-]*)\)$/.exec(value)
  if (reference) return { kind: 'gradient', id: reference[1] }
  return { kind: 'solid', color: parseColor(value) }
}

const initialStyle: SceneStyle = deepFreeze({
  fill: { kind: 'solid', color: [0, 0, 0, 255] },
  fillOpacity: 1,
  fillRule: 'nonzero',
  stroke: { kind: 'none' },
  strokeOpacity: 1,
  strokeWidth: 1,
  strokeLineCap: 'butt',
  strokeLineJoin: 'miter',
  strokeMiterLimit: 4,
  strokeDash: [],
  strokeDashOffset: 0,
})

function parseStyle(element: Element, inherited: SceneStyle): SceneStyle {
  const dash = element.getAttribute('stroke-dasharray')
  return deepFreeze({
    fill: parsePaint(element.getAttribute('fill'), inherited.fill),
    fillOpacity: unitInterval(element.getAttribute('fill-opacity'), inherited.fillOpacity),
    fillRule: (element.getAttribute('fill-rule') ?? inherited.fillRule) as CanvasFillRule,
    stroke: parsePaint(element.getAttribute('stroke'), inherited.stroke),
    strokeOpacity: unitInterval(element.getAttribute('stroke-opacity'), inherited.strokeOpacity),
    strokeWidth: number(element.getAttribute('stroke-width'), inherited.strokeWidth),
    strokeLineCap: (element.getAttribute('stroke-linecap') ?? inherited.strokeLineCap) as CanvasLineCap,
    strokeLineJoin: (element.getAttribute('stroke-linejoin') ?? inherited.strokeLineJoin) as CanvasLineJoin,
    strokeMiterLimit: number(element.getAttribute('stroke-miterlimit'), inherited.strokeMiterLimit),
    strokeDash: dash === null ? inherited.strokeDash : dash === 'none' ? [] : dash.split(/[\s,]+/).map(Number),
    strokeDashOffset: number(element.getAttribute('stroke-dashoffset'), inherited.strokeDashOffset),
  })
}

function nodeBase(element: Element): SceneNodeBase {
  const localReference = (name: string) => {
    const value = element.getAttribute(name)
    return value ? /^url\(#([A-Za-z_][A-Za-z0-9_.-]*)\)$/.exec(value)?.[1] : undefined
  }
  return {
    transform: parseTransform(element.getAttribute('transform')),
    opacity: unitInterval(element.getAttribute('opacity')),
    clipPath: localReference('clip-path'),
    mask: localReference('mask'),
  }
}

function parsePoints(value: string | null): readonly (readonly [number, number])[] {
  const values = (value ?? '').trim().split(/[\s,]+/).filter(Boolean).map(Number)
  const points: Array<readonly [number, number]> = []
  for (let index = 0; index < values.length; index += 2) points.push([values[index], values[index + 1]])
  return deepFreeze(points)
}

function parseNode(element: Element, inherited: SceneStyle): SceneNode {
  const style = parseStyle(element, inherited)
  const base = nodeBase(element)
  switch (element.localName) {
    case 'g':
      return deepFreeze({ ...base, kind: 'group', children: parseDrawableChildren(element, style) })
    case 'path':
      return deepFreeze({ ...base, kind: 'path', style, d: element.getAttribute('d') ?? '' })
    case 'rect': {
      const width = number(element.getAttribute('width'))
      const height = number(element.getAttribute('height'))
      const rx = number(element.getAttribute('rx'), number(element.getAttribute('ry')))
      const ry = number(element.getAttribute('ry'), rx)
      return deepFreeze({ ...base, kind: 'rect', style, x: number(element.getAttribute('x')), y: number(element.getAttribute('y')), width, height, rx, ry })
    }
    case 'circle':
      return deepFreeze({ ...base, kind: 'circle', style, cx: number(element.getAttribute('cx')), cy: number(element.getAttribute('cy')), r: number(element.getAttribute('r')) })
    case 'ellipse':
      return deepFreeze({ ...base, kind: 'ellipse', style, cx: number(element.getAttribute('cx')), cy: number(element.getAttribute('cy')), rx: number(element.getAttribute('rx')), ry: number(element.getAttribute('ry')) })
    case 'line':
      return deepFreeze({ ...base, kind: 'line', style, x1: number(element.getAttribute('x1')), y1: number(element.getAttribute('y1')), x2: number(element.getAttribute('x2')), y2: number(element.getAttribute('y2')) })
    case 'polyline':
      return deepFreeze({ ...base, kind: 'polyline', style, points: parsePoints(element.getAttribute('points')) })
    case 'polygon':
      return deepFreeze({ ...base, kind: 'polygon', style, points: parsePoints(element.getAttribute('points')) })
    default:
      return fail('svg.scene-element', `Unsupported scene element: ${element.localName}.`)
  }
}

function parseDrawableChildren(element: Element, inherited: SceneStyle): readonly SceneNode[] {
  return deepFreeze([...element.children]
    .filter((child) => drawableNames.has(child.localName))
    .map((child) => parseNode(child, inherited)))
}

function parseStops(element: Element): readonly SceneGradientStop[] {
  const stops = [...element.children].filter((child) => child.localName === 'stop').map((stop) => {
    const color = parseColor(stop.getAttribute('stop-color') ?? 'black')
    const opacity = unitInterval(stop.getAttribute('stop-opacity'))
    return deepFreeze({ offset: Math.max(0, Math.min(1, percentage(stop.getAttribute('offset'), 0))), color: [color[0], color[1], color[2], Math.round(color[3] * opacity)] as SceneColor })
  })
  return deepFreeze(stops)
}

function parseGradient(element: Element): SceneGradient {
  const id = element.getAttribute('id') ?? fail('svg.scene-id', 'A safe SVG gradient requires an id.')
  const transform = parseTransform(element.getAttribute('gradientTransform'))
  const stops = parseStops(element)
  if (element.localName === 'linearGradient') {
    return deepFreeze({
      kind: 'linear-gradient', id, transform,
      x1: number(element.getAttribute('x1')), y1: number(element.getAttribute('y1')),
      x2: number(element.getAttribute('x2'), 1), y2: number(element.getAttribute('y2')),
      stops,
    })
  }
  const cx = number(element.getAttribute('cx'), 0.5)
  const cy = number(element.getAttribute('cy'), 0.5)
  const r = number(element.getAttribute('r'), 0.5)
  return deepFreeze({
    kind: 'radial-gradient', id, transform, cx, cy, r,
    fx: number(element.getAttribute('fx'), cx), fy: number(element.getAttribute('fy'), cy),
    fr: number(element.getAttribute('fr')), stops,
  })
}

function parseResources(root: Element): Pick<SafeSvgScene, 'gradients' | 'clipPaths' | 'masks'> {
  const gradients: Record<string, SceneGradient> = {}
  const clipPaths: Record<string, SceneClipPath> = {}
  const masks: Record<string, SceneMask> = {}
  for (const element of root.querySelectorAll('linearGradient, radialGradient, clipPath, mask')) {
    const id = element.getAttribute('id') ?? fail('svg.scene-id', `${element.localName} requires an id.`)
    if (element.localName === 'linearGradient' || element.localName === 'radialGradient') {
      gradients[id] = parseGradient(element)
    } else if (element.localName === 'clipPath') {
      clipPaths[id] = deepFreeze({ id, transform: parseTransform(element.getAttribute('transform')), children: parseDrawableChildren(element, initialStyle) })
    } else {
      masks[id] = deepFreeze({
        id,
        transform: parseTransform(element.getAttribute('transform')),
        x: number(element.getAttribute('x')),
        y: number(element.getAttribute('y')),
        width: number(element.getAttribute('width')),
        height: number(element.getAttribute('height')),
        children: parseDrawableChildren(element, initialStyle),
      })
    }
  }
  return { gradients: deepFreeze(gradients), clipPaths: deepFreeze(clipPaths), masks: deepFreeze(masks) }
}

export function buildSafeSvgScene(normalizedSource: string, width: number, height: number): SafeSvgScene {
  const document = new DOMParser().parseFromString(normalizedSource, 'image/svg+xml')
  if (document.getElementsByTagNameNS('*', 'parsererror').length > 0) {
    fail('svg.scene-parse', 'Normalized safe SVG is not well-formed XML.')
  }
  const root = document.documentElement
  if (root.localName !== 'svg') fail('svg.scene-root', 'Normalized safe SVG must have an svg root.')
  const viewBoxValues = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  if (viewBoxValues.length !== 4 || viewBoxValues.some((value) => !Number.isFinite(value))) fail('svg.scene-viewbox', 'Normalized safe SVG requires a finite viewBox.')
  const inherited = parseStyle(root, initialStyle)
  const resources = parseResources(root)
  return deepFreeze({
    width,
    height,
    viewBox: { minX: viewBoxValues[0], minY: viewBoxValues[1], width: viewBoxValues[2], height: viewBoxValues[3] },
    preserveAspectRatio: root.getAttribute('preserveAspectRatio') ?? 'xMidYMid meet',
    root: { ...nodeBase(root), kind: 'group', children: parseDrawableChildren(root, inherited) },
    ...resources,
  })
}

function applyTransform(context: CanvasRenderingContext2D, transform: SceneMatrix): void {
  context.transform(...transform)
}

function shapePath(shape: SceneShape): Path2D {
  if (shape.kind === 'path') return new Path2D(shape.d)
  const path = new Path2D()
  if (shape.kind === 'rect') {
    const rx = Math.min(Math.max(0, shape.rx), shape.width / 2)
    const ry = Math.min(Math.max(0, shape.ry), shape.height / 2)
    if (rx > 0 && ry > 0) {
      path.moveTo(shape.x + rx, shape.y)
      path.lineTo(shape.x + shape.width - rx, shape.y)
      path.ellipse(shape.x + shape.width - rx, shape.y + ry, rx, ry, 0, -Math.PI / 2, 0)
      path.lineTo(shape.x + shape.width, shape.y + shape.height - ry)
      path.ellipse(shape.x + shape.width - rx, shape.y + shape.height - ry, rx, ry, 0, 0, Math.PI / 2)
      path.lineTo(shape.x + rx, shape.y + shape.height)
      path.ellipse(shape.x + rx, shape.y + shape.height - ry, rx, ry, 0, Math.PI / 2, Math.PI)
      path.lineTo(shape.x, shape.y + ry)
      path.ellipse(shape.x + rx, shape.y + ry, rx, ry, 0, Math.PI, Math.PI * 1.5)
      path.closePath()
    } else {
      path.rect(shape.x, shape.y, shape.width, shape.height)
    }
  } else if (shape.kind === 'circle') {
    path.ellipse(shape.cx, shape.cy, shape.r, shape.r, 0, 0, Math.PI * 2)
  } else if (shape.kind === 'ellipse') {
    path.ellipse(shape.cx, shape.cy, shape.rx, shape.ry, 0, 0, Math.PI * 2)
  } else if (shape.kind === 'line') {
    path.moveTo(shape.x1, shape.y1)
    path.lineTo(shape.x2, shape.y2)
  } else {
    shape.points.forEach(([x, y], index) => index === 0 ? path.moveTo(x, y) : path.lineTo(x, y))
    if (shape.kind === 'polygon') path.closePath()
  }
  return path
}

function cssColor(color: SceneColor): string {
  return `rgba(${color[0]} ${color[1]} ${color[2]} / ${color[3] / 255})`
}

function paintStyle(context: CanvasRenderingContext2D, paint: ScenePaint, scene: SafeSvgScene): string | CanvasGradient | undefined {
  if (paint.kind === 'none') return undefined
  if (paint.kind === 'solid') return cssColor(paint.color)
  const gradient = scene.gradients[paint.id]
  if (!gradient) return fail('svg.scene-gradient', `Scene gradient is missing: ${paint.id}.`)
  context.save()
  applyTransform(context, gradient.transform)
  const canvasGradient = gradient.kind === 'linear-gradient'
    ? context.createLinearGradient(gradient.x1, gradient.y1, gradient.x2, gradient.y2)
    : context.createRadialGradient(gradient.fx, gradient.fy, gradient.fr, gradient.cx, gradient.cy, gradient.r)
  context.restore()
  for (const stop of gradient.stops) canvasGradient.addColorStop(stop.offset, cssColor(stop.color))
  return canvasGradient
}

function drawShape(context: CanvasRenderingContext2D, shape: SceneShape, scene: SafeSvgScene): void {
  const path = shapePath(shape)
  const fill = paintStyle(context, shape.style.fill, scene)
  if (fill) {
    context.save()
    context.globalAlpha *= shape.style.fillOpacity
    context.fillStyle = fill
    context.fill(path, shape.style.fillRule)
    context.restore()
  }
  const stroke = paintStyle(context, shape.style.stroke, scene)
  if (stroke && shape.style.strokeWidth > 0) {
    context.save()
    context.globalAlpha *= shape.style.strokeOpacity
    context.strokeStyle = stroke
    context.lineWidth = shape.style.strokeWidth
    context.lineCap = shape.style.strokeLineCap
    context.lineJoin = shape.style.strokeLineJoin
    context.miterLimit = shape.style.strokeMiterLimit
    context.setLineDash([...shape.style.strokeDash])
    context.lineDashOffset = shape.style.strokeDashOffset
    context.stroke(path)
    context.restore()
  }
}

function createCanvas(width: number, height: number): Readonly<{ canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { alpha: true, colorSpace: 'srgb', willReadFrequently: true })
  if (!context) return fail('svg.scene-canvas', '2D canvas is unavailable for safe SVG scene rendering.')
  context.clearRect(0, 0, width, height)
  return { canvas, context }
}

function renderChildren(context: CanvasRenderingContext2D, children: readonly SceneNode[], scene: SafeSvgScene): void {
  for (const child of children) renderNode(context, child, scene)
}

function drawClipNode(context: CanvasRenderingContext2D, node: SceneNode): void {
  context.save()
  applyTransform(context, node.transform)
  if (node.kind === 'group') {
    for (const child of node.children) drawClipNode(context, child)
  } else {
    context.fillStyle = '#ffffff'
    context.globalAlpha = 1
    context.fill(shapePath(node), 'nonzero')
  }
  context.restore()
}

function applyAlphaSurface(layer: HTMLCanvasElement, alphaSurface: HTMLCanvasElement): void {
  const layerContext = layer.getContext('2d', { alpha: true, colorSpace: 'srgb' })
  if (!layerContext) return fail('svg.scene-canvas', '2D canvas is unavailable for safe SVG effect compositing.')
  layerContext.save()
  layerContext.setTransform(1, 0, 0, 1, 0, 0)
  layerContext.globalCompositeOperation = 'destination-in'
  layerContext.drawImage(alphaSurface, 0, 0)
  layerContext.restore()
}

function applyClipMask(layer: HTMLCanvasElement, baseTransform: DOMMatrix, id: string, scene: SafeSvgScene): void {
  const clip = scene.clipPaths[id]
  if (!clip) return fail('svg.scene-clip', `Scene clipPath is missing: ${id}.`)
  const clipSurface = createCanvas(scene.width, scene.height)
  clipSurface.context.setTransform(baseTransform)
  clipSurface.context.save()
  applyTransform(clipSurface.context, clip.transform)
  for (const child of clip.children) drawClipNode(clipSurface.context, child)
  clipSurface.context.restore()
  applyAlphaSurface(layer, clipSurface.canvas)
}

function applyMask(layer: HTMLCanvasElement, baseTransform: DOMMatrix, id: string, scene: SafeSvgScene): void {
  const mask = scene.masks[id]
  if (!mask) return fail('svg.scene-mask', `Scene mask is missing: ${id}.`)
  const maskSurface = createCanvas(scene.width, scene.height)
  maskSurface.context.setTransform(baseTransform)
  maskSurface.context.save()
  applyTransform(maskSurface.context, mask.transform)
  maskSurface.context.beginPath()
  maskSurface.context.rect(mask.x, mask.y, mask.width, mask.height)
  maskSurface.context.clip()
  renderChildren(maskSurface.context, mask.children, scene)
  maskSurface.context.restore()

  applyAlphaSurface(layer, maskSurface.canvas)
}

function renderCore(context: CanvasRenderingContext2D, node: SceneNode, scene: SafeSvgScene): void {
  if (node.kind === 'group') renderChildren(context, node.children, scene)
  else drawShape(context, node, scene)
}

function renderNode(context: CanvasRenderingContext2D, node: SceneNode, scene: SafeSvgScene): void {
  context.save()
  applyTransform(context, node.transform)
  if (node.clipPath || node.mask || node.opacity < 1) {
    const surface = createCanvas(scene.width, scene.height)
    const transform = context.getTransform()
    surface.context.setTransform(transform)
    renderCore(surface.context, node, scene)
    if (node.clipPath) applyClipMask(surface.canvas, transform, node.clipPath, scene)
    if (node.mask) applyMask(surface.canvas, transform, node.mask, scene)
    context.save()
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.globalAlpha *= node.opacity
    context.drawImage(surface.canvas, 0, 0)
    context.restore()
  } else {
    renderCore(context, node, scene)
  }
  context.restore()
}

function applyViewBox(context: CanvasRenderingContext2D, scene: SafeSvgScene): void {
  const { viewBox } = scene
  const scaleX = scene.width / viewBox.width
  const scaleY = scene.height / viewBox.height
  if (scene.preserveAspectRatio === 'none') {
    context.transform(scaleX, 0, 0, scaleY, -viewBox.minX * scaleX, -viewBox.minY * scaleY)
    return
  }
  const [alignment, mode = 'meet'] = scene.preserveAspectRatio.split(/\s+/)
  const scale = mode === 'slice' ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY)
  const spareX = scene.width - viewBox.width * scale
  const spareY = scene.height - viewBox.height * scale
  const offsetX = alignment.includes('xMax') ? spareX : alignment.includes('xMid') ? spareX / 2 : 0
  const offsetY = alignment.includes('YMax') ? spareY : alignment.includes('YMid') ? spareY / 2 : 0
  context.transform(scale, 0, 0, scale, offsetX - viewBox.minX * scale, offsetY - viewBox.minY * scale)
}

type EffectBudget = {
  effectCount: number
  maxDepth: number
  offscreenSurfaces: number
}

function inspectEffectNode(node: SceneNode, scene: SafeSvgScene, parentDepth: number, budget: EffectBudget): void {
  const hasEffect = node.opacity < 1 || node.clipPath !== undefined || node.mask !== undefined
  const depth = parentDepth + (hasEffect ? 1 : 0)
  if (hasEffect) {
    budget.effectCount += 1
    budget.maxDepth = Math.max(budget.maxDepth, depth)
    budget.offscreenSurfaces += 1 + (node.clipPath ? 1 : 0) + (node.mask ? 1 : 0)
  }
  if (node.kind === 'group') {
    for (const child of node.children) inspectEffectNode(child, scene, depth, budget)
  }
  if (node.mask) {
    const mask = scene.masks[node.mask]
    if (!mask) return fail('svg.scene-mask', `Scene mask is missing: ${node.mask}.`)
    for (const child of mask.children) inspectEffectNode(child, scene, depth, budget)
  }
}

function preflightEffectBudget(scene: SafeSvgScene): void {
  const budget: EffectBudget = { effectCount: 0, maxDepth: 0, offscreenSurfaces: 0 }
  inspectEffectNode(scene.root, scene, 0, budget)
  const offscreenPixels = budget.offscreenSurfaces * scene.width * scene.height
  if (budget.maxDepth > MAX_EFFECT_DEPTH) {
    fail('svg.scene-effect-depth', `Safe SVG effects exceed the ${MAX_EFFECT_DEPTH} level depth limit.`)
  }
  if (budget.effectCount > MAX_EFFECT_COUNT) {
    fail('svg.scene-effect-count', `Safe SVG effects exceed the ${MAX_EFFECT_COUNT} node limit.`)
  }
  if (!Number.isSafeInteger(offscreenPixels) || offscreenPixels > MAX_OFFSCREEN_PIXELS) {
    fail('svg.scene-effect-pixels', `Safe SVG effects exceed the ${MAX_OFFSCREEN_PIXELS} aggregate offscreen pixel budget.`)
  }
}

export async function renderSafeSvgScene(normalizedSource: string, width: number, height: number): Promise<DecodedRaster> {
  return rasterizeSafeSvgScene(normalizedSource, width, height)
}

// Synchronous form used by the canonical renderer to re-rasterize a safe SVG
// at the resolution it is drawn into, instead of upscaling the import-time
// work copy. Requires a document (DOMParser and HTMLCanvasElement).
export function rasterizeSafeSvgScene(normalizedSource: string, width: number, height: number): DecodedRaster {
  const scene = buildSafeSvgScene(normalizedSource, width, height)
  preflightEffectBudget(scene)
  const surface = createCanvas(width, height)
  applyViewBox(surface.context, scene)
  renderNode(surface.context, scene.root, scene)
  return deepFreeze({
    width,
    height,
    rgba: Uint8ClampedArray.from(surface.context.getImageData(0, 0, width, height, { colorSpace: 'srgb' }).data),
  })
}
