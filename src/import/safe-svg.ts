import { IconError } from '../core/IconError'
import { deepFreeze } from '../core/freeze'
import type { ViewBox } from '../model/types'
import { validatePathData } from './svg'
import { encodeRgbaPng } from '../export/png'
import { sha256Hex } from '../export/artifact'
import type { DecodedRaster } from './raster'
import type { ImportedSafeSvg } from '../model/types'
import { renderSafeSvgScene } from './safe-svg-scene'
import { findAlphaBounds } from './alpha-bounds'

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
const MAX_FILE_BYTES = 20 * 1024 * 1024
const MAX_DIMENSION = 8192
const MAX_PIXELS = 50_000_000
const MAX_SAFE_RENDER_PIXELS = 4_194_304
const MAX_ELEMENTS = 5_000
const numberPattern = '[+-]?(?:(?:\\d+\\.?\\d*)|(?:\\.\\d+))(?:[eE][+-]?\\d+)?'
const numberRegex = new RegExp(`^${numberPattern}$`)
const idRegex = /^[A-Za-z_][A-Za-z0-9_.-]*$/
const localUrlRegex = /^url\(#([A-Za-z_][A-Za-z0-9_.-]*)\)$/
const hexColorRegex = /^(?:#[0-9a-f]{3}|#[0-9a-f]{4}|#[0-9a-f]{6}|#[0-9a-f]{8})$/i
const geometryElements = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'])
const sceneElements = new Set(['g', ...geometryElements])
const resourceElements = new Set(['linearGradient', 'radialGradient', 'clipPath', 'mask'])
const MAX_TREE_DEPTH = 64
const MAX_COORDINATE = 1_000_000_000

const globalPresentation = [
  'transform', 'opacity', 'fill', 'fill-opacity', 'fill-rule', 'clip-path', 'mask',
  'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin',
  'stroke-miterlimit',
] as const

const allowedAttributes: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
  svg: new Set(['xmlns', 'viewBox', 'width', 'height', 'preserveAspectRatio']),
  g: new Set(globalPresentation),
  defs: new Set<string>(),
  path: new Set(['d', ...globalPresentation]),
  rect: new Set(['x', 'y', 'width', 'height', 'rx', 'ry', ...globalPresentation]),
  circle: new Set(['cx', 'cy', 'r', ...globalPresentation]),
  ellipse: new Set(['cx', 'cy', 'rx', 'ry', ...globalPresentation]),
  line: new Set(['x1', 'y1', 'x2', 'y2', ...globalPresentation]),
  polyline: new Set(['points', ...globalPresentation]),
  polygon: new Set(['points', ...globalPresentation]),
  linearGradient: new Set(['id', 'x1', 'y1', 'x2', 'y2', 'gradientUnits', 'spreadMethod']),
  radialGradient: new Set(['id', 'cx', 'cy', 'r', 'fx', 'fy', 'fr', 'gradientUnits', 'spreadMethod']),
  stop: new Set(['offset', 'stop-color', 'stop-opacity']),
  clipPath: new Set(['id', 'clipPathUnits', 'transform']),
  mask: new Set(['id', 'x', 'y', 'width', 'height', 'maskUnits', 'maskContentUnits', 'mask-type']),
})

const geometryAttributes = new Set([
  'x', 'y', 'width', 'height', 'rx', 'ry', 'cx', 'cy', 'r', 'fx', 'fy', 'fr', 'x1', 'y1', 'x2', 'y2',
  'stroke-width', 'stroke-miterlimit',
])
const opacityAttributes = new Set(['opacity', 'fill-opacity', 'stroke-opacity', 'stop-opacity'])
const colorAttributes = new Set(['fill', 'stroke', 'stop-color'])
const strictlyPositiveAttributes = new Set(['width', 'height', 'r', 'rx', 'ry', 'stroke-width'])

export type NormalizedSafeSvg = Readonly<{
  name: string
  byteLength: number
  viewBox: ViewBox
  width: number
  height: number
  normalizedSource: string
  elementCount: number
}>

export type SafeSvgDecoder = (normalizedSource: string, width: number, height: number) => Promise<DecodedRaster>

function fail(code: string, message: string, details?: Readonly<Record<string, unknown>>): never {
  throw new IconError(code, message, details)
}

