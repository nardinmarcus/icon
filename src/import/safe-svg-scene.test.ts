import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildSafeSvgScene, renderSafeSvgScene } from './safe-svg-scene'

type Matrix = Readonly<{ a: number; b: number; c: number; d: number; e: number; f: number }>
type Pixel = readonly [number, number, number, number]

const identity: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

function multiply(left: Matrix, right: Matrix): Matrix {
  return {
    a: left.a * right.a + left.c * right.b,
    b: left.b * right.a + left.d * right.b,
    c: left.a * right.c + left.c * right.d,
    d: left.b * right.c + left.d * right.d,
    e: left.a * right.e + left.c * right.f + left.e,
    f: left.b * right.e + left.d * right.f + left.f,
  }
}

function inverse(matrix: Matrix): Matrix {
  const determinant = matrix.a * matrix.d - matrix.b * matrix.c
  return {
    a: matrix.d / determinant,
    b: -matrix.b / determinant,
    c: -matrix.c / determinant,
    d: matrix.a / determinant,
    e: (matrix.c * matrix.f - matrix.d * matrix.e) / determinant,
    f: (matrix.b * matrix.e - matrix.a * matrix.f) / determinant,
  }
}

function point(matrix: Matrix, x: number, y: number): readonly [number, number] {
  return [matrix.a * x + matrix.c * y + matrix.e, matrix.b * x + matrix.d * y + matrix.f]
}

type Shape = Readonly<{
  contains(x: number, y: number): boolean
  transform: Matrix
  winding: number
}>

const ellipseCalls: Array<readonly [number, number, number, number, number, number, number]> = []

class FakePath2D {
  readonly shapes: Shape[] = []
  private points: Array<readonly [number, number]> = []

  constructor(path?: string) {
    if (!path) return
    const points = [...path.matchAll(/[ML]\s*([-+\d.]+)[\s,]+([-+\d.]+)/gi)]
    points.forEach((match, index) => index === 0 ? this.moveTo(Number(match[1]), Number(match[2])) : this.lineTo(Number(match[1]), Number(match[2])))
    if (/z\s*$/i.test(path)) this.closePath()
  }

  rect(x: number, y: number, width: number, height: number): void {
    this.shapes.push({
      transform: identity,
      winding: 1,
      contains: (px, py) => px >= x && px <= x + width && py >= y && py <= y + height,
    })
  }

  roundRect(x: number, y: number, width: number, height: number): void {
    this.rect(x, y, width, height)
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, rotation = 0, startAngle = 0, endAngle = Math.PI * 2): void {
    ellipseCalls.push([cx, cy, rx, ry, rotation, startAngle, endAngle])
    this.shapes.push({
      transform: identity,
      winding: 1,
      contains: (px, py) => ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2 <= 1,
    })
  }

  moveTo(x: number, y: number): void {
    this.points = [[x, y]]
  }

  lineTo(x: number, y: number): void {
    this.points.push([x, y])
  }

  closePath(): void {
    const polygon = [...this.points]
    const signedArea = polygon.reduce((area, [x, y], index) => {
      const [nextX, nextY] = polygon[(index + 1) % polygon.length]
      return area + x * nextY - nextX * y
    }, 0)
    this.shapes.push({
      transform: identity,
      winding: signedArea >= 0 ? 1 : -1,
      contains: (x, y) => {
        let inside = false
        for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
          const [xi, yi] = polygon[index]
          const [xj, yj] = polygon[previous]
          if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
        }
        return inside
      },
    })
  }

  addPath(path: FakePath2D, transform = identity): void {
    this.shapes.push(...path.shapes.map((shape) => ({ ...shape, transform: multiply(transform, shape.transform) })))
  }
}

class FakeGradient {
  readonly stops: Array<readonly [number, Pixel]> = []

  constructor(
    readonly start: readonly [number, number],
    readonly end: readonly [number, number],
  ) {}

  addColorStop(offset: number, color: string): void {
    this.stops.push([offset, parseColor(color)])
    this.stops.sort(([left], [right]) => left - right)
  }

  colorAt(x: number, y: number): Pixel {
    const dx = this.end[0] - this.start[0]
    const dy = this.end[1] - this.start[1]
    const amount = Math.max(0, Math.min(1, ((x - this.start[0]) * dx + (y - this.start[1]) * dy) / (dx * dx + dy * dy)))
    const upperIndex = this.stops.findIndex(([offset]) => offset >= amount)
    if (upperIndex <= 0) return this.stops[0]?.[1] ?? [0, 0, 0, 0]
    if (upperIndex < 0) return this.stops.at(-1)?.[1] ?? [0, 0, 0, 0]
    const [lowerOffset, lower] = this.stops[upperIndex - 1]
    const [upperOffset, upper] = this.stops[upperIndex]
    const ratio = (amount - lowerOffset) / (upperOffset - lowerOffset || 1)
    return lower.map((channel, index) => Math.round(channel + (upper[index] - channel) * ratio)) as unknown as Pixel
  }
}

