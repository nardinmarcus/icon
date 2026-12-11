import { resolveTargetRecipe } from '../model/target-recipe'
import { supportedTargets } from '../platforms/supported-targets'
import type {
  AndroidLegacyShape,
  AndroidTargetOverrides,
  BackgroundRecipe,
  Color,
  ForegroundRecipe,
  IosTargetOverrides,
  MacosTargetOverrides,
  ProjectDocument,
  RecipeOverride,
  SharedRecipe,
  Target,
  TargetOverrides,
  TargetRecipeContext,
  WebTargetOverrides,
  WindowsWin32TargetOverrides,
} from '../model/types'

export type TargetScope =
  | 'adaptive'
  | 'any'
  | 'base'
  | 'dark'
  | 'monochrome'
  | 'legacy'
  | 'play-store'
  | 'tinted'
  | 'maskable'
  | 'appicon'
  | 'win32-appicon'

export type IosAppearance = 'dark' | 'tinted'

type RecipeIntent = 'foreground' | 'background'
export type RecipeIntentState = 'Shared' | 'Customized'

export type TargetRecipeInspection = Readonly<{
  context: TargetRecipeContext
  recipe: SharedRecipe
  customized: Readonly<{
    background: boolean
    foreground: readonly (keyof ForegroundRecipe)[]
  }>
  intents: Readonly<Record<RecipeIntent, Readonly<{
    state: RecipeIntentState
    ownerScope?: TargetScope
  }>>>
  targetOverrideCount: number
  scopeOverrideCount: number
  iosAppearance?: Readonly<{
    id: IosAppearance
    configured: boolean
    enabled: boolean
  }>
  androidLegacyShape?: AndroidLegacyShape
}>

export type TargetRecipeSummary = Readonly<{
  totalOverrideFields: number
  customScopeCount: number
  targetOverrideFields: Readonly<Record<Target, number>>
}>

export type TargetScopeCatalog = Readonly<{
  defaultScope: TargetScope
  scopes: readonly TargetScope[]
}>

export type TargetRecipeUpdate = Readonly<
  | {
      type: 'apply-recipe'
      target: Target
      scope: TargetScope
      recipe: SharedRecipe
    }
  | {
      type: 'reset-scope'
      target: Target
      scope: TargetScope
    }
  | {
      type: 'reset-target'
      target: Target
    }
  | {
      type: 'set-ios-appearance'
      appearance: IosAppearance
      enabled: boolean
    }
  | {
      type: 'set-android-legacy-shape'
      shape: AndroidLegacyShape
    }
>

export type TargetRecipeEditor = Readonly<{
  scopeCatalogFor(target: Target): TargetScopeCatalog
  inspect(project: ProjectDocument, target: Target, scope: TargetScope): TargetRecipeInspection
  summarize(project: ProjectDocument | undefined): TargetRecipeSummary
  update(project: ProjectDocument, update: TargetRecipeUpdate): ProjectDocument
}>

type TargetRecipeEditorOptions = Readonly<{
  defaultAndroidLegacyShape: AndroidLegacyShape
}>

const scopesByTarget: Readonly<Record<Target, readonly TargetScope[]>> = Object.freeze({
  android: Object.freeze(['adaptive', 'monochrome', 'legacy', 'play-store'] as const),
  ios: Object.freeze(['any', 'dark', 'tinted'] as const),
  web: Object.freeze(['base', 'maskable'] as const),
  macos: Object.freeze(['appicon'] as const),
  'windows-win32': Object.freeze(['win32-appicon'] as const),
})

const defaultScopeByTarget: Readonly<Record<Target, TargetScope>> = Object.freeze({
  android: 'adaptive',
  ios: 'any',
  web: 'base',
  macos: 'appicon',
  'windows-win32': 'win32-appicon',
})

const scopeCatalogByTarget = Object.freeze(Object.fromEntries(
  supportedTargets.map(({ id }) => [
    id,
    Object.freeze({
      defaultScope: defaultScopeByTarget[id],
      scopes: scopesByTarget[id],
    }),
  ]),
)) as Readonly<Record<Target, TargetScopeCatalog>>

