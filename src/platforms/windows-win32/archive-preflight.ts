import { deflateSync, Inflate } from 'fflate'
import { IconError } from '../../core/IconError'
import { crc32 } from '../../export/crc32'

type WindowsWin32ArchiveEntryLimit = Readonly<{
  path: string
  maximumCompressedBytes: number
  maximumUncompressedBytes: number
}>

type WindowsWin32ArchiveEntry = WindowsWin32ArchiveEntryLimit & Readonly<{
  compressedBytes: number
  uncompressedBytes: number
  crc32: number
  payloadOffset: number
}>

const icoMaximumUncompressedBytes = 6 + 5 * 16 + [16, 24, 32, 48, 256]
  .reduce((total, size) => total + size * (size * 4 + 1) + 1024, 0)

const windowsWin32ArchiveEntryLimits: readonly WindowsWin32ArchiveEntryLimit[] = Object.freeze([
  {
    path: 'windows-win32/app.ico',
    maximumCompressedBytes: icoMaximumUncompressedBytes + 1024,
    maximumUncompressedBytes: icoMaximumUncompressedBytes,
  },
  {
    path: 'windows-win32/app.rc',
    maximumCompressedBytes: 1536,
    maximumUncompressedBytes: 512,
  },
  {
    path: 'windows-win32/README.md',
    maximumCompressedBytes: 5120,
    maximumUncompressedBytes: 4096,
  },
  {
    path: 'windows-win32/resource.h',
    maximumCompressedBytes: 1280,
    maximumUncompressedBytes: 256,
  },
  {
    path: 'icon-doctor.json',
    maximumCompressedBytes: 65 * 1024,
    maximumUncompressedBytes: 64 * 1024,
  },
])

const maximumTotalCompressedBytes = windowsWin32ArchiveEntryLimits
  .reduce((total, entry) => total + entry.maximumCompressedBytes, 0)
const maximumTotalUncompressedBytes = windowsWin32ArchiveEntryLimits
  .reduce((total, entry) => total + entry.maximumUncompressedBytes, 0)
const maximumArchiveBytes = maximumTotalCompressedBytes + 4096
const candidateCompressionLevel = 6
const textEncoder = new TextEncoder()

function fail(code: string, message: string, details: Readonly<Record<string, unknown>> = {}): never {
  throw new IconError(code, message, { target: 'windows-win32', ...details })
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && left.every((byte, index) => byte === right[index])
}

