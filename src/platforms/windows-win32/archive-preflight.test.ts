// @vitest-environment node

import { readFileSync } from 'node:fs'
import { zipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { unpackZipSpy } = vi.hoisted(() => ({
  unpackZipSpy: vi.fn(() => {
    throw new Error('Generic ZIP inflate was reached.')
  }),
}))

vi.mock('../../export/zip', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../export/zip')>()),
  unpackZip: unpackZipSpy,
}))

import { materializeWindowsWin32CandidateExport } from './materializer'

const expectedEntries = {
  'windows-win32/app.ico': new Uint8Array([1]),
  'windows-win32/app.rc': new Uint8Array([2]),
  'windows-win32/README.md': new Uint8Array([3]),
  'windows-win32/resource.h': new Uint8Array([4]),
  'icon-doctor.json': new Uint8Array([5]),
}

function findEndOfCentralDirectory(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let offset = bytes.byteLength - 22; offset >= 0; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) return offset
  }
  throw new Error('Expected ZIP end-of-central-directory record.')
}

function withDeclaredUncompressedSize(bytes: Uint8Array, entryName: string, declaredBytes: number): Uint8Array {
  const rewritten = bytes.slice()
  const view = new DataView(rewritten.buffer)
  const end = findEndOfCentralDirectory(rewritten)
  const count = view.getUint16(end + 10, true)
  let centralOffset = view.getUint32(end + 16, true)
  for (let index = 0; index < count; index += 1) {
    const nameLength = view.getUint16(centralOffset + 28, true)
    const extraLength = view.getUint16(centralOffset + 30, true)
    const commentLength = view.getUint16(centralOffset + 32, true)
    const name = new TextDecoder().decode(rewritten.subarray(centralOffset + 46, centralOffset + 46 + nameLength))
    if (name === entryName) {
      const localOffset = view.getUint32(centralOffset + 42, true)
      view.setUint32(centralOffset + 24, declaredBytes, true)
      view.setUint32(localOffset + 22, declaredBytes, true)
      return rewritten
    }
    centralOffset += 46 + nameLength + extraLength + commentLength
  }
  throw new Error(`Expected ZIP entry: ${entryName}.`)
}

function centralAndLocalOffsets(bytes: Uint8Array, entryName: string): Readonly<{
  central: number
  local: number
}> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = findEndOfCentralDirectory(bytes)
  const count = view.getUint16(end + 10, true)
  let central = view.getUint32(end + 16, true)
  for (let index = 0; index < count; index += 1) {
    const nameLength = view.getUint16(central + 28, true)
    const extraLength = view.getUint16(central + 30, true)
    const commentLength = view.getUint16(central + 32, true)
    const name = new TextDecoder().decode(bytes.subarray(central + 46, central + 46 + nameLength))
    if (name === entryName) return { central, local: view.getUint32(central + 42, true) }
    central += 46 + nameLength + extraLength + commentLength
  }
  throw new Error(`Expected ZIP entry: ${entryName}.`)
}

function candidateZip(entries: Readonly<Record<string, Uint8Array>> = expectedEntries): Uint8Array {
  return zipSync(entries, { level: 6, mtime: new Date(2000, 0, 1) })
}

function withCrc(bytes: Uint8Array, entryName: string, crc: number): Uint8Array {
  const rewritten = bytes.slice()
  const view = new DataView(rewritten.buffer)
  const { central, local } = centralAndLocalOffsets(rewritten, entryName)
  view.setUint32(central + 16, crc, true)
  view.setUint32(local + 14, crc, true)
  return rewritten
}

function withTrailingCompressedBytes(bytes: Uint8Array, entryName: string, trailingBytes: Uint8Array): Uint8Array {
  const sourceView = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const sourceEnd = findEndOfCentralDirectory(bytes)
  const sourceCentralOffset = sourceView.getUint32(sourceEnd + 16, true)
  const { central: sourceCentralEntry, local: sourceLocalEntry } = centralAndLocalOffsets(bytes, entryName)
  const compressedBytes = sourceView.getUint32(sourceCentralEntry + 20, true)
  const localNameLength = sourceView.getUint16(sourceLocalEntry + 26, true)
  const localExtraLength = sourceView.getUint16(sourceLocalEntry + 28, true)
  const payloadEnd = sourceLocalEntry + 30 + localNameLength + localExtraLength + compressedBytes
  const rewritten = new Uint8Array(bytes.byteLength + trailingBytes.byteLength)
  rewritten.set(bytes.subarray(0, payloadEnd))
  rewritten.set(trailingBytes, payloadEnd)
  rewritten.set(bytes.subarray(payloadEnd), payloadEnd + trailingBytes.byteLength)

  const view = new DataView(rewritten.buffer)
  const end = sourceEnd + trailingBytes.byteLength
  const centralOffset = sourceCentralOffset + trailingBytes.byteLength
  view.setUint32(end + 16, centralOffset, true)
  view.setUint32(sourceLocalEntry + 18, compressedBytes + trailingBytes.byteLength, true)
  const count = view.getUint16(end + 10, true)
  let central = centralOffset
  for (let index = 0; index < count; index += 1) {
    const nameLength = view.getUint16(central + 28, true)
    const extraLength = view.getUint16(central + 30, true)
    const commentLength = view.getUint16(central + 32, true)
    const name = new TextDecoder().decode(rewritten.subarray(central + 46, central + 46 + nameLength))
    const local = view.getUint32(central + 42, true)
    if (name === entryName) view.setUint32(central + 20, compressedBytes + trailingBytes.byteLength, true)
    if (local > sourceLocalEntry) view.setUint32(central + 42, local + trailingBytes.byteLength, true)
    central += 46 + nameLength + extraLength + commentLength
  }
  return rewritten
}

