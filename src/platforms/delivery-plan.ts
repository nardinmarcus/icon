import type {
  AndroidLegacyShape,
  ProjectDocument,
  RecipeOverride,
  SharedRecipe,
  Target,
} from '../model/types'
import { resolveTargetRecipe } from '../model/target-recipe'
import { createRenderProject, type RenderProject } from '../render/plan'
import {
  artifactVectorEligibility,
  resolveAndroidVectorEligibility,
  type AndroidVectorEligibility,
} from './android/eligibility'
import { deliveryProfileFor, type DeliveryProfile } from './delivery-profile'
import { fixtureCatalog } from './fixtures'
import type {
  ArtifactDefinition,
  ArtifactResolutionContext,
  PlatformFixtureBundle,
} from './fixtures/schema'
import { resolveMacosDeliveryPlan } from './macos/formal-fixture'
import type { MacosDeliveryPlan } from './macos/types'
import { resolveWindowsWin32DeliveryPlan } from './windows-win32/formal-fixture'
import type { WindowsWin32DeliveryPlan } from './windows-win32/types'

export type ScopeDelivery = DeliveryProfile | 'preview-only'

export type TargetDeliveryScope<Scope extends string> = Readonly<{
  scope: Scope
  delivery: ScopeDelivery
  overrideFields: readonly string[]
  recipe: SharedRecipe
}>

export type AndroidLegacyDeliveryScope = TargetDeliveryScope<'legacy'> & Readonly<{
  shape: AndroidLegacyShape
}>

export type AndroidTargetDeliveryPlan = Readonly<{
  target: 'android'
  profile: DeliveryProfile
  fixtures: PlatformFixtureBundle
  resolutionContext: ArtifactResolutionContext
  definitions: readonly ArtifactDefinition[]
  vectorEligibility: AndroidVectorEligibility
  legacyShape: AndroidLegacyShape
  renderProjects: Readonly<{
    base: RenderProject
    monochrome: RenderProject
    legacy: RenderProject
    playStore: RenderProject
  }>
  scopes: readonly [
    TargetDeliveryScope<'adaptive'>,
    TargetDeliveryScope<'monochrome'>,
    AndroidLegacyDeliveryScope,
    TargetDeliveryScope<'play-store'>,
  ]
}>

export type IosAppearanceDeliveryScope = TargetDeliveryScope<'dark' | 'tinted'> & Readonly<{
  enabled: boolean
}>

export type IosTargetDeliveryPlan = Readonly<{
  target: 'ios'
  profile: DeliveryProfile
  fixtures: PlatformFixtureBundle
  resolutionContext: ArtifactResolutionContext
  definitions: readonly ArtifactDefinition[]
  renderProjects: Readonly<{
    any: RenderProject
    dark?: RenderProject
    tinted?: RenderProject
  }>
  scopes: readonly [TargetDeliveryScope<'any'>, ...IosAppearanceDeliveryScope[]]
}>

export type WebTargetDeliveryPlan = Readonly<{
  target: 'web'
  profile: DeliveryProfile
  fixtures: PlatformFixtureBundle
  resolutionContext: ArtifactResolutionContext
  definitions: readonly ArtifactDefinition[]
  renderProjects: Readonly<{
    regular: RenderProject
    maskable: RenderProject
  }>
  scopes: readonly [TargetDeliveryScope<'regular'>, TargetDeliveryScope<'maskable'>]
}>

type MacosSupportedDeliveryPlan = MacosDeliveryPlan & Readonly<{
  scopes: readonly [MacosDeliveryPlan['scope']]
}>

type WindowsWin32SupportedDeliveryPlan = WindowsWin32DeliveryPlan & Readonly<{
  scopes: readonly [WindowsWin32DeliveryPlan['scope']]
}>

type SupportedTargetDeliveryPlan = AndroidTargetDeliveryPlan | IosTargetDeliveryPlan | WebTargetDeliveryPlan | MacosSupportedDeliveryPlan | WindowsWin32SupportedDeliveryPlan

export type TargetDeliveryPlan<TargetName extends Target = Target> = Extract<
  SupportedTargetDeliveryPlan,
  { target: TargetName }
>

function scopeDelivery(
  definitions: readonly ArtifactDefinition[],
  profile: DeliveryProfile,
  artifactIds: readonly string[],
): ScopeDelivery {
  const resolvedIds = new Set(definitions.map((definition) => definition.artifactId))
  return artifactIds.every((artifactId) => resolvedIds.has(artifactId)) ? profile : 'preview-only'
}

function scope<Scope extends string>(
  name: Scope,
  delivery: ScopeDelivery,
  project: RenderProject,
  overrideFields: readonly string[],
): TargetDeliveryScope<Scope> {
  return Object.freeze({ scope: name, delivery, overrideFields, recipe: project.recipe })
}

