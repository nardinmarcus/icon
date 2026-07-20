import { describe, expect, it, vi } from 'vitest'
import { concatBytes, writeUint32BigEndian } from '../export/bytes'
import { crc32 } from '../export/crc32'
import { encodeRgbaPng, inspectPng } from '../export/png'
import { createRasterImporter, type RasterDecoder } from './raster'

const rgba = new Uint8ClampedArray([
  255, 0, 0, 255,
  0, 255, 0, 255,
  0, 0, 255, 255,
  255, 255, 255, 255,
])

function decoder(width = 2, height = 2): RasterDecoder {
  return vi.fn(async () => ({ width, height, rgba }))
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type)
  const content = concatBytes([typeBytes, data])
  return concatBytes([writeUint32BigEndian(data.byteLength), content, writeUint32BigEndian(crc32(content))])
}

function animatedPng(): Uint8Array {
  const png = encodeRgbaPng(2, 2, rgba)
  const firstIdat = new TextDecoder('ascii').decode(png).indexOf('IDAT') - 4
  return concatBytes([png.subarray(0, firstIdat), pngChunk('acTL', new Uint8Array(8)), png.subarray(firstIdat)])
}

function jpeg(width = 2, height = 2): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8,
    0xff, 0xc0, 0x00, 0x11, 0x08,
    height >> 8, height & 0xff,
    width >> 8, width & 0xff,
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
    0xff, 0xd9,
  ])
}

function webp(width = 2, height = 2, animated = false): Uint8Array {
  const chunk = new Uint8Array(18)
  chunk.set(new TextEncoder().encode('VP8X'), 0)
  new DataView(chunk.buffer).setUint32(4, 10, true)
  chunk[8] = animated ? 0x02 : 0
  const storedWidth = width - 1
  const storedHeight = height - 1
  chunk.set([storedWidth & 255, (storedWidth >> 8) & 255, (storedWidth >> 16) & 255], 12)
  chunk.set([storedHeight & 255, (storedHeight >> 8) & 255, (storedHeight >> 16) & 255], 15)
  const bytes = new Uint8Array(12 + chunk.byteLength)
  bytes.set(new TextEncoder().encode('RIFF'), 0)
  new DataView(bytes.buffer).setUint32(4, bytes.byteLength - 8, true)
  bytes.set(new TextEncoder().encode('WEBP'), 8)
  bytes.set(chunk, 12)
  return bytes
}

describe('raster importer', () => {
  it.each([
    ['icon.png', 'image/png', encodeRgbaPng(2, 2, rgba)],
    ['icon.jpg', 'image/jpeg', jpeg()],
    ['icon.webp', 'image/webp', webp()],
  ])('normalizes static %s into metadata-free sRGB RGBA PNG', async (name, mediaType, bytes) => {
    const imported = await createRasterImporter(decoder()).importRaster({ name, mediaType, bytes })
    expect(imported.kind).toBe('raster')
    expect(imported.width).toBe(2)
    expect(imported.height).toBe(2)
    expect(imported.normalizedPng).not.toBe(bytes)
    expect(inspectPng(imported.normalizedPng)).toMatchObject({ width: 2, height: 2, bitDepth: 8, colorType: 6 })
    expect(imported.sha256).toMatch(/^[a-f0-9]{64}$/)
  })

  it('rejects extension, MIME, and signature disagreement before decode', async () => {
    const decode = decoder()
    await expect(createRasterImporter(decode).importRaster({
      name: 'icon.jpg',
      mediaType: 'image/png',
      bytes: encodeRgbaPng(2, 2, rgba),
    })).rejects.toMatchObject({ code: 'raster.type-mismatch' })
    expect(decode).not.toHaveBeenCalled()
  })

  it('rejects APNG and animated WebP before decode', async () => {
    const decode = decoder()
    await expect(createRasterImporter(decode).importRaster({ name: 'icon.png', mediaType: 'image/png', bytes: animatedPng() }))
      .rejects.toMatchObject({ code: 'raster.animated' })
    await expect(createRasterImporter(decode).importRaster({ name: 'icon.webp', mediaType: 'image/webp', bytes: webp(2, 2, true) }))
      .rejects.toMatchObject({ code: 'raster.animated' })
    expect(decode).not.toHaveBeenCalled()
  })

  it('rejects corrupt PNG CRC and oversized declared dimensions before decode', async () => {
    const decode = decoder()
    const corrupt = encodeRgbaPng(2, 2, rgba).slice()
    corrupt[29] ^= 1
    await expect(createRasterImporter(decode).importRaster({ name: 'icon.png', mediaType: 'image/png', bytes: corrupt }))
      .rejects.toMatchObject({ code: 'raster.png-crc' })
    await expect(createRasterImporter(decode).importRaster({ name: 'icon.jpg', mediaType: 'image/jpeg', bytes: jpeg(8193, 2) }))
      .rejects.toMatchObject({ code: 'raster.canvas-limit' })
    expect(decode).not.toHaveBeenCalled()
  })

  it('rejects a decoder whose RGBA length does not match its dimensions', async () => {
    const invalid: RasterDecoder = async () => ({ width: 2, height: 2, rgba: new Uint8ClampedArray(3) })
    await expect(createRasterImporter(invalid).importRaster({
      name: 'icon.webp',
      mediaType: 'image/webp',
      bytes: webp(),
    })).rejects.toMatchObject({ code: 'raster.decoded-pixels' })
  })
})
