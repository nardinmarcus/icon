import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createDefaultProject } from '../model/project'
import type { ImportedRaster, ProjectDocument } from '../model/types'
import { resolveWindowsWin32CandidateDeliveryPlan } from '../platforms/windows-win32/delivery-plan'
import { windowsWin32CandidateAdapter } from '../platforms/windows-win32/adapter'
import {
  formalWindowsWin32Fixture,
  resolveWindowsWin32DeliveryPlan,
  verifyFormalWindowsWin32FixtureIntegrity,
} from '../platforms/windows-win32/formal-fixture'
import { windowsWin32PlatformAdapter } from '../platforms/windows-win32/platform-adapter'
import { inspectWindowsWin32Ico } from '../platforms/windows-win32/ico-structure'
import { createDeliveryCompiler, deliveryCompiler } from './delivery-compiler'

function source(): ImportedRaster {
  const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255])
  const normalizedPng = new Uint8Array([137, 80, 78, 71])
  return {
    kind: 'raster', name: 'Formal Windows source', byteLength: rgba.byteLength, originalMediaType: 'image/png',
    width: 2, height: 2, rgba, alphaBounds: { minX: 0, minY: 0, width: 2, height: 2 }, normalizedPng,
    sha256: createHash('sha256').update(normalizedPng).digest('hex'),
  }
}

function project(
  enabledTargets: ProjectDocument['enabledTargets'] = ['windows-win32'],
): ProjectDocument {
  return {
    ...createDefaultProject(source()),
    enabledTargets,
    overrides: { 'windows-win32': { recipe: { foreground: { scale: 0.8 } } } },
  }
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

describe('formal Windows Win32 Delivery Compiler path', () => {
  it('keeps Windows default-off, then emits the formal four-artifact delivery with candidate ICO parity', async () => {
    const defaultAttempt = await deliveryCompiler.createAttempt(project(['android', 'ios', 'web']))
    expect(defaultAttempt.manifest.targets.map(({ target }) => target)).toEqual(['android', 'ios', 'web'])

    const input = project()
    const candidate = await windowsWin32CandidateAdapter.render(resolveWindowsWin32CandidateDeliveryPlan(input))
    const candidateIco = candidate.find((node) => node.artifactId === 'windows-win32-ico')
    expect(candidateIco).toBeDefined()
    const formal = await windowsWin32PlatformAdapter.render(resolveWindowsWin32DeliveryPlan(input))
    const formalIco = formal.find((node) => node.artifactId === 'windows-win32-ico')
    expect(formalIco?.sha256).toBe(candidateIco?.sha256)

    const attempt = await deliveryCompiler.createAttempt(input)
    const prepared = await attempt.prepare()
    const entries = prepared.manifest.entries.filter((entry) => entry.target === 'windows-win32')
    expect(entries.map(({ path }) => path).sort()).toEqual(['README.md', 'app.ico', 'app.rc', 'resource.h'])
    expect(prepared.manifest.targets).toEqual([{ target: 'windows-win32', status: 'ready' }])
    expect(entries.some(({ path }) => /msix|winui/i.test(path))).toBe(false)
    const readme = entries.find(({ path }) => path === 'README.md')
    expect(readme?.fixtureRefs.map(({ id }) => id)).toContain('windows-win32-delivery')
    expect(readme?.fixtureRefs.map(({ id }) => id)).not.toContain('windows-win32-ico-spec')
    const deliveredIco = entries.find(({ artifactId }) => artifactId === 'windows-win32-ico')
    expect(deliveredIco?.sha256).toBe(candidateIco?.sha256)

    const finalized = await attempt.finalize()
    expect(finalized.report.deliveryManifest.targets).toEqual([{ target: 'windows-win32', status: 'ready' }])
    expect(finalized.report.fixtures.map(({ target }) => target)).toEqual(['windows-win32'])
    expect(finalized.report.fixtures[0]?.spec.id).toBe('windows-win32-delivery')
    expect(finalized.report.artifacts).toHaveLength(4)
    expect(finalized.report.resolvedScopes.map(({ target, scope, delivery }) => ({ target, scope, delivery }))).toEqual([
      { target: 'windows-win32', scope: 'win32-application-icon', delivery: 'mvp' },
    ])
    expect(finalized.bytes.byteLength).toBeGreaterThan(0)
  })

  it('surfaces honest validated-acceptance Doctor rows bound to the formal Windows fixture', async () => {
    const attempt = await deliveryCompiler.createAttempt(project())
    const prepared = await attempt.prepare()
    const windowsIssues = prepared.issues.filter((issue) => issue.target === 'windows-win32')
    expect(windowsIssues.map((issue) => issue.ruleId).sort()).toEqual([
      'windows-win32.official-toolchain-acceptance-validated',
      'windows-win32.resource.integration-guidance',
    ])
    expect(windowsIssues.every((issue) => issue.severity === 'info')).toBe(true)
    const validated = windowsIssues.find((issue) => issue.ruleId === 'windows-win32.official-toolchain-acceptance-validated')
    expect(validated?.summary).toContain('byte-identical resource binding')
  })

  it('renders the Windows delivery from local bytes only under offline fixture integrity', async () => {
    const integrity = await verifyFormalWindowsWin32FixtureIntegrity()
    expect(integrity.valid).toBe(true)

    const nodes = await windowsWin32PlatformAdapter.render(resolveWindowsWin32DeliveryPlan(project()))
    expect(nodes).toHaveLength(4)
    for (const node of nodes) {
      if (node.artifactId === 'windows-win32-ico') {
        expect(() => inspectWindowsWin32Ico(node.bytes, formalWindowsWin32Fixture.spec.spec.ico.entries)).not.toThrow()
        continue
      }
      expect(/https?:\/\//i.test(new TextDecoder().decode(node.bytes))).toBe(false)
    }
  })

  it('propagates formal Windows validation errors and honours cancellation before rendering', async () => {
    const failingCompiler = createDeliveryCompiler({
      validate: async () => { throw new Error('formal Windows validation failed') },
    })
    const failedAttempt = await failingCompiler.createAttempt(project())
    await expect(failedAttempt.prepare()).rejects.toThrow('formal Windows validation failed')

    const controller = new AbortController()
    controller.abort('test-cancelled')
    await expect(deliveryCompiler.createAttempt(project(), { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    })
  })
})
