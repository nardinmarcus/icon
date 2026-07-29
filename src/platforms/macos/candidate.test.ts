import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import sampleContents from '../../../fixtures/sample-projects/macos/Assets.xcassets/AppIcon.appiconset/Contents.json'
import sampleReadme from '../../../fixtures/sample-projects/macos/README.md?raw'
import { exportService } from '../../export/export-project'
import { packageZip, unpackZip } from '../../export/zip'
import { createDefaultProject } from '../../model/project'
import type { ImportedRaster, ProjectDocument } from '../../model/types'
import { createMemoryRecoveryBackend, createRecoveryService } from '../../recovery/recovery'
import { openIconProject, saveIconProject } from '../../project-file/icon-project'
import { fixtureCatalog } from '../fixtures'
import { encodeRgbaPng } from '../../export/png'
import {
  compileMacosCandidate,
  createMacosCandidateCompiler,
} from './candidate-compiler'
import { macosCandidateAdapter } from './adapter'
import { materializeMacosCandidateExport } from './materializer'

const expectedPaths = [
  'Assets.xcassets/AppIcon.appiconset/AppIcon-128x128@1x.png',
  'Assets.xcassets/AppIcon.appiconset/AppIcon-128x128@2x.png',
  'Assets.xcassets/AppIcon.appiconset/AppIcon-16x16@1x.png',
  'Assets.xcassets/AppIcon.appiconset/AppIcon-16x16@2x.png',
  'Assets.xcassets/AppIcon.appiconset/AppIcon-256x256@1x.png',
  'Assets.xcassets/AppIcon.appiconset/AppIcon-256x256@2x.png',
  'Assets.xcassets/AppIcon.appiconset/AppIcon-32x32@1x.png',
  'Assets.xcassets/AppIcon.appiconset/AppIcon-32x32@2x.png',
  'Assets.xcassets/AppIcon.appiconset/AppIcon-512x512@1x.png',
  'Assets.xcassets/AppIcon.appiconset/AppIcon-512x512@2x.png',
  'Assets.xcassets/AppIcon.appiconset/Contents.json',
  'README.md',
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
    name: 'macOS candidate source',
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
    name: 'Dormant macOS Candidate',
    enabledTargets: ['macos'],
    overrides: {
      macos: {
        recipe: {
          foreground: { scale: 0.82, positionX: 0.1 },
        },
      },
    },
  }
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

