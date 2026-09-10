import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { importPathOnlySvg } from '../../import/svg'
import { createDefaultProject, snapshotProject } from '../../model/project'
import { androidAdapter } from './adapter'
import { resolveAndroidVectorEligibility } from './eligibility'
import { serializeAndroidIntegrationReadme } from './integration-readme'
import type { ImportedRaster, ImportedText, ProjectDocument } from '../../model/types'
import { createRenderProject } from '../../render/plan'
import { resolveTargetDeliveryPlan } from '../delivery-plan'
import { inspectPng } from '../../export/png'
import type { DeliveryRenderObservation } from '../../performance/metrics'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>'

function rasterSource(): ImportedRaster {
  return {
    kind: 'raster',
    name: 'Raster',
    byteLength: 1,
    originalMediaType: 'image/png',
    width: 1,
    height: 1,
    rgba: new Uint8ClampedArray([1, 2, 3, 255]),
    alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
    normalizedPng: new Uint8Array([1]),
    sha256: 'c'.repeat(64),
  }
}

function textSource(): ImportedText {
  const canonicalAsset = rasterSource()
  return {
    kind: 'text',
    name: 'A',
    intent: {
      text: 'A',
      letterSpacing: 0,
      font: { id: 'abeezee-regular', version: '1.003', fingerprint: `sha256-${'a'.repeat(64)}` },
    },
    compilation: {
      registryId: 'builtin-fonts',
      registryVersion: '1.0.0',
      registryHash: `sha256-${'b'.repeat(64)}`,
      rendererId: 'text-renderer',
      rendererVersion: '1.0.0',
      rendererHash: `sha256-${'c'.repeat(64)}`,
    },
    canonicalAsset,
    sha256: canonicalAsset.sha256,
  }
}

function renderProject(project: ProjectDocument) {
  return createRenderProject(project.source, project.recipe)
}