function inspectWindowsWin32CandidateArchive(bytes: Uint8Array): readonly WindowsWin32ArchiveEntry[] {
  if (bytes.byteLength < 22 || bytes.byteLength > maximumArchiveBytes) {
    fail('windows-win32.archive.size-limit', 'Windows Win32 candidate ZIP exceeds its closed archive bound.')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = bytes.byteLength - 22
  if (view.getUint32(end, true) !== 0x06054b50 || view.getUint16(end + 20, true) !== 0) {
    fail('windows-win32.archive.layout', 'Windows Win32 candidate ZIP must end with an uncommented EOCD record.')
  }
  const diskEntryCount = view.getUint16(end + 8, true)
  const entryCount = view.getUint16(end + 10, true)
  const centralSize = view.getUint32(end + 12, true)
  const centralOffset = view.getUint32(end + 16, true)
  if (
    view.getUint16(end + 4, true) !== 0
    || view.getUint16(end + 6, true) !== 0
    || diskEntryCount !== windowsWin32ArchiveEntryLimits.length
    || entryCount !== windowsWin32ArchiveEntryLimits.length
    || diskEntryCount === 0xffff
    || centralSize === 0xffffffff
    || centralOffset === 0xffffffff
    || centralOffset + centralSize !== end
  ) {
    fail('windows-win32.archive.layout', 'Windows Win32 candidate ZIP must use one bounded non-ZIP64 directory.')
  }

  let centralEntryOffset = centralOffset
  let expectedLocalOffset = 0
  let totalCompressedBytes = 0
  let totalUncompressedBytes = 0
  const entries: WindowsWin32ArchiveEntry[] = []
  for (const expected of windowsWin32ArchiveEntryLimits) {
    if (centralEntryOffset + 46 > end || view.getUint32(centralEntryOffset, true) !== 0x02014b50) {
      fail('windows-win32.archive.layout', 'Windows Win32 candidate ZIP central directory is malformed.')
    }
    const versionMadeBy = view.getUint16(centralEntryOffset + 4, true)
    const versionNeeded = view.getUint16(centralEntryOffset + 6, true)
    const flags = view.getUint16(centralEntryOffset + 8, true)
    const method = view.getUint16(centralEntryOffset + 10, true)
    const crc32 = view.getUint32(centralEntryOffset + 16, true)
    const compressedBytes = view.getUint32(centralEntryOffset + 20, true)
    const uncompressedBytes = view.getUint32(centralEntryOffset + 24, true)
    const nameLength = view.getUint16(centralEntryOffset + 28, true)
    const extraLength = view.getUint16(centralEntryOffset + 30, true)
    const commentLength = view.getUint16(centralEntryOffset + 32, true)
    const diskStart = view.getUint16(centralEntryOffset + 34, true)
    const internalAttributes = view.getUint16(centralEntryOffset + 36, true)
    const externalAttributes = view.getUint32(centralEntryOffset + 38, true)
    const localOffset = view.getUint32(centralEntryOffset + 42, true)
    const expectedName = textEncoder.encode(expected.path)
    const nameEnd = centralEntryOffset + 46 + nameLength
    const nextCentralEntryOffset = nameEnd + extraLength + commentLength
    if (
      versionMadeBy !== 20
      || versionNeeded !== 20
      || flags !== 0
      || method !== 8
      || compressedBytes === 0
      || uncompressedBytes === 0
      || compressedBytes === 0xffffffff
      || uncompressedBytes === 0xffffffff
      || extraLength !== 0
      || commentLength !== 0
      || diskStart !== 0
      || internalAttributes !== 0
      || externalAttributes !== 0
      || nextCentralEntryOffset > end
    ) {
      fail('windows-win32.archive.unsupported', 'Windows Win32 candidate ZIP uses unsupported entry metadata.')
    }
    if (!equalBytes(bytes.subarray(centralEntryOffset + 46, nameEnd), expectedName)) {
      fail('windows-win32.archive.closure', `Windows Win32 candidate ZIP entry differs: ${expected.path}.`)
    }
    totalCompressedBytes += compressedBytes
    totalUncompressedBytes += uncompressedBytes
    if (
      compressedBytes > expected.maximumCompressedBytes
      || uncompressedBytes > expected.maximumUncompressedBytes
      || totalCompressedBytes > maximumTotalCompressedBytes
      || totalUncompressedBytes > maximumTotalUncompressedBytes
    ) {
      fail('windows-win32.archive.size-limit', `Windows Win32 candidate ZIP entry exceeds its bound: ${expected.path}.`)
    }
    if (
      localOffset !== expectedLocalOffset
      || localOffset + 30 > centralOffset
      || view.getUint32(localOffset, true) !== 0x04034b50
    ) {
      fail('windows-win32.archive.layout', 'Windows Win32 candidate ZIP local header order is invalid.')
    }
    const localNameLength = view.getUint16(localOffset + 26, true)
    const localExtraLength = view.getUint16(localOffset + 28, true)
    const localNameEnd = localOffset + 30 + localNameLength
    const localPayloadEnd = localNameEnd + localExtraLength + compressedBytes
    if (
      view.getUint16(localOffset + 4, true) !== versionNeeded
      || view.getUint16(localOffset + 6, true) !== flags
      || view.getUint16(localOffset + 8, true) !== method
      || view.getUint16(localOffset + 10, true) !== view.getUint16(centralEntryOffset + 12, true)
      || view.getUint16(localOffset + 12, true) !== view.getUint16(centralEntryOffset + 14, true)
      || view.getUint32(localOffset + 14, true) !== view.getUint32(centralEntryOffset + 16, true)
      || view.getUint32(localOffset + 18, true) !== compressedBytes
      || view.getUint32(localOffset + 22, true) !== uncompressedBytes
      || localNameLength !== nameLength
      || localExtraLength !== 0
      || localPayloadEnd > centralOffset
      || !equalBytes(bytes.subarray(localOffset + 30, localNameEnd), expectedName)
    ) {
      fail('windows-win32.archive.layout', 'Windows Win32 candidate ZIP local and central headers differ.')
    }
    expectedLocalOffset = localPayloadEnd
    centralEntryOffset = nextCentralEntryOffset
    entries.push({
      ...expected,
      compressedBytes,
      uncompressedBytes,
      crc32,
      payloadOffset: localNameEnd,
    })
  }
  if (centralEntryOffset !== end || expectedLocalOffset !== centralOffset) {
    fail('windows-win32.archive.layout', 'Windows Win32 candidate ZIP contains undeclared layout bytes.')
  }
  return entries
}

function inflateWindowsWin32CandidateEntry(
  compressed: Uint8Array,
  entry: WindowsWin32ArchiveEntry,
): Uint8Array {
  const maximumBytes = Math.min(entry.uncompressedBytes, entry.maximumUncompressedBytes)
  const output = new Uint8Array(maximumBytes)
  let producedBytes = 0
  let observedBytes = 0
  let consumedCompressedBytes = 0
  const inflater = new Inflate((chunk) => {
    const nextProducedBytes = producedBytes + chunk.byteLength
    observedBytes = nextProducedBytes
    if (nextProducedBytes > maximumBytes) {
      fail(
        'windows-win32.archive.actual-size-limit',
        `Windows Win32 candidate ZIP entry expands beyond its proven bound: ${entry.path}.`,
      )
    }
    output.set(chunk, producedBytes)
    producedBytes = nextProducedBytes
  })
  try {
    for (let offset = 0; offset < compressed.byteLength; offset += 1) {
      consumedCompressedBytes = offset + 1
      inflater.push(compressed.subarray(offset, offset + 1), offset + 1 === compressed.byteLength)
      if (producedBytes === entry.uncompressedBytes) break
    }
  } catch (error) {
    if (error instanceof IconError) {
      throw new IconError(error.code, error.message, {
        target: 'windows-win32',
        entry: entry.path,
        declaredBytes: entry.uncompressedBytes,
        maximumBytes,
        producedBytes: observedBytes,
        consumedCompressedBytes,
        compressedBytes: compressed.byteLength,
      })
    }
    fail(
      'windows-win32.archive.compression-closure',
      `Windows Win32 candidate ZIP DEFLATE stream is invalid: ${entry.path}.`,
      { entry: entry.path, consumedCompressedBytes, compressedBytes: compressed.byteLength },
    )
  }
  if (producedBytes !== entry.uncompressedBytes) {
    fail('windows-win32.archive.actual-size', `Windows Win32 candidate ZIP entry length differs from its declaration: ${entry.path}.`)
  }
  // packageZip uses fflate ZIP level 6; exact recompression proves the complete
  // candidate-owned DEFLATE payload was consumed without ignored trailing bytes.
  const canonicalCompressed = deflateSync(output, { level: candidateCompressionLevel })
  if (!equalBytes(compressed, canonicalCompressed)) {
    const hasCanonicalStreamPrefix = compressed.byteLength > canonicalCompressed.byteLength
      && equalBytes(compressed.subarray(0, canonicalCompressed.byteLength), canonicalCompressed)
    const details = {
      entry: entry.path,
      declaredBytes: entry.uncompressedBytes,
      maximumBytes,
      producedBytes,
      consumedCompressedBytes,
      compressedBytes: compressed.byteLength,
    }
    if (hasCanonicalStreamPrefix) {
      fail(
        'windows-win32.archive.compression-closure',
        `Windows Win32 candidate ZIP entry has bytes after its complete canonical DEFLATE stream: ${entry.path}.`,
        details,
      )
    }
    fail(
      'windows-win32.archive.actual-size-limit',
      `Windows Win32 candidate ZIP entry cannot prove output ends at its declared bound: ${entry.path}.`,
      details,
    )
  }
  if (crc32(output) !== entry.crc32) {
    fail('windows-win32.archive.crc', `Windows Win32 candidate ZIP entry CRC differs: ${entry.path}.`)
  }
  return output
}

export function extractWindowsWin32CandidateArchive(
  bytes: Uint8Array,
): Readonly<Record<string, Uint8Array>> {
  const entries: Record<string, Uint8Array> = {}
  for (const entry of inspectWindowsWin32CandidateArchive(bytes)) {
    const compressed = bytes.subarray(entry.payloadOffset, entry.payloadOffset + entry.compressedBytes)
    entries[entry.path] = inflateWindowsWin32CandidateEntry(compressed, entry)
  }
  return Object.freeze(entries)
}
