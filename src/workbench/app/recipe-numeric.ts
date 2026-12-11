import type { WorkbenchMessage } from '../../presentation/workbench-messages'

export type ForegroundNumericField = 'scale' | 'positionX' | 'positionY' | 'padding'
export type RecipeNumericField =
  | 'foreground-scale'
  | 'foreground-position-x'
  | 'foreground-position-y'
  | 'foreground-padding'
  | 'background-angle'
  | 'background-image-position-x'
  | 'background-image-position-y'
export const recipeNumericFieldLabels: Readonly<Record<RecipeNumericField, string>> = Object.freeze({
  'foreground-scale': 'Foreground scale',
  'foreground-position-x': 'Foreground position X',
  'foreground-position-y': 'Foreground position Y',
  'foreground-padding': 'Foreground padding',
  'background-angle': 'Background angle',
  'background-image-position-x': 'Background image X',
  'background-image-position-y': 'Background image Y',
})
export type RecipeNumericDraft = Readonly<{
  field: RecipeNumericField
  value: string
  error?: WorkbenchMessage
}>
