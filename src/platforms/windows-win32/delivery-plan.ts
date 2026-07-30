import type { ProjectDocument } from '../../model/types'
import { resolveWindowsWin32CandidateRecipe } from '../../model/target-recipe'
import { createRenderProject } from '../../render/plan'
import { fixtureCatalog } from '../fixtures'
import type { WindowsWin32CandidateDeliveryPlan, WindowsWin32CandidateFixtureBundle } from './types'

export function resolveWindowsWin32CandidateDeliveryPlan(
  project: ProjectDocument,
): WindowsWin32CandidateDeliveryPlan {
  if (!project.enabledTargets.includes('windows-win32')) {
    throw new Error('The Windows Win32 candidate must be explicitly enabled in the schema 10 project.')
  }
  const fixtures = fixtureCatalog.get('windows-win32')
  if (fixtures.spec.platform !== 'windows-win32') throw new Error('Expected Windows Win32 candidate fixture.')
  const windowsFixtures = fixtures as WindowsWin32CandidateFixtureBundle
  const definitions = fixtureCatalog.resolveArtifacts('windows-win32', 'mvp', { targetEnabled: true })
  const recipe = resolveWindowsWin32CandidateRecipe(project)
  const override = project.overrides['windows-win32']?.recipe
  const overrideFields = Object.freeze([
    ...(override?.background ? ['windows-win32.recipe.background'] : []),
    ...Object.keys(override?.foreground ?? {}).sort().map((field) => `windows-win32.recipe.foreground.${field}`),
  ])
  return Object.freeze({
    target: 'windows-win32' as const,
    profile: 'mvp' as const,
    fixtures: windowsFixtures,
    definitions,
    renderProject: createRenderProject(project.source, recipe),
    scope: Object.freeze({
      scope: 'win32-application-icon' as const,
      delivery: 'mvp' as const,
      overrideFields,
      recipe,
    }),
  })
}
