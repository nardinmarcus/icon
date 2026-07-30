import { createHash } from 'node:crypto'
import { zlibSync } from 'fflate'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import sampleReadme from '../../../fixtures/sample-projects/windows-win32/README.md?raw'
import sampleResourceScript from '../../../fixtures/sample-projects/windows-win32/app.rc?raw'
import sampleResourceHeader from '../../../fixtures/sample-projects/windows-win32/resource.h?raw'
import {
  serializeWindowsWin32CandidateDoctorReport,
  validateWindowsWin32CandidateDoctorReport,
  type WindowsWin32CandidateDoctorReport,
} from '../../diagnostics/windows-win32-candidate'
import { exportService } from '../../export/export-project'
import { concatBytes, writeUint32BigEndian } from '../../export/bytes'
import { crc32 } from '../../export/crc32'
import { encodeRgbaPng } from '../../export/png'
import { packageZip, unpackZip } from '../../export/zip'
import { createDefaultProject } from '../../model/project'
import type { ImportedRaster, ProjectDocument } from '../../model/types'
import { openIconProject, saveIconProject } from '../../project-file/icon-project'
import { createMemoryRecoveryBackend, createRecoveryService } from '../../recovery/recovery'
import { fixtureCatalog } from '../fixtures'
import { windowsWin32CandidateAdapter } from './adapter'
import {
  compileWindowsWin32Candidate,
  createWindowsWin32CandidateCompiler,
} from './candidate-compiler'
import { inspectWindowsWin32Ico } from './ico-structure'
import { materializeWindowsWin32CandidateExport } from './materializer'

const expectedPaths = ['app.ico', 'app.rc', 'README.md', 'resource.h'] as const
const expectedFrames = [
  { width: 16, height: 16, planes: 1, bitDepth: 32, encoding: 'png' },
  { width: 24, height: 24, planes: 1, bitDepth: 32, encoding: 'png' },
  { width: 32, height: 32, planes: 1, bitDepth: 32, encoding: 'png' },
  { width: 48, height: 48, planes: 1, bitDepth: 32, encoding: 'png' },
  { width: 256, height: 256, planes: 1, bitDepth: 32, encoding: 'png' },
] as const

function source(): ImportedRaster {
  const rgba = new Uint8ClampedArray([
    255, 0, 0, 255,
    0, 255, 0, 255,
    0, 0, 255, 255,
    255, 255, 255, 255,
  ])
  const normalizedPng = encodeRgbaPng(2, 2, rgba)
  return {
    kind: 'raster',
    name: 'Windows Win32 candidate source',
    byteLength: 16,
    originalMediaType: 'image/png',
    width: 2,
    height: 2,
    rgba,
    alphaBounds: { minX: 0, minY: 0, width: 2, height: 2 },
    normalizedPng,
    sha256: createHash('sha256').update(normalizedPng).digest('hex'),
  }
}

function project(): ProjectDocument {
  const base = createDefaultProject(source())
  return {
    ...base,
    name: 'Dormant Windows Win32 Candidate',
    enabledTargets: ['windows-win32'],
    overrides: {
      'windows-win32': {
        recipe: { foreground: { scale: 0.82, positionX: 0.1 } },
      },
    },
  }
}

function icoContract() {
  const bundle = fixtureCatalog.get('windows-win32')
  if (bundle.spec.platform !== 'windows-win32') throw new Error('Expected Windows Win32 fixture.')
  return bundle.spec.spec.ico.entries
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type)
  return concatBytes([
    writeUint32BigEndian(data.byteLength),
    typeBytes,
    data,
    writeUint32BigEndian(crc32(concatBytes([typeBytes, data]))),
  ])
}

function replacePngIdat(png: Uint8Array, compressed: Uint8Array): Uint8Array {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const parts: Uint8Array[] = [png.slice(0, 8)]
  let offset = 8
  while (offset + 12 <= png.byteLength) {
    const length = view.getUint32(offset)
    const end = offset + 12 + length
    const type = new TextDecoder('ascii').decode(png.subarray(offset + 4, offset + 8))
    parts.push(type === 'IDAT' ? pngChunk('IDAT', compressed) : png.slice(offset, end))
    offset = end
  }
  return concatBytes(parts)
}