function parseColor(color: string): Pixel {
  if (/^#[0-9a-f]{6}$/i.test(color)) {
    return [Number.parseInt(color.slice(1, 3), 16), Number.parseInt(color.slice(3, 5), 16), Number.parseInt(color.slice(5, 7), 16), 255]
  }
  const match = /^rgba\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(color)
  if (!match) throw new Error(`Unexpected test color: ${color}`)
  return [Number(match[1]), Number(match[2]), Number(match[3]), Math.round(Number(match[4]) * 255)]
}

function blend(destination: Uint8ClampedArray, offset: number, source: Pixel, globalAlpha: number): void {
  const sourceAlpha = (source[3] / 255) * globalAlpha
  const destinationAlpha = destination[offset + 3] / 255
  const outputAlpha = sourceAlpha + destinationAlpha * (1 - sourceAlpha)
  if (outputAlpha === 0) return
  for (let channel = 0; channel < 3; channel += 1) {
    destination[offset + channel] = Math.round((source[channel] * sourceAlpha + destination[offset + channel] * destinationAlpha * (1 - sourceAlpha)) / outputAlpha)
  }
  destination[offset + 3] = Math.round(outputAlpha * 255)
}

class FakeCanvas {
  width = 300
  height = 150
  pixels = new Uint8ClampedArray(this.width * this.height * 4)
  private context?: FakeContext

  getContext(): FakeContext {
    if (this.pixels.length !== this.width * this.height * 4) this.pixels = new Uint8ClampedArray(this.width * this.height * 4)
    return this.context ??= new FakeContext(this)
  }
}

class FakeContext {
  fillStyle: string | FakeGradient = 'rgba(0 0 0 / 1)'
  strokeStyle: string | FakeGradient = 'rgba(0 0 0 / 1)'
  globalAlpha = 1
  globalCompositeOperation = 'source-over'
  lineWidth = 1
  lineCap = 'butt'
  lineJoin = 'miter'
  miterLimit = 10
  private transformValue: Matrix = identity
  private clipMask?: Uint8Array
  private currentPath = new FakePath2D()
  private stack: Array<Readonly<{ transform: Matrix; alpha: number; composite: string; fill: string | FakeGradient; clip?: Uint8Array }>> = []

  constructor(private readonly canvas: FakeCanvas) {}

  save(): void {
    this.stack.push({ transform: this.transformValue, alpha: this.globalAlpha, composite: this.globalCompositeOperation, fill: this.fillStyle, clip: this.clipMask?.slice() })
  }

  restore(): void {
    const saved = this.stack.pop()
    if (!saved) return
    this.transformValue = saved.transform
    this.globalAlpha = saved.alpha
    this.globalCompositeOperation = saved.composite
    this.fillStyle = saved.fill
    this.clipMask = saved.clip
  }

