import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { decodeCanonicalRgbaPng } from '../../export/png'
import { importPathOnlySvg } from '../../import/svg'
import { createDefaultProject, snapshotProject } from '../../model/project'
import { renderProjectPng } from '../../render/raster'
import { resolveTargetDeliveryPlan } from '../delivery-plan'
import { iosAdapter } from './adapter'
import type { DeliveryRenderObservation } from '../../performance/metrics'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z" fill="#fff"/></svg>'

function parseColor(value: string): readonly [number, number, number, number] {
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
    const pixels = new Uint8ClampedArray(this.width * this.height * 4)
    let fillStyle = 'rgba(0 0 0 / 0)'
    return {
      canvas: this,
      beginPath() {},
      clearRect() {
        pixels.fill(0)
      },
      clip() {},
      drawImage() {},
      fill() {
        if (pixels.length >= 4) pixels.set(parseColor(fillStyle), Math.floor(pixels.length / 8) * 4)
      },
      fillRect() {
        const color = parseColor(fillStyle)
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

async function source() {
  return importPathOnlySvg({ name: 'iOS.svg', text: svg, byteLength: svg.length })
}

describe('iOS adapter', () => {
  it('attributes enabled Any, Dark, and Tinted outputs as exactly three encoded rasters', async () => {
    const base = createDefaultProject(await source())
    const project = snapshotProject({
      ...base,
      enabledTargets: ['ios'],
      overrides: {
        ios: {
          appearances: {
            dark: {
              enabled: true,
              recipe: { background: { kind: 'solid', color: { red: 0, green: 0, blue: 0, alpha: 0 } } },
            },
            tinted: { enabled: true, recipe: {} },
          },
        },
      },
    })
    const invocations: Array<Readonly<{ artifactId: string; width: number; height: number }>> = []
    const completed = vi.fn()
    const observation: DeliveryRenderObservation = {
      raster(metadata) {
        return {
          begin(width, height) {
            invocations.push({ ...metadata, width, height })
            return completed
          },
        }
      },
    }

    await iosAdapter.render(resolveTargetDeliveryPlan(project, 'ios'), undefined, observation)

    expect(invocations.map(({ artifactId }) => artifactId)).toEqual([
      'ios-appicon-any',
      'ios-appicon-dark',
      'ios-appicon-tinted',
    ])
    expect(completed).toHaveBeenCalledTimes(3)
    expect(completed).toHaveBeenCalledWith(true)
  })

  it('keeps the default Any PNG and Contents bytes compatible while using the MVP profile', async () => {
    const project = snapshotProject({ ...createDefaultProject(await source()), enabledTargets: ['ios'] })
    const plan = resolveTargetDeliveryPlan(project, 'ios')
    const nodes = await iosAdapter.render(plan)
    const any = nodes.find((node) => node.artifactId === 'ios-appicon-any')
    const contents = nodes.find((node) => node.artifactId === 'ios-contents-json')

    expect(plan.profile).toBe('mvp')
    expect(nodes).toHaveLength(3)
    expect(any?.bytes).toEqual(renderProjectPng(plan.renderProjects.any, { size: 1024, safeZoneRatio: 1 }))
    expect(new TextDecoder().decode(contents?.bytes)).toBe(
      '{\n'
      + '  "images": [\n'
      + '    {\n'
      + '      "filename": "AppIcon-Any-1024.png",\n'
      + '      "idiom": "universal",\n'
      + '      "platform": "ios",\n'
      + '      "size": "1024x1024"\n'
      + '    }\n'
      + '  ],\n'
      + '  "info": {\n'
      + '    "author": "icon",\n'
      + '    "version": 1\n'
      + '  }\n'
      + '}\n',
    )
  })

  it('emits a closed Any, Dark, Tinted set with dynamic selectors and appearance pixels', async () => {
    const base = createDefaultProject(await source())
    const project = snapshotProject({
      ...base,
      enabledTargets: ['ios'],
      overrides: {
        ios: {
          appearances: {
            dark: {
              enabled: true,
              recipe: { background: { kind: 'solid', color: { red: 0, green: 0, blue: 0, alpha: 0 } } },
            },
            tinted: {
              enabled: true,
              recipe: { background: { kind: 'solid', color: { red: 20, green: 140, blue: 230, alpha: 255 } } },
            },
          },
        },
      },
    })
    const nodes = await iosAdapter.render(resolveTargetDeliveryPlan(project, 'ios'))
    const contents = JSON.parse(new TextDecoder().decode(
      nodes.find((node) => node.artifactId === 'ios-contents-json')?.bytes,
    )) as { images: Array<{ filename: string; appearances?: Array<{ value: string }> }> }
    const dark = decodeCanonicalRgbaPng(
      nodes.find((node) => node.artifactId === 'ios-appicon-dark')?.bytes ?? new Uint8Array(),
    ).rgba
    const tinted = decodeCanonicalRgbaPng(
      nodes.find((node) => node.artifactId === 'ios-appicon-tinted')?.bytes ?? new Uint8Array(),
    ).rgba

    expect(nodes).toHaveLength(5)
    expect(contents.images.map((image) => [image.filename, image.appearances?.[0]?.value])).toEqual([
      ['AppIcon-Any-1024.png', undefined],
      ['AppIcon-Dark-1024.png', 'dark'],
      ['AppIcon-Tinted-1024.png', 'tinted'],
    ])
    expect(dark.some((channel, offset) => offset % 4 === 3 && channel === 0)).toBe(true)
    expect(dark.some((channel, offset) => offset % 4 === 3 && channel > 0)).toBe(true)
    let grayscale = true
    for (let offset = 0; offset < tinted.length; offset += 4) {
      if (tinted[offset] !== tinted[offset + 1] || tinted[offset] !== tinted[offset + 2]) grayscale = false
    }
    expect(grayscale).toBe(true)
  })
})
