import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createDefaultProject } from '../../model/project'
import type { ImportedRaster, ProjectDocument } from '../../model/types'
import type { RenderProject } from '../../render/plan'
import { encodeRgbaPng } from '../../export/png'
import { resolveMacosCandidateDeliveryPlan } from './delivery-plan'

vi.mock('../../render/raster', () => ({
  renderProjectPng: vi.fn((_project: RenderProject, options: Readonly<{ size: number }>) => (
    new Uint8Array([options.size / 4])
  )),
}))

function source(): ImportedRaster {
  const rgba = new Uint8ClampedArray([255, 0, 0, 255])
  const normalizedPng = encodeRgbaPng(1, 1, rgba)
  return {
    kind: 'raster',
    name: 'formal macOS source',
    byteLength: rgba.byteLength,
    originalMediaType: 'image/png',
    width: 1,
    height: 1,
    rgba,
    alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
    normalizedPng,
    sha256: createHash('sha256').update(normalizedPng).digest('hex'),
  }
}

function project(): ProjectDocument {
  return {
    ...createDefaultProject(source()),
    enabledTargets: ['macos'],
  }
}

describe('formal macOS PlatformAdapter seam', () => {
  it('requires explicit macOS opt-in and exposes a distinct verified formal fixture pair', async () => {
    const {
      formalMacosFixture,
      resolveMacosDeliveryPlan,
      verifyFormalMacosFixtureIntegrity,
    } = await import('./formal-fixture')
    const { createFixtureBundle, fixtureCatalog } = await import('../fixtures/catalog')

    expect(() => resolveMacosDeliveryPlan({ ...project(), enabledTargets: [] })).toThrow(/explicitly enabled/i)
    expect(await verifyFormalMacosFixtureIntegrity()).toEqual({ valid: true })
    expect(formalMacosFixture.spec.fixtureId).toBe('macos-appicon-delivery')
    expect(formalMacosFixture.artifacts.fixtureId).toBe('macos-delivery-mvp-artifacts')
    expect(formalMacosFixture.spec.fixtureHash).not.toBe('sha256-bd1cdbf059c4df7fab5dedacb75fad47e50de9e40015671289e382086dc5bba6')
    expect(formalMacosFixture.artifacts.fixtureHash).not.toBe('sha256-aacbf40a2ce51423753c22b3dbe585a053179c7c2e1eb42835472a0ea5c1a4f4')
    expect(() => createFixtureBundle(fixtureCatalog.get('macos').spec, formalMacosFixture.artifacts))
      .toThrow(/Mismatched macOS fixture identities/)
  })

  it('threads the delivery raster observation through every appicon variant', async () => {
    const { resolveMacosDeliveryPlan } = await import('./formal-fixture')
    const { macosPlatformAdapter } = await import('./platform-adapter')
    const invocations: Array<{ target: string; artifactId: string; variantId?: string }> = []
    const observation = {
      raster(metadata: { target: string; artifactId: string; variantId?: string }) {
        invocations.push({ ...metadata })
        return { begin: () => () => undefined }
      },
    }

    await macosPlatformAdapter.render(
      resolveMacosDeliveryPlan(project()),
      undefined,
      observation as Parameters<typeof macosPlatformAdapter.render>[2],
    )

    expect(invocations).toHaveLength(10)
    expect(invocations.every(({ target }) => target === 'macos')).toBe(true)
    expect(invocations.every(({ artifactId }) => artifactId === 'macos-appicon-images')).toBe(true)
    expect(invocations.map(({ variantId }) => variantId)).toEqual([
      '16-1x',
      '16-2x',
      '32-1x',
      '32-2x',
      '128-1x',
      '128-2x',
      '256-1x',
      '256-2x',
      '512-1x',
      '512-2x',
    ])
  })

  it('renders twelve ordinary macOS nodes with candidate byte parity except its formal README', async () => {
    const { macosCandidateAdapter } = await import('./adapter')
    const { resolveMacosDeliveryPlan } = await import('./formal-fixture')
    const { macosPlatformAdapter } = await import('./platform-adapter')
    const input = project()

    const [formalNodes, candidateNodes] = await Promise.all([
      macosPlatformAdapter.render(resolveMacosDeliveryPlan(input)),
      macosCandidateAdapter.render(resolveMacosCandidateDeliveryPlan(input)),
    ])

    expect(formalNodes).toHaveLength(12)
    expect(formalNodes.every((node) => node.target === 'macos')).toBe(true)
    expect(formalNodes.slice(0, 11).map((node) => node.bytes)).toEqual(candidateNodes.slice(0, 11).map((node) => node.bytes))
    expect(formalNodes.slice(0, 11).map((node) => node.fixture)).not.toEqual(candidateNodes.slice(0, 11).map((node) => node.fixture))
    const formalReadme = new TextDecoder().decode(formalNodes[11]?.bytes)
    const candidateReadme = new TextDecoder().decode(candidateNodes[11]?.bytes)
    expect(formalReadme).not.toBe(candidateReadme)
    expect(formalReadme).not.toMatch(/candidate|dormant|pending/i)
  })

  it('fails closed for an invalid formal fixture and preserves AbortSignal cancellation', async () => {
    const { resolveMacosDeliveryPlan } = await import('./formal-fixture')
    const { macosPlatformAdapter } = await import('./platform-adapter')
    const plan = resolveMacosDeliveryPlan(project())
    const controller = new AbortController()
    controller.abort()

    await expect(macosPlatformAdapter.render(plan, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    await expect(macosPlatformAdapter.render({
      ...plan,
      fixtures: { ...plan.fixtures, spec: { ...plan.fixtures.spec, platform: 'ios' } },
    } as unknown as typeof plan)).rejects.toThrow('Expected formal macOS fixture.')
  })

  it('awaits the scheduler inter-raster drain between consecutive appicon variants (issue #204)', async () => {
    const { resolveMacosDeliveryPlan } = await import('./formal-fixture')
    const { macosPlatformAdapter } = await import('./platform-adapter')
    const order: string[] = []
    const observation = {
      raster(metadata: { target: string; artifactId: string; variantId?: string }) {
        order.push(`raster:${metadata.variantId ?? metadata.artifactId}`)
        return { begin: () => () => undefined }
      },
      drainBetweenRasters: () => new Promise<void>((resolve) => {
        // A real macrotask: proves each raster ran in its own task.
        setTimeout(() => {
          order.push('drain')
          resolve()
        }, 0)
      }),
    }

    await macosPlatformAdapter.render(
      resolveMacosDeliveryPlan(project()),
      undefined,
      observation as Parameters<typeof macosPlatformAdapter.render>[2],
    )

    const rasterEntries = order
      .map((entry, index) => ({ entry, index }))
      .filter(({ entry }) => entry.startsWith('raster:'))
    const drainCount = order.filter((entry) => entry === 'drain').length
    expect(rasterEntries).toHaveLength(10)
    // Every raster from the second on must be preceded by its drain marker —
    // i.e. the previous raster's task ended with a fresh macrotask before the
    // next raster started, instead of one synchronous stretch.
    for (let index = 1; index < rasterEntries.length; index += 1) {
      expect(order[rasterEntries[index].index - 1]).toBe('drain')
    }
    expect(drainCount).toBeGreaterThanOrEqual(rasterEntries.length)
  })
})