  getTransform(): Matrix { return this.transformValue }
  setTransform(matrix: Matrix | number, b?: number, c?: number, d?: number, e?: number, f?: number): void {
    this.transformValue = typeof matrix === 'number' ? { a: matrix, b: b!, c: c!, d: d!, e: e!, f: f! } : matrix
  }
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.transformValue = multiply(this.transformValue, { a, b, c, d, e, f })
  }
  translate(x: number, y: number): void { this.transform(1, 0, 0, 1, x, y) }
  scale(x: number, y: number): void { this.transform(x, 0, 0, y, 0, 0) }
  rotate(angle: number): void { this.transform(Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0) }
  clearRect(): void { this.canvas.pixels.fill(0) }
  beginPath(): void { this.currentPath = new FakePath2D() }
  rect(x: number, y: number, width: number, height: number): void { this.currentPath.rect(x, y, width, height) }
  setLineDash(): void {}

  createLinearGradient(x1: number, y1: number, x2: number, y2: number): FakeGradient {
    return new FakeGradient(point(this.transformValue, x1, y1), point(this.transformValue, x2, y2))
  }

  createRadialGradient(x1: number, y1: number, _r1: number, x2: number, y2: number): FakeGradient {
    return new FakeGradient(point(this.transformValue, x1, y1), point(this.transformValue, x2, y2))
  }

  fill(path: FakePath2D): void { this.paint(path, this.fillStyle) }
  stroke(path: FakePath2D): void { this.paint(path, this.strokeStyle) }

  clip(path?: FakePath2D): void {
    const next = this.coverage(path ?? this.currentPath)
    this.clipMask = this.clipMask ? this.clipMask.map((value, index) => value && next[index] ? 1 : 0) : next
  }

  drawImage(source: FakeCanvas): void {
    for (let index = 0; index < this.canvas.pixels.length; index += 4) {
      if (this.clipMask && !this.clipMask[index / 4]) continue
      if (this.globalCompositeOperation === 'destination-in') {
        const alpha = (source.pixels[index + 3] / 255) * this.globalAlpha
        for (let channel = 0; channel < 4; channel += 1) this.canvas.pixels[index + channel] = Math.round(this.canvas.pixels[index + channel] * alpha)
      } else {
        blend(this.canvas.pixels, index, [source.pixels[index], source.pixels[index + 1], source.pixels[index + 2], source.pixels[index + 3]], this.globalAlpha)
      }
    }
  }

  getImageData(): ImageData {
    return { data: this.canvas.pixels } as ImageData
  }

  private coverage(path: FakePath2D): Uint8Array {
    const mask = new Uint8Array(this.canvas.width * this.canvas.height)
    for (let y = 0; y < this.canvas.height; y += 1) for (let x = 0; x < this.canvas.width; x += 1) {
      const winding = path.shapes.reduce((sum, shape) => {
        const local = point(inverse(multiply(this.transformValue, shape.transform)), x + 0.5, y + 0.5)
        return sum + (shape.contains(local[0], local[1]) ? shape.winding : 0)
      }, 0)
      if (winding !== 0) mask[y * this.canvas.width + x] = 1
    }
    return mask
  }

  private paint(path: FakePath2D, style: string | FakeGradient): void {
    const coverage = this.coverage(path)
    for (let pixel = 0; pixel < coverage.length; pixel += 1) {
      if (!coverage[pixel] || (this.clipMask && !this.clipMask[pixel])) continue
      const x = pixel % this.canvas.width
      const y = Math.floor(pixel / this.canvas.width)
      const color = typeof style === 'string' ? parseColor(style) : style.colorAt(x + 0.5, y + 0.5)
      blend(this.canvas.pixels, pixel * 4, color, this.globalAlpha)
    }
  }
}

const originalPath2D = globalThis.Path2D
const originalDomMatrix = globalThis.DOMMatrix

beforeEach(() => {
  ellipseCalls.length = 0
  vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
    if (tagName === 'canvas') return new FakeCanvas()
    throw new Error(`Unexpected element: ${tagName}`)
  }) as typeof document.createElement)
  Object.assign(globalThis, { Path2D: FakePath2D, DOMMatrix: class { constructor(values: number[]) { Object.assign(this, { a: values[0], b: values[1], c: values[2], d: values[3], e: values[4], f: values[5] }) } } })
})

afterEach(() => {
  vi.restoreAllMocks()
  Object.assign(globalThis, { Path2D: originalPath2D, DOMMatrix: originalDomMatrix })
})

function pixel(rgba: Uint8ClampedArray, width: number, x: number, y: number): Pixel {
  const offset = (y * width + x) * 4
  return [rgba[offset], rgba[offset + 1], rgba[offset + 2], rgba[offset + 3]]
}