function contextFor(target: Target, scope: TargetScope): TargetRecipeContext {
  if (target === 'android') {
    if (scope === 'monochrome') return { target, subconfig: 'monochrome' }
    if (scope === 'legacy') return { target, subconfig: 'legacy' }
    if (scope === 'play-store') return { target, subconfig: 'play-store' }
    return { target }
  }
  if (target === 'ios') {
    if (scope === 'dark') return { target, appearance: 'dark' }
    if (scope === 'tinted') return { target, appearance: 'tinted' }
    return { target }
  }
  if (target === 'web') return scope === 'maskable' ? { target, subconfig: 'maskable' } : { target }
  if (target === 'macos') return { target: 'macos' }
  return { target: 'windows-win32' }
}

function iosAppearanceFor(scope: TargetScope): IosAppearance | undefined {
  return scope === 'dark' || scope === 'tinted' ? scope : undefined
}

function directOverride(project: ProjectDocument, context: TargetRecipeContext): RecipeOverride | undefined {
  if (context.target === 'android') {
    if (context.subconfig === 'monochrome') return project.overrides.android?.subconfigs?.monochrome?.recipe
    if (context.subconfig === 'legacy') return project.overrides.android?.subconfigs?.legacy?.recipe
    if (context.subconfig === 'play-store') return project.overrides.android?.subconfigs?.playStore?.recipe
    return project.overrides.android?.recipe
  }
  if (context.target === 'web') {
    return context.subconfig === 'maskable'
      ? project.overrides.web?.subconfigs?.maskable?.recipe
      : project.overrides.web?.recipe
  }
  if (context.target === 'macos') return project.overrides.macos?.recipe
  if (context.target === 'windows-win32') return project.overrides['windows-win32']?.recipe
  if (context.appearance === 'dark') return project.overrides.ios?.appearances?.dark?.recipe
  if (context.appearance === 'tinted') return project.overrides.ios?.appearances?.tinted?.recipe
  return project.overrides.ios?.recipe
}

function customizesIntent(override: RecipeOverride | undefined, intent: RecipeIntent): boolean {
  return intent === 'foreground'
    ? Object.keys(override?.foreground ?? {}).length > 0
    : override?.background !== undefined
}

function sameColor(left: Color, right: Color): boolean {
  return left.red === right.red
    && left.green === right.green
    && left.blue === right.blue
    && left.alpha === right.alpha
}

function sameBackground(left: BackgroundRecipe, right: BackgroundRecipe): boolean {
  if (left.kind !== right.kind) return false
  if (left.kind === 'solid' && right.kind === 'solid') return sameColor(left.color, right.color)
  if (left.kind === 'linear-gradient' && right.kind === 'linear-gradient') {
    return sameColor(left.startColor, right.startColor)
      && sameColor(left.endColor, right.endColor)
      && left.angleDegrees === right.angleDegrees
  }
  if (left.kind === 'image' && right.kind === 'image') {
    return left.image.sha256 === right.image.sha256
      && left.fit === right.fit
      && left.positionX === right.positionX
      && left.positionY === right.positionY
  }
  return false
}

function sameForeground(left: ForegroundRecipe, right: ForegroundRecipe): boolean {
  return left.scale === right.scale
    && left.positionX === right.positionX
    && left.positionY === right.positionY
    && left.padding === right.padding
    && left.trim === right.trim
    && left.effect === right.effect
}

