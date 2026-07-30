import { Unzlib } from 'fflate'
import { IconError } from '../../core/IconError'
import { crc32 } from '../../export/crc32'
import { encodeIco } from '../../export/ico'
import { encodeRgbaPng } from '../../export/png'

export type WindowsWin32IcoFrame = Readonly<{
  width: number
  height: number
  planes: 1
  bitDepth: 32
  encoding: 'png'
}>

type ExpectedFrame = Readonly<{
  widthPx: number
  heightPx: number
  planes: 1
  bitDepth: 32
  encoding: 'png'
}>

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && left.every((byte, index) => byte === right[index])
}

function fail(code: string, message: string): never {
  throw new IconError(code, message, { target: 'windows-win32' })
}

const pngSignature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])

function decodeBoundedCanonicalRgbaPng(
  bytes: Uint8Array,
  expectedWidth: number,
  expectedHeight: number,
): Readonly<{ width: number; height: number; rgba: Uint8ClampedArray }> {
  const expectedScanlineBytes = expectedHeight * (expectedWidth * 4 + 1)
  if (bytes.byteLength > expectedScanlineBytes + 1024 || !equalBytes(bytes.subarray(0, 8), pngSignature)) {
    fail('windows-win32.ico.png-payload', 'ICO PNG payload exceeds its governed dimensions or has no PNG signature.')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const decoder = new TextDecoder('ascii')
  const compressedParts: Uint8Array[] = []
  let compressedLength = 0
  let offset = pngSignature.byteLength
  let chunks = 0
  let sawSrgb = false
  let ended = false
  while (offset + 12 <= bytes.byteLength) {
    const length = view.getUint32(offset)
    const typeOffset = offset + 4
    const dataOffset = typeOffset + 4
    const dataEnd = dataOffset + length
    if (dataEnd + 4 > bytes.byteLength) {
      fail('windows-win32.ico.png-payload', 'ICO PNG payload contains a truncated chunk.')
    }
    const type = decoder.decode(bytes.subarray(typeOffset, dataOffset))
    if (crc32(bytes.subarray(typeOffset, dataEnd)) !== view.getUint32(dataEnd)) {
      fail('windows-win32.ico.png-payload', `ICO PNG ${type} chunk failed CRC validation.`)
    }
    if (chunks === 0 && type !== 'IHDR') {
      fail('windows-win32.ico.png-payload', 'ICO PNG payload must begin with IHDR.')
    }
    if (type === 'IHDR') {
      if (
        chunks !== 0
        || length !== 13
        || view.getUint32(dataOffset) !== expectedWidth
        || view.getUint32(dataOffset + 4) !== expectedHeight
        || bytes[dataOffset + 8] !== 8
        || bytes[dataOffset + 9] !== 6
        || bytes[dataOffset + 10] !== 0
        || bytes[dataOffset + 11] !== 0
        || bytes[dataOffset + 12] !== 0
      ) {
        fail('windows-win32.ico.png-payload', 'ICO PNG IHDR differs from the governed RGBA frame.')
      }
    }
    if (type === 'sRGB') sawSrgb = true
    if (type === 'acTL') fail('windows-win32.ico.png-payload', 'Animated PNG is outside the ICO contract.')
    if (type === 'IDAT') {
      compressedParts.push(bytes.subarray(dataOffset, dataEnd))
      compressedLength += length
    }
    offset = dataEnd + 4
    chunks += 1
    if (type === 'IEND') {
      ended = true
      break
    }
  }
  if (!ended || offset !== bytes.byteLength || !sawSrgb || compressedLength === 0) {
    fail('windows-win32.ico.png-payload', 'ICO PNG payload is not a complete sRGB image.')
  }

  const compressed = new Uint8Array(compressedLength)
  let compressedOffset = 0
  for (const part of compressedParts) {
    compressed.set(part, compressedOffset)
    compressedOffset += part.byteLength
  }
  const scanlines = new Uint8Array(expectedScanlineBytes)
  let scanlineOffset = 0
  const inflater = new Unzlib((chunk) => {
    if (scanlineOffset + chunk.byteLength > scanlines.byteLength) {
      fail('windows-win32.ico.png-payload', 'ICO PNG expands beyond its governed frame dimensions.')
    }
    scanlines.set(chunk, scanlineOffset)
    scanlineOffset += chunk.byteLength
  })
  try {
    for (let inputOffset = 0; inputOffset < compressed.byteLength; inputOffset += 64) {
      const end = Math.min(inputOffset + 64, compressed.byteLength)
      inflater.push(compressed.subarray(inputOffset, end), end === compressed.byteLength)
    }
  } catch (caught) {
    if (caught instanceof IconError) throw caught
    fail('windows-win32.ico.png-payload', 'ICO PNG IDAT data cannot be decompressed.')
  }
  if (scanlineOffset !== scanlines.byteLength) {
    fail('windows-win32.ico.png-payload', 'ICO PNG scanlines do not fill the governed frame dimensions.')
  }
  const stride = expectedWidth * 4
  const rgba = new Uint8ClampedArray(expectedWidth * expectedHeight * 4)
  for (let row = 0; row < expectedHeight; row += 1) {
    const rowOffset = row * (stride + 1)
    if (scanlines[rowOffset] !== 0) {
      fail('windows-win32.ico.png-payload', 'ICO PNG must use deterministic filter 0 scanlines.')
    }
    rgba.set(scanlines.subarray(rowOffset + 1, rowOffset + 1 + stride), row * stride)
  }
  return { width: expectedWidth, height: expectedHeight, rgba }
}

export function inspectWindowsWin32Ico(
  bytes: Uint8Array,
  expected: readonly ExpectedFrame[],
): readonly WindowsWin32IcoFrame[] {
  if (bytes.byteLength < 6) fail('windows-win32.ico.header', 'ICO header is truncated.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint16(0, true) !== 0 || view.getUint16(2, true) !== 1) {
    fail('windows-win32.ico.header', 'ICO header must identify an icon directory.')
  }
  const count = view.getUint16(4, true)
  const contract = expected
  if (count !== contract.length || bytes.byteLength < 6 + count * 16) {
    fail('windows-win32.ico.closed-entry-set', 'ICO directory does not contain the closed candidate entry count.')
  }

  const payloads: Uint8Array[] = []
  const frames: WindowsWin32IcoFrame[] = []
  let expectedOffset = 6 + count * 16
  for (let index = 0; index < count; index += 1) {
    const offset = 6 + index * 16
    const declared = contract[index]
    const width = bytes[offset] || 256
    const height = bytes[offset + 1] || 256
    const colorCount = bytes[offset + 2]
    const reserved = bytes[offset + 3]
    const planes = view.getUint16(offset + 4, true)
    const bitDepth = view.getUint16(offset + 6, true)
    const length = view.getUint32(offset + 8, true)
    const payloadOffset = view.getUint32(offset + 12, true)
    if (
      width !== declared.widthPx
      || height !== declared.heightPx
      || colorCount !== 0
      || reserved !== 0
      || planes !== declared.planes
      || bitDepth !== declared.bitDepth
      || declared.encoding !== 'png'
    ) {
      fail('windows-win32.ico.canonical-directory', `ICO directory entry ${index} differs from the governed contract.`)
    }
    const maximumPayloadLength = height * (width * 4 + 1) + 1024
    if (length > maximumPayloadLength) {
      fail('windows-win32.ico.png-payload', `ICO payload ${index} exceeds its governed frame bound.`)
    }
    if (payloadOffset !== expectedOffset || length < 1 || payloadOffset + length > bytes.byteLength) {
      fail('windows-win32.ico.canonical-directory', `ICO payload ${index} is not contiguous and bounded.`)
    }
    const payload = bytes.subarray(payloadOffset, payloadOffset + length)
    const decoded = decodeBoundedCanonicalRgbaPng(payload, width, height)
    if (
      decoded.width !== width
      || decoded.height !== height
      || !equalBytes(payload, encodeRgbaPng(decoded.width, decoded.height, decoded.rgba))
    ) {
      fail('windows-win32.ico.png-payload', `ICO payload ${index} differs from its canonical frame.`)
    }
    payloads.push(payload)
    frames.push(Object.freeze({ width, height, planes: 1, bitDepth: 32, encoding: 'png' }))
    expectedOffset += length
  }
  if (expectedOffset !== bytes.byteLength) {
    fail('windows-win32.ico.canonical-directory', 'ICO contains trailing bytes outside the closed payload set.')
  }
  const rebuilt = encodeIco(payloads.map((png, index) => ({
    width: contract[index].widthPx,
    height: contract[index].heightPx,
    png,
  })))
  if (!equalBytes(bytes, rebuilt)) {
    fail('windows-win32.ico.canonical-directory', 'ICO bytes differ from canonical directory serialization.')
  }
  return Object.freeze(frames)
}
