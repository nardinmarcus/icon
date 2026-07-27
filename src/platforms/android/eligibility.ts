import type { RenderProject } from '../../render/plan'
import type { ArtifactResolutionContext } from '../fixtures/schema'

export type AndroidVectorEligibility = Readonly<Record<
  'foreground' | 'background' | 'monochrome',
  | 'eligible'
  | 'ineligible:raster-source'
  | 'ineligible:text-source'
  | 'ineligible:background-image'
  | 'ineligible:foreground-effect'
>>

export function resolveAndroidVectorEligibility(project: RenderProject): AndroidVectorEligibility {
  const canonicalSource = project.source.kind === 'catalog' ? project.source.canonicalAsset : project.source
  const source = canonicalSource.kind === 'path-only-svg'
    ? 'eligible'
    : project.source.kind === 'text'
      ? 'ineligible:text-source'
      : 'ineligible:raster-source'
  return Object.freeze({
    foreground: source === 'eligible' && project.recipe.foreground.effect !== 'none'
      ? 'ineligible:foreground-effect'
      : source,
    background: project.recipe.background.kind === 'image' ? 'ineligible:background-image' : 'eligible',
    monochrome: source,
  })
}

export function artifactVectorEligibility(
  eligibility: AndroidVectorEligibility,
): NonNullable<ArtifactResolutionContext['vectorEligibility']> {
  return Object.freeze({
    foreground: eligibility.foreground === 'eligible' ? 'eligible' : 'ineligible',
    background: eligibility.background === 'eligible' ? 'eligible' : 'ineligible',
    monochrome: eligibility.monochrome === 'eligible' ? 'eligible' : 'ineligible',
  })
}
