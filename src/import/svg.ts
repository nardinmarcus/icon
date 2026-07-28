import { IconError } from '../core/IconError'
import { deepFreeze } from '../core/freeze'
import { canonicalSvgViewportEdges } from '../model/svg-viewport'
import type { Color, ImportedPath, ImportedSvg, ViewBox } from '../model/types'
import { computePathFilledBounds } from './path-geometry'

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
const MAX_FILE_BYTES = 20 * 1024 * 1024
const MAX_DIMENSION = 8192
const MAX_PIXELS = 50_000_000
const allowedRootAttributes = new Set(['xmlns', 'viewBox', 'width', 'height'])
const allowedPathAttributes = new Set(['d', 'fill', 'fill-rule', 'opacity'])
const numberPattern = '[+-]?(?:(?:\\d+\\.?\\d*)|(?:\\.\\d+))(?:[eE][+-]?\\d+)?'
const pathTokenPattern = new RegExp(`[a-zA-Z]|${numberPattern}`, 'g')
const MAX_PATH_TOKENS = 100_000
const MAX_PATH_GEOMETRY_OPERATIONS = 256
const MAX_SVG_GEOMETRY_OPERATIONS = 512
const CATALOG_MAX_PATH_GEOMETRY_OPERATIONS = 512
const CATALOG_MAX_SVG_GEOMETRY_OPERATIONS = 1_024

type SvgGeometryLimits = Readonly<{
  maxPathOperations: number
  maxSvgOperations: number
}>

const uploadGeometryLimits: SvgGeometryLimits = Object.freeze({
  maxPathOperations: MAX_PATH_GEOMETRY_OPERATIONS,
  maxSvgOperations: MAX_SVG_GEOMETRY_OPERATIONS,
})

const boundedCanonicalGeometryLimits: SvgGeometryLimits = Object.freeze({
  maxPathOperations: CATALOG_MAX_PATH_GEOMETRY_OPERATIONS,
  maxSvgOperations: CATALOG_MAX_SVG_GEOMETRY_OPERATIONS,
})

function fail(code: string, message: string, details?: Readonly<Record<string, unknown>>): never {
  throw new IconError(code, message, details)
}

function parseFiniteNumber(value: string, label: string): number {
  if (!new RegExp(`^${numberPattern}$`).test(value.trim())) fail('svg.invalid-number', `${label} is not a finite number.`)
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) fail('svg.invalid-number', `${label} is not a finite number.`)
  return parsed
}

function parseLength(value: string, label: string): number {
  const match = new RegExp(`^(${numberPattern})(?:px)?$`).exec(value.trim())
  if (!match) fail('svg.unsupported-length', `${label} must use a unitless or px length.`)
  return parseFiniteNumber(match[1], label)
}

function parseViewBox(value: string | null): ViewBox {
  if (!value) fail('svg.viewbox-required', 'A path-only SVG requires viewBox.')
  const values = value.trim().split(/[\s,]+/).map((item) => parseFiniteNumber(item, 'viewBox'))
  if (values.length !== 4) fail('svg.invalid-viewbox', 'viewBox must contain exactly four numbers.')
  const [minX, minY, width, height] = values
  if (Math.abs(minX) > 1_000_000_000 || Math.abs(minY) > 1_000_000_000) {
    fail('svg.coordinate-limit', 'SVG viewBox origin exceeds the supported range.')
  }
  if (width <= 0 || height <= 0 || width > MAX_DIMENSION || height > MAX_DIMENSION || width * height > MAX_PIXELS) {
    fail('svg.canvas-limit', 'SVG viewBox exceeds the supported canvas boundary.', { width, height })
  }
  const viewBox = deepFreeze({ minX, minY, width, height })
  const { left, top, right, bottom } = canonicalSvgViewportEdges(viewBox)
  if (right <= left || bottom <= top) {
    fail('svg.viewport-precision', 'SVG viewBox collapses at canonical path precision.')
  }
  return viewBox
}

