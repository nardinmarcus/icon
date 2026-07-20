import { unzlibSync, zlibSync } from 'fflate'
import { IconError } from '../core/IconError'
import { concatBytes, writeUint32BigEndian } from './bytes'
import { crc32 } from './crc32'

const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
const encoder = new TextEncoder()

function chunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = encoder.encode(type)
  const checksumInput = concatBytes([typeBytes, data])
  return concatBytes([writeUint32BigEndian(data.byteLength), checksumInput, writeUint32BigEndian(crc32(checksumInput))])
}

export function encodeRgbaPng(
  width: number,
  height: number,
  pixels: Uint8Array | Uint8ClampedArray,
): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new IconError('png.invalid-size', 'PNG dimensions must be positive integers.')
  }
  if (pixels.byteLength !== width * height * 4) {
    throw new IconError('png.pixel-count', 'RGBA byte count does not match PNG dimensions.')
  }

  const header = new Uint8Array(13)
  const headerView = new DataView(header.buffer)
  headerView.setUint32(0, width)
  headerView.setUint32(4, height)
  header.set([8, 6, 0, 0, 0], 8)

  const scanlines = new Uint8Array(height * (width * 4 + 1))
  for (let row = 0; row < height; row += 1) {
    const outputOffset = row * (width * 4 + 1)
    scanlines[outputOffset] = 0
    scanlines.set(pixels.subarray(row * width * 4, (row + 1) * width * 4), outputOffset + 1)
  }

  return concatBytes([
    signature,
    chunk('IHDR', header),
    chunk('sRGB', new Uint8Array([0])),
    chunk('IDAT', zlibSync(scanlines, { level: 6 })),
    chunk('IEND', new Uint8Array()),
  ])
}

function equalsAt(bytes: Uint8Array, expected: Uint8Array, offset: number): boolean {
  return expected.every((value, index) => bytes[offset + index] === value)
}

export type PngInspection = Readonly<{
  width: number
  height: number
  bitDepth: number
  colorType: number
  chunks: readonly string[]
}>

export function inspectPng(bytes: Uint8Array): PngInspection {
  if (!equalsAt(bytes, signature, 0)) throw new IconError('png.signature', 'Invalid PNG signature.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const chunks: string[] = []
  const compressed: Uint8Array[] = []
  let offset = signature.byteLength
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = -1
  let ended = false

  while (offset + 12 <= bytes.byteLength) {
    const length = view.getUint32(offset)
    const typeOffset = offset + 4
    const dataOffset = typeOffset + 4
    const dataEnd = dataOffset + length
    if (dataEnd + 4 > bytes.byteLength) throw new IconError('png.truncated', 'PNG contains a truncated chunk.')
    const type = new TextDecoder('ascii').decode(bytes.subarray(typeOffset, dataOffset))
    const expectedCrc = view.getUint32(dataEnd)
    const actualCrc = crc32(bytes.subarray(typeOffset, dataEnd))
    if (actualCrc !== expectedCrc) throw new IconError('png.crc', `PNG ${type} chunk failed CRC validation.`)
    if (chunks.length === 0 && type !== 'IHDR') throw new IconError('png.order', 'PNG must begin with IHDR.')
    chunks.push(type)

    if (type === 'IHDR') {
      if (length !== 13 || width !== 0) throw new IconError('png.ihdr', 'PNG has an invalid or duplicate IHDR.')
      width = view.getUint32(dataOffset)
      height = view.getUint32(dataOffset + 4)
      bitDepth = bytes[dataOffset + 8]
      colorType = bytes[dataOffset + 9]
      if (
        width < 1 ||
        height < 1 ||
        bitDepth !== 8 ||
        colorType !== 6 ||
        bytes[dataOffset + 10] !== 0 ||
        bytes[dataOffset + 11] !== 0 ||
        bytes[dataOffset + 12] !== 0
      ) {
        throw new IconError('png.format', 'PNG must be static, non-interlaced, 8-bit RGBA.')
      }
    }
    if (type === 'acTL') throw new IconError('png.animated', 'Animated PNG is not supported.')
    if (type === 'IDAT') compressed.push(bytes.slice(dataOffset, dataEnd))
    offset = dataEnd + 4
    if (type === 'IEND') {
      ended = true
      break
    }
  }

  if (!ended || offset !== bytes.byteLength || compressed.length === 0 || !chunks.includes('sRGB')) {
    throw new IconError('png.structure', 'PNG must contain complete IHDR, sRGB, IDAT, and IEND chunks.')
  }
  let scanlines: Uint8Array
  try {
    scanlines = unzlibSync(concatBytes(compressed))
  } catch {
    throw new IconError('png.decode', 'PNG IDAT data cannot be decompressed.')
  }
  const rowLength = width * 4 + 1
  if (scanlines.byteLength !== rowLength * height) throw new IconError('png.scanlines', 'PNG scanline bytes do not match IHDR.')
  for (let row = 0; row < height; row += 1) {
    if (scanlines[row * rowLength] > 4) throw new IconError('png.filter', 'PNG uses an invalid scanline filter.')
  }

  return { width, height, bitDepth, colorType, chunks }
}

export function decodeCanonicalRgbaPng(bytes: Uint8Array): Readonly<{
  width: number
  height: number
  rgba: Uint8ClampedArray
}> {
  const inspection = inspectPng(bytes)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const compressed: Uint8Array[] = []
  let offset = signature.byteLength
  while (offset + 12 <= bytes.byteLength) {
    const length = view.getUint32(offset)
    const typeOffset = offset + 4
    const dataOffset = typeOffset + 4
    const dataEnd = dataOffset + length
    const type = new TextDecoder('ascii').decode(bytes.subarray(typeOffset, dataOffset))
    if (type === 'IDAT') compressed.push(bytes.slice(dataOffset, dataEnd))
    offset = dataEnd + 4
    if (type === 'IEND') break
  }
  const scanlines = unzlibSync(concatBytes(compressed))
  const stride = inspection.width * 4
  const rgba = new Uint8ClampedArray(inspection.width * inspection.height * 4)
  for (let row = 0; row < inspection.height; row += 1) {
    const scanlineOffset = row * (stride + 1)
    if (scanlines[scanlineOffset] !== 0) {
      throw new IconError('png.non-canonical-filter', 'Normalized project PNG must use deterministic filter 0 scanlines.')
    }
    rgba.set(scanlines.subarray(scanlineOffset + 1, scanlineOffset + 1 + stride), row * stride)
  }
  return { width: inspection.width, height: inspection.height, rgba }
}
