import { isSupportedTarget, supportedTargets } from '../../platforms/supported-targets'
import type { Color, ProjectDocument, Target } from '../../model/types'
import { sameProjectDocument, type ProjectHistory } from '../../history/project-history'
import { sourceTextRenderer } from '../../source-text/catalog'
import type { WorkbenchPlatform } from '../command-registry'
import type { TargetScope } from '../target-recipe-editor'
import { targetRecipeEditor } from './platform-fixtures'
import { sourceFonts } from './recipe-catalog'
import type { SourceView } from './source-catalog'

export const targets = supportedTargets

export function currentWorkbenchPlatform(): WorkbenchPlatform {
  return /^(Mac|iPhone|iPad|iPod)/.test(window.navigator.platform) ? 'macos' : 'other'
}

export function enabledSupportedTargetsFor(project: Pick<ProjectDocument, 'enabledTargets'>): readonly Target[] {
  return project.enabledTargets.filter(isSupportedTarget)
}

export function firstEnabledSupportedTarget(project: Pick<ProjectDocument, 'enabledTargets'>): Target {
  return enabledSupportedTargetsFor(project)[0] ?? 'android'
}

export function createTargetRefRecord(): Record<Target, HTMLButtonElement | null> {
  return Object.fromEntries(targets.map((target) => [target.id, null])) as Record<Target, HTMLButtonElement | null>
}

export const defaultSourceFontId = sourceFonts[0]?.id ?? ''
export const defaultSourceTextSpacing = sourceTextRenderer.layout.letterSpacing.default
export const defaultTargetScopes = Object.freeze(Object.fromEntries(
  targets.map(({ id }) => [id, targetRecipeEditor.scopeCatalogFor(id).defaultScope]),
)) as Readonly<Record<Target, TargetScope>>
export const targetScopeMessageIds = {
  adaptive: 'scope.adaptive',
  any: 'scope.any',
  base: 'scope.base',
  appicon: 'scope.appicon',
  'win32-appicon': 'scope.win32AppIcon',
  dark: 'scope.dark',
  monochrome: 'scope.monochrome',
  legacy: 'scope.legacy',
  'play-store': 'scope.playStore',
  tinted: 'scope.tinted',
  maskable: 'scope.maskable',
} as const

export const defaultBackgroundColor: Color = { red: 11, green: 107, blue: 211, alpha: 255 }

export function hasProjectGestureChange(history: ProjectHistory | undefined): boolean {
  return Boolean(
    history?.gestureStart
    && !sameProjectDocument(history.gestureStart, history.present),
  )
}

export function sourceViewForProject(project: ProjectDocument): SourceView {
  return project.sourceOrigin.kind === 'catalog'
    ? 'icons'
    : project.sourceOrigin.kind === 'text'
      ? 'text'
      : 'image'
}