function overrideForRecipe(
  recipe: SharedRecipe,
  parent: SharedRecipe,
  context: TargetRecipeContext,
): RecipeOverride {
  const allowBackground = context.target !== 'android' || context.subconfig !== 'monochrome'
  const scalePositionOnly = (context.target === 'android' && context.subconfig === 'play-store')
    || (context.target === 'web' && context.subconfig === 'maskable')
  const allowPaddingAndTrim = !scalePositionOnly
  const allowEffect = !(
    (context.target === 'android' && (context.subconfig === 'monochrome' || context.subconfig === 'play-store'))
    || (context.target === 'web' && context.subconfig === 'maskable')
  )
  const foreground = {
    ...(recipe.foreground.scale !== parent.foreground.scale ? { scale: recipe.foreground.scale } : {}),
    ...(recipe.foreground.positionX !== parent.foreground.positionX ? { positionX: recipe.foreground.positionX } : {}),
    ...(recipe.foreground.positionY !== parent.foreground.positionY ? { positionY: recipe.foreground.positionY } : {}),
    ...(allowPaddingAndTrim && recipe.foreground.padding !== parent.foreground.padding
      ? { padding: recipe.foreground.padding }
      : {}),
    ...(allowPaddingAndTrim && recipe.foreground.trim !== parent.foreground.trim
      ? { trim: recipe.foreground.trim }
      : {}),
    ...(allowEffect && recipe.foreground.effect !== parent.foreground.effect
      ? { effect: recipe.foreground.effect }
      : {}),
  }
  return {
    ...(allowBackground && !sameBackground(recipe.background, parent.background)
      ? { background: recipe.background }
      : {}),
    ...(Object.keys(foreground).length > 0 ? { foreground } : {}),
  }
}

function replaceTargetOverride(
  overrides: TargetOverrides,
  target: Target,
  next: AndroidTargetOverrides | IosTargetOverrides | MacosTargetOverrides | WebTargetOverrides | WindowsWin32TargetOverrides | undefined,
): TargetOverrides {
  return {
    ...(target === 'android'
      ? next && Object.keys(next).length > 0 ? { android: next as AndroidTargetOverrides } : {}
      : overrides.android ? { android: overrides.android } : {}),
    ...(target === 'ios'
      ? next && Object.keys(next).length > 0 ? { ios: next as IosTargetOverrides } : {}
      : overrides.ios ? { ios: overrides.ios } : {}),
    ...(target === 'web'
      ? next && Object.keys(next).length > 0 ? { web: next as WebTargetOverrides } : {}
      : overrides.web ? { web: overrides.web } : {}),
    ...(target === 'macos'
      ? next && Object.keys(next).length > 0 ? { macos: next as MacosTargetOverrides } : {}
      : overrides.macos ? { macos: overrides.macos } : {}),
    ...(target === 'windows-win32'
      ? next && Object.keys(next).length > 0 ? { 'windows-win32': next as WindowsWin32TargetOverrides } : {}
      : overrides['windows-win32'] ? { 'windows-win32': overrides['windows-win32'] } : {}),
  }
}

