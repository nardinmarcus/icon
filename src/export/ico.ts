import { IconError } from '../core/IconError'
import { concatBytes, writeUint16LittleEndian, writeUint32LittleEndian } from './bytes'
import { inspectPng } from './png'

export type IcoFrame = Readonly<{ width: number; height: number; png: Uint8Array }>

export function encodeIco(frames: readonly IcoFrame[]): Uint8Array {
  if (frames.length < 1 || frames.length > 255) throw new IconError('ico.frame-count', 'ICO requires 1–255 frames.')
  const header = concatBytes([writeUint16LittleEndian(0), writeUint16LittleEndian(1), writeUint16LittleEndian(frames.length)])
  let payloadOffset = header.byteLength + frames.length * 16
  const entries: Uint8Array[] = []
  const payloads: Uint8Array[] = []

  for (const frame of frames) {
    const inspection = inspectPng(frame.png)
    if (inspection.width !== frame.width || inspection.height !== frame.height || frame.width > 256 || frame.height > 256) {
      throw new IconError('ico.frame-size', 'ICO frame declaration does not match its PNG payload.')
    }
    entries.push(
      concatBytes([
        new Uint8Array([frame.width === 256 ? 0 : frame.width, frame.height === 256 ? 0 : frame.height, 0, 0]),
        writeUint16LittleEndian(1),
        writeUint16LittleEndian(32),
        writeUint32LittleEndian(frame.png.byteLength),
        writeUint32LittleEndian(payloadOffset),
      ]),
    )
    payloads.push(frame.png)
    payloadOffset += frame.png.byteLength
  }
  return concatBytes([header, ...entries, ...payloads])
}

export function inspectIco(bytes: Uint8Array): readonly Readonly<{ width: number; height: number }>[] {
  if (bytes.byteLength < 6) throw new IconError('ico.header', 'ICO header is truncated.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint16(0, true) !== 0 || view.getUint16(2, true) !== 1) throw new IconError('ico.header', 'ICO header is invalid.')
  const count = view.getUint16(4, true)
  if (count < 1 || bytes.byteLength < 6 + count * 16) throw new IconError('ico.directory', 'ICO directory is truncated.')

  return Array.from({ length: count }, (_, index) => {
    const offset = 6 + index * 16
    const width = bytes[offset] || 256
    const height = bytes[offset + 1] || 256
    const length = view.getUint32(offset + 8, true)
    const payloadOffset = view.getUint32(offset + 12, true)
    if (payloadOffset < 6 + count * 16 || payloadOffset + length > bytes.byteLength) {
      throw new IconError('ico.bounds', 'ICO frame points outside the file.')
    }
    const png = inspectPng(bytes.slice(payloadOffset, payloadOffset + length))
    if (png.width !== width || png.height !== height) throw new IconError('ico.frame-size', 'ICO directory and PNG payload dimensions differ.')
    return { width, height }
  })
}
