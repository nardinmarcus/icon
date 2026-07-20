import { IconError } from '../core/IconError'
import { deepFreeze } from '../core/freeze'
import { crc32 } from '../export/crc32'
import { encodeRgbaPng } from '../export/png'
import { sha256Hex } from '../export/artifact'
import type { ImportedRaster } from '../model/types'
import { findAlphaBounds } from './alpha-bounds'

const MAX_FILE_BYTES = 20 * 1024 * 1024
const MAX_DIMENSION = 8192
const MAX_PIXELS = 50_000_000
const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])

type RasterMediaType = ImportedRaster['originalMediaType']

export type DecodedRaster = Readonly<{
  width: number
  height: number
  rgba: Uint8ClampedArray
}>

export type RasterDecoder = (bytes: Uint8Array, mediaType: RasterMediaType) => Promise<DecodedRaster>

function fail(code: string, message: string, details?: Readonly<Record<string, unknown>>): never {
  throw new IconError(code, message, details)
}

function equalsAt(bytes: Uint8Array, expected: Uint8Array, offset: number): boolean {
  return expected.every((value, index) => bytes[offset + index] === value)
}

function assertDimensions(width: number, height: number, code: string): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > MAX_DIMENSION ||
    height > MAX_DIMENSION ||
    width * height > MAX_PIXELS
  ) {
    fail(code, 'Raster dimensions exceed the supported canvas boundary.', { width, height })
  }
}

function inspectInputPng(bytes: Uint8Array): Readonly<{ width: number; height: number }> {
  if (!equalsAt(bytes, PNG_SIGNATURE, 0)) fail('raster.signature', 'PNG signature does not match image/png.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let offset = PNG_SIGNATURE.byteLength
  let width = 0
  let height = 0
  let ended = false
  let chunkIndex = 0
  while (offset + 12 <= bytes.byteLength) {
    const length = view.getUint32(offset)
    const typeOffset = offset + 4
    const dataOffset = typeOffset + 4
    const dataEnd = dataOffset + length
    if (dataEnd + 4 > bytes.byteLength) fail('raster.png-truncated', 'PNG contains a truncated chunk.')
    const type = new TextDecoder('ascii').decode(bytes.subarray(typeOffset, dataOffset))
    if (view.getUint32(dataEnd) !== crc32(bytes.subarray(typeOffset, dataEnd))) {
      fail('raster.png-crc', `PNG ${type} chunk failed CRC validation.`)
    }
    if (chunkIndex === 0 && type !== 'IHDR') fail('raster.png-order', 'PNG must begin with IHDR.')
    if (type === 'IHDR') {
      if (chunkIndex !== 0 || length !== 13) fail('raster.png-ihdr', 'PNG contains an invalid IHDR chunk.')
      width = view.getUint32(dataOffset)
      height = view.getUint32(dataOffset + 4)
    }
    if (type === 'acTL') fail('raster.animated', 'Animated PNG is not supported.')
    offset = dataEnd + 4
    chunkIndex += 1
    if (type === 'IEND') {
      ended = true
      break
    }
  }
  if (!ended || offset !== bytes.byteLength || width === 0 || height === 0) {
    fail('raster.png-structure', 'PNG container is incomplete.')
  }
  assertDimensions(width, height, 'raster.canvas-limit')
  return { width, height }
}

const JPEG_SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])

function inspectInputJpeg(bytes: Uint8Array): Readonly<{ width: number; height: number }> {
  if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    fail('raster.signature', 'JPEG signature does not match image/jpeg.')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let offset = 2
  let width = 0
  let height = 0
  while (offset < bytes.byteLength) {
    if (bytes[offset] !== 0xff) fail('raster.jpeg-marker', 'JPEG marker stream is malformed.')
    while (bytes[offset] === 0xff) offset += 1
    const marker = bytes[offset]
    offset += 1
    if (marker === 0xd9 || marker === 0xda) break
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    if (offset + 2 > bytes.byteLength) fail('raster.jpeg-truncated', 'JPEG contains a truncated segment.')
    const length = view.getUint16(offset)
    if (length < 2 || offset + length > bytes.byteLength) fail('raster.jpeg-truncated', 'JPEG segment length is invalid.')
    if (JPEG_SOF_MARKERS.has(marker)) {
      if (length < 7 || width !== 0) fail('raster.jpeg-sof', 'JPEG contains an invalid or duplicate frame header.')
      height = view.getUint16(offset + 3)
      width = view.getUint16(offset + 5)
    }
    offset += length
  }
  if (width === 0 || height === 0) fail('raster.jpeg-sof', 'JPEG is missing a supported frame header.')
  assertDimensions(width, height, 'raster.canvas-limit')
  return { width, height }
}

function readUint24LittleEndian(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16)
}

