import { inflateSync } from 'node:zlib'

const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const crcTable = new Uint32Array(256)
for (let index = 0; index < crcTable.length; index += 1) {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  crcTable[index] = value >>> 0
}

function crc32(bytes) {
  let crc = 0xffffffff
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function paeth(left, up, upperLeft) {
  const estimate = left + up - upperLeft
  const leftDistance = Math.abs(estimate - left)
  const upDistance = Math.abs(estimate - up)
  const upperLeftDistance = Math.abs(estimate - upperLeft)
  if (leftDistance <= upDistance && leftDistance <= upperLeftDistance) return left
  if (upDistance <= upperLeftDistance) return up
  return upperLeft
}

export function inspectPng(buffer) {
  if (!buffer.subarray(0, signature.length).equals(signature)) throw new Error('Invalid PNG signature.')

  let offset = signature.length
  let header
  let hasEnd = false
  let hasAnimationControl = false
  let idatEnded = false
  let sawIdat = false
  const chunks = []
  const imageData = []

  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString('ascii', offset + 4, offset + 8)
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    const chunkEnd = dataEnd + 4
    if (chunkEnd > buffer.length) throw new Error(`Truncated PNG chunk: ${type}.`)
    const expectedCrc = buffer.readUInt32BE(dataEnd)
    const actualCrc = crc32(buffer.subarray(offset + 4, dataEnd))
    if (actualCrc !== expectedCrc) throw new Error(`CRC mismatch in PNG chunk: ${type}.`)

    if (chunks.length === 0 && type !== 'IHDR') throw new Error('IHDR is not the first PNG chunk.')
    chunks.push(type)
    if (type === 'IHDR') {
      if (header || length !== 13) throw new Error('Invalid or duplicate IHDR chunk.')
      header = {
        width: buffer.readUInt32BE(dataStart),
        height: buffer.readUInt32BE(dataStart + 4),
        bitDepth: buffer[dataStart + 8],
        colorType: buffer[dataStart + 9],
        compression: buffer[dataStart + 10],
        filter: buffer[dataStart + 11],
        interlace: buffer[dataStart + 12],
      }
    }
    if (type === 'IDAT') {
      if (idatEnded) throw new Error('PNG IDAT chunks are not consecutive.')
      sawIdat = true
      imageData.push(buffer.subarray(dataStart, dataEnd))
    } else if (sawIdat && type !== 'IEND') {
      idatEnded = true
    }
    if (type === 'acTL') hasAnimationControl = true
    offset = chunkEnd
    if (type === 'IEND') {
      hasEnd = true
      break
    }
  }

  if (!header || !sawIdat || !hasEnd || offset !== buffer.length) throw new Error('PNG is missing IHDR, IDAT, IEND, or has trailing bytes.')
  if (
    header.width < 1 ||
    header.height < 1 ||
    header.bitDepth !== 8 ||
    header.compression !== 0 ||
    header.filter !== 0 ||
    header.interlace !== 0 ||
    hasAnimationControl
  ) {
    throw new Error('PNG must be static, non-interlaced, 8-bit, and use standard compression and filtering.')
  }

  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[header.colorType]
  if (!channels) throw new Error(`Unsupported PNG color type: ${header.colorType}.`)

  const rowLength = header.width * channels
  let inflated
  try {
    inflated = inflateSync(Buffer.concat(imageData))
  } catch (error) {
    throw new Error(`PNG IDAT cannot be decompressed: ${error.message}`)
  }
  if (inflated.length !== (rowLength + 1) * header.height) throw new Error('PNG scanline byte count does not match IHDR.')

  let inputOffset = 0
  let previous = Buffer.alloc(rowLength)
  let hasTransparency = false
  let hasVisiblePixels = false
  let grayscale = true

  for (let y = 0; y < header.height; y += 1) {
    const filter = inflated[inputOffset]
    inputOffset += 1
    const row = Buffer.allocUnsafe(rowLength)
    for (let index = 0; index < rowLength; index += 1) {
      const encoded = inflated[inputOffset + index]
      const left = index >= channels ? row[index - channels] : 0
      const up = previous[index]
      const upperLeft = index >= channels ? previous[index - channels] : 0
      if (filter === 0) row[index] = encoded
      else if (filter === 1) row[index] = (encoded + left) & 255
      else if (filter === 2) row[index] = (encoded + up) & 255
      else if (filter === 3) row[index] = (encoded + Math.floor((left + up) / 2)) & 255
      else if (filter === 4) row[index] = (encoded + paeth(left, up, upperLeft)) & 255
      else throw new Error(`Unsupported PNG scanline filter: ${filter}.`)
    }
    inputOffset += rowLength

    for (let index = 0; index < row.length; index += channels) {
      const alpha = header.colorType === 4 ? row[index + 1] : header.colorType === 6 ? row[index + 3] : 255
      if (alpha < 255) hasTransparency = true
      if (alpha > 0) hasVisiblePixels = true
      if ((header.colorType === 2 || header.colorType === 6) && (row[index] !== row[index + 1] || row[index] !== row[index + 2])) {
        grayscale = false
      }
    }
    previous = row
  }

  return {
    ...header,
    chunks,
    hasAnimationControl,
    hasEnd,
    hasSrgbProfile: chunks.includes('sRGB') || chunks.includes('iCCP'),
    hasTransparency,
    hasVisiblePixels,
    grayscale,
  }
}
