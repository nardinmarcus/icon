import { deepFreeze } from '../core/freeze'
import type {
  BackgroundRecipe,
  ImportedRaster,
  ProjectDocument,
  RecipeOverride,
  SharedRecipe,
  TargetRecipeContext,
} from './types'

const trimRecipeContexts: readonly TargetRecipeContext[] = Object.freeze([
  { target: 'android' },
  { target: 'android', subconfig: 'monochrome' },
  { target: 'android', subconfig: 'legacy' },
  { target: 'android', subconfig: 'play-store' },
  { target: 'ios' },
  { target: 'ios', appearance: 'dark' },
  { target: 'ios', appearance: 'tinted' },
  { target: 'web' },
  { target: 'web', subconfig: 'maskable' },
  { target: 'macos' },
  { target: 'windows-win32' },
])

function snapshotRasterReference(raster: ImportedRaster): ImportedRaster {
  return {
    ...raster,
    alphaBounds: raster.alphaBounds ? { ...raster.alphaBounds } : undefined,
  }
}

function snapshotBackground(background: BackgroundRecipe): BackgroundRecipe {
  switch (background.kind) {
    case 'solid':
      return { ...background, color: { ...background.color } }
    case 'linear-gradient':
      return {
        ...background,
        startColor: { ...background.startColor },
        endColor: { ...background.endColor },
      }
    case 'image':
      return { ...background, image: snapshotRasterReference(background.image) }
  }
}

function applyOverride(recipe: SharedRecipe, override: RecipeOverride | undefined): SharedRecipe {
  if (!override) return recipe
  return {
    background: override.background ?? recipe.background,
    foreground: override.foreground ? { ...recipe.foreground, ...override.foreground } : recipe.foreground,
  }
}

function contextualOverride(project: ProjectDocument, context: TargetRecipeContext): RecipeOverride | undefined {
  if (context.target === 'android') {
    const subconfigs = project.overrides.android?.subconfigs
    if (context.subconfig === 'monochrome') return subconfigs?.monochrome?.recipe
    if (context.subconfig === 'legacy') return subconfigs?.legacy?.recipe
    if (context.subconfig === 'play-store') return subconfigs?.playStore?.recipe
    return undefined
  }
  if (context.target === 'ios') {
    if (context.appearance === 'dark') return project.overrides.ios?.appearances?.dark?.recipe
    if (context.appearance === 'tinted') return project.overrides.ios?.appearances?.tinted?.recipe
    return undefined
  }
  if (context.target === 'web') {
    return context.subconfig === 'maskable' ? project.overrides.web?.subconfigs?.maskable?.recipe : undefined
  }
  return undefined
}

export function resolveTargetRecipe(project: ProjectDocument, context: TargetRecipeContext): SharedRecipe {
  const targetOverride = project.overrides[context.target]?.recipe
  const resolved = applyOverride(applyOverride(project.recipe, targetOverride), contextualOverride(project, context))
  const foreground = {
    ...resolved.foreground,
    ...(context.target === 'android' && context.subconfig === 'monochrome' ? { effect: 'none' as const } : {}),
  }
  return deepFreeze({
    background: snapshotBackground(resolved.background),
    foreground,
  })
}

export function resolveMacosCandidateRecipe(project: ProjectDocument): SharedRecipe {
  const resolved = applyOverride(project.recipe, project.overrides.macos?.recipe)
  return deepFreeze({
    background: snapshotBackground(resolved.background),
    foreground: { ...resolved.foreground },
  })
}

export function resolveWindowsWin32CandidateRecipe(project: ProjectDocument): SharedRecipe {
  const resolved = applyOverride(project.recipe, project.overrides['windows-win32']?.recipe)
  return deepFreeze({
    background: snapshotBackground(resolved.background),
    foreground: { ...resolved.foreground },
  })
}

export function projectUsesTrim(project: ProjectDocument): boolean {
  return trimRecipeContexts.some((context) => resolveTargetRecipe(project, context).foreground.trim)
    || resolveMacosCandidateRecipe(project).foreground.trim
    || resolveWindowsWin32CandidateRecipe(project).foreground.trim
}