function finite(value: string, label: string): number {
  if (!numberRegex.test(value.trim())) fail('svg.invalid-number', `${label} is not a finite number.`)
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) fail('svg.invalid-number', `${label} is not a finite number.`)
  if (Math.abs(parsed) > MAX_COORDINATE) fail('svg.coordinate-limit', `${label} exceeds the supported coordinate range.`)
  return parsed
}

function numberText(value: number): string {
  return String(Object.is(value, -0) ? 0 : value)
}

function normalizeTransform(value: string, label: string): string {
  const input = value.trim()
  const functions: string[] = []
  const pattern = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^()]*)\)/g
  let cursor = 0
  for (const match of input.matchAll(pattern)) {
    if (input.slice(cursor, match.index).trim()) fail('svg.invalid-transform', `${label} contains unsupported syntax.`)
    const rawValues = match[2].trim()
    if (!rawValues || /(^|,)\s*,|,\s*$/.test(rawValues)) fail('svg.invalid-transform', `${label} contains unsupported syntax.`)
    const values = rawValues.split(/[\s,]+/).map((part) => finite(part, label))
    const allowedCounts: Readonly<Record<string, readonly number[]>> = {
      matrix: [6],
      translate: [1, 2],
      scale: [1, 2],
      rotate: [1, 3],
      skewX: [1],
      skewY: [1],
    }
    if (!allowedCounts[match[1]].includes(values.length)) fail('svg.invalid-transform', `${label} uses an invalid parameter count.`)
    functions.push(`${match[1]}(${values.map(numberText).join(' ')})`)
    cursor = (match.index ?? 0) + match[0].length
  }
  if (functions.length === 0 || input.slice(cursor).trim()) fail('svg.invalid-transform', `${label} contains unsupported syntax.`)
  return functions.join(' ')
}

function normalizeColor(value: string, allowNone: boolean): string {
  const input = value.trim()
  if (allowNone && input === 'none') return input
  if (!hexColorRegex.test(input)) fail('svg.invalid-color', 'SVG colors must use hexadecimal sRGB values or none.')
  const hex = input.slice(1).toLowerCase()
  return `#${hex.length <= 4 ? [...hex].map((digit) => `${digit}${digit}`).join('') : hex}`
}

function parseStopOffset(value: string): number {
  const input = value.trim()
  const percentage = input.endsWith('%')
  const parsed = finite(percentage ? input.slice(0, -1) : input, 'gradient stop offset')
  const offset = percentage ? parsed / 100 : parsed
  if (offset < 0 || offset > 1) fail('svg.invalid-gradient', 'Gradient stop offset must be between 0 and 1.')
  return offset
}

function parseViewBox(value: string | null): ViewBox {
  if (!value) fail('svg.viewbox-required', 'A safe SVG requires viewBox.')
  const values = value.trim().split(/[\s,]+/).map((part) => finite(part, 'viewBox'))
  if (values.length !== 4) fail('svg.invalid-viewbox', 'viewBox must contain exactly four numbers.')
  const [minX, minY, width, height] = values
  if (width <= 0 || height <= 0 || width > MAX_DIMENSION || height > MAX_DIMENSION || width * height > MAX_PIXELS) {
    fail('svg.canvas-limit', 'SVG viewBox exceeds the supported canvas boundary.', { width, height })
  }
  return deepFreeze({ minX, minY, width, height })
}

