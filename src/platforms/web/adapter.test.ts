import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createDefaultProject, snapshotProject } from '../../model/project'
import type { ImportedRaster } from '../../model/types'
import type { DeliveryRenderObservation } from '../../performance/metrics'
import { resolveTargetDeliveryPlan } from '../delivery-plan'
import { webAdapter } from './adapter'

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

beforeAll(() => {
  vi.stubGlobal('ImageData', class {
    constructor(
      readonly data: Uint8ClampedArray,
      readonly width: number,
      readonly height: number,
    ) {}
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return {
      canvas: this,
      clearRect() {},
      drawImage() {},
      fillRect() {},
      getImageData: () => ({ data: new Uint8ClampedArray(this.width * this.height * 4) }),
      putImageData() {},
    } as unknown as CanvasRenderingContext2D
  })
})

afterAll(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Web adapter', () => {
  it('attributes two favicon frames plus five PNG definitions as exactly seven encoded rasters', async () => {
    const project = snapshotProject({
      ...createDefaultProject(rasterSource()),
      enabledTargets: ['web'],
    })
    const invocations: Array<Readonly<{ artifactId: string; frame?: string; width: number; height: number }>> = []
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

    await webAdapter.render(resolveTargetDeliveryPlan(project, 'web'), undefined, observation)

    expect(invocations).toHaveLength(7)
    expect(invocations.filter(({ artifactId }) => artifactId === 'web-favicon')).toEqual([
      expect.objectContaining({ frame: '16x16', width: 16, height: 16 }),
      expect.objectContaining({ frame: '32x32', width: 32, height: 32 }),
    ])
    expect(invocations.filter(({ artifactId }) => artifactId !== 'web-favicon')).toHaveLength(5)
    expect(completed).toHaveBeenCalledTimes(7)
    expect(completed).toHaveBeenCalledWith(true)
  })
})