describe('Windows Win32 candidate archive preflight', () => {
  beforeEach(() => {
    unpackZipSpy.mockClear()
  })

  it('rejects excessive declared expansion before generic ZIP inflate', async () => {
    const boundedProbe = withDeclaredUncompressedSize(
      candidateZip(),
      'windows-win32/app.ico',
      8 * 1024 * 1024,
    )

    await expect(materializeWindowsWin32CandidateExport(boundedProbe)).rejects.toMatchObject({
      code: 'windows-win32.archive.size-limit',
    })
    expect(unpackZipSpy).not.toHaveBeenCalled()
  })

  it('rejects a missing or substituted candidate entry before generic ZIP inflate', async () => {
    const withoutHeader = Object.fromEntries(
      Object.entries(expectedEntries).filter(([path]) => path !== 'windows-win32/resource.h'),
    )
    const substituted = candidateZip({
      ...withoutHeader,
      'windows-win32/extra.h': new Uint8Array([4]),
    })

    await expect(materializeWindowsWin32CandidateExport(substituted)).rejects.toMatchObject({
      code: 'windows-win32.archive.closure',
    })
    expect(unpackZipSpy).not.toHaveBeenCalled()
  })

  it.each([0x01, 0x08])('rejects unsupported ZIP flag %# before generic ZIP inflate', async (flag) => {
    const rewritten = candidateZip()
    const view = new DataView(rewritten.buffer)
    const { central, local } = centralAndLocalOffsets(rewritten, 'windows-win32/app.ico')
    view.setUint16(central + 8, flag, true)
    view.setUint16(local + 6, flag, true)

    await expect(materializeWindowsWin32CandidateExport(rewritten)).rejects.toMatchObject({
      code: 'windows-win32.archive.unsupported',
    })
    expect(unpackZipSpy).not.toHaveBeenCalled()
  })

  it('rejects a local and central header mismatch before generic ZIP inflate', async () => {
    const rewritten = candidateZip()
    const view = new DataView(rewritten.buffer)
    const { central, local } = centralAndLocalOffsets(rewritten, 'windows-win32/app.ico')
    view.setUint32(local + 18, view.getUint32(central + 20, true) + 1, true)

    await expect(materializeWindowsWin32CandidateExport(rewritten)).rejects.toMatchObject({
      code: 'windows-win32.archive.layout',
    })
    expect(unpackZipSpy).not.toHaveBeenCalled()
  })

  it('rejects a valid Artifact prefix with actual output beyond its declaration before generic inflate', async () => {
    const validReadme = new Uint8Array(readFileSync(new URL(
      '../../../fixtures/sample-projects/windows-win32/README.md',
      import.meta.url,
    )))
    const expandedReadme = new Uint8Array(validReadme.byteLength + 256 * 1024)
    expandedReadme.set(validReadme)
    const declaredPrefixArchive = withDeclaredUncompressedSize(candidateZip({
      ...expectedEntries,
      'windows-win32/README.md': expandedReadme,
    }), 'windows-win32/README.md', validReadme.byteLength)

    const failure = await materializeWindowsWin32CandidateExport(declaredPrefixArchive).then(
      () => undefined,
      (error: unknown) => error as { details?: Readonly<Record<string, unknown>> },
    )
    expect(failure).toMatchObject({
      code: 'windows-win32.archive.actual-size-limit',
      details: {
        declaredBytes: validReadme.byteLength,
        maximumBytes: validReadme.byteLength,
      },
    })
    expect(failure?.details?.producedBytes).toBe(validReadme.byteLength)
    const consumedCompressedBytes = failure?.details?.consumedCompressedBytes
    const compressedBytes = failure?.details?.compressedBytes
    if (typeof consumedCompressedBytes !== 'number' || typeof compressedBytes !== 'number') {
      throw new Error('Expected bounded compressed-byte evidence.')
    }
    expect(consumedCompressedBytes).toBeLessThan(compressedBytes)
    expect(unpackZipSpy).not.toHaveBeenCalled()
  })

  it('rejects an entry whose declared CRC does not match its actual output before generic inflate', async () => {
    const rewritten = withCrc(candidateZip(), 'windows-win32/app.ico', 0x12345678)

    await expect(materializeWindowsWin32CandidateExport(rewritten)).rejects.toMatchObject({
      code: 'windows-win32.archive.crc',
    })
    expect(unpackZipSpy).not.toHaveBeenCalled()
  })

  it('rejects compressed bytes trailing the complete DEFLATE stream before generic inflate', async () => {
    const rewritten = withTrailingCompressedBytes(
      candidateZip(),
      'windows-win32/app.ico',
      new Uint8Array(256 * 1024),
    )

    const failure = await materializeWindowsWin32CandidateExport(rewritten).then(
      () => undefined,
      (error: unknown) => error as { details?: Readonly<Record<string, unknown>> },
    )
    expect(failure).toMatchObject({
      code: 'windows-win32.archive.compression-closure',
      details: {
        compressedBytes: expect.any(Number),
        consumedCompressedBytes: expect.any(Number),
      },
    })
    const consumedCompressedBytes = failure?.details?.consumedCompressedBytes
    const compressedBytes = failure?.details?.compressedBytes
    if (typeof consumedCompressedBytes !== 'number' || typeof compressedBytes !== 'number') {
      throw new Error('Expected bounded compressed-byte evidence.')
    }
    expect(consumedCompressedBytes).toBeLessThan(1024)
    expect(compressedBytes).toBeGreaterThan(256 * 1024)
    expect(consumedCompressedBytes).toBeLessThan(compressedBytes)
    expect(unpackZipSpy).not.toHaveBeenCalled()
  })
})