function applyRecipe(
  project: ProjectDocument,
  context: TargetRecipeContext,
  recipe: SharedRecipe,
  defaultAndroidLegacyShape: AndroidLegacyShape,
): ProjectDocument {
  const contextual = (context.target === 'android' && context.subconfig !== undefined)
    || (context.target === 'ios' && context.appearance !== undefined)
    || (context.target === 'web' && context.subconfig === 'maskable')
  const parent = contextual
    ? resolveTargetRecipe(project, { target: context.target } as TargetRecipeContext)
    : project.recipe
  const override = overrideForRecipe(recipe, parent, context)
  const hasOverride = Object.keys(override).length > 0

  if (context.target === 'android') {
    const current = project.overrides.android
    if (context.subconfig === 'monochrome') {
      const subconfigs = {
        ...(hasOverride ? { monochrome: { recipe: override } } : {}),
        ...(current?.subconfigs?.legacy ? { legacy: current.subconfigs.legacy } : {}),
        ...(current?.subconfigs?.playStore ? { playStore: current.subconfigs.playStore } : {}),
      }
      const next: AndroidTargetOverrides = {
        ...(current?.recipe ? { recipe: current.recipe } : {}),
        ...(Object.keys(subconfigs).length > 0 ? { subconfigs } : {}),
      }
      return { ...project, overrides: replaceTargetOverride(project.overrides, 'android', next) }
    }
    if (context.subconfig === 'legacy') {
      const currentLegacy = current?.subconfigs?.legacy
      const customShape = currentLegacy?.shape !== undefined
        && currentLegacy.shape !== defaultAndroidLegacyShape
        ? currentLegacy.shape
        : undefined
      const keepLegacy = hasOverride || customShape !== undefined
      const subconfigs = {
        ...(current?.subconfigs?.monochrome ? { monochrome: current.subconfigs.monochrome } : {}),
        ...(keepLegacy
          ? {
              legacy: {
                ...(customShape ? { shape: customShape } : {}),
                recipe: override,
              },
            }
          : {}),
        ...(current?.subconfigs?.playStore ? { playStore: current.subconfigs.playStore } : {}),
      }
      const next: AndroidTargetOverrides = {
        ...(current?.recipe ? { recipe: current.recipe } : {}),
        ...(Object.keys(subconfigs).length > 0 ? { subconfigs } : {}),
      }
      return { ...project, overrides: replaceTargetOverride(project.overrides, 'android', next) }
    }
    if (context.subconfig === 'play-store') {
      const subconfigs = {
        ...(current?.subconfigs?.monochrome ? { monochrome: current.subconfigs.monochrome } : {}),
        ...(current?.subconfigs?.legacy ? { legacy: current.subconfigs.legacy } : {}),
        ...(hasOverride ? { playStore: { recipe: override } } : {}),
      }
      const next: AndroidTargetOverrides = {
        ...(current?.recipe ? { recipe: current.recipe } : {}),
        ...(Object.keys(subconfigs).length > 0 ? { subconfigs } : {}),
      }
      return { ...project, overrides: replaceTargetOverride(project.overrides, 'android', next) }
    }
    const next: AndroidTargetOverrides = {
      ...(hasOverride ? { recipe: override } : {}),
      ...(current?.subconfigs ? { subconfigs: current.subconfigs } : {}),
    }
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'android', next) }
  }

  if (context.target === 'web') {
    const current = project.overrides.web
    if (context.subconfig === 'maskable') {
      const subconfigs = hasOverride ? { maskable: { recipe: override } } : undefined
      const next: WebTargetOverrides = {
        ...(current?.recipe ? { recipe: current.recipe } : {}),
        ...(subconfigs ? { subconfigs } : {}),
      }
      return { ...project, overrides: replaceTargetOverride(project.overrides, 'web', next) }
    }
    const next: WebTargetOverrides = {
      ...(hasOverride ? { recipe: override } : {}),
      ...(current?.subconfigs ? { subconfigs: current.subconfigs } : {}),
    }
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'web', next) }
  }

  if (context.target === 'macos') {
    const next: MacosTargetOverrides = hasOverride ? { recipe: override } : {}
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'macos', next) }
  }

  if (context.target === 'windows-win32') {
    const next: WindowsWin32TargetOverrides = hasOverride ? { recipe: override } : {}
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'windows-win32', next) }
  }

  const current = project.overrides.ios
  if (context.appearance) {
    const appearances = {
      ...(context.appearance === 'dark'
        ? { dark: { enabled: true, recipe: override } }
        : current?.appearances?.dark ? { dark: current.appearances.dark } : {}),
      ...(context.appearance === 'tinted'
        ? { tinted: { enabled: true, recipe: override } }
        : current?.appearances?.tinted ? { tinted: current.appearances.tinted } : {}),
    }
    const next: IosTargetOverrides = {
      ...(current?.recipe ? { recipe: current.recipe } : {}),
      appearances,
    }
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'ios', next) }
  }
  const next: IosTargetOverrides = {
    ...(hasOverride ? { recipe: override } : {}),
    ...(current?.appearances ? { appearances: current.appearances } : {}),
  }
  return { ...project, overrides: replaceTargetOverride(project.overrides, 'ios', next) }
}

