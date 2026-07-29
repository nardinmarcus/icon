import type { ProjectDocument } from '../../model/types'
import { resolveMacosCandidateRecipe } from '../../model/target-recipe'
import { createRenderProject } from '../../render/plan'
import { fixtureCatalog } from '../fixtures'
import type { MacosCandidateDeliveryPlan, MacosCandidateFixtureBundle } from './types'

export function resolveMacosCandidateDeliveryPlan(
  project: ProjectDocument,
): MacosCandidateDeliveryPlan {
  if (!project.enabledTargets.includes('macos')) {
    throw new Error('The macOS candidate must be explicitly enabled in the schema 10 project.')
  }
  const fixtures = fixtureCatalog.get('macos')
  if (fixtures.spec.platform !== 'macos') throw new Error('Expected macOS candidate fixture.')
  const macosFixtures = fixtures as MacosCandidateFixtureBundle
  const definitions = fixtureCatalog.resolveArtifacts('macos', 'mvp', { targetEnabled: true })
  const recipe = resolveMacosCandidateRecipe(project)
  const override = project.overrides.macos?.recipe
  const overrideFields = Object.freeze([
    ...(override?.background ? ['macos.recipe.background'] : []),
    ...Object.keys(override?.foreground ?? {}).sort().map((field) => `macos.recipe.foreground.${field}`),
  ])
  return Object.freeze({
    target: 'macos' as const,
    profile: 'mvp' as const,
    fixtures: macosFixtures,
    definitions,
    renderProject: createRenderProject(project.source, recipe),
    scope: Object.freeze({
      scope: 'appicon' as const,
      delivery: 'mvp' as const,
      overrideFields,
      recipe,
    }),
  })
}
