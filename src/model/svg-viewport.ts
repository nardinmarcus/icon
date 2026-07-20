import type { GeometryBounds, ViewBox } from './types'

export type CanonicalSvgViewportEdges = Readonly<{
  left: number
  top: number
  right: number
  bottom: number
}>

export function canonicalSvgViewportEdges(viewBox: ViewBox): CanonicalSvgViewportEdges {
  const left = Math.fround(viewBox.minX)
  const top = Math.fround(viewBox.minY)
  const right = Math.fround(left + Math.fround(viewBox.width))
  const bottom = Math.fround(top + Math.fround(viewBox.height))
  return { left, top, right, bottom }
}

export function canonicalSvgViewportBounds(viewBox: ViewBox): GeometryBounds {
  const { left, top, right, bottom } = canonicalSvgViewportEdges(viewBox)
  return {
    minX: left,
    minY: top,
    width: right - left,
    height: bottom - top,
  }
}