function renderAndroid(project: ProjectDocument) {
  return androidAdapter.render(resolveTargetDeliveryPlan(project, 'android'))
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
    return {
      canvas: this,
      beginPath() {},
      clearRect() {},
      clip() {},
      createLinearGradient: () => ({ addColorStop() {} }),
      drawImage() {},
      fill() {},
      fillRect() {},
      getImageData: () => ({ data: new Uint8ClampedArray(this.width * this.height * 4) }),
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

async function foregroundScale(value: number): Promise<number> {
  const source = await importPathOnlySvg({ name: 'Scale.svg', text: svg, byteLength: svg.length })
  const base = createDefaultProject(source)
  const project = snapshotProject({
    ...base,
    recipe: { ...base.recipe, foreground: { ...base.recipe.foreground, scale: value } },
  })
  const artifacts = await renderAndroid(project)
  const foreground = artifacts.find((artifact) => artifact.artifactId === 'android-adaptive-foreground-vector')
  if (!foreground) throw new Error('Foreground vector is missing.')
  const document = new DOMParser().parseFromString(new TextDecoder().decode(foreground.bytes), 'application/xml')
  return Number(document.querySelector('group')?.getAttribute('android:scaleX'))
}

describe('Android adapter', () => {
  it('attributes the frozen raster-source and image-background project as exactly 26 encoded rasters', async () => {
    const source = rasterSource()
    const base = createDefaultProject(source)
    const project = snapshotProject({
      ...base,
      enabledTargets: ['android'],
      recipe: {
        ...base.recipe,
        background: { kind: 'image', image: source, fit: 'cover', positionX: 0, positionY: 0 },
      },
    })
    const invocations: Array<Readonly<{
      artifactId: string
      variantId?: string
      width: number
      height: number
    }>> = []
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

    await androidAdapter.render(
      resolveTargetDeliveryPlan(project, 'android'),
      undefined,
      observation,
    )

    expect(invocations).toHaveLength(26)
    expect(invocations.filter(({ artifactId }) => artifactId === 'android-legacy-launcher')).toHaveLength(5)
    expect(invocations.filter(({ artifactId }) => artifactId === 'android-round-launcher')).toHaveLength(5)
    expect(invocations.filter(({ artifactId }) => artifactId === 'android-adaptive-foreground-raster')).toHaveLength(5)
    expect(invocations.filter(({ artifactId }) => artifactId === 'android-adaptive-background-raster')).toHaveLength(5)
    expect(invocations.filter(({ artifactId }) => artifactId === 'android-adaptive-monochrome-raster')).toHaveLength(5)
    expect(invocations.filter(({ artifactId }) => artifactId === 'android-play-store-icon')).toHaveLength(1)
    expect(completed).toHaveBeenCalledTimes(26)
    expect(completed).toHaveBeenCalledWith(true)
  })

  it('awaits the scheduler inter-raster drain between consecutive raster variants (issue #204)', async () => {
    const source = rasterSource()
    const base = createDefaultProject(source)
    const project = snapshotProject({
      ...base,
      enabledTargets: ['android'],
      recipe: {
        ...base.recipe,
        background: { kind: 'image', image: source, fit: 'cover', positionX: 0, positionY: 0 },
      },
    })
    const order: string[] = []
    const observation: DeliveryRenderObservation = {
      raster(metadata) {
        order.push(`raster:${metadata.artifactId}${metadata.variantId ? `:${metadata.variantId}` : ''}`)
        return {
          begin(width) {
            order.push(`begin:${width}`)
            return () => undefined
          },
        }
      },
      drainBetweenRasters: () => new Promise<void>((resolve) => {
        // A real macrotask: proves consecutive rasters ran in separate tasks.
        setTimeout(() => {
          order.push('drain')
          resolve()
        }, 0)
      }),
    }

    await androidAdapter.render(
      resolveTargetDeliveryPlan(project, 'android'),
      undefined,
      observation,
    )

    const rasterEntries = order
      .map((entry, index) => ({ entry, index }))
      .filter(({ entry }) => entry.startsWith('raster:'))
    expect(rasterEntries).toHaveLength(26)
    // Every raster from the second on is separated from its predecessor by a
    // resolved drain — no two rasters shared one main-thread task.
    for (let index = 1; index < rasterEntries.length; index += 1) {
      const between = order.slice(rasterEntries[index - 1].index + 1, rasterEntries[index].index)
      expect(between).toContain('drain')
    }
  })

  it('emits the closed all-vector MVP set with Legacy, round, adaptive, and Play assets', async () => {
    const source = await importPathOnlySvg({ name: 'MVP.svg', text: svg, byteLength: svg.length })
    const artifacts = await renderAndroid(createDefaultProject(source))

    expect(artifacts).toHaveLength(17)
    expect(artifacts.filter(({ artifactId }) => artifactId === 'android-legacy-launcher')).toHaveLength(5)
    expect(artifacts.filter(({ artifactId }) => artifactId === 'android-round-launcher')).toHaveLength(5)
    expect(artifacts.some(({ artifactId }) => artifactId === 'android-round-adaptive-icon-xml')).toBe(true)
    const playStore = artifacts.find(({ artifactId }) => artifactId === 'android-play-store-icon')
    expect(playStore && inspectPng(playStore.bytes)).toMatchObject({ width: 512, height: 512, colorType: 6 })
  })

  it('derives vector geometry from the shared foreground scale', async () => {
    expect(await foregroundScale(0.5)).toBeCloseTo((await foregroundScale(1)) / 2)
  })

  it('records image backgrounds as independently raster-ineligible', async () => {
    const source = await importPathOnlySvg({ name: 'Image background.svg', text: svg, byteLength: svg.length })
    const base = createDefaultProject(source)
    const image = rasterSource()
    const project = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        background: { kind: 'image', image, fit: 'cover', positionX: 0, positionY: 0 },
      },
    })

    expect(resolveAndroidVectorEligibility(renderProject(project))).toEqual({
      foreground: 'eligible',
      background: 'ineligible:background-image',
      monochrome: 'eligible',
    })
  })

  it('rasterizes an effected path foreground without changing monochrome eligibility', async () => {
    const source = await importPathOnlySvg({ name: 'Effect.svg', text: svg, byteLength: svg.length })
    const base = createDefaultProject(source)
    const project = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        foreground: { ...base.recipe.foreground, effect: 'drop-shadow' },
      },
    })

    const eligibility = resolveAndroidVectorEligibility(renderProject(project))
    expect(eligibility).toEqual({
      foreground: 'ineligible:foreground-effect',
      background: 'eligible',
      monochrome: 'eligible',
    })
    const artifacts = await renderAndroid(project)
    expect(artifacts.filter((artifact) => artifact.artifactId === 'android-adaptive-foreground-raster')).toHaveLength(5)
    expect(artifacts.some((artifact) => artifact.artifactId === 'android-adaptive-foreground-vector')).toBe(false)
    expect(artifacts.some((artifact) => artifact.artifactId === 'android-adaptive-monochrome-vector')).toBe(true)
    expect(artifacts.some((artifact) => artifact.artifactId === 'android-adaptive-monochrome-raster')).toBe(false)

    const adaptive = artifacts.find((artifact) => artifact.artifactId === 'android-adaptive-icon-xml')
    const readme = artifacts.find((artifact) => artifact.artifactId === 'android-integration-readme')
    if (!adaptive || !readme) throw new Error('Expected adaptive XML and Android README.')
    expect(new TextDecoder().decode(adaptive.bytes)).toContain('@mipmap/ic_launcher_foreground')
    expect(new TextDecoder().decode(adaptive.bytes)).toContain('@drawable/ic_launcher_monochrome')
    expect(new TextDecoder().decode(readme.bytes)).toContain(
      'foreground density PNG, background VectorDrawable, and monochrome VectorDrawable',
    )
  })

  it('preserves the existing all-vector README bytes', () => {
    expect(serializeAndroidIntegrationReadme({
      foreground: 'eligible',
      background: 'eligible',
      monochrome: 'eligible',
    }, 'slice1')).toBe('# Android launcher icon\n\nCopy the res directory into the Android app module and set android:icon to @mipmap/ic_launcher. This Slice 1 profile emits adaptive VectorDrawable resources; Legacy, round, and Play listing assets arrive in the full MVP profile.\n')
  })

  it('documents the complete MVP resource wiring and separate Play listing icon', () => {
    expect(serializeAndroidIntegrationReadme({
      foreground: 'eligible',
      background: 'eligible',
      monochrome: 'eligible',
    }, 'mvp')).toContain('android:roundIcon to @mipmap/ic_launcher_round')
    expect(serializeAndroidIntegrationReadme({
      foreground: 'eligible',
      background: 'eligible',
      monochrome: 'eligible',
    }, 'mvp')).toContain('play_store_512.png separately')
  })

  it('keeps raster-source as the foreground and monochrome reason when an effect is selected', () => {
    const base = createDefaultProject(rasterSource())
    const project = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        foreground: { ...base.recipe.foreground, effect: 'cast-shadow' },
      },
    })

    expect(resolveAndroidVectorEligibility(renderProject(project))).toEqual({
      foreground: 'ineligible:raster-source',
      background: 'eligible',
      monochrome: 'ineligible:raster-source',
    })
  })

  it('keeps text explicitly bitmap-ineligible even though its canonical asset is raster', async () => {
    const project = createDefaultProject(textSource(), { kind: 'text' })

    expect(resolveAndroidVectorEligibility(renderProject(project))).toEqual({
      foreground: 'ineligible:text-source',
      background: 'eligible',
      monochrome: 'ineligible:text-source',
    })
    const artifacts = await renderAndroid(project)
    expect(artifacts.filter((artifact) => artifact.artifactId === 'android-adaptive-foreground-raster')).toHaveLength(5)
    expect(artifacts.filter((artifact) => artifact.artifactId === 'android-adaptive-monochrome-raster')).toHaveLength(5)
    expect(artifacts.some((artifact) => artifact.artifactId.includes('foreground-vector'))).toBe(false)
    expect(artifacts.some((artifact) => artifact.artifactId.includes('monochrome-vector'))).toBe(false)
  })
})