function parseColor(value: string | null): Color {
  const input = (value ?? '#000').trim()
  const match = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(input)
  if (!match) fail('svg.unsupported-fill', 'Path fill must be a hexadecimal sRGB color.')
  const hex = match[1].length <= 4 ? [...match[1]].map((item) => `${item}${item}`).join('') : match[1]
  const withAlpha = hex.length === 6 ? `${hex}ff` : hex
  return deepFreeze({
    red: Number.parseInt(withAlpha.slice(0, 2), 16),
    green: Number.parseInt(withAlpha.slice(2, 4), 16),
    blue: Number.parseInt(withAlpha.slice(4, 6), 16),
    alpha: Number.parseInt(withAlpha.slice(6, 8), 16),
  })
}

function analyzePathData(data: string): Readonly<{ normalizedData: string; operationCount: number }> {
  const input = data.trim()
  if (!input) fail('svg.empty-path', 'Every path requires non-empty path data.')

  const tokens: string[] = []
  let lastIndex = 0
  let previousWasCommand: boolean | undefined
  for (const match of input.matchAll(pathTokenPattern)) {
    const separator = input.slice(lastIndex, match.index)
    if (separator && !/^[\s,]*$/.test(separator)) fail('svg.invalid-path-data', 'Path data contains unsupported syntax.')
    const token = match[0]
    const currentIsCommand = /^[a-zA-Z]$/.test(token)
    if (separator.includes(',')) {
      if ((separator.match(/,/g)?.length ?? 0) !== 1 || previousWasCommand !== false || currentIsCommand) {
        fail('svg.invalid-path-data', 'Path data contains an invalid comma separator.')
      }
    }
    tokens.push(token)
    if (tokens.length > MAX_PATH_TOKENS) fail('svg.path-complexity', `Path data exceeds the ${MAX_PATH_TOKENS} token limit.`)
    previousWasCommand = currentIsCommand
    lastIndex = (match.index ?? 0) + match[0].length
  }
  const trailing = input.slice(lastIndex)
  if (!/^[\s]*$/.test(trailing) || tokens.length === 0) {
    fail('svg.invalid-path-data', 'Path data contains unsupported syntax.')
  }

  const arity: Readonly<Record<string, number>> = {
    M: 2,
    L: 2,
    H: 1,
    V: 1,
    C: 6,
    S: 4,
    Q: 4,
    T: 2,
    A: 7,
    Z: 0,
  }
  let index = 0
  let command = ''
  let firstCommand = true
  let operationCount = 0
  while (index < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[index])) {
      command = tokens[index]
      index += 1
    } else if (!command || command.toUpperCase() === 'Z') {
      fail('svg.invalid-path-data', 'Path data requires an explicit command at this position.')
    }

    const upper = command.toUpperCase()
    const groupSize = arity[upper]
    if (groupSize === undefined) fail('svg.unsupported-path-command', `Path command ${command} is not supported.`)
    if (firstCommand && upper !== 'M') fail('svg.invalid-path-data', 'Path data must begin with moveto.')
    firstCommand = false
    if (groupSize === 0) {
      operationCount += 1
      command = ''
      continue
    }

    const values: number[] = []
    while (index < tokens.length && !/^[a-zA-Z]$/.test(tokens[index])) {
      const parameterIndex = values.length % groupSize
      if (upper === 'A' && (parameterIndex === 3 || parameterIndex === 4)) {
        const compactArcParameters = tokens[index]
        if (!/^[01]/.test(compactArcParameters)) {
          fail('svg.invalid-arc-flag', 'Arc flags must be 0 or 1.')
        }
        tokens[index] = compactArcParameters[0]
        if (compactArcParameters.length > 1) {
          tokens.splice(index + 1, 0, compactArcParameters.slice(1))
          if (tokens.length > MAX_PATH_TOKENS) {
            fail('svg.path-complexity', `Path data exceeds the ${MAX_PATH_TOKENS} token limit.`)
          }
        }
      }
      const value = parseFiniteNumber(tokens[index], 'path coordinate')
      if (Math.abs(value) > 1_000_000_000) fail('svg.coordinate-limit', 'Path coordinate exceeds the supported range.')
      values.push(value)
      index += 1
    }
    if (values.length < groupSize || values.length % groupSize !== 0) {
      fail('svg.invalid-path-data', `Path command ${command} has an invalid parameter count.`)
    }
    operationCount += values.length / groupSize
    if (upper === 'A') {
      for (let offset = 0; offset < values.length; offset += groupSize) {
        if (values[offset] < 0 || values[offset + 1] < 0) {
          fail('svg.invalid-arc-radius', 'Arc radii cannot be negative.')
        }
        if (![0, 1].includes(values[offset + 3]) || ![0, 1].includes(values[offset + 4])) {
          fail('svg.invalid-arc-flag', 'Arc flags must be 0 or 1.')
        }
      }
    }
    if (upper === 'M') command = command === 'M' ? 'L' : 'l'
  }
  return { normalizedData: tokens.join(' '), operationCount }
}

