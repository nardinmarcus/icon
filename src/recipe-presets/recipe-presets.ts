import { deepFreeze } from '../core/freeze'
import { commitProject, type ProjectHistory } from '../history/project-history'
import type { Color, ProjectDocument, SharedRecipe } from '../model/types'
import { resolveGovernedRecipePreset, type RecipePreset } from './catalog'

const recipeDiffFields = [
  'background.kind',
  'background.color.red',
  'background.color.green',
  'background.color.blue',
  'background.color.alpha',
  'background.startColor.red',
  'background.startColor.green',
  'background.startColor.blue',
  'background.startColor.alpha',
  'background.endColor.red',
  'background.endColor.green',
  'background.endColor.blue',
  'background.endColor.alpha',
  'background.angleDegrees',
  'foreground.scale',
  'foreground.positionX',
  'foreground.positionY',
  'foreground.padding',
  'foreground.trim',
  'foreground.effect',
] as const

export type RecipePresetDiffField = (typeof recipeDiffFields)[number]
export type RecipePresetDiffValue = string | number | boolean | null
export type RecipePresetDiff = Readonly<{
  field: RecipePresetDiffField
  before: RecipePresetDiffValue
  after: RecipePresetDiffValue
}>

type PresentRecipeValue = Exclude<RecipePresetDiffValue, null>
type FlattenedRecipe = Partial<Record<RecipePresetDiffField, PresentRecipeValue>>

function flattenColor(
  values: FlattenedRecipe,
  prefix: 'background.color' | 'background.startColor' | 'background.endColor',
  color: Color,
): void {
  values[`${prefix}.red`] = color.red
  values[`${prefix}.green`] = color.green
  values[`${prefix}.blue`] = color.blue
  values[`${prefix}.alpha`] = color.alpha
}

function flattenRecipe(recipe: SharedRecipe): FlattenedRecipe {
  const values: FlattenedRecipe = {
    'background.kind': recipe.background.kind,
    'foreground.scale': recipe.foreground.scale,
    'foreground.positionX': recipe.foreground.positionX,
    'foreground.positionY': recipe.foreground.positionY,
    'foreground.padding': recipe.foreground.padding,
    'foreground.trim': recipe.foreground.trim,
    'foreground.effect': recipe.foreground.effect,
  }
  if (recipe.background.kind === 'solid') {
    flattenColor(values, 'background.color', recipe.background.color)
  } else if (recipe.background.kind === 'linear-gradient') {
    flattenColor(values, 'background.startColor', recipe.background.startColor)
    flattenColor(values, 'background.endColor', recipe.background.endColor)
    values['background.angleDegrees'] = recipe.background.angleDegrees
  }
  return values
}

function cloneColor(color: Color): Color {
  return { ...color }
}

function clonePresetRecipe(preset: RecipePreset): SharedRecipe {
  const background = preset.recipe.background.kind === 'solid'
    ? { ...preset.recipe.background, color: cloneColor(preset.recipe.background.color) }
    : {
        ...preset.recipe.background,
        startColor: cloneColor(preset.recipe.background.startColor),
        endColor: cloneColor(preset.recipe.background.endColor),
      }
  return {
    background,
    foreground: { ...preset.recipe.foreground },
  }
}

export function diffRecipePreset(
  recipe: SharedRecipe,
  input: RecipePreset,
): readonly RecipePresetDiff[] {
  const preset = resolveGovernedRecipePreset(input)
  const before = flattenRecipe(recipe)
  const after = flattenRecipe(preset.recipe)
  return deepFreeze(recipeDiffFields.flatMap((field) => {
    const previous = before[field] ?? null
    const next = after[field] ?? null
    return Object.is(previous, next) ? [] : [{ field, before: previous, after: next }]
  }))
}

export function applyRecipePreset(
  project: ProjectDocument,
  input: RecipePreset,
): ProjectDocument {
  const preset = resolveGovernedRecipePreset(input)
  return deepFreeze({
    ...project,
    recipe: clonePresetRecipe(preset),
    appliedRecipePreset: {
      presetId: preset.id,
      presetVersion: preset.version,
      presetFingerprint: preset.fingerprint,
    },
  })
}

export function applyRecipePresetToHistory(
  history: ProjectHistory,
  input: RecipePreset,
): ProjectHistory {
  return commitProject(history, applyRecipePreset(history.present, input))
}