function resetScope(project: ProjectDocument, context: TargetRecipeContext): ProjectDocument {
  if (context.target === 'android') {
    const current = project.overrides.android
    const subconfigs = {
      ...(context.subconfig !== 'monochrome' && current?.subconfigs?.monochrome
        ? { monochrome: current.subconfigs.monochrome }
        : {}),
      ...(context.subconfig !== 'legacy' && current?.subconfigs?.legacy
        ? { legacy: current.subconfigs.legacy }
        : {}),
      ...(context.subconfig !== 'play-store' && current?.subconfigs?.playStore
        ? { playStore: current.subconfigs.playStore }
        : {}),
    }
    const next: AndroidTargetOverrides = {
      ...(context.subconfig !== undefined && current?.recipe ? { recipe: current.recipe } : {}),
      ...(Object.keys(subconfigs).length > 0 ? { subconfigs } : {}),
    }
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'android', next) }
  }
  if (context.target === 'web') {
    const current = project.overrides.web
    const next: WebTargetOverrides = {
      ...(context.subconfig === 'maskable' && current?.recipe ? { recipe: current.recipe } : {}),
      ...(context.subconfig !== 'maskable' && current?.subconfigs ? { subconfigs: current.subconfigs } : {}),
    }
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'web', next) }
  }
  if (context.target === 'macos') {
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'macos', undefined) }
  }
  if (context.target === 'windows-win32') {
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'windows-win32', undefined) }
  }
  const current = project.overrides.ios
  if (context.appearance) {
    const appearances = {
      ...(context.appearance !== 'dark' && current?.appearances?.dark
        ? { dark: current.appearances.dark }
        : {}),
      ...(context.appearance !== 'tinted' && current?.appearances?.tinted
        ? { tinted: current.appearances.tinted }
        : {}),
    }
    const next: IosTargetOverrides = {
      ...(current?.recipe ? { recipe: current.recipe } : {}),
      ...(Object.keys(appearances).length > 0 ? { appearances } : {}),
    }
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'ios', next) }
  }
  const next: IosTargetOverrides = {
    ...(current?.appearances ? { appearances: current.appearances } : {}),
  }
  return { ...project, overrides: replaceTargetOverride(project.overrides, 'ios', next) }
}

function recipeOverrideCount(override: RecipeOverride | undefined): number {
  if (!override) return 0
  return (override.background ? 1 : 0) + Object.keys(override.foreground ?? {}).length
}