export function validatePathData(data: string): string {
  return analyzePathData(data).normalizedData
}

function assertAttributes(element: Element, allowed: ReadonlySet<string>): void {
  for (const attribute of element.attributes) {
    if (!allowed.has(attribute.name)) {
      fail('svg.unsupported-attribute', `Attribute ${attribute.name} is outside the path-only subset.`)
    }
  }
}

function containsProcessingInstruction(node: Node): boolean {
  if (node.nodeType === Node.PROCESSING_INSTRUCTION_NODE) return true
  return [...node.childNodes].some(containsProcessingInstruction)
}

function normalizeName(name: string): string {
  const trimmed = name.replace(/\.svg$/i, '').trim()
  return trimmed.slice(0, 80) || 'Untitled icon'
}

function colorToHex(color: Color): string {
  return `#${[color.red, color.green, color.blue, color.alpha]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
}

export async function recolorPathOnlySvg(source: ImportedSvg, color: Color): Promise<ImportedSvg> {
  const paths = source.paths.map((path) => deepFreeze({ ...path, fill: deepFreeze({ ...color }) }))
  const normalizedSource = `<svg xmlns="${SVG_NAMESPACE}" viewBox="${source.viewBox.minX} ${source.viewBox.minY} ${source.viewBox.width} ${source.viewBox.height}">${paths
    .map(
      (path) =>
        `<path d="${escapeAttribute(path.d)}" fill="${colorToHex(path.fill)}" fill-rule="${path.fillRule}" opacity="${path.opacity}"/>`,
    )
    .join('')}</svg>`
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalizedSource))
  const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return deepFreeze({ ...source, paths, normalizedSource, sha256 })
}

async function importPathOnlySvgWithLimits(
  input: Readonly<{ name: string; text: string; byteLength: number }>,
  geometryLimits: SvgGeometryLimits,
): Promise<ImportedSvg> {
  if (input.byteLength < 1 || input.byteLength > MAX_FILE_BYTES) {
    fail('svg.file-size', 'SVG file must be between 1 byte and 20MB.', { byteLength: input.byteLength })
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(input.text)) fail('svg.dtd-forbidden', 'DTD and entity declarations are not supported.')

  const document = new DOMParser().parseFromString(input.text, 'image/svg+xml')
  if (document.getElementsByTagNameNS('*', 'parsererror').length > 0) {
    fail('svg.parse-error', 'SVG is not well-formed XML.')
  }
  if (containsProcessingInstruction(document)) {
    fail('svg.processing-instruction', 'XML processing instructions are outside the safe SVG subset.')
  }
  const root = document.documentElement
  if (root.localName !== 'svg' || root.namespaceURI !== SVG_NAMESPACE) {
    fail('svg.root-required', 'The document root must be an SVG element in the SVG namespace.')
  }
  assertAttributes(root, allowedRootAttributes)
  const viewBox = parseViewBox(root.getAttribute('viewBox'))

  const declaredWidth = root.getAttribute('width')
  const declaredHeight = root.getAttribute('height')
  if ((declaredWidth === null) !== (declaredHeight === null)) {
    fail('svg.incomplete-size', 'SVG width and height must be provided together or omitted together.')
  }
  if (declaredWidth && declaredHeight) {
    const width = parseLength(declaredWidth, 'width')
    const height = parseLength(declaredHeight, 'height')
    if (width <= 0 || height <= 0 || width > MAX_DIMENSION || height > MAX_DIMENSION || width * height > MAX_PIXELS) {
      fail('svg.canvas-limit', 'SVG declared size exceeds the supported canvas boundary.', { width, height })
    }
  }

  const elements = Array.from(root.getElementsByTagName('*'))
  if (elements.length === 0) fail('svg.paths-required', 'The SVG contains no paths.')
  if (elements.some((element) => element.localName !== 'path' || element.namespaceURI !== SVG_NAMESPACE || element.parentElement !== root)) {
    fail('svg.unsupported-element', 'Slice 1 accepts only path elements directly inside the SVG root.')
  }
  if ([...root.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) {
    fail('svg.text-forbidden', 'Text content is outside the path-only subset.')
  }

  let geometryOperationCount = 0
  const paths: ImportedPath[] = elements.map((element) => {
    assertAttributes(element, allowedPathAttributes)
    const opacity = element.hasAttribute('opacity') ? parseFiniteNumber(element.getAttribute('opacity') ?? '', 'opacity') : 1
    if (opacity < 0 || opacity > 1) fail('svg.invalid-opacity', 'Path opacity must be between 0 and 1.')
    const fillRule = element.getAttribute('fill-rule') ?? 'nonzero'
    if (fillRule !== 'nonzero' && fillRule !== 'evenodd') {
      fail('svg.unsupported-fill-rule', 'Path fill-rule must be nonzero or evenodd.')
    }
    const pathData = analyzePathData(element.getAttribute('d') ?? '')
    if (pathData.operationCount > geometryLimits.maxPathOperations) {
      fail(
        'svg.path-geometry-complexity',
        `A path exceeds the ${geometryLimits.maxPathOperations} operation limit.`,
        { operationCount: pathData.operationCount },
      )
    }
    geometryOperationCount += pathData.operationCount
    if (geometryOperationCount > geometryLimits.maxSvgOperations) {
      fail(
        'svg.path-geometry-complexity',
        `SVG path geometry exceeds the ${geometryLimits.maxSvgOperations} operation limit.`,
        { operationCount: geometryOperationCount },
      )
    }
    return deepFreeze({
      d: pathData.normalizedData,
      fill: parseColor(element.getAttribute('fill')),
      fillRule,
      opacity,
    })
  })

  const filledBounds = await computePathFilledBounds(paths, viewBox)

  const normalizedSource = `<svg xmlns="${SVG_NAMESPACE}" viewBox="${viewBox.minX} ${viewBox.minY} ${viewBox.width} ${viewBox.height}">${paths
    .map(
      (path) =>
        `<path d="${escapeAttribute(path.d)}" fill="${colorToHex(path.fill)}" fill-rule="${path.fillRule}" opacity="${path.opacity}"/>`,
    )
    .join('')}</svg>`
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalizedSource))
  const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')

  return deepFreeze({
    kind: 'path-only-svg' as const,
    name: normalizeName(input.name),
    byteLength: input.byteLength,
    viewBox,
    paths,
    filledBounds,
    normalizedSource,
    sha256,
  })
}

export function importPathOnlySvg(
  input: Readonly<{ name: string; text: string; byteLength: number }>,
): Promise<ImportedSvg> {
  return importPathOnlySvgWithLimits(input, uploadGeometryLimits)
}

export function importVerifiedCatalogPathOnlySvg(
  input: Readonly<{ name: string; text: string; byteLength: number }>,
): Promise<ImportedSvg> {
  return importPathOnlySvgWithLimits(input, boundedCanonicalGeometryLimits)
}

export function importEmbeddedProjectPathOnlySvg(
  input: Readonly<{ name: string; text: string; byteLength: number }>,
): Promise<ImportedSvg> {
  return importPathOnlySvgWithLimits(input, boundedCanonicalGeometryLimits)
}
