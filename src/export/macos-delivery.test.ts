import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createDefaultProject } from '../model/project'
import type { ImportedRaster, ProjectDocument } from '../model/types'
import { resolveMacosCandidateDeliveryPlan } from '../platforms/macos/delivery-plan'
import { macosCandidateAdapter } from '../platforms/macos/adapter'
import { createDeliveryCompiler, deliveryCompiler } from './delivery-compiler'

function source(): ImportedRaster {
  const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255])
  const normalizedPng = new Uint8Array([137, 80, 78, 71])
  return {
    kind: 'raster', name: 'Formal macOS source', byteLength: rgba.byteLength, originalMediaType: 'image/png',
    width: 2, height: 2, rgba, alphaBounds: { minX: 0, minY: 0, width: 2, height: 2 }, normalizedPng,
    sha256: createHash('sha256').update(normalizedPng).digest('hex'),
  }
}

function project(enabledTargets: ProjectDocument['enabledTargets'] = ['macos']): ProjectDocument {
  return { ...createDefaultProject(source()), enabledTargets, overrides: { macos: { recipe: { foreground: { scale: 0.82 } } } } }
}

beforeAll(() => {
  vi.stubGlobal('Path2D', class {})
  vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {} })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const pixels = new Uint8ClampedArray(this.width * this.height * 4)
    return { canvas: this, beginPath() {}, clearRect() { pixels.fill(0) }, clip() {}, drawImage() {}, fill() {}, fillRect() {}, getImageData: () => ({ data: pixels }), putImageData() {}, rect() {}, restore() {}, save() {}, scale() {}, translate() {} } as unknown as CanvasRenderingContext2D
  })
})
afterAll(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('formal macOS Delivery Compiler path', () => {
  it('keeps macOS default-off, then emits the distinct formal twelve-artifact AppIcon delivery with candidate PNG parity', async () => {
    const defaultAttempt = await deliveryCompiler.createAttempt(project(['android', 'ios', 'web']))
    expect(defaultAttempt.manifest.targets.map(({ target }) => target)).toEqual(['android', 'ios', 'web'])

    const input = project()
    const candidate = await macosCandidateAdapter.render(resolveMacosCandidateDeliveryPlan(input))
    const attempt = await deliveryCompiler.createAttempt(input)
    const prepared = await attempt.prepare()
    const entries = prepared.manifest.entries.filter((entry) => entry.target === 'macos')
    expect(entries).toHaveLength(12)
    expect(prepared.manifest.targets).toEqual([{ target: 'macos', status: 'ready' }])
    const candidatePngs = new Map(candidate.slice(0, 11).map((node) => [node.relativePath, node.sha256]))
    expect(entries.filter(({ path }) => path !== 'README.md').map(({ path, sha256 }) => [path, sha256])).toEqual(
      [...candidatePngs.entries()].sort(([left], [right]) => left.localeCompare(right)),
    )
    const readme = entries.find(({ path }) => path === 'README.md')
    expect(readme?.fixtureRefs.map(({ id }) => id)).toContain('macos-appicon-delivery')
    expect(entries.some(({ path }) => /layer|composer/i.test(path))).toBe(false)

    const finalized = await attempt.finalize()
    expect(finalized.report.deliveryManifest.targets).toEqual([{ target: 'macos', status: 'ready' }])
    expect(finalized.report.fixtures.map(({ target }) => target)).toEqual(['macos'])
    expect(finalized.report.artifacts).toHaveLength(12)
    expect(finalized.bytes.byteLength).toBeGreaterThan(0)
  })

  it('propagates formal macOS validation errors and honours cancellation before rendering', async () => {
    const failingCompiler = createDeliveryCompiler({
      validate: async () => { throw new Error('formal macOS validation failed') },
    })
    const failedAttempt = await failingCompiler.createAttempt(project())
    await expect(failedAttempt.prepare()).rejects.toThrow('formal macOS validation failed')

    const controller = new AbortController()
    controller.abort('test-cancelled')
    await expect(deliveryCompiler.createAttempt(project(), { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    })
  })
})