function materializeViewport(root: Element, viewBox: ViewBox): Readonly<{ width: number; height: number }> {
  const declaredWidth = root.getAttribute('width')
  const declaredHeight = root.getAttribute('height')
  if ((declaredWidth === null) !== (declaredHeight === null)) fail('svg.incomplete-size', 'SVG width and height must be provided together or omitted.')
  if (declaredWidth?.endsWith('%') || declaredHeight?.endsWith('%')) {
    fail('svg.root-percentage-size', 'Root width and height cannot use percentages.')
  }
  const sourceWidth = declaredWidth ? finite(declaredWidth.replace(/px$/, ''), 'width') : viewBox.width
  const sourceHeight = declaredHeight ? finite(declaredHeight.replace(/px$/, ''), 'height') : viewBox.height
  if (sourceWidth <= 0 || sourceHeight <= 0) fail('svg.canvas-limit', 'SVG declared dimensions must be positive.')
  if (!Number.isInteger(sourceWidth) || !Number.isInteger(sourceHeight)) {
    fail('svg.integer-viewport', 'Safe SVG width and height must resolve to integer pixels without changing aspect ratio.')
  }
  const width = sourceWidth
  const height = sourceHeight
  if (width > MAX_DIMENSION || height > MAX_DIMENSION || width * height > MAX_PIXELS) {
    fail('svg.canvas-limit', 'SVG decode viewport exceeds the supported boundary.', { width, height })
  }
  if (width * height > MAX_SAFE_RENDER_PIXELS) {
    fail('svg.safe-render-pixels', `Safe SVG render work copies cannot exceed ${MAX_SAFE_RENDER_PIXELS} pixels.`, { width, height })
  }
  root.setAttribute('width', String(width))
  root.setAttribute('height', String(height))
  return deepFreeze({ width, height })
}

function containsProcessingInstruction(node: Node): boolean {
  return node.nodeType === Node.PROCESSING_INSTRUCTION_NODE || [...node.childNodes].some(containsProcessingInstruction)
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
}

function reference(value: string, attribute: string): string {
  if (attribute === 'href') {
    if (!value.startsWith('#') || !idRegex.test(value.slice(1))) fail('svg.external-reference', 'SVG href must be a local fragment reference.')
    return value.slice(1)
  }
  const match = localUrlRegex.exec(value)
  if (!match) fail('svg.external-reference', `${attribute} must use a local url(#id) reference.`)
  return match[1]
}

function validateAttribute(element: Element, attribute: Attr): string | undefined {
  const { name, value } = attribute
  if (name === 'xmlns') {
    if (element !== element.ownerDocument.documentElement || value !== SVG_NAMESPACE) {
      fail('svg.namespace', 'Only the root SVG namespace declaration is supported.')
    }
    return undefined
  }
  if (attribute.namespaceURI !== null) fail('svg.attribute-namespace', `Namespaced attribute ${name} is not supported.`)
  if (name === 'viewBox') {
    const box = parseViewBox(value)
    return [box.minX, box.minY, box.width, box.height].map(numberText).join(' ')
  } else if (name === 'id') {
    if (!idRegex.test(value) || value.length > 64) fail('svg.invalid-id', `SVG id is invalid: ${value}.`)
  } else if (name === 'd') {
    return validatePathData(value)
  } else if (name === 'points') {
    const values = value.trim().split(/[\s,]+/)
    if (values.length < 4 || values.length % 2 !== 0) {
      fail('svg.invalid-points', 'Polyline and polygon points must contain coordinate pairs.')
    }
    return values.map((part) => numberText(finite(part, 'point coordinate'))).join(' ')
  } else if (name === 'transform' || name === 'gradientTransform') {
    return normalizeTransform(value, name)
  } else if (geometryAttributes.has(name)) {
    const raw = element.localName === 'svg' && (name === 'width' || name === 'height')
      ? value.trim().replace(/px$/, '')
      : value.trim()
    const parsed = finite(raw, name)
    if (strictlyPositiveAttributes.has(name) && parsed <= 0) fail('svg.invalid-length', `${name} must be positive.`)
    if (name === 'fr' && parsed < 0) fail('svg.invalid-length', 'fr cannot be negative.')
    if (name === 'stroke-miterlimit' && parsed < 1) fail('svg.invalid-stroke', 'stroke-miterlimit must be at least 1.')
    return numberText(parsed)
  } else if (opacityAttributes.has(name)) {
    const parsed = finite(value, name)
    if (parsed < 0 || parsed > 1) fail('svg.invalid-opacity', `${name} must be between 0 and 1.`)
    return numberText(parsed)
  } else if (colorAttributes.has(name)) {
    if (value.startsWith('url(')) {
      if (name === 'stop-color') fail('svg.invalid-color', 'Gradient stop colors cannot reference another paint server.')
      reference(value, name)
      return value
    }
    return normalizeColor(value, name !== 'stop-color')
  } else if (name === 'clip-path' || name === 'mask') {
    reference(value, name)
    return value
  } else if (name === 'fill-rule') {
    if (value !== 'nonzero' && value !== 'evenodd') fail('svg.invalid-fill-rule', 'fill-rule must be nonzero or evenodd.')
  } else if (name === 'stroke-linecap') {
    if (!['butt', 'round', 'square'].includes(value)) fail('svg.invalid-stroke', 'stroke-linecap is unsupported.')
  } else if (name === 'stroke-linejoin') {
    if (!['miter', 'round', 'bevel'].includes(value)) fail('svg.invalid-stroke', 'stroke-linejoin is unsupported.')
  } else if (name === 'offset') {
    return numberText(parseStopOffset(value))
  } else if (name === 'gradientUnits' || name === 'clipPathUnits' || name === 'maskUnits' || name === 'maskContentUnits') {
    if (value !== 'userSpaceOnUse') fail('svg.invalid-units', `${name} must be userSpaceOnUse in the safe SVG v1 subset.`)
  } else if (name === 'spreadMethod') {
    if (value !== 'pad') fail('svg.invalid-gradient', 'Gradient spreadMethod must be pad in the safe SVG v1 subset.')
  } else if (name === 'mask-type') {
    if (value !== 'alpha') fail('svg.invalid-mask', 'mask-type must be alpha in the safe SVG v1 subset.')
  } else if (name === 'preserveAspectRatio') {
    if (value.trim() !== 'xMidYMid meet') fail('svg.invalid-aspect-ratio', 'preserveAspectRatio must be xMidYMid meet in the safe SVG v1 subset.')
  }
  return value.trim()
}

