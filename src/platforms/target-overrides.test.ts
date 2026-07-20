import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { importPathOnlySvg } from '../import/svg'
import { createDefaultProject, snapshotProject } from '../model/project'
import type { ProjectDocument, Target, TargetOverrides } from '../model/types'
import { validateArtifactGraph } from '../diagnostics/validate-artifacts'
import type { ArtifactNode, PlatformAdapter } from '../export/artifact'
import { inspectIco } from '../export/ico'
import { androidAdapter } from './android/adapter'
import { iosAdapter } from './ios/adapter'
import { webAdapter } from './web/adapter'
import { resolveTargetDeliveryPlan } from './delivery-plan'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>'

function parseSolidColor(value: string): readonly [number, number, number, number] {
  const match = /^rgba\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(value)
  if (!match) return [0, 0, 0, 0]
  return [Number(match[1]), Number(match[2]), Number(match[3]), Math.round(Number(match[4]) * 255)]
}

beforeAll(() => {
  vi.stubGlobal('Path2D', class {})
  vi.stubGlobal('ImageData', class {
    data: Uint8ClampedArray
    width: number
    height: number

    constructor(data: Uint8ClampedArray, width: number, height: number) {
      this.data = data
      this.width = width
      this.height = height
    }
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const canvasWidth = this.width
    const canvasHeight = this.height
    const pixels = new Uint8ClampedArray(canvasWidth * canvasHeight * 4)
    let fillStyle = 'rgba(0 0 0 / 0)'
    let translateX = 0
    let translateY = 0
    let scaleX = 1
    let scaleY = 1
    const transforms: Array<readonly [number, number, number, number]> = []
    return {
      canvas: this,
      beginPath() {},
      clearRect() {
        pixels.fill(0)
      },
      clip() {},
      drawImage() {},
      fill() {
        if (pixels.length >= 4) {
          const x = Math.max(0, Math.min(canvasWidth - 1, Math.floor(translateX + 5 * scaleX)))
          const y = Math.max(0, Math.min(canvasHeight - 1, Math.floor(translateY + 5 * scaleY)))
          pixels.set(parseSolidColor(fillStyle), (y * canvasWidth + x) * 4)
        }
      },
      fillRect() {
        const color = parseSolidColor(fillStyle)
        for (let offset = 0; offset < pixels.length; offset += 4) pixels.set(color, offset)
      },
      get fillStyle() {
        return fillStyle
      },
      set fillStyle(value: string | CanvasGradient | CanvasPattern) {
        fillStyle = typeof value === 'string' ? value : 'rgba(0 0 0 / 0)'
      },
      getImageData: () => ({ data: pixels }),
      putImageData() {},
      rect() {},
      restore() {
        const previous = transforms.pop()
        if (!previous) return
        translateX = previous[0]
        translateY = previous[1]
        scaleX = previous[2]
        scaleY = previous[3]
      },
      save() {
        transforms.push([translateX, translateY, scaleX, scaleY])
      },
      scale(x: number, y: number) {
        scaleX *= x
        scaleY *= y
      },
      translate(x: number, y: number) {
        translateX += x
        translateY += y
      },
    } as unknown as CanvasRenderingContext2D
  })
})