describe('safe SVG typed scene', () => {
  it('constructs an immutable ordered tree for every supported geometry kind', () => {
    const scene = buildSafeSvgScene(`
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">
        <g transform="translate(1 2)">
          <path d="M0 0h1v1z"/><rect width="1" height="1"/><circle r="1"/>
          <ellipse rx="1" ry="2"/><line x2="1" y2="1"/><polyline points="0 0 1 1"/><polygon points="0 0 1 0 1 1"/>
        </g>
      </svg>`, 16, 16)

    const group = scene.root.children[0]
    expect(group.kind).toBe('group')
    if (group.kind !== 'group') throw new Error('Expected a group scene node.')
    expect(group.children.map((node) => node.kind)).toEqual([
      'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
    ])
    expect(Object.isFrozen(scene)).toBe(true)
    expect(Object.isFrozen(scene.root.children)).toBe(true)
  })

  it('renders user-space gradient through clip, alpha mask, and group opacity', async () => {
    const source = `
      <svg xmlns="http://www.w3.org/2000/svg" width="8" height="4" viewBox="0 0 8 4">
        <defs>
          <linearGradient id="paint" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="8" y2="0">
            <stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/>
          </linearGradient>
          <clipPath id="cut" clipPathUnits="userSpaceOnUse"><rect x="1" y="0" width="6" height="4"/></clipPath>
          <mask id="fade" x="0" y="0" width="8" height="4" mask-type="alpha" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse">
            <rect x="0" y="0" width="4" height="4" fill="#ffffff"/>
          </mask>
        </defs>
        <g opacity="0.5" clip-path="url(#cut)" mask="url(#fade)">
          <rect width="8" height="4" fill="url(#paint)"/>
        </g>
      </svg>`
    const rendered = await renderSafeSvgScene(source, 8, 4)

    expect(pixel(rendered.rgba, 8, 0, 1)).toEqual([0, 0, 0, 0])
    expect(pixel(rendered.rgba, 8, 1, 1)[3]).toBeCloseTo(128, 0)
    expect(pixel(rendered.rgba, 8, 1, 1)[0]).toBeGreaterThan(pixel(rendered.rgba, 8, 3, 1)[0])
    expect(pixel(rendered.rgba, 8, 1, 1)[2]).toBeLessThan(pixel(rendered.rgba, 8, 3, 1)[2])
    expect(pixel(rendered.rgba, 8, 4, 1)).toEqual([0, 0, 0, 0])
  })

  it('applies transform functions in declared SVG order', async () => {
    const rendered = await renderSafeSvgScene(`
      <svg xmlns="http://www.w3.org/2000/svg" width="6" height="2" viewBox="0 0 6 2">
        <g transform="translate(1 0) scale(2 1)"><rect width="1" height="1" fill="#00ff00"/></g>
      </svg>`, 6, 2)

    expect(pixel(rendered.rgba, 6, 0, 0)[3]).toBe(0)
    expect(pixel(rendered.rgba, 6, 1, 0)).toEqual([0, 255, 0, 255])
    expect(pixel(rendered.rgba, 6, 2, 0)).toEqual([0, 255, 0, 255])
    expect(pixel(rendered.rgba, 6, 3, 0)[3]).toBe(0)
  })

  it('unions reverse-winding clipPath children without nonzero cancellation', async () => {
    const rendered = await renderSafeSvgScene(`
      <svg xmlns="http://www.w3.org/2000/svg" width="6" height="4" viewBox="0 0 6 4">
        <defs><clipPath id="union" clipPathUnits="userSpaceOnUse">
          <path d="M1 0 L5 0 L5 4 L1 4 Z"/>
          <path d="M1 0 L1 4 L5 4 L5 0 Z"/>
        </clipPath></defs>
        <rect width="6" height="4" fill="#ff0000" clip-path="url(#union)"/>
      </svg>`, 6, 4)

    expect(pixel(rendered.rgba, 6, 0, 2)[3]).toBe(0)
    expect(pixel(rendered.rgba, 6, 2, 2)).toEqual([255, 0, 0, 255])
    expect(pixel(rendered.rgba, 6, 5, 2)[3]).toBe(0)
  })

  it('builds one elliptical corner radius and clamps it per rect axis', async () => {
    await renderSafeSvgScene(`
      <svg xmlns="http://www.w3.org/2000/svg" width="12" height="8" viewBox="0 0 12 8">
        <rect x="2" y="2" width="8" height="4" rx="10" ry="3" fill="#00ff00"/>
      </svg>`, 12, 8)

    expect(ellipseCalls).toHaveLength(4)
    expect(ellipseCalls.map((call) => call.slice(0, 4))).toEqual([
      [6, 4, 4, 2], [6, 4, 4, 2], [6, 4, 4, 2], [6, 4, 4, 2],
    ])
    expect(ellipseCalls.map((call) => call.slice(5))).toEqual([
      [-Math.PI / 2, 0], [0, Math.PI / 2], [Math.PI / 2, Math.PI], [Math.PI, Math.PI * 1.5],
    ])
  })

  it.each([
    [
      'aggregate offscreen pixels',
      '<svg xmlns="http://www.w3.org/2000/svg" width="5000" height="5000" viewBox="0 0 5000 5000"><g opacity="0.5"><g opacity="0.5"><g opacity="0.5"><rect width="1" height="1"/></g></g></g></svg>',
      5000,
      5000,
      /offscreen pixel budget/,
    ],
    [
      'effect depth',
      `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1" viewBox="0 0 1 1">${'<g opacity="0.5">'.repeat(25)}<rect width="1" height="1"/>${'</g>'.repeat(25)}</svg>`,
      1,
      1,
      /depth limit/,
    ],
    [
      'effect count',
      `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1" viewBox="0 0 1 1">${'<g opacity="0.5"><rect width="1" height="1"/></g>'.repeat(129)}</svg>`,
      1,
      1,
      /node limit/,
    ],
  ])('rejects %s before allocating any canvas', async (_label, source, width, height, message) => {
    await expect(renderSafeSvgScene(source, width, height)).rejects.toThrow(message)
    expect(document.createElement).not.toHaveBeenCalled()
  })
})
