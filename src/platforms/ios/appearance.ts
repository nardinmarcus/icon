import { encodeRgbaPng } from '../../export/png'
import { renderPlanPixels, renderProjectPixels } from '../../render/raster'
import { createRenderPlan, type RenderProject } from '../../render/plan'
import type { PlatformFixtureBundle } from '../fixtures/schema'
import type { DeliveryRasterObservation } from '../../performance/metrics'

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

function applyIosAppearance(
  pixels: Uint8ClampedArray,
  appearance: IosAppearance,
  fixtures: PlatformFixtureBundle,
): Uint8ClampedArray {
  const rendering = iosAppearanceRendering(fixtures)

  if (appearance === 'tinted') return applyTintedRendering(pixels, fixtures)
  if (appearance === 'dark' && rendering.dark.transform !== 'identity') {
    throw new Error('Unsupported iOS Dark appearance rendering.')
  }
  return pixels
}

export function renderIosAppearancePixels(
  project: RenderProject,
  appearance: IosAppearance,
  fixtures: PlatformFixtureBundle,
  size: number,
): Uint8ClampedArray {
  return applyIosAppearance(
    renderProjectPixels(project, { size, safeZoneRatio: 1 }),
    appearance,
    fixtures,
  )
}

export function renderIosAppearancePng(
  project: RenderProject,
  appearance: IosAppearance,
  fixtures: PlatformFixtureBundle,
  size: number,
  observation?: DeliveryRasterObservation,
): Uint8Array {
  const plan = createRenderPlan(project, { size, safeZoneRatio: 1 })
  const settle = observation?.begin(plan.viewport.width, plan.viewport.height)
  try {
    const pixels = applyIosAppearance(renderPlanPixels(plan), appearance, fixtures)
    const bytes = encodeRgbaPng(plan.viewport.width, plan.viewport.height, pixels)
    settle?.(true)
    return bytes
  } catch (caught) {
    settle?.(false)
    throw caught
  }
}
