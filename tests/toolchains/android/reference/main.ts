import { importPathOnlySvg } from '../../../../src/import/svg'
import { createDefaultProject } from '../../../../src/model/project'
import { resolveTargetDeliveryPlan } from '../../../../src/platforms/delivery-plan'
import { createRenderPlan } from '../../../../src/render/plan'
import { renderPlanPixels } from '../../../../src/render/raster'

type ReferenceResult = Readonly<{
  reference: Readonly<{
    authority: 'renderPlanPixels'
    source: 'tests/e2e/fixtures/path-only.svg'
    sourceSha256: string
    fixtureId: string
    fixtureVersion: string
    fixtureHash: string
    vectorEligibility: Readonly<Record<'background' | 'foreground' | 'monochrome', 'eligible'>>
  }>
  layers: Readonly<Record<'background' | 'foreground' | 'monochrome', readonly number[]>>
}>

declare global {
  interface Window {
    __ICON_ANDROID_REFERENCE__: Promise<ReferenceResult>
  }
}

async function renderReference(): Promise<ReferenceResult> {
  const sourcePath = 'tests/e2e/fixtures/path-only.svg' as const
  const response = await fetch(`/${sourcePath}`)
  if (!response.ok) throw new Error(`Unable to read ${sourcePath}: HTTP ${response.status}.`)
  const text = await response.text()
  const bytes = new TextEncoder().encode(text)
  const source = await importPathOnlySvg({ name: 'path-only.svg', text, byteLength: bytes.byteLength })
  const project = createDefaultProject(source)
  const delivery = resolveTargetDeliveryPlan(project, 'android')
  if (delivery.fixtures.spec.platform !== 'android') throw new Error('Expected the Android platform fixture.')
  const vectorEligibility = delivery.vectorEligibility
  if (
    vectorEligibility.background !== 'eligible'
    || vectorEligibility.foreground !== 'eligible'
    || vectorEligibility.monochrome !== 'eligible'
  ) {
    throw new Error('The canonical path-only candidate must keep all Android layers vector-eligible.')
  }
  const size = delivery.fixtures.spec.spec.adaptive.layerCanvasDp
  const safeZoneRatio = delivery.fixtures.spec.spec.adaptive.guaranteedSafeZoneDp / size
  if (size !== 108) throw new Error('The Android canonical layer canvas must remain 108x108.')

  const background = renderPlanPixels(createRenderPlan(delivery.renderProjects.base, {
    size,
    safeZoneRatio,
    composition: 'background',
  }))
  const foreground = renderPlanPixels(createRenderPlan(delivery.renderProjects.base, {
    size,
    safeZoneRatio,
    composition: 'foreground',
  }))
  const monochrome = renderPlanPixels(createRenderPlan(delivery.renderProjects.monochrome, {
    size,
    safeZoneRatio,
    composition: 'foreground',
    monochrome: true,
  }))

  return {
    reference: {
      authority: 'renderPlanPixels',
      source: sourcePath,
      sourceSha256: source.sha256,
      fixtureId: delivery.fixtures.spec.fixtureId,
      fixtureVersion: delivery.fixtures.spec.fixtureVersion,
      fixtureHash: delivery.fixtures.spec.fixtureHash,
      vectorEligibility: { background: 'eligible', foreground: 'eligible', monochrome: 'eligible' },
    },
    layers: {
      background: Array.from(background),
      foreground: Array.from(foreground),
      monochrome: Array.from(monochrome),
    },
  }
}

window.__ICON_ANDROID_REFERENCE__ = renderReference()
