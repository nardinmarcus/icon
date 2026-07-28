import { IconError } from '../core/IconError'
import { buildSafeSvgScene, type SceneNode, type ScenePaint } from '../import/safe-svg-scene'
import type { Color } from '../model/types'

function sameColor(paint: readonly number[], color: Color): boolean {
  return paint[0] === color.red
    && paint[1] === color.green
    && paint[2] === color.blue
    && paint[3] === color.alpha
}

function validatePaint(paint: ScenePaint, color: Color): boolean {
  if (paint.kind === 'none') return false
  if (paint.kind === 'gradient') {
    throw new IconError('project.catalog-monochrome-color', 'Monochrome Catalog SVG cannot contain gradient paint.')
  }
  if (!sameColor(paint.color, color)) {
    throw new IconError('project.catalog-monochrome-color', 'Monochrome Catalog SVG paint differs from its color intent.')
  }
  return true
}

function validateNode(node: SceneNode, color: Color): boolean {
  if (node.kind === 'group') {
    return node.children.reduce((found, child) => validateNode(child, color) || found, false)
  }
  const hasFill = validatePaint(node.style.fill, color)
  const hasStroke = validatePaint(node.style.stroke, color)
  return hasFill || hasStroke
}

export function assertMonochromeCatalogSafeSvg(input: Readonly<{
  normalizedSource: string
  width: number
  height: number
  color: Color
  rgba?: Uint8Array | Uint8ClampedArray
}>): void {
  const scene = buildSafeSvgScene(input.normalizedSource, input.width, input.height)
  if (!validateNode(scene.root, input.color)) {
    throw new IconError('project.catalog-monochrome-color', 'Monochrome Catalog SVG has no visible paint bound to its color intent.')
  }
  if (!input.rgba) return
  let visiblePixels = 0
  for (let index = 0; index < input.rgba.byteLength; index += 4) {
    if (input.rgba[index + 3] === 0) continue
    visiblePixels += 1
  }
  if (visiblePixels === 0) {
    throw new IconError('project.catalog-monochrome-render-color', 'Monochrome Catalog render work copy has no visible pixels.')
  }
}