function renderProject(project: ProjectDocument, context: Parameters<typeof resolveTargetRecipe>[1]): RenderProject {
  return createRenderProject(project.source, resolveTargetRecipe(project, context))
}

function recipeOverrideFields(prefix: string, override: RecipeOverride | undefined): readonly string[] {
  if (!override) return Object.freeze([])
  return Object.freeze([
    ...(override.background ? [`${prefix}.background`] : []),
    ...Object.keys(override.foreground ?? {}).sort().map((field) => `${prefix}.foreground.${field}`),
  ])
}

function combineOverrideFields(...groups: readonly (readonly string[])[]): readonly string[] {
  return Object.freeze(groups.flat())
}

function resolveAndroidPlan(project: ProjectDocument): AndroidTargetDeliveryPlan {
  const target = 'android' as const
  const profile = deliveryProfileFor(target)
  const fixtures = fixtureCatalog.get(target)
  if (fixtures.spec.platform !== target) throw new Error('Expected Android fixture.')

  const renderProjects = Object.freeze({
    base: renderProject(project, { target }),
    monochrome: renderProject(project, { target, subconfig: 'monochrome' }),
    legacy: renderProject(project, { target, subconfig: 'legacy' }),
    playStore: renderProject(project, { target, subconfig: 'play-store' }),
  })
  const vectorEligibility = resolveAndroidVectorEligibility(renderProjects.base)
  const resolutionContext = Object.freeze({
    targetEnabled: project.enabledTargets.includes(target),
    vectorEligibility: artifactVectorEligibility(vectorEligibility),
  })
  const definitions = fixtureCatalog.resolveArtifacts(target, profile, resolutionContext)
  const overrides = project.overrides.android
  const targetFields = recipeOverrideFields('android.recipe', overrides?.recipe)
  const legacyNode = overrides?.subconfigs?.legacy
  const legacyShape = legacyNode?.shape ?? fixtures.spec.spec.legacy.defaultShape
  const scopes: AndroidTargetDeliveryPlan['scopes'] = Object.freeze([
    scope(
      'adaptive',
      scopeDelivery(definitions, profile, ['android-adaptive-icon-xml']),
      renderProjects.base,
      targetFields,
    ),
    scope(
      'monochrome',
      definitions.some((definition) => definition.artifactId.startsWith('android-adaptive-monochrome-'))
        ? profile
        : 'preview-only',
      renderProjects.monochrome,
      combineOverrideFields(
        targetFields,
        recipeOverrideFields('android.subconfigs.monochrome.recipe', overrides?.subconfigs?.monochrome?.recipe),
      ),
    ),
    Object.freeze({
      ...scope(
        'legacy',
        scopeDelivery(definitions, profile, ['android-legacy-launcher', 'android-round-launcher']),
        renderProjects.legacy,
        combineOverrideFields(
          targetFields,
          legacyNode?.shape !== undefined && legacyNode.shape !== fixtures.spec.spec.legacy.defaultShape
            ? ['android.subconfigs.legacy.shape']
            : [],
          recipeOverrideFields('android.subconfigs.legacy.recipe', legacyNode?.recipe),
        ),
      ),
      shape: legacyShape,
    }),
    scope(
      'play-store',
      scopeDelivery(definitions, profile, ['android-play-store-icon']),
      renderProjects.playStore,
      combineOverrideFields(
        targetFields,
        recipeOverrideFields('android.subconfigs.playStore.recipe', overrides?.subconfigs?.playStore?.recipe),
      ),
    ),
  ])

  return Object.freeze({
    target,
    profile,
    fixtures,
    resolutionContext,
    definitions,
    vectorEligibility,
    legacyShape,
    renderProjects,
    scopes,
  })
}