afterAll(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function project(target: Target, overrides: TargetOverrides = {}): Promise<ProjectDocument> {
  const source = await importPathOnlySvg({ name: `${target}.svg`, text: svg, byteLength: svg.length })
  const base = createDefaultProject(source)
  return snapshotProject({ ...base, enabledTargets: [target], overrides })
}

function artifactKey(node: ArtifactNode): string {
  return node.variantId ? `${node.artifactId}:${node.variantId}` : node.artifactId
}

function changedArtifactIds(before: readonly ArtifactNode[], after: readonly ArtifactNode[]): readonly string[] {
  const hashes = new Map(before.map((node) => [artifactKey(node), node.sha256]))
  return after
    .filter((node) => hashes.get(artifactKey(node)) !== node.sha256)
    .map(artifactKey)
    .sort()
}

async function render(adapter: PlatformAdapter, input: ProjectDocument): Promise<readonly ArtifactNode[]> {
  const plan = resolveTargetDeliveryPlan(input, adapter.target)
  const nodes = await adapter.render(plan)
  await validateArtifactGraph(input, nodes, [plan])
  return nodes
}

describe('Slice 3G target artifact isolation', () => {
  it('uses the Android target recipe when resolving layer formats', async () => {
    const custom = await project('android', {
      android: { recipe: { foreground: { effect: 'drop-shadow' } } },
    })

    const nodes = await render(androidAdapter, custom)
    expect(nodes.filter(({ artifactId }) => artifactId === 'android-adaptive-foreground-raster')).toHaveLength(5)
    expect(nodes.some(({ artifactId }) => artifactId === 'android-adaptive-foreground-vector')).toBe(false)
    expect(nodes.some(({ artifactId }) => artifactId === 'android-adaptive-monochrome-vector')).toBe(true)
  })

  it('changes only the Android monochrome vector for a monochrome framing patch', async () => {
    const base = await project('android')
    const custom = await project('android', {
      android: {
        subconfigs: {
          monochrome: { recipe: { foreground: { positionX: 0.5 } } },
        },
      },
    })

    expect(changedArtifactIds(await render(androidAdapter, base), await render(androidAdapter, custom))).toEqual([
      'android-adaptive-monochrome-vector',
    ])
  })

  it('changes only the two Web maskable PNGs for a maskable background patch', async () => {
    const base = await project('web')
    const custom = await project('web', {
      web: {
        subconfigs: {
          maskable: {
            recipe: {
              background: { kind: 'solid', color: { red: 220, green: 30, blue: 40, alpha: 255 } },
            },
          },
        },
      },
    })

    expect(changedArtifactIds(await render(webAdapter, base), await render(webAdapter, custom))).toEqual([
      'web-icon-192-maskable',
      'web-icon-512-maskable',
    ])
  })

  it('delivers the Web MVP favicon and touch icon from the regular resolved recipe', async () => {
    const base = await project('web')
    const custom = await project('web', {
      web: {
        recipe: {
          background: { kind: 'solid', color: { red: 20, green: 210, blue: 80, alpha: 255 } },
        },
      },
    })

    const before = await render(webAdapter, base)
    const favicon = before.find(({ artifactId }) => artifactId === 'web-favicon')
    expect(before).toHaveLength(8)
    expect(favicon && inspectIco(favicon.bytes)).toEqual([
      { width: 16, height: 16 },
      { width: 32, height: 32 },
    ])
    expect(changedArtifactIds(before, await render(webAdapter, custom))).toEqual([
      'web-apple-touch-icon',
      'web-favicon',
      'web-icon-192',
      'web-icon-192-maskable',
      'web-icon-512',
      'web-icon-512-maskable',
    ])
  })

  it('changes only the iOS Any PNG for an iOS target recipe patch', async () => {
    const base = await project('ios')
    const custom = await project('ios', {
      ios: {
        recipe: {
          background: { kind: 'solid', color: { red: 20, green: 210, blue: 80, alpha: 255 } },
        },
      },
    })

    expect(changedArtifactIds(await render(iosAdapter, base), await render(iosAdapter, custom))).toEqual([
      'ios-appicon-any',
    ])
  })

  it('changes only Legacy density PNGs when the target-level shape changes', async () => {
    const base = await project('android')
    const custom = await project('android', {
      android: {
        subconfigs: {
          legacy: {
            shape: 'squircle',
            recipe: {},
          },
        },
      },
    })

    expect(changedArtifactIds(
      await render(androidAdapter, base),
      await render(androidAdapter, custom),
    )).toEqual([
      'android-legacy-launcher:hdpi',
      'android-legacy-launcher:mdpi',
      'android-legacy-launcher:xhdpi',
      'android-legacy-launcher:xxhdpi',
      'android-legacy-launcher:xxxhdpi',
    ])
  })

  it('uses one Legacy recipe for both regular and forced-Circle round density PNGs', async () => {
    const base = await project('android')
    const custom = await project('android', {
      android: {
        subconfigs: {
          legacy: {
            shape: 'square',
            recipe: {
              background: { kind: 'solid', color: { red: 240, green: 20, blue: 30, alpha: 255 } },
            },
          },
        },
      },
    })

    expect(changedArtifactIds(
      await render(androidAdapter, base),
      await render(androidAdapter, custom),
    )).toEqual([
      'android-legacy-launcher:hdpi',
      'android-legacy-launcher:mdpi',
      'android-legacy-launcher:xhdpi',
      'android-legacy-launcher:xxhdpi',
      'android-legacy-launcher:xxxhdpi',
      'android-round-launcher:hdpi',
      'android-round-launcher:mdpi',
      'android-round-launcher:xhdpi',
      'android-round-launcher:xxhdpi',
      'android-round-launcher:xxxhdpi',
    ])
  })

  it('isolates the Play Store sparse override to the full-square 512 PNG', async () => {
    const base = await project('android')
    const custom = await project('android', {
      android: {
        subconfigs: {
          playStore: {
            recipe: {
              background: { kind: 'solid', color: { red: 240, green: 20, blue: 30, alpha: 255 } },
            },
          },
        },
      },
    })

    expect(changedArtifactIds(
      await render(androidAdapter, base),
      await render(androidAdapter, custom),
    )).toEqual(['android-play-store-icon'])
  })

  it('keeps saved disabled Dark and Tinted nodes out of the iOS MVP artifact set', async () => {
    const iosBase = await project('ios')
    const iosDormant = await project('ios', {
      ios: {
        appearances: {
          dark: { enabled: false, recipe: { foreground: { scale: 0.7 } } },
          tinted: { enabled: false, recipe: { foreground: { positionY: 0.25 } } },
        },
      },
    })

    expect(changedArtifactIds(await render(iosAdapter, iosBase), await render(iosAdapter, iosDormant))).toEqual([])
  })

  it('isolates an enabled Dark patch to the Dark PNG', async () => {
    const transparent = { kind: 'solid' as const, color: { red: 0, green: 0, blue: 0, alpha: 0 } }
    const base = await project('ios', {
      ios: { appearances: { dark: { enabled: true, recipe: { background: transparent } } } },
    })
    const custom = await project('ios', {
      ios: {
        appearances: {
          dark: {
            enabled: true,
            recipe: { background: transparent, foreground: { positionY: 0.25 } },
          },
        },
      },
    })

    expect(changedArtifactIds(await render(iosAdapter, base), await render(iosAdapter, custom))).toEqual([
      'ios-appicon-dark',
    ])
  })

  it('isolates an enabled Tinted patch to the grayscale Tinted PNG', async () => {
    const base = await project('ios', {
      ios: { appearances: { tinted: { enabled: true, recipe: {} } } },
    })
    const custom = await project('ios', {
      ios: {
        appearances: {
          tinted: { enabled: true, recipe: { foreground: { positionX: -0.25 } } },
        },
      },
    })

    expect(changedArtifactIds(await render(iosAdapter, base), await render(iosAdapter, custom))).toEqual([
      'ios-appicon-tinted',
    ])
  })

  it('propagates an iOS base patch to Any and all inheriting enabled appearances', async () => {
    const transparent = { kind: 'solid' as const, color: { red: 0, green: 0, blue: 0, alpha: 0 } }
    const appearances = {
      dark: { enabled: true, recipe: { background: transparent } },
      tinted: { enabled: true, recipe: {} },
    }
    const base = await project('ios', { ios: { appearances } })
    const custom = await project('ios', {
      ios: { recipe: { foreground: { positionX: 0.25 } }, appearances },
    })

    expect(changedArtifactIds(await render(iosAdapter, base), await render(iosAdapter, custom))).toEqual([
      'ios-appicon-any',
      'ios-appicon-dark',
      'ios-appicon-tinted',
    ])
  })
})
