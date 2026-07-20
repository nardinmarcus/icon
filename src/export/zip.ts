import { unzipSync, zipSync } from 'fflate'
import { IconError } from '../core/IconError'

const MAX_ZIP_BYTES = 512 * 1024 * 1024
const MAX_ZIP_ENTRIES = 64
const MAX_ENTRY_BYTES = 256 * 1024 * 1024
const MAX_TOTAL_UNCOMPRESSED_BYTES = 512 * 1024 * 1024
const ZIP_MTIME = new Date(2000, 0, 1, 0, 0, 0)

export function packageZip(entries: Readonly<Record<string, Uint8Array>>): Uint8Array {
  return zipSync(entries, { level: 6, mtime: ZIP_MTIME })
}

function findEndOfCentralDirectory(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let offset = bytes.byteLength - 22; offset >= Math.max(0, bytes.byteLength - 65_557); offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) return offset
  }
  throw new IconError('zip.eocd', 'ZIP end-of-central-directory record is missing.')
}

export function inspectZipEntries(bytes: Uint8Array): readonly string[] {
  if (bytes.byteLength > MAX_ZIP_BYTES) throw new IconError('zip.size-limit', 'ZIP exceeds the supported file boundary.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = findEndOfCentralDirectory(bytes)
  const count = view.getUint16(end + 10, true)
  if (count > MAX_ZIP_ENTRIES) throw new IconError('zip.entry-limit', 'ZIP contains too many entries.')
  let offset = view.getUint32(end + 16, true)
  let totalUncompressedBytes = 0
  const names: string[] = []
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > bytes.byteLength) throw new IconError('zip.central-directory', 'ZIP central directory is truncated.')
    if (view.getUint32(offset, true) !== 0x02014b50) throw new IconError('zip.central-directory', 'ZIP central directory is malformed.')
    const uncompressedBytes = view.getUint32(offset + 24, true)
    totalUncompressedBytes += uncompressedBytes
    if (uncompressedBytes > MAX_ENTRY_BYTES || totalUncompressedBytes > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new IconError('zip.inflate-limit', 'ZIP expands beyond the supported memory boundary.')
    }
    const nameLength = view.getUint16(offset + 28, true)
    const extraLength = view.getUint16(offset + 30, true)
    const commentLength = view.getUint16(offset + 32, true)
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength))
    names.push(name)
    offset += 46 + nameLength + extraLength + commentLength
  }
  const normalized = new Set<string>()
  for (const name of names) {
    const key = name.toLowerCase()
    if (
      normalized.has(key) ||
      name.startsWith('/') ||
      name.includes('\\') ||
      name.split('/').some((segment) => !segment || segment === '.' || segment === '..')
    ) {
      throw new IconError('zip.unsafe-entry', `ZIP contains duplicate or unsafe entry: ${name}.`)
    }
    normalized.add(key)
  }
  return names
}

export function unpackZip(bytes: Uint8Array): Readonly<Record<string, Uint8Array>> {
  inspectZipEntries(bytes)
  try {
    return unzipSync(bytes)
  } catch {
    throw new IconError('zip.decode', 'ZIP payload failed CRC or decompression validation.')
  }
}
