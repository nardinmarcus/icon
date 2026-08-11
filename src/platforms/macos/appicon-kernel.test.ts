import { afterEach, describe, expect, it, vi } from 'vitest'
import { sha256Hex } from '../../export/artifact'
import type { RenderProject } from '../../render/plan'
import { renderProjectPng } from '../../render/raster'
import { fixtureCatalog } from '../fixtures'
import { compileMacosAppIconDrafts } from './appicon-kernel'
import { macosCandidateAdapter } from './adapter'
import type { MacosAppIconCompilationPlan, MacosCandidateFixtureBundle } from './types'

vi.mock('../../export/artifact', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../export/artifact')>()
  return { ...actual, sha256Hex: vi.fn(actual.sha256Hex) }
})

vi.mock('../../render/raster', () => ({
  renderProjectPng: vi.fn((_project: RenderProject, options: Readonly<{ size: number }>) => (
    new Uint8Array([options.size / 4])
  )),
}))

afterEach(() => {
  vi.clearAllMocks()
})

const plan: MacosAppIconCompilationPlan = Object.freeze({
  fixtures: fixtureCatalog.get('macos') as MacosCandidateFixtureBundle,
  definitions: fixtureCatalog.resolveArtifacts('macos', 'mvp', { targetEnabled: true }),
  renderProject: {} as RenderProject,
})

describe('macOS AppIcon compilation kernel', () => {
  it('compiles the governed AppIcon drafts in fixture order without candidate guidance', () => {
    const drafts = [...compileMacosAppIconDrafts(plan)]

    expect(drafts.map(({ artifactId, variantId, relativePath }) => ({
      artifactId,
      ...(variantId ? { variantId } : {}),
      relativePath,
    }))).toEqual([
      {
        artifactId: 'macos-appicon-contents',
        relativePath: 'Assets.xcassets/AppIcon.appiconset/Contents.json',
      },
      ...[
        ['16-1x', 'Assets.xcassets/AppIcon.appiconset/AppIcon-16x16@1x.png'],
        ['16-2x', 'Assets.xcassets/AppIcon.appiconset/AppIcon-16x16@2x.png'],
        ['32-1x', 'Assets.xcassets/AppIcon.appiconset/AppIcon-32x32@1x.png'],
        ['32-2x', 'Assets.xcassets/AppIcon.appiconset/AppIcon-32x32@2x.png'],
        ['128-1x', 'Assets.xcassets/AppIcon.appiconset/AppIcon-128x128@1x.png'],
        ['128-2x', 'Assets.xcassets/AppIcon.appiconset/AppIcon-128x128@2x.png'],
        ['256-1x', 'Assets.xcassets/AppIcon.appiconset/AppIcon-256x256@1x.png'],
        ['256-2x', 'Assets.xcassets/AppIcon.appiconset/AppIcon-256x256@2x.png'],
        ['512-1x', 'Assets.xcassets/AppIcon.appiconset/AppIcon-512x512@1x.png'],
        ['512-2x', 'Assets.xcassets/AppIcon.appiconset/AppIcon-512x512@2x.png'],
      ].map(([variantId, relativePath]) => ({
        artifactId: 'macos-appicon-images',
        variantId,
        relativePath,
      })),
    ])
    expect(new TextDecoder().decode(drafts[0]?.bytes)).toContain('"author": "icon"')
    expect(drafts.every(({ relativePath }) => relativePath !== 'README.md')).toBe(true)
  })

  it('keeps neutral kernel errors separate from the candidate adapter error', async () => {
    const controller = new AbortController()
    controller.abort()
    expect(() => compileMacosAppIconDrafts(plan, controller.signal).next()).toThrow(/abort/i)
    expect(() => [...compileMacosAppIconDrafts({
      ...plan,
      definitions: [{
        artifactId: 'unsupported-macos-artifact',
        kind: 'text',
        pathTemplate: 'unsupported',
        requiredWhen: { kind: 'target-enabled' },
        mediaType: 'application/octet-stream',
        format: 'text',
        sourceRuleIds: [],
      }],
    })]).toThrow('Unsupported macOS candidate Artifact: unsupported-macos-artifact.')

    const nonMacosFixturePlan = {
      ...plan,
      fixtures: {
        ...plan.fixtures,
        spec: { ...plan.fixtures.spec, platform: 'ios' },
      },
    } as unknown as MacosAppIconCompilationPlan
    expect(() => [...compileMacosAppIconDrafts(nonMacosFixturePlan)])
      .toThrow('Expected macOS AppIcon fixture.')
    await expect(macosCandidateAdapter.render(
      nonMacosFixturePlan as unknown as import('./types').MacosCandidateDeliveryPlan,
    )).rejects.toThrow('Expected macOS candidate fixture.')
  })

  it('does not render a PNG after cancellation between the Contents draft and next definition', () => {
    const controller = new AbortController()
    const drafts = compileMacosAppIconDrafts(plan, controller.signal)
    expect(drafts.next().value?.artifactId).toBe('macos-appicon-contents')

    controller.abort()

    expect(() => drafts.next()).toThrow(/abort/i)
    expect(renderProjectPng).not.toHaveBeenCalled()
  })

  it('does not render or hash later PNGs after cancellation during the first node', async () => {
    let signalFirstHash: () => void
    const firstHashStarted = new Promise<void>((resolve) => {
      signalFirstHash = resolve
    })
    let releaseFirstHash!: () => void
    const firstHashReleased = new Promise<void>((resolve) => {
      releaseFirstHash = resolve
    })
    vi.mocked(sha256Hex).mockImplementationOnce(async () => {
      signalFirstHash()
      await firstHashReleased
      return '0'.repeat(64)
    })
    const controller = new AbortController()
    const rendering = macosCandidateAdapter.render(
      plan as unknown as import('./types').MacosCandidateDeliveryPlan,
      controller.signal,
    )

    await firstHashStarted
    controller.abort()
    releaseFirstHash()

    await expect(rendering).rejects.toMatchObject({ name: 'AbortError' })
    expect(renderProjectPng).not.toHaveBeenCalled()
    expect(sha256Hex).toHaveBeenCalledTimes(1)
  })
})