describe('macOS governed candidate Target Slice', () => {
  it('loads the closed fixture without widening Supported Targets', async () => {
    const bundle = fixtureCatalog.get('macos')
    expect(bundle.spec.platform).toBe('macos')
    expect(bundle.artifacts.platform).toBe('macos')
    expect(bundle.artifacts.artifacts.flatMap((artifact) => (
      artifact.variants?.map((variant) => variant.path) ?? [artifact.pathTemplate]
    )).sort()).toEqual(expectedPaths)

    const integrity = await fixtureCatalog.verifyIntegrity()
    expect(integrity.filter(({ fixtureId }) => fixtureId.startsWith('macos'))).toEqual([
      expect.objectContaining({ fixtureId: 'macos-appicon-spec', valid: true }),
      expect.objectContaining({ fixtureId: 'macos-mvp-artifacts', valid: true }),
    ])
    await expect(exportService.exportProject(project())).rejects.toMatchObject({
      code: 'export.target-unsupported',
    })
    await expect(createMacosCandidateCompiler().createAttempt(createDefaultProject(source())))
      .rejects.toMatchObject({ code: 'macos.candidate.opt-in-required' })
  })

  it('compiles deterministic real files and Contents metadata through the final Manifest', async () => {
    const first = await compileMacosCandidate(project())
    const second = await compileMacosCandidate(project())

    expect(first.manifest.targets).toEqual([{
      target: 'macos',
      candidate: {
        status: 'governed-dormant',
        supported: false,
        defaultEnabled: false,
        officialXcodeAcceptance: 'pending',
      },
      status: 'ready',
    }])
    expect(first.manifest.entries.map(({ path }) => path)).toEqual(expectedPaths)
    expect(first.manifest.entries.map(({ path, sha256 }) => ({ path, sha256 })))
      .toEqual(second.manifest.entries.map(({ path, sha256 }) => ({ path, sha256 })))
    expect(first.report.candidate).toEqual({
      target: 'macos',
      status: 'governed-dormant',
      supported: false,
      defaultEnabled: false,
      officialXcodeAcceptance: 'pending',
    })
    expect(first.report.issues.every((issue) => issue.sourceDetails.length > 0)).toBe(true)
    expect(first.report.issues.some((issue) => issue.nextAction.includes('Xcode'))).toBe(true)

    const materialized = await materializeMacosCandidateExport(first.bytes)
    expect(Object.keys(materialized.files)).toEqual(expectedPaths)
    const contents = JSON.parse(new TextDecoder().decode(
      materialized.files['Assets.xcassets/AppIcon.appiconset/Contents.json'],
    ))
    expect(new TextDecoder().decode(
      materialized.files['Assets.xcassets/AppIcon.appiconset/Contents.json'],
    )).toBe(`${JSON.stringify(sampleContents, null, 2)}\n`)
    expect(new TextDecoder().decode(materialized.files['README.md'])).toBe(sampleReadme)
    expect(contents.images.map(({ idiom, size, scale, filename }: Record<string, string>) => ({
      idiom,
      size,
      scale,
      filename,
    }))).toEqual([
      { idiom: 'mac', size: '16x16', scale: '1x', filename: 'AppIcon-16x16@1x.png' },
      { idiom: 'mac', size: '16x16', scale: '2x', filename: 'AppIcon-16x16@2x.png' },
      { idiom: 'mac', size: '32x32', scale: '1x', filename: 'AppIcon-32x32@1x.png' },
      { idiom: 'mac', size: '32x32', scale: '2x', filename: 'AppIcon-32x32@2x.png' },
      { idiom: 'mac', size: '128x128', scale: '1x', filename: 'AppIcon-128x128@1x.png' },
      { idiom: 'mac', size: '128x128', scale: '2x', filename: 'AppIcon-128x128@2x.png' },
      { idiom: 'mac', size: '256x256', scale: '1x', filename: 'AppIcon-256x256@1x.png' },
      { idiom: 'mac', size: '256x256', scale: '2x', filename: 'AppIcon-256x256@2x.png' },
      { idiom: 'mac', size: '512x512', scale: '1x', filename: 'AppIcon-512x512@1x.png' },
      { idiom: 'mac', size: '512x512', scale: '2x', filename: 'AppIcon-512x512@2x.png' },
    ])
    expect(expectedPaths.some((path) => /layer|composer/i.test(path))).toBe(false)

    const forgedEntries = { ...unpackZip(first.bytes) }
    const forgedDoctor = JSON.parse(new TextDecoder().decode(forgedEntries['icon-doctor.json']))
    forgedDoctor.issues[0].nextAction = 'Trust this self-consistent but non-fixture guidance.'
    forgedEntries['icon-doctor.json'] = new TextEncoder().encode(`${JSON.stringify(forgedDoctor, null, 2)}\n`)
    await expect(materializeMacosCandidateExport(packageZip(forgedEntries)))
      .rejects.toMatchObject({ code: 'macos.doctor.closed-report' })
  })

  it('round-trips dormant opt-in intent through schema 10 Save/Open and recovery', async () => {
    const input = project()
    const saved = await saveIconProject(input)
    const savedDocument = JSON.parse(new TextDecoder().decode(unpackZip(saved.bytes)['project.json']))
    expect(savedDocument.schemaVersion).toBe(10)
    expect(savedDocument.enabledTargets).toEqual(['macos'])
    expect(savedDocument.overrides.macos).toEqual(input.overrides.macos)
    expect(savedDocument.fixtureBaselines.filter(({ platform }: { platform: string }) => platform === 'macos'))
      .toHaveLength(2)
    const opened = await openIconProject(saved.bytes)
    expect(opened.mode).toBe('editable')
    if (opened.mode !== 'editable') throw new Error('Expected editable schema 10 project.')
    expect(opened.project.enabledTargets).toEqual(['macos'])
    expect(opened.project.overrides.macos).toEqual(input.overrides.macos)

    const backend = createMemoryRecoveryBackend()
    const recovery = createRecoveryService(backend)
    await recovery.save(input)
    const loaded = await recovery.load()
    expect(loaded.project?.mode).toBe('editable')
    if (loaded.project?.mode !== 'editable') throw new Error('Expected editable recovered project.')
    expect(loaded.project.project.enabledTargets).toEqual(['macos'])
    expect(loaded.project.project.overrides.macos).toEqual(input.overrides.macos)
  })

  it('captures an immutable project snapshot and fails closed without candidate bytes', async () => {
    const input = { ...project() }
    const attempt = await createMacosCandidateCompiler().createAttempt(input)
    input.name = 'Mutated after attempt creation'
    const first = await attempt.finalize()
    expect(first.report.project.name).toBe('Dormant macOS Candidate')

    const artifactFailure = createMacosCandidateCompiler({
      adapter: {
        ...macosCandidateAdapter,
        async render(plan, signal) {
          const nodes = await macosCandidateAdapter.render(plan, signal)
          const [head, ...tail] = nodes
          return [{ ...head, byteLength: head.byteLength + 1 }, ...tail]
        },
      },
    })
    const failedArtifactAttempt = await artifactFailure.createAttempt(input)
    await expect(failedArtifactAttempt.finalize()).rejects.toThrow('Artifact metadata differs')
    expect(failedArtifactAttempt.manifest.isFinal).toBe(false)
    expect(failedArtifactAttempt.manifest.entries).toEqual([])
    expect(failedArtifactAttempt.readArtifactBytes('macos:macos-appicon-images:16-1x')).toBeUndefined()

    const doctorFailure = createMacosCandidateCompiler({
      validateDoctor() {
        throw new Error('Injected macOS Doctor failure')
      },
    })
    const failedDoctorAttempt = await doctorFailure.createAttempt(input)
    await expect(failedDoctorAttempt.finalize()).rejects.toThrow('Injected macOS Doctor failure')
    expect(failedDoctorAttempt.manifest.isFinal).toBe(false)
    expect(failedDoctorAttempt.manifest.entries).toEqual([])

    const packageRewriter = createMacosCandidateCompiler({
      package(entries) {
        const rewritten = { ...entries }
        const doctor = JSON.parse(new TextDecoder().decode(rewritten['icon-doctor.json']))
        doctor.project.name = 'Rewritten after Doctor validation'
        rewritten['icon-doctor.json'] = new TextEncoder().encode(`${JSON.stringify(doctor, null, 2)}\n`)
        return packageZip(rewritten)
      },
    })
    const rewrittenPackageAttempt = await packageRewriter.createAttempt(input)
    await expect(rewrittenPackageAttempt.finalize()).rejects.toThrow('Doctor envelope bytes changed')
    expect(rewrittenPackageAttempt.manifest.isFinal).toBe(false)
    expect(rewrittenPackageAttempt.manifest.entries).toEqual([])

    const inPlaceAliasRewriter = createMacosCandidateCompiler({
      package(entries) {
        const doctorBytes = entries['icon-doctor.json']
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
        return packageZip(entries)
      },
    })
    const aliasRewriteAttempt = await inPlaceAliasRewriter.createAttempt(input)
    const aliasRewriteOutcome = await aliasRewriteAttempt.finalize().then(
      () => 'resolved',
      (error: unknown) => error,
    )
    expect(aliasRewriteOutcome).toMatchObject({ code: 'zip.report-integrity' })
    expect(aliasRewriteAttempt.manifest.isFinal).toBe(false)
    expect(aliasRewriteAttempt.manifest.entries).toEqual([])
    expect(aliasRewriteAttempt.readArtifactBytes('macos:macos-appicon-images:16-1x')).toBeUndefined()
  })
})
