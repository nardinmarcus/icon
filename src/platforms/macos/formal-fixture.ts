import artifactsData from '../../../fixtures/artifact-contracts/macos-delivery-mvp.v1.json'
import specData from '../../../fixtures/platform-specs/macos-appicon-delivery.v1.json'
import {
  createFixtureBundle,
  verifyFixtureBundleIntegrity,
} from '../fixtures/catalog'
import type { ProjectDocument } from '../../model/types'
import { resolveMacosCandidateRecipe } from '../../model/target-recipe'
import { createRenderProject } from '../../render/plan'
import type { MacosDeliveryPlan, MacosFormalFixtureBundle } from './types'

export const formalMacosFixture = createFixtureBundle(specData, artifactsData) as MacosFormalFixtureBundle

export async function verifyFormalMacosFixtureIntegrity(): Promise<Readonly<{ valid: boolean }>> {
  const integrity = await verifyFixtureBundleIntegrity(formalMacosFixture)
  return Object.freeze({ valid: integrity.spec.valid && integrity.artifacts.valid })
}

export function resolveMacosDeliveryPlan(project: ProjectDocument): MacosDeliveryPlan {
  if (!project.enabledTargets.includes('macos')) {
    throw new Error('The formal macOS delivery must be explicitly enabled in the project.')
  }
  const profile = formalMacosFixture.artifacts.deliveryProfiles.mvp
  if (!profile) throw new Error('Missing formal macOS MVP delivery profile.')
  const profileIds = new Set(profile.artifactIds)
  const definitions = formalMacosFixture.artifacts.artifacts.filter((artifact) => (
    profileIds.has(artifact.artifactId) && artifact.requiredWhen.kind === 'target-enabled'
  ))
  const recipe = resolveMacosCandidateRecipe(project)
  const override = project.overrides.macos?.recipe
  const overrideFields = Object.freeze([
    ...(override?.background ? ['macos.recipe.background'] : []),
    ...Object.keys(override?.foreground ?? {}).sort().map((field) => `macos.recipe.foreground.${field}`),
  ])
  return Object.freeze({
    target: 'macos' as const,
    profile: 'mvp' as const,
    fixtures: formalMacosFixture,
    definitions: Object.freeze(definitions),
    renderProject: createRenderProject(project.source, recipe),
    scope: Object.freeze({
      scope: 'appicon' as const,
      delivery: 'mvp' as const,
      overrideFields,
      recipe,
    }),
  })
}