function inspectInputWebp(bytes: Uint8Array): Readonly<{ width: number; height: number }> {
  const ascii = (offset: number, length: number) => new TextDecoder('ascii').decode(bytes.subarray(offset, offset + length))
  if (bytes.byteLength < 20 || ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'WEBP') {
    fail('raster.signature', 'WebP signature does not match image/webp.')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(4, true) + 8 !== bytes.byteLength) fail('raster.webp-size', 'WebP RIFF size does not match the file length.')
  let offset = 12
  let width = 0
  let height = 0
  while (offset + 8 <= bytes.byteLength) {
    const type = ascii(offset, 4)
    const length = view.getUint32(offset + 4, true)
    const dataOffset = offset + 8
    const dataEnd = dataOffset + length
    if (dataEnd > bytes.byteLength) fail('raster.webp-truncated', 'WebP contains a truncated chunk.')
    if (type === 'ANIM' || type === 'ANMF') fail('raster.animated', 'Animated WebP is not supported.')
    if (type === 'VP8X') {
      if (length !== 10) fail('raster.webp-vp8x', 'WebP VP8X header is invalid.')
      if ((bytes[dataOffset] & 0x02) !== 0) fail('raster.animated', 'Animated WebP is not supported.')
      width = readUint24LittleEndian(bytes, dataOffset + 4) + 1
      height = readUint24LittleEndian(bytes, dataOffset + 7) + 1
    } else if (type === 'VP8 ' && width === 0) {
      if (length < 10 || bytes[dataOffset + 3] !== 0x9d || bytes[dataOffset + 4] !== 0x01 || bytes[dataOffset + 5] !== 0x2a) {
        fail('raster.webp-vp8', 'WebP VP8 frame header is invalid.')
      }
      width = view.getUint16(dataOffset + 6, true) & 0x3fff
      height = view.getUint16(dataOffset + 8, true) & 0x3fff
    } else if (type === 'VP8L' && width === 0) {
      if (length < 5 || bytes[dataOffset] !== 0x2f) fail('raster.webp-vp8l', 'WebP VP8L frame header is invalid.')
      const bits = view.getUint32(dataOffset + 1, true)
      width = (bits & 0x3fff) + 1
      height = ((bits >>> 14) & 0x3fff) + 1
    }
    offset = dataEnd + (length % 2)
  }
  if (offset !== bytes.byteLength || width === 0 || height === 0) fail('raster.webp-structure', 'WebP container is incomplete.')
  assertDimensions(width, height, 'raster.canvas-limit')
  return { width, height }
}

function expectedMediaType(name: string): RasterMediaType | undefined {
  const extension = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1]
  if (extension === 'png') return 'image/png'
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg'
  if (extension === 'webp') return 'image/webp'
  return undefined
}

function normalizeName(name: string): string {
  return name.replace(/\.(?:png|jpe?g|webp)$/i, '').trim().slice(0, 80) || 'Untitled icon'
}

async function decodeInBrowser(bytes: Uint8Array, mediaType: RasterMediaType): Promise<DecodedRaster> {
  if (typeof createImageBitmap !== 'function') fail('raster.decoder-unavailable', 'This browser cannot decode raster image files.')
  let bitmap: ImageBitmap
  try {
    const owned = Uint8Array.from(bytes)
    bitmap = await createImageBitmap(new Blob([owned.buffer], { type: mediaType }), {
      imageOrientation: 'from-image',
      colorSpaceConversion: 'default',
      premultiplyAlpha: 'default',
    })
  } catch {
    return fail('raster.decode', 'The raster image could not be decoded.')
  }
  try {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d', { alpha: true, colorSpace: 'srgb', willReadFrequently: true })
    if (!context) fail('raster.canvas-unavailable', '2D canvas is unavailable for raster normalization.')
    context.drawImage(bitmap, 0, 0)
    return {
      width: bitmap.width,
      height: bitmap.height,
      rgba: context.getImageData(0, 0, bitmap.width, bitmap.height, { colorSpace: 'srgb' }).data,
    }
  } finally {
    bitmap.close()
  }
}

export function createRasterImporter(decoder: RasterDecoder = decodeInBrowser) {
  return Object.freeze({
    async importRaster(input: Readonly<{ name: string; mediaType: string; bytes: Uint8Array }>): Promise<ImportedRaster> {
      if (input.bytes.byteLength < 1 || input.bytes.byteLength > MAX_FILE_BYTES) {
        fail('raster.file-size', 'Raster file must be between 1 byte and 20MB.', { byteLength: input.bytes.byteLength })
      }
      const mediaType = expectedMediaType(input.name)
      if (!mediaType || input.mediaType !== mediaType) {
        fail('raster.type-mismatch', 'Raster extension and MIME type must identify the same PNG, JPEG, or WebP format.')
      }
      const bytes = input.bytes.slice()
      if (mediaType === 'image/png') inspectInputPng(bytes)
      else if (mediaType === 'image/jpeg') inspectInputJpeg(bytes)
      else inspectInputWebp(bytes)

      const decoded = await decoder(bytes, mediaType)
      assertDimensions(decoded.width, decoded.height, 'raster.decoded-canvas-limit')
      if (decoded.rgba.byteLength !== decoded.width * decoded.height * 4) {
        fail('raster.decoded-pixels', 'Decoded RGBA bytes do not match the image dimensions.')
      }
      const rgba = Uint8ClampedArray.from(decoded.rgba)
      const normalizedPng = encodeRgbaPng(decoded.width, decoded.height, rgba)
      return deepFreeze({
        kind: 'raster' as const,
        name: normalizeName(input.name),
        byteLength: bytes.byteLength,
        originalMediaType: mediaType,
        width: decoded.width,
        height: decoded.height,
        rgba,
        alphaBounds: findAlphaBounds(rgba, decoded.width, decoded.height),
        normalizedPng,
        sha256: await sha256Hex(normalizedPng),
      })
    },
  })
}

export const rasterImporter = createRasterImporter()
