import type { PathKit, PathKitBounds } from 'pathkit-wasm/bin/pathkit.js'
import { IconError } from '../core/IconError'
import { quantizePathAlpha } from '../model/path-paint'
import { canonicalSvgViewportEdges } from '../model/svg-viewport'
import type { GeometryBounds, ImportedPath, ViewBox } from '../model/types'
import { getPathKit } from './pathkit-engine'

const MAX_SIMPLIFIED_COMMANDS = 8_192
const float32Buffer = new ArrayBuffer(4)
const float32View = new DataView(float32Buffer)

type Dyadic = Readonly<{ coefficient: bigint; exponent: number }>
type ExactPoint = Readonly<{ x: number; y: number; exactX: Dyadic; exactY: Dyadic }>

function fail(code: string, message: string, details?: Readonly<Record<string, unknown>>): never {
  throw new IconError(code, message, details)
}

function exactFloat32(value: number): Dyadic {
  if (!Number.isFinite(value) || Math.fround(value) !== value) {
    fail('svg.geometry-invalid', 'PathKit returned a coordinate outside its finite float32 contract.')
  }
  float32View.setFloat32(0, value, false)
  const bits = float32View.getUint32(0, false)
  const exponentBits = (bits >>> 23) & 0xff
  const fraction = bits & 0x7fffff
  if (exponentBits === 0xff) fail('svg.geometry-invalid', 'PathKit returned a non-finite coordinate.')
  const magnitude = exponentBits === 0 ? fraction : 0x800000 + fraction
  if (magnitude === 0) return { coefficient: 0n, exponent: 0 }
  return {
    coefficient: (bits >>> 31) === 0 ? BigInt(magnitude) : -BigInt(magnitude),
    exponent: exponentBits === 0 ? -149 : exponentBits - 127 - 23,
  }
}

function subtractDyadic(left: Dyadic, right: Dyadic): Dyadic {
  if (left.coefficient === 0n) return { coefficient: -right.coefficient, exponent: right.exponent }
  if (right.coefficient === 0n) return left
  const exponent = Math.min(left.exponent, right.exponent)
  return {
    coefficient:
      (left.coefficient << BigInt(left.exponent - exponent))
      - (right.coefficient << BigInt(right.exponent - exponent)),
    exponent,
  }
}

function multiplyDyadic(left: Dyadic, right: Dyadic): Dyadic {
  return {
    coefficient: left.coefficient * right.coefficient,
    exponent: left.exponent + right.exponent,
  }
}

function exactPoint(x: number, y: number): ExactPoint {
  return { x, y, exactX: exactFloat32(x), exactY: exactFloat32(y) }
}

function orient2d(origin: ExactPoint, direction: ExactPoint, point: ExactPoint): bigint {
  const directionX = subtractDyadic(direction.exactX, origin.exactX)
  const directionY = subtractDyadic(direction.exactY, origin.exactY)
  const pointX = subtractDyadic(point.exactX, origin.exactX)
  const pointY = subtractDyadic(point.exactY, origin.exactY)
  return subtractDyadic(
    multiplyDyadic(directionX, pointY),
    multiplyDyadic(directionY, pointX),
  ).coefficient
}

function commandPoints(pathKit: PathKit, command: readonly number[]): readonly ExactPoint[] {
  const [verb] = command
  const coordinates = (pairs: readonly (readonly [number, number])[]): readonly ExactPoint[] =>
    pairs.map(([xIndex, yIndex]) => exactPoint(command[xIndex], command[yIndex]))

  if (verb === pathKit.MOVE_VERB || verb === pathKit.LINE_VERB) {
    if (command.length !== 3) fail('svg.geometry-invalid', 'PathKit returned an invalid move or line command.')
    return coordinates([[1, 2]])
  }
  if (verb === pathKit.QUAD_VERB) {
    if (command.length !== 5) fail('svg.geometry-invalid', 'PathKit returned an invalid quadratic command.')
    return coordinates([[1, 2], [3, 4]])
  }
  if (verb === pathKit.CONIC_VERB) {
    if (command.length !== 6 || !Number.isFinite(command[5]) || Math.fround(command[5]) !== command[5]) {
      fail('svg.geometry-invalid', 'PathKit returned an invalid conic command.')
    }
    return command[5] === 0
      ? coordinates([[3, 4]])
      : coordinates([[1, 2], [3, 4]])
  }
  if (verb === pathKit.CUBIC_VERB) {
    if (command.length !== 7) fail('svg.geometry-invalid', 'PathKit returned an invalid cubic command.')
    return coordinates([[1, 2], [3, 4], [5, 6]])
  }
  if (verb === pathKit.CLOSE_VERB) {
    if (command.length !== 1) fail('svg.geometry-invalid', 'PathKit returned an invalid close command.')
    return []
  }
  fail('svg.geometry-invalid', 'PathKit returned an unsupported path command.', { verb })
}