function serializeElement(element: Element): string {
  const attributes = [...element.attributes]
    .map((attribute) => [attribute.name, validateAttribute(element, attribute)] as const)
    .filter((entry): entry is readonly [string, string] => entry[1] !== undefined)
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
  if (element === element.ownerDocument.documentElement) attributes.unshift(['xmlns', SVG_NAMESPACE])
  const serializedAttributes = attributes.map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`).join('')
  const children = [...element.children].map(serializeElement).join('')
  return children
    ? `<${element.localName}${serializedAttributes}>${children}</${element.localName}>`
    : `<${element.localName}${serializedAttributes}/>`
}

function requireAttributes(element: Element, names: readonly string[]): void {
  for (const name of names) {
    if (!element.hasAttribute(name)) fail('svg.required-attribute', `${element.localName} requires ${name}.`)
  }
}

function validateContentModel(root: Element, elements: readonly Element[]): void {
  const rootChildren = [...root.children]
  const defs = rootChildren.filter((element) => element.localName === 'defs')
  if (defs.length > 1 || (defs.length === 1 && rootChildren[0] !== defs[0])) {
    fail('svg.invalid-parent', 'defs may appear once as the first child of the SVG root.')
  }
  if (!rootChildren.some((element) => sceneElements.has(element.localName))) {
    fail('svg.scene-required', 'A safe SVG requires at least one visible scene element.')
  }

  for (const element of elements) {
    let depth = 0
    for (let parent = element.parentElement; parent; parent = parent.parentElement) depth += 1
    if (depth > MAX_TREE_DEPTH) fail('svg.tree-depth', `SVG exceeds the ${MAX_TREE_DEPTH} level tree limit.`)

    const parent = element.parentElement
    if (element === root) continue
    if (!parent) fail('svg.invalid-parent', `${element.localName} must have an SVG parent.`)
    const parentName = parent.localName
    const name = element.localName
    const allowed = parentName === 'svg'
      ? name === 'defs' || sceneElements.has(name)
      : parentName === 'defs'
        ? resourceElements.has(name)
        : parentName === 'linearGradient' || parentName === 'radialGradient'
          ? name === 'stop'
          : parentName === 'clipPath' || parentName === 'mask' || parentName === 'g'
            ? sceneElements.has(name)
            : false
    if (!allowed) fail('svg.invalid-parent', `${name} has an unsupported parent: ${parentName}.`)

    if (resourceElements.has(name)) requireAttributes(element, ['id'])
    if (name === 'path') requireAttributes(element, ['d'])
    if (name === 'rect') requireAttributes(element, ['width', 'height'])
    if (name === 'circle') requireAttributes(element, ['r'])
    if (name === 'ellipse') requireAttributes(element, ['rx', 'ry'])
    if (name === 'line') requireAttributes(element, ['x1', 'y1', 'x2', 'y2'])
    if (name === 'polyline' || name === 'polygon') requireAttributes(element, ['points'])
    if (name === 'linearGradient') requireAttributes(element, ['gradientUnits', 'x1', 'y1', 'x2', 'y2'])
    if (name === 'radialGradient') requireAttributes(element, ['gradientUnits', 'cx', 'cy', 'r'])
    if (name === 'clipPath') requireAttributes(element, ['clipPathUnits'])
    if (name === 'mask') {
      requireAttributes(element, ['x', 'y', 'width', 'height', 'maskUnits', 'maskContentUnits', 'mask-type'])
    }
    if (name === 'stop') requireAttributes(element, ['offset', 'stop-color'])
  }

  for (const resource of elements.filter((element) => resourceElements.has(element.localName))) {
    if (resource.children.length === 0) fail('svg.resource-empty', `${resource.localName} requires child content.`)
  }
  for (const gradient of elements.filter((element) => element.localName === 'linearGradient' || element.localName === 'radialGradient')) {
    let previous = -1
    for (const stop of gradient.children) {
      const offset = parseStopOffset(stop.getAttribute('offset') ?? '')
      if (offset < previous) fail('svg.invalid-gradient', 'Gradient stop offsets must be non-decreasing.')
      previous = offset
    }
    if (gradient.localName === 'linearGradient') {
      const x1 = finite(gradient.getAttribute('x1') ?? '', 'x1')
      const y1 = finite(gradient.getAttribute('y1') ?? '', 'y1')
      const x2 = finite(gradient.getAttribute('x2') ?? '', 'x2')
      const y2 = finite(gradient.getAttribute('y2') ?? '', 'y2')
      if (x1 === x2 && y1 === y2) fail('svg.degenerate-gradient', 'Linear gradient endpoints must be different.')
    } else {
      const radius = finite(gradient.getAttribute('r') ?? '', 'r')
      const focalRadius = finite(gradient.getAttribute('fr') ?? '0', 'fr')
      if (focalRadius >= radius) fail('svg.degenerate-gradient', 'Radial gradient focal radius must be smaller than its outer radius.')
    }
  }
}

export function normalizeSafeSvg(input: Readonly<{ name: string; text: string; byteLength: number }>): NormalizedSafeSvg {
  if (input.byteLength < 1 || input.byteLength > MAX_FILE_BYTES) fail('svg.file-size', 'SVG file must be between 1 byte and 20MB.')
  if (/<!DOCTYPE|<!ENTITY/i.test(input.text)) fail('svg.dtd-forbidden', 'DTD and entity declarations are not supported.')
  const document = new DOMParser().parseFromString(input.text, 'image/svg+xml')
  if (document.getElementsByTagNameNS('*', 'parsererror').length > 0) {
    fail('svg.parse-error', 'SVG is not well-formed XML.')
  }
  if (containsProcessingInstruction(document)) fail('svg.processing-instruction', 'XML processing instructions are not supported.')
  const root = document.documentElement
  if (root.localName !== 'svg' || root.namespaceURI !== SVG_NAMESPACE) fail('svg.root-required', 'The root must be an SVG element.')
  const elements = [root, ...Array.from(root.getElementsByTagName('*'))]
  if (elements.length > MAX_ELEMENTS) fail('svg.element-limit', `SVG exceeds the ${MAX_ELEMENTS} element limit.`)

  const ids = new Map<string, Element>()
  for (const element of elements) {
    const allowed = allowedAttributes[element.localName]
    if (!allowed || element.namespaceURI !== SVG_NAMESPACE) fail('svg.unsupported-element', `Element ${element.tagName} is outside the safe SVG subset.`)
    for (const node of element.childNodes) {
      if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.COMMENT_NODE) continue
      if (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()) continue
      fail('svg.text-forbidden', 'Only elements, comments, and formatting whitespace are allowed in safe SVG.')
    }
    for (const attribute of element.attributes) {
      if (!allowed.has(attribute.name)) fail('svg.unsupported-attribute', `Attribute ${attribute.name} is outside the safe SVG subset.`)
      validateAttribute(element, attribute)
    }
    const id = element.getAttribute('id')
    if (id) {
      if (ids.has(id)) fail('svg.duplicate-id', `SVG id is duplicated: ${id}.`)
      ids.set(id, element)
    }
  }

  validateContentModel(root, elements)

  for (const element of elements) {
    let resourceAncestor: Element | null = element.parentElement
    while (resourceAncestor && resourceAncestor !== root && !['clipPath', 'mask'].includes(resourceAncestor.localName)) {
      resourceAncestor = resourceAncestor.parentElement
    }
    if (resourceAncestor && resourceAncestor !== root && (element.hasAttribute('clip-path') || element.hasAttribute('mask'))) {
      fail('svg.reference-cycle', 'clipPath and mask contents cannot reference another clipPath or mask in the v1 subset.')
    }
    if (resourceAncestor?.localName === 'clipPath' && element.hasAttribute('fill-rule')) {
      fail('svg.clip-rule', 'clipPath content uses fixed nonzero clipping and cannot set fill-rule in the v1 subset.')
    }
    for (const attributeName of ['fill', 'stroke', 'clip-path', 'mask']) {
      const value = element.getAttribute(attributeName)
      if (!value || !value.startsWith('url(')) continue
      const id = reference(value, attributeName)
      const target = ids.get(id)
      if (!target) fail('svg.missing-reference', `SVG local reference is missing: ${id}.`)
      if ((attributeName === 'fill' || attributeName === 'stroke') && !['linearGradient', 'radialGradient'].includes(target.localName)) {
        fail('svg.reference-type', `${attributeName} must reference a gradient.`)
      }
      if (attributeName === 'clip-path' && target.localName !== 'clipPath') fail('svg.reference-type', 'clip-path must reference clipPath.')
      if (attributeName === 'mask' && target.localName !== 'mask') fail('svg.reference-type', 'mask must reference mask.')
    }
  }

  const viewBox = parseViewBox(root.getAttribute('viewBox'))
  const viewport = materializeViewport(root, viewBox)

  return deepFreeze({
    name: input.name.replace(/\.svg$/i, '').trim().slice(0, 80) || 'Untitled icon',
    byteLength: input.byteLength,
    viewBox,
    width: viewport.width,
    height: viewport.height,
    normalizedSource: serializeElement(root),
    elementCount: elements.length,
  })
}

export function createSafeSvgImporter(decoder: SafeSvgDecoder = renderSafeSvgScene) {
  return Object.freeze({
    async importSafeSvg(input: Readonly<{ name: string; text: string; byteLength: number }>): Promise<ImportedSafeSvg> {
      const normalized = normalizeSafeSvg(input)
      const decoded = await decoder(normalized.normalizedSource, normalized.width, normalized.height)
      if (
        !Number.isInteger(decoded.width) ||
        !Number.isInteger(decoded.height) ||
        decoded.width < 1 ||
        decoded.height < 1 ||
        decoded.width > MAX_DIMENSION ||
        decoded.height > MAX_DIMENSION ||
        decoded.width * decoded.height > MAX_PIXELS
      ) {
        fail('svg.decoded-canvas-limit', 'Decoded safe SVG dimensions exceed the supported boundary.')
      }
      if (decoded.width !== normalized.width || decoded.height !== normalized.height) {
        fail('svg.decoded-viewport', 'Safe SVG renderer dimensions differ from the normalized viewport.')
      }
      if (decoded.rgba.byteLength !== decoded.width * decoded.height * 4) {
        fail('svg.decoded-pixels', 'Decoded safe SVG RGBA bytes do not match its dimensions.')
      }
      const rgba = Uint8ClampedArray.from(decoded.rgba)
      return deepFreeze({
        kind: 'safe-svg' as const,
        name: normalized.name,
        byteLength: normalized.byteLength,
        viewBox: normalized.viewBox,
        elementCount: normalized.elementCount,
        width: decoded.width,
        height: decoded.height,
        normalizedSource: normalized.normalizedSource,
        rgba,
        alphaBounds: findAlphaBounds(rgba, decoded.width, decoded.height),
        normalizedPng: encodeRgbaPng(decoded.width, decoded.height, rgba),
        sha256: await sha256Hex(new TextEncoder().encode(normalized.normalizedSource)),
      })
    },
  })
}

export const safeSvgImporter = createSafeSvgImporter()