function replaceFirstIcoPayload(ico: Uint8Array, firstPayload: Uint8Array): Uint8Array {
  const sourceView = new DataView(ico.buffer, ico.byteOffset, ico.byteLength)
  const count = sourceView.getUint16(4, true)
  const directoryEnd = 6 + count * 16
  const payloads = Array.from({ length: count }, (_, index) => {
    const entryOffset = 6 + index * 16
    const length = sourceView.getUint32(entryOffset + 8, true)
    const offset = sourceView.getUint32(entryOffset + 12, true)
    return index === 0 ? firstPayload : ico.slice(offset, offset + length)
  })
  const output = new Uint8Array(directoryEnd + payloads.reduce((total, payload) => total + payload.byteLength, 0))
  output.set(ico.subarray(0, directoryEnd))
  const outputView = new DataView(output.buffer)
  let payloadOffset = directoryEnd
  for (let index = 0; index < count; index += 1) {
    const entryOffset = 6 + index * 16
    outputView.setUint32(entryOffset + 8, payloads[index].byteLength, true)
    outputView.setUint32(entryOffset + 12, payloadOffset, true)
    output.set(payloads[index], payloadOffset)
    payloadOffset += payloads[index].byteLength
  }
  return output
}

function parseColor(value: string): readonly [number, number, number, number] {
  const match = /^rgba\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(value)
  if (!match) return [0, 0, 0, 0]
  return [Number(match[1]), Number(match[2]), Number(match[3]), Math.round(Number(match[4]) * 255)]
}

beforeAll(() => {
  vi.stubGlobal('Path2D', class {})
  vi.stubGlobal('ImageData', class {
    constructor(
      readonly data: Uint8ClampedArray,
      readonly width: number,
      readonly height: number,
    ) {}
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const pixels = new Uint8ClampedArray(this.width * this.height * 4)
    let fillStyle = 'rgba(0 0 0 / 0)'
    return {
      canvas: this,
      beginPath() {},
      clearRect() { pixels.fill(0) },
      clip() {},
      drawImage() {},
      fill() {},
      fillRect() {
        const color = parseColor(fillStyle)
        for (let offset = 0; offset < pixels.length; offset += 4) pixels.set(color, offset)
      },
      get fillStyle() { return fillStyle },
      set fillStyle(value: string | CanvasGradient | CanvasPattern) {
        fillStyle = typeof value === 'string' ? value : 'rgba(0 0 0 / 0)'
      },
      getImageData: () => ({ data: pixels }),
      putImageData() {},
      rect() {},
      restore() {},
      save() {},
      scale() {},
      translate() {},
    } as unknown as CanvasRenderingContext2D
  })
})