function contourHasFilledArea(pathKit: PathKit, commands: readonly (readonly number[])[]): boolean {
  const points = commands.flatMap((command) => commandPoints(pathKit, command))
  if (points.length < 3) return false
  const origin = points[0]
  const direction = points.find((point) => point.x !== origin.x || point.y !== origin.y)
  if (!direction) return false
  return points.some((point) => orient2d(origin, direction, point) !== 0n)
}

function splitContours(pathKit: PathKit, commands: readonly (readonly number[])[]): readonly (readonly (readonly number[])[])[] {
  const contours: Array<Array<readonly number[]>> = []
  let contour: Array<readonly number[]> | undefined
  let closed = false
  for (const command of commands) {
    if (command[0] === pathKit.MOVE_VERB) {
      if (contour) contours.push(contour)
      contour = [command]
      closed = false
      continue
    }
    if (!contour || closed) fail('svg.geometry-invalid', 'PathKit returned commands outside a valid contour.')
    commandPoints(pathKit, command)
    contour.push(command)
    closed = command[0] === pathKit.CLOSE_VERB
  }
  if (contour) contours.push(contour)
  return contours
}

function finiteBounds(bounds: PathKitBounds): PathKitBounds {
  if (![bounds.fLeft, bounds.fTop, bounds.fRight, bounds.fBottom].every(Number.isFinite)) {
    fail('svg.geometry-invalid', 'PathKit returned non-finite filled-region bounds.')
  }
  if (bounds.fRight <= bounds.fLeft || bounds.fBottom <= bounds.fTop) {
    fail('svg.geometry-invalid', 'A non-empty PathKit contour returned empty bounds.')
  }
  return bounds
}

function contourBounds(pathKit: PathKit, commands: readonly (readonly number[])[]): PathKitBounds {
  const contour = pathKit.FromCmds(commands)
  if (!contour) fail('svg.geometry-invalid', 'PathKit could not reconstruct a simplified contour.')
  try {
    return finiteBounds(contour.computeTightBounds())
  } finally {
    contour.delete()
  }
}

function unionBounds(current: PathKitBounds | undefined, next: PathKitBounds): PathKitBounds {
  if (!current) return next
  return {
    fLeft: Math.min(current.fLeft, next.fLeft),
    fTop: Math.min(current.fTop, next.fTop),
    fRight: Math.max(current.fRight, next.fRight),
    fBottom: Math.max(current.fBottom, next.fBottom),
  }
}

function pathFilledBounds(pathKit: PathKit, pathData: ImportedPath, viewBox: ViewBox): PathKitBounds | undefined {
  const path = pathKit.FromSVGString(pathData.d)
  if (!path) fail('svg.geometry-invalid', 'PathKit could not parse validated path data.')
  try {
    path.setFillType(pathData.fillRule === 'evenodd' ? pathKit.FillType.EVENODD : pathKit.FillType.WINDING)
    if (!path.simplify()) fail('svg.geometry-invalid', 'PathKit could not simplify the path fill region.')
    const clip = pathKit.NewPath()
    try {
      const { left, top, right, bottom } = canonicalSvgViewportEdges(viewBox)
      clip
        .moveTo(left, top)
        .lineTo(right, top)
        .lineTo(right, bottom)
        .lineTo(left, bottom)
        .close()
      if (!path.op(clip, pathKit.PathOp.INTERSECT)) {
        fail('svg.geometry-invalid', 'PathKit could not intersect the path fill with the SVG viewport.')
      }
    } finally {
      clip.delete()
    }
    const commands = path.toCmds()
    if (commands.length > MAX_SIMPLIFIED_COMMANDS) {
      fail('svg.path-geometry-complexity', `Simplified path exceeds ${MAX_SIMPLIFIED_COMMANDS} commands.`)
    }
    let bounds: PathKitBounds | undefined
    for (const contour of splitContours(pathKit, commands)) {
      if (contourHasFilledArea(pathKit, contour)) bounds = unionBounds(bounds, contourBounds(pathKit, contour))
    }
    return bounds
  } finally {
    path.delete()
  }
}

export async function computePathFilledBounds(
  paths: readonly ImportedPath[],
  viewBox: ViewBox,
): Promise<GeometryBounds | undefined> {
  const visiblePaths = paths.filter((path) => quantizePathAlpha(path.fill.alpha, path.opacity) > 0)
  if (visiblePaths.length === 0) return undefined
  try {
    const pathKit = await getPathKit()
    let bounds: PathKitBounds | undefined
    for (const path of visiblePaths) {
      const pathBounds = pathFilledBounds(pathKit, path, viewBox)
      if (pathBounds) bounds = unionBounds(bounds, pathBounds)
    }
    if (!bounds) return undefined
    return Object.freeze({
      minX: bounds.fLeft,
      minY: bounds.fTop,
      width: bounds.fRight - bounds.fLeft,
      height: bounds.fBottom - bounds.fTop,
    })
  } catch (error) {
    if (error instanceof IconError) throw error
    throw new IconError('svg.geometry-unavailable', 'Canonical SVG path geometry is unavailable.', {
      reason: error instanceof Error ? error.message : 'Unknown PathKit failure',
    })
  }
}