function resolveIosPlan(project: ProjectDocument): IosTargetDeliveryPlan {
  const target = 'ios' as const
  const profile = deliveryProfileFor(target)
  const fixtures = fixtureCatalog.get(target)
  if (fixtures.spec.platform !== target) throw new Error('Expected iOS fixture.')

  const appearances = project.overrides.ios?.appearances
  const targetFields = recipeOverrideFields('ios.recipe', project.overrides.ios?.recipe)
  const enabledAppearances = (['dark', 'tinted'] as const).filter(
    (appearance) => appearances?.[appearance]?.enabled === true,
  )
  const resolutionContext = Object.freeze({
    targetEnabled: project.enabledTargets.includes(target),
    enabledAppearances: Object.freeze(enabledAppearances),
  })
  const definitions = fixtureCatalog.resolveArtifacts(target, profile, resolutionContext)
  const anyProject = renderProject(project, { target })
  const darkProject = appearances?.dark ? renderProject(project, { target, appearance: 'dark' }) : undefined
  const tintedProject = appearances?.tinted ? renderProject(project, { target, appearance: 'tinted' }) : undefined
  const renderProjects = Object.freeze({
    any: anyProject,
    ...(darkProject ? { dark: darkProject } : {}),
    ...(tintedProject ? { tinted: tintedProject } : {}),
  })
  const appearanceScopes: IosAppearanceDeliveryScope[] = (['dark', 'tinted'] as const).flatMap((appearance) => {
    const node = appearances?.[appearance]
    const appearanceProject = renderProjects[appearance]
    if (!node || !appearanceProject) return []
    return [Object.freeze({
      ...scope(
        appearance,
        scopeDelivery(definitions, profile, [`ios-appicon-${appearance}`]),
        appearanceProject,
        combineOverrideFields(
          targetFields,
          [`ios.appearances.${appearance}.enabled`],
          recipeOverrideFields(`ios.appearances.${appearance}.recipe`, node.recipe),
        ),
      ),
      enabled: node.enabled,
    })]
  })
  const scopes: IosTargetDeliveryPlan['scopes'] = Object.freeze([
    scope('any', scopeDelivery(definitions, profile, ['ios-appicon-any']), anyProject, targetFields),
    ...appearanceScopes,
  ])

  return Object.freeze({
    target,
    profile,
    fixtures,
    resolutionContext,
    definitions,
    renderProjects,
    scopes,
  })
}

function resolveWebPlan(project: ProjectDocument): WebTargetDeliveryPlan {
  const target = 'web' as const
  const profile = deliveryProfileFor(target)
  const fixtures = fixtureCatalog.get(target)
  if (fixtures.spec.platform !== target) throw new Error('Expected Web fixture.')

  const resolutionContext = Object.freeze({ targetEnabled: project.enabledTargets.includes(target) })
  const definitions = fixtureCatalog.resolveArtifacts(target, profile, resolutionContext)
  const overrides = project.overrides.web
  const targetFields = recipeOverrideFields('web.recipe', overrides?.recipe)
  const renderProjects = Object.freeze({
    regular: renderProject(project, { target }),
    maskable: renderProject(project, { target, subconfig: 'maskable' }),
  })
  const scopes: WebTargetDeliveryPlan['scopes'] = Object.freeze([
    scope('regular', scopeDelivery(definitions, profile, ['web-icon-192']), renderProjects.regular, targetFields),
    scope(
      'maskable',
      scopeDelivery(definitions, profile, ['web-icon-192-maskable']),
      renderProjects.maskable,
      combineOverrideFields(
        targetFields,
        recipeOverrideFields('web.subconfigs.maskable.recipe', overrides?.subconfigs?.maskable?.recipe),
      ),
    ),
  ])

  return Object.freeze({
    target,
    profile,
    fixtures,
    resolutionContext,
    definitions,
    renderProjects,
    scopes,
  })
}

export function resolveTargetDeliveryPlan(
  project: ProjectDocument,
  target: 'android',
): AndroidTargetDeliveryPlan
export function resolveTargetDeliveryPlan(project: ProjectDocument, target: 'ios'): IosTargetDeliveryPlan
export function resolveTargetDeliveryPlan(project: ProjectDocument, target: 'web'): WebTargetDeliveryPlan
export function resolveTargetDeliveryPlan(project: ProjectDocument, target: 'macos'): MacosSupportedDeliveryPlan
export function resolveTargetDeliveryPlan(project: ProjectDocument, target: 'windows-win32'): WindowsWin32SupportedDeliveryPlan
export function resolveTargetDeliveryPlan(project: ProjectDocument, target: Target): TargetDeliveryPlan
export function resolveTargetDeliveryPlan(project: ProjectDocument, target: Target): TargetDeliveryPlan {
  switch (target) {
    case 'android': return resolveAndroidPlan(project)
    case 'ios': return resolveIosPlan(project)
    case 'web': return resolveWebPlan(project)
    case 'macos': {
      const plan = resolveMacosDeliveryPlan(project)
      return Object.freeze({
        ...plan,
        scopes: Object.freeze([plan.scope]) as unknown as readonly [MacosDeliveryPlan['scope']],
      }) as MacosSupportedDeliveryPlan
    }
    case 'windows-win32': {
      const plan = resolveWindowsWin32DeliveryPlan(project)
      return Object.freeze({
        ...plan,
        scopes: Object.freeze([plan.scope]) as unknown as readonly [WindowsWin32DeliveryPlan['scope']],
      }) as WindowsWin32SupportedDeliveryPlan
    }
    default: {
      const unsupportedTarget: never = target
      throw new Error(`Unsupported delivery target: ${unsupportedTarget}.`)
    }
  }
}