export function createTargetRecipeEditor(options: TargetRecipeEditorOptions): TargetRecipeEditor {
  // ProjectDocument is an immutable snapshot, so identity-keyed projections
  // remain valid and avoid repeating recipe resolution during React renders.
  const inspectionCache = new WeakMap<ProjectDocument, Map<string, TargetRecipeInspection>>()
  const summaryCache = new WeakMap<ProjectDocument, TargetRecipeSummary>()

  function targetOverrideCount(project: ProjectDocument | undefined, target: Target): number {
    if (!project) return 0
    if (target === 'android') {
      const override = project.overrides.android
      const legacy = override?.subconfigs?.legacy
      return recipeOverrideCount(override?.recipe)
        + recipeOverrideCount(override?.subconfigs?.monochrome?.recipe)
        + recipeOverrideCount(legacy?.recipe)
        + (legacy?.shape !== undefined && legacy.shape !== options.defaultAndroidLegacyShape ? 1 : 0)
        + recipeOverrideCount(override?.subconfigs?.playStore?.recipe)
    }
    if (target === 'ios') {
      const override = project.overrides.ios
      return recipeOverrideCount(override?.recipe)
        + recipeOverrideCount(override?.appearances?.dark?.recipe)
        + (override?.appearances?.dark ? 1 : 0)
        + recipeOverrideCount(override?.appearances?.tinted?.recipe)
        + (override?.appearances?.tinted ? 1 : 0)
    }
    if (target === 'macos') return recipeOverrideCount(project.overrides.macos?.recipe)
    if (target === 'windows-win32') return recipeOverrideCount(project.overrides['windows-win32']?.recipe)
    const override = project.overrides.web
    return recipeOverrideCount(override?.recipe) + recipeOverrideCount(override?.subconfigs?.maskable?.recipe)
  }

  function scopeOverrideCount(project: ProjectDocument, target: Target, scope: TargetScope): number {
    if (target === 'android') {
      const override = project.overrides.android
      if (scope === 'monochrome') return recipeOverrideCount(override?.subconfigs?.monochrome?.recipe)
      if (scope === 'legacy') {
        const legacy = override?.subconfigs?.legacy
        return recipeOverrideCount(legacy?.recipe)
          + (legacy?.shape !== undefined && legacy.shape !== options.defaultAndroidLegacyShape ? 1 : 0)
      }
      if (scope === 'play-store') return recipeOverrideCount(override?.subconfigs?.playStore?.recipe)
      return recipeOverrideCount(override?.recipe)
    }
    if (target === 'web') {
      return scope === 'maskable'
        ? recipeOverrideCount(project.overrides.web?.subconfigs?.maskable?.recipe)
        : recipeOverrideCount(project.overrides.web?.recipe)
    }
    if (target === 'macos') return recipeOverrideCount(project.overrides.macos?.recipe)
    if (target === 'windows-win32') return recipeOverrideCount(project.overrides['windows-win32']?.recipe)
    const appearance = iosAppearanceFor(scope)
    if (appearance) {
      const node = project.overrides.ios?.appearances?.[appearance]
      return node ? 1 + recipeOverrideCount(node.recipe) : 0
    }
    return recipeOverrideCount(project.overrides.ios?.recipe)
  }

  function customScopeCount(project: ProjectDocument | undefined): number {
    if (!project) return 0
    return [
      recipeOverrideCount(project.overrides.android?.recipe),
      recipeOverrideCount(project.overrides.android?.subconfigs?.monochrome?.recipe),
      project.overrides.android?.subconfigs?.legacy ? 1 : 0,
      recipeOverrideCount(project.overrides.android?.subconfigs?.playStore?.recipe),
      recipeOverrideCount(project.overrides.ios?.recipe),
      project.overrides.ios?.appearances?.dark ? 1 : 0,
      project.overrides.ios?.appearances?.tinted ? 1 : 0,
      recipeOverrideCount(project.overrides.web?.recipe),
      recipeOverrideCount(project.overrides.web?.subconfigs?.maskable?.recipe),
      recipeOverrideCount(project.overrides.macos?.recipe),
      recipeOverrideCount(project.overrides['windows-win32']?.recipe),
    ].filter((count) => count > 0).length
  }

  function ownerScope(
    project: ProjectDocument,
    target: Target,
    scope: TargetScope,
    intent: RecipeIntent,
    state: RecipeIntentState,
  ): TargetScope | undefined {
    if (state === 'Shared') return undefined
    const baseScope = defaultScopeByTarget[target]
    if (
      scope !== baseScope
      && customizesIntent(directOverride(project, contextFor(target, scope)), intent)
    ) return scope
    return baseScope
  }

  function inspect(project: ProjectDocument, target: Target, scope: TargetScope): TargetRecipeInspection {
    let projectInspections = inspectionCache.get(project)
    if (!projectInspections) {
      projectInspections = new Map()
      inspectionCache.set(project, projectInspections)
    }
    const cacheKey = `${target}:${scope}`
    const cached = projectInspections.get(cacheKey)
    if (cached) return cached

    const context = contextFor(target, scope)
    const recipe = resolveTargetRecipe(project, context)
    const sharedRecipe = resolveTargetRecipe({ ...project, overrides: {} }, context)
    const override = directOverride(project, context)
    const foregroundState = sameForeground(recipe.foreground, sharedRecipe.foreground) ? 'Shared' : 'Customized'
    const backgroundState = sameBackground(recipe.background, sharedRecipe.background) ? 'Shared' : 'Customized'
    const foregroundOwnerScope = ownerScope(project, target, scope, 'foreground', foregroundState)
    const backgroundOwnerScope = ownerScope(project, target, scope, 'background', backgroundState)
    const appearance = target === 'ios' ? iosAppearanceFor(scope) : undefined
    const appearanceNode = appearance ? project.overrides.ios?.appearances?.[appearance] : undefined

    const inspection: TargetRecipeInspection = Object.freeze({
      context,
      recipe,
      customized: Object.freeze({
        background: override?.background !== undefined,
        foreground: Object.freeze(Object.keys(override?.foreground ?? {}) as (keyof ForegroundRecipe)[]),
      }),
      intents: Object.freeze({
        foreground: Object.freeze({
          state: foregroundState,
          ...(foregroundOwnerScope !== undefined
            ? { ownerScope: foregroundOwnerScope }
            : {}),
        }),
        background: Object.freeze({
          state: backgroundState,
          ...(backgroundOwnerScope !== undefined
            ? { ownerScope: backgroundOwnerScope }
            : {}),
        }),
      }),
      targetOverrideCount: targetOverrideCount(project, target),
      scopeOverrideCount: scopeOverrideCount(project, target, scope),
      ...(appearance
        ? {
            iosAppearance: Object.freeze({
              id: appearance,
              configured: appearanceNode !== undefined,
              enabled: appearanceNode?.enabled ?? false,
            }),
          }
        : {}),
      ...(target === 'android' && scope === 'legacy'
        ? { androidLegacyShape: project.overrides.android?.subconfigs?.legacy?.shape ?? options.defaultAndroidLegacyShape }
        : {}),
    })
    projectInspections.set(cacheKey, inspection)
    return inspection
  }

  function summarize(project: ProjectDocument | undefined): TargetRecipeSummary {
    const cached = project ? summaryCache.get(project) : undefined
    if (cached) return cached
    const targetOverrideFields = Object.freeze(Object.fromEntries(
      supportedTargets.map(({ id }) => [id, targetOverrideCount(project, id)]),
    )) as Readonly<Record<Target, number>>
    const summary: TargetRecipeSummary = Object.freeze({
      totalOverrideFields: Object.values(targetOverrideFields).reduce((total, count) => total + count, 0),
      customScopeCount: customScopeCount(project),
      targetOverrideFields,
    })
    if (project) summaryCache.set(project, summary)
    return summary
  }

  function setIosAppearance(
    project: ProjectDocument,
    appearance: IosAppearance,
    enabled: boolean,
  ): ProjectDocument {
    const current = project.overrides.ios
    const currentAppearance = current?.appearances?.[appearance]
    if (currentAppearance?.enabled === enabled) return project
    const appearances = {
      ...(appearance === 'dark'
        ? { dark: { enabled, recipe: currentAppearance?.recipe ?? {} } }
        : current?.appearances?.dark ? { dark: current.appearances.dark } : {}),
      ...(appearance === 'tinted'
        ? { tinted: { enabled, recipe: currentAppearance?.recipe ?? {} } }
        : current?.appearances?.tinted ? { tinted: current.appearances.tinted } : {}),
    }
    const next: IosTargetOverrides = {
      ...(current?.recipe ? { recipe: current.recipe } : {}),
      appearances,
    }
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'ios', next) }
  }

  function setAndroidLegacyShape(project: ProjectDocument, shape: AndroidLegacyShape): ProjectDocument {
    const android = project.overrides.android
    const currentLegacy = android?.subconfigs?.legacy
    const currentShape = currentLegacy?.shape ?? options.defaultAndroidLegacyShape
    if (shape === currentShape) return project
    const recipe = currentLegacy?.recipe ?? {}
    const keepLegacy = shape !== options.defaultAndroidLegacyShape || recipeOverrideCount(recipe) > 0
    const subconfigs = {
      ...(android?.subconfigs?.monochrome ? { monochrome: android.subconfigs.monochrome } : {}),
      ...(keepLegacy
        ? { legacy: { ...(shape !== options.defaultAndroidLegacyShape ? { shape } : {}), recipe } }
        : {}),
      ...(android?.subconfigs?.playStore ? { playStore: android.subconfigs.playStore } : {}),
    }
    const next: AndroidTargetOverrides = {
      ...(android?.recipe ? { recipe: android.recipe } : {}),
      ...(Object.keys(subconfigs).length > 0 ? { subconfigs } : {}),
    }
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'android', next) }
  }

  function update(project: ProjectDocument, command: TargetRecipeUpdate): ProjectDocument {
    switch (command.type) {
      case 'apply-recipe':
        return applyRecipe(
          project,
          contextFor(command.target, command.scope),
          command.recipe,
          options.defaultAndroidLegacyShape,
        )
      case 'reset-scope':
        return resetScope(project, contextFor(command.target, command.scope))
      case 'reset-target':
        return { ...project, overrides: replaceTargetOverride(project.overrides, command.target, undefined) }
      case 'set-ios-appearance':
        return setIosAppearance(project, command.appearance, command.enabled)
      case 'set-android-legacy-shape':
        return setAndroidLegacyShape(project, command.shape)
    }
  }

  return Object.freeze({
    scopeCatalogFor: (target: Target) => scopeCatalogByTarget[target],
    inspect,
    summarize,
    update,
  })
}
