import { encodeRgbaPng } from '../../export/png'
import { renderProjectPixels } from '../../render/raster'
import type { RenderProject } from '../../render/plan'
import type { PlatformFixtureBundle } from '../fixtures/schema'

export type IosAppearance = 'any' | 'dark' | 'tinted'

function iosAppearanceRendering(fixtures: PlatformFixtureBundle) {
  if (fixtures.spec.platform !== 'ios') throw new Error('Expected iOS fixture.')
  return fixtures.spec.spec.appearanceRendering
}

function applyTintedRendering(
  pixels: Uint8ClampedArray,
  fixtures: PlatformFixtureBundle,
): Uint8ClampedArray {
  const rendering = iosAppearanceRendering(fixtures).tinted
  const output = Uint8ClampedArray.from(pixels)
  const halfDivisor = rendering.divisor / 2

  for (let offset = 0; offset < output.length; offset += 4) {
    const luma = Math.floor((
      output[offset] * rendering.weights.red
      + output[offset + 1] * rendering.weights.green
      + output[offset + 2] * rendering.weights.blue
      + halfDivisor
    ) / rendering.divisor)
    output[offset] = luma
    output[offset + 1] = luma
    output[offset + 2] = luma
  }

  return output
}

export function renderIosAppearancePixels(
  project: RenderProject,
  appearance: IosAppearance,
  fixtures: PlatformFixtureBundle,
  size: number,
): Uint8ClampedArray {
  const rendering = iosAppearanceRendering(fixtures)
  const pixels = renderProjectPixels(project, { size, safeZoneRatio: 1 })

  if (appearance === 'tinted') return applyTintedRendering(pixels, fixtures)
  if (appearance === 'dark' && rendering.dark.transform !== 'identity') {
    throw new Error('Unsupported iOS Dark appearance rendering.')
  }
  return pixels
}

export function renderIosAppearancePng(
  project: RenderProject,
  appearance: IosAppearance,
  fixtures: PlatformFixtureBundle,
  size: number,
): Uint8Array {
  return encodeRgbaPng(size, size, renderIosAppearancePixels(project, appearance, fixtures, size))
}
