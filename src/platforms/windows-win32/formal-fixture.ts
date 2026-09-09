import artifactsData from '../../../fixtures/artifact-contracts/windows-win32-delivery-mvp.v1.json'
import specData from '../../../fixtures/platform-specs/windows-win32-delivery.v1.json'
import type { ProjectDocument } from '../../model/types'
import { resolveWindowsWin32CandidateRecipe } from '../../model/target-recipe'
import { createRenderProject } from '../../render/plan'
import { createFixtureBundle, verifyFixtureBundleIntegrity } from '../fixtures/catalog'
import type {
  WindowsWin32DeliveryFixtureBundle,
  WindowsWin32DeliveryPlan,
} from './types'

export const formalWindowsWin32Fixture = createFixtureBundle(specData, artifactsData) as WindowsWin32DeliveryFixtureBundle

export async function verifyFormalWindowsWin32FixtureIntegrity(): Promise<Readonly<{ valid: boolean }>> {
  const integrity = await verifyFixtureBundleIntegrity(formalWindowsWin32Fixture)
  return Object.freeze({ valid: integrity.spec.valid && integrity.artifacts.valid })
}

export function resolveWindowsWin32DeliveryPlan(project: ProjectDocument): WindowsWin32DeliveryPlan {
  if (!project.enabledTargets.includes('windows-win32')) {
    throw new Error('The formal Windows Win32 delivery must be explicitly enabled in the project.')
  }
  const profile = formalWindowsWin32Fixture.artifacts.deliveryProfiles.mvp
  if (!profile) throw new Error('Missing formal Windows Win32 MVP delivery profile.')
  const profileIds = new Set(profile.artifactIds)
  const definitions = formalWindowsWin32Fixture.artifacts.artifacts.filter((artifact) => (
    profileIds.has(artifact.artifactId) && artifact.requiredWhen.kind === 'target-enabled'
  ))
  const recipe = resolveWindowsWin32CandidateRecipe(project)
  const override = project.overrides['windows-win32']?.recipe
  const overrideFields = Object.freeze([
    ...(override?.background ? ['windows-win32.recipe.background'] : []),
    ...Object.keys(override?.foreground ?? {}).sort().map((field) => `windows-win32.recipe.foreground.${field}`),
  ])
  return Object.freeze({
    target: 'windows-win32' as const,
    profile: 'mvp' as const,
    fixtures: formalWindowsWin32Fixture,
    definitions: Object.freeze(definitions),
    renderProject: createRenderProject(project.source, recipe),
    scope: Object.freeze({
      scope: 'win32-application-icon' as const,
      delivery: 'mvp' as const,
      overrideFields,
      recipe,
    }),
  })
}
