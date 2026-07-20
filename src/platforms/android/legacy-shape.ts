import type { AndroidLegacyShape } from '../../model/types'
import type { RenderClipRequest } from '../../render/plan'
import type { PlatformFixtureBundle } from '../fixtures/schema'

export function resolveAndroidLegacyClip(
  fixtures: PlatformFixtureBundle,
  shape: AndroidLegacyShape,
): RenderClipRequest | undefined {
  if (fixtures.spec.platform !== 'android') throw new Error('Expected Android fixture.')
  const legacy = fixtures.spec.spec.legacy
  const geometry = legacy.shapeGeometry[shape]
  if (geometry.kind === 'none') return undefined
  if (geometry.kind === 'circle') {
    return Object.freeze({
      kind: 'circle',
      coverageSampleGrid: legacy.coverageSampleGrid,
    })
  }
  return Object.freeze({
    kind: 'superellipse',
    exponent: geometry.exponent,
    coverageSampleGrid: legacy.coverageSampleGrid,
  })
}