afterAll(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Windows Win32 governed candidate Target Slice', () => {
  it('loads a closed dormant fixture without widening Supported Targets', async () => {
    const bundle = fixtureCatalog.get('windows-win32')
    if (bundle.spec.platform !== 'windows-win32') throw new Error('Expected Windows Win32 fixture.')
    expect(bundle.spec.platform).toBe('windows-win32')
    expect(bundle.artifacts.artifacts.map(({ pathTemplate }) => pathTemplate).sort())
      .toEqual([...expectedPaths].sort())
    expect(bundle.spec.spec.ico.entries).toEqual(expectedFrames.map((frame) => ({
      widthPx: frame.width,
      heightPx: frame.height,
      planes: frame.planes,
      bitDepth: frame.bitDepth,
      encoding: frame.encoding,
    })))
    const integrity = await fixtureCatalog.verifyIntegrity()
    expect(integrity.filter(({ fixtureId }) => fixtureId.startsWith('windows-win32'))).toEqual([
      expect.objectContaining({ fixtureId: 'windows-win32-ico-spec', valid: true }),
      expect.objectContaining({ fixtureId: 'windows-win32-mvp-artifacts', valid: true }),
    ])
    await expect(exportService.exportProject(project())).rejects.toMatchObject({
      code: 'export.target-unsupported',
    })
    await expect(createWindowsWin32CandidateCompiler().createAttempt(createDefaultProject(source())))
      .rejects.toMatchObject({ code: 'windows-win32.candidate.opt-in-required' })
  })

  it('compiles exact deterministic Manifest files and a structurally closed ICO', async () => {
    const first = await compileWindowsWin32Candidate(project())
    const second = await compileWindowsWin32Candidate(project())

    expect(first.manifest.targets).toEqual([{
      target: 'windows-win32',
      candidate: {
        status: 'governed-dormant',
        supported: false,
        defaultEnabled: false,
        officialWindowsToolchainAcceptance: 'pending',
      },
      status: 'ready',
    }])
    expect(first.manifest.entries.map(({ path }) => path)).toEqual(expectedPaths)
    expect(first.manifest.entries.map(({ path, sha256 }) => ({ path, sha256 })))
      .toEqual(second.manifest.entries.map(({ path, sha256 }) => ({ path, sha256 })))
    expect(first.report.deliveryManifest).toEqual(first.manifest)
    expect(first.report.artifacts).toEqual(first.manifest.entries.map((entry) => ({
      target: entry.target,
      path: entry.path,
      mediaType: entry.mediaType,
      byteLength: entry.byteLength,
      sha256: entry.sha256,
      sourceRuleIds: entry.ruleRefs,
    })))

    const materialized = await materializeWindowsWin32CandidateExport(first.bytes)
    expect(Object.keys(materialized.files)).toEqual(expectedPaths)
    expect(inspectWindowsWin32Ico(materialized.files['app.ico'], icoContract())).toEqual(expectedFrames)
    expect(new TextDecoder().decode(materialized.files['resource.h']))
      .toBe('#pragma once\n\n#define IDI_APP_ICON 101\n')
    expect(new TextDecoder().decode(materialized.files['app.rc']))
      .toBe('#include "resource.h"\n\nIDI_APP_ICON ICON "app.ico"\n')
    expect(new TextDecoder().decode(materialized.files['resource.h'])).toBe(sampleResourceHeader)
    expect(new TextDecoder().decode(materialized.files['app.rc'])).toBe(sampleResourceScript)
    expect(new TextDecoder().decode(materialized.files['README.md'])).toBe(sampleReadme)
    expect(Object.keys(materialized.files).some((path) => /msix|winui/i.test(path))).toBe(false)
  })

  it('round-trips dormant opt-in intent and Target Overrides through schema 10', async () => {
    const input = project()
    const saved = await saveIconProject(input)
    const savedDocument = JSON.parse(new TextDecoder().decode(unpackZip(saved.bytes)['project.json']))
    expect(savedDocument.schemaVersion).toBe(10)
    expect(savedDocument.enabledTargets).toEqual(['windows-win32'])
    expect(savedDocument.overrides['windows-win32']).toEqual(input.overrides['windows-win32'])
    expect(savedDocument.fixtureBaselines.filter(({ platform }: { platform: string }) => platform === 'windows-win32'))
      .toHaveLength(2)
    const opened = await openIconProject(saved.bytes)
    if (opened.mode !== 'editable') throw new Error('Expected editable schema 10 project.')
    expect(opened.project.enabledTargets).toEqual(['windows-win32'])
    expect(opened.project.overrides['windows-win32']).toEqual(input.overrides['windows-win32'])

    const recovery = createRecoveryService(createMemoryRecoveryBackend())
    await recovery.save(input)
    const loaded = await recovery.load()
    if (loaded.project?.mode !== 'editable') throw new Error('Expected editable recovered project.')
    expect(loaded.project.project).toEqual(input)
  })

  it('fails closed on Artifact, Doctor, package, and structural ICO mismatch', async () => {
    const mutableInput = { ...project() }
    const immutableAttempt = await createWindowsWin32CandidateCompiler().createAttempt(mutableInput)
    mutableInput.name = 'Mutated after Windows attempt creation'
    const immutableResult = await immutableAttempt.finalize()
    expect(immutableResult.report.project.name).toBe('Dormant Windows Win32 Candidate')

    const artifactFailure = createWindowsWin32CandidateCompiler({
      adapter: {
        ...windowsWin32CandidateAdapter,
        async render(plan, signal) {
          const nodes = await windowsWin32CandidateAdapter.render(plan, signal)
          const [head, ...tail] = nodes
          return [{ ...head, byteLength: head.byteLength + 1 }, ...tail]
        },
      },
    })
    const artifactAttempt = await artifactFailure.createAttempt(project())
    await expect(artifactAttempt.finalize()).rejects.toThrow('Artifact metadata differs')
    expect(artifactAttempt.manifest.isFinal).toBe(false)
    expect(artifactAttempt.manifest.entries).toEqual([])
    expect(artifactAttempt.readArtifactBytes('windows-win32:windows-win32-ico')).toBeUndefined()

    const doctorFailure = createWindowsWin32CandidateCompiler({
      validateDoctor() { throw new Error('Injected Windows Doctor failure') },
    })
    const doctorAttempt = await doctorFailure.createAttempt(project())
    await expect(doctorAttempt.finalize()).rejects.toThrow('Injected Windows Doctor failure')
    expect(doctorAttempt.manifest.isFinal).toBe(false)
    expect(doctorAttempt.manifest.entries).toEqual([])
    expect(doctorAttempt.readArtifactBytes('windows-win32:windows-win32-ico')).toBeUndefined()

    const packageRewriter = createWindowsWin32CandidateCompiler({
      package(packageEntries) {
        const rewritten = { ...packageEntries }
        const doctor = JSON.parse(new TextDecoder().decode(rewritten['icon-doctor.json']))
        doctor.project.name = 'Rewritten after Windows Doctor validation'
        rewritten['icon-doctor.json'] = new TextEncoder().encode(`${JSON.stringify(doctor, null, 2)}\n`)
        return packageZip(rewritten)
      },
    })
    const rewrittenPackageAttempt = await packageRewriter.createAttempt(project())
    await expect(rewrittenPackageAttempt.finalize()).rejects.toThrow('Doctor envelope bytes changed')
    expect(rewrittenPackageAttempt.manifest.isFinal).toBe(false)
    expect(rewrittenPackageAttempt.manifest.entries).toEqual([])
    expect(rewrittenPackageAttempt.readArtifactBytes('windows-win32:windows-win32-ico')).toBeUndefined()

    const inPlaceAliasRewriter = createWindowsWin32CandidateCompiler({
      package(packageEntries) {
        const doctorBytes = packageEntries['icon-doctor.json']
        const originalBytes = doctorBytes.slice()
        const originalDoctor = JSON.parse(new TextDecoder().decode(originalBytes))
        const separatorIndex = doctorBytes.findIndex((value, index) => (
          value === ':'.charCodeAt(0) && doctorBytes[index + 1] === ' '.charCodeAt(0)
        ))
        if (separatorIndex < 0) throw new Error('Expected canonical Doctor key separator.')
        doctorBytes[separatorIndex] = ' '.charCodeAt(0)
        doctorBytes[separatorIndex + 1] = ':'.charCodeAt(0)
        expect(doctorBytes.byteLength).toBe(originalBytes.byteLength)
        expect(doctorBytes).not.toEqual(originalBytes)
        expect(JSON.parse(new TextDecoder().decode(doctorBytes))).toEqual(originalDoctor)
        return packageZip(packageEntries)
      },
    })
    const aliasRewriteAttempt = await inPlaceAliasRewriter.createAttempt(project())
    await expect(aliasRewriteAttempt.finalize()).rejects.toMatchObject({ code: 'zip.report-integrity' })
    expect(aliasRewriteAttempt.manifest.isFinal).toBe(false)
    expect(aliasRewriteAttempt.manifest.entries).toEqual([])
    expect(aliasRewriteAttempt.readArtifactBytes('windows-win32:windows-win32-ico')).toBeUndefined()

    const valid = await compileWindowsWin32Candidate(project())
    const entries = { ...unpackZip(valid.bytes) }
    const icoPath = 'windows-win32/app.ico'
    const validIco = entries[icoPath]

    const tamperedDoctorEntries = { ...entries }
    const tamperedDoctor = JSON.parse(new TextDecoder().decode(tamperedDoctorEntries['icon-doctor.json']))
    tamperedDoctor.fixtures[0].spec.checkedAt = '2026-07-29'
    tamperedDoctorEntries['icon-doctor.json'] = new TextEncoder().encode(`${JSON.stringify(tamperedDoctor, null, 2)}\n`)
    await expect(materializeWindowsWin32CandidateExport(packageZip(tamperedDoctorEntries)))
      .rejects.toMatchObject({ code: 'windows-win32.doctor.closed-report' })

    const nonCanonicalDoctorEntries = { ...entries }
    const originalDoctorBytes = nonCanonicalDoctorEntries['icon-doctor.json']
    const nonCanonicalDoctorBytes = new Uint8Array(originalDoctorBytes.byteLength + 1)
    nonCanonicalDoctorBytes[0] = ' '.charCodeAt(0)
    nonCanonicalDoctorBytes.set(originalDoctorBytes, 1)
    nonCanonicalDoctorEntries['icon-doctor.json'] = nonCanonicalDoctorBytes
    await expect(materializeWindowsWin32CandidateExport(packageZip(nonCanonicalDoctorEntries)))
      .rejects.toMatchObject({ code: 'windows-win32.materializer.doctor-envelope' })

    const unknownDoctor = { ...valid.report, unexpectedEvidence: true }
    await expect(validateWindowsWin32CandidateDoctorReport(unknownDoctor))
      .rejects.toMatchObject({ code: 'windows-win32.doctor.closed-report' })

    const misplacedKnownFieldDoctor = structuredClone(valid.report) as unknown as Record<string, unknown>
    const misplacedProject = misplacedKnownFieldDoctor.project as Record<string, unknown>
    misplacedProject.status = 'passed'
    await expect(validateWindowsWin32CandidateDoctorReport(
      misplacedKnownFieldDoctor as WindowsWin32CandidateDoctorReport,
    )).rejects.toMatchObject({ code: 'windows-win32.doctor.closed-report' })
    const misplacedKnownFieldEntries = { ...entries }
    misplacedKnownFieldEntries['icon-doctor.json'] = serializeWindowsWin32CandidateDoctorReport(
      misplacedKnownFieldDoctor as WindowsWin32CandidateDoctorReport,
    )
    await expect(materializeWindowsWin32CandidateExport(packageZip(misplacedKnownFieldEntries)))
      .rejects.toMatchObject({ code: 'windows-win32.doctor.closed-report' })

    const invalidScalarDoctor = structuredClone(valid.report) as unknown as Record<string, unknown>
    const invalidScalarProject = invalidScalarDoctor.project as Record<string, unknown>
    invalidScalarProject.name = { status: 'passed' }
    await expect(validateWindowsWin32CandidateDoctorReport(
      invalidScalarDoctor as WindowsWin32CandidateDoctorReport,
    )).rejects.toMatchObject({ code: 'windows-win32.doctor.closed-report' })
    const invalidScalarEntries = { ...entries }
    invalidScalarEntries['icon-doctor.json'] = serializeWindowsWin32CandidateDoctorReport(
      invalidScalarDoctor as WindowsWin32CandidateDoctorReport,
    )
    await expect(materializeWindowsWin32CandidateExport(packageZip(invalidScalarEntries)))
      .rejects.toMatchObject({ code: 'windows-win32.doctor.closed-report' })

    const reorderedDoctorEntries = { ...entries }
    const parsedDoctor = JSON.parse(new TextDecoder().decode(reorderedDoctorEntries['icon-doctor.json']))
    const reorderedDoctor = Object.fromEntries(Object.entries(parsedDoctor).reverse())
    reorderedDoctorEntries['icon-doctor.json'] = new TextEncoder().encode(`${JSON.stringify(reorderedDoctor, null, 2)}\n`)
    await expect(materializeWindowsWin32CandidateExport(packageZip(reorderedDoctorEntries)))
      .rejects.toMatchObject({ code: 'windows-win32.materializer.doctor-envelope' })

    const oversizedDoctorEntries = { ...entries }
    oversizedDoctorEntries['icon-doctor.json'] = new Uint8Array(64 * 1024 + 1)
    await expect(materializeWindowsWin32CandidateExport(packageZip(oversizedDoctorEntries)))
      .rejects.toMatchObject({ code: 'windows-win32.archive.size-limit' })

    const wrongBitDepth = validIco.slice()
    new DataView(wrongBitDepth.buffer).setUint16(6 + 6, 24, true)
    expect(() => inspectWindowsWin32Ico(wrongBitDepth, icoContract())).toThrowError(expect.objectContaining({
      code: 'windows-win32.ico.canonical-directory',
    }))

    const oversizedDeclaredPayload = validIco.slice()
    new DataView(oversizedDeclaredPayload.buffer).setUint32(6 + 8, (16 * 4 + 1) * 16 + 1025, true)
    expect(() => inspectWindowsWin32Ico(oversizedDeclaredPayload, icoContract()))
      .toThrowError(expect.objectContaining({ code: 'windows-win32.ico.png-payload' }))

    const gappedPayload = validIco.slice()
    const gappedView = new DataView(gappedPayload.buffer)
    gappedView.setUint32(6 + 12, gappedView.getUint32(6 + 12, true) + 1, true)
    expect(() => inspectWindowsWin32Ico(gappedPayload, icoContract())).toThrowError(expect.objectContaining({
      code: 'windows-win32.ico.canonical-directory',
    }))

    const nonPngPayload = validIco.slice()
    const firstPayloadOffset = new DataView(nonPngPayload.buffer).getUint32(6 + 12, true)
    nonPngPayload[firstPayloadOffset] = 0
    expect(() => inspectWindowsWin32Ico(nonPngPayload, icoContract())).toThrowError(expect.objectContaining({
      code: 'windows-win32.ico.png-payload',
    }))

    const validView = new DataView(validIco.buffer, validIco.byteOffset, validIco.byteLength)
    const firstLength = validView.getUint32(6 + 8, true)
    const firstOffset = validView.getUint32(6 + 12, true)
    const bombPng = replacePngIdat(
      validIco.slice(firstOffset, firstOffset + firstLength),
      zlibSync(new Uint8Array((16 * 4 + 1) * 16 + 1_000_000)),
    )
    const bombIco = replaceFirstIcoPayload(validIco, bombPng)
    expect(() => inspectWindowsWin32Ico(bombIco, icoContract())).toThrowError(expect.objectContaining({
      code: 'windows-win32.ico.png-payload',
    }))

    const trailingPayload = new Uint8Array(validIco.byteLength + 1)
    trailingPayload.set(validIco)
    expect(() => inspectWindowsWin32Ico(trailingPayload, icoContract())).toThrowError(expect.objectContaining({
      code: 'windows-win32.ico.canonical-directory',
    }))

    const corrupted = entries[icoPath].slice()
    corrupted[6 + 6] = 24
    entries[icoPath] = corrupted
    await expect(materializeWindowsWin32CandidateExport(packageZip(entries)))
      .rejects.toMatchObject({ code: 'windows-win32.materializer.artifact-integrity' })

    const packageFailure = createWindowsWin32CandidateCompiler({
      package(packageEntries) {
        const rewritten = { ...packageEntries }
        rewritten[icoPath] = rewritten[icoPath].slice(0, -1)
        return packageZip(rewritten)
      },
    })
    const packageAttempt = await packageFailure.createAttempt(project())
    await expect(packageAttempt.finalize()).rejects.toThrow()
    expect(packageAttempt.manifest.isFinal).toBe(false)
    expect(packageAttempt.manifest.entries).toEqual([])
    expect(packageAttempt.readArtifactBytes('windows-win32:windows-win32-ico')).toBeUndefined()
  })
})
