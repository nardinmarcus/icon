import type { BackgroundRecipe, CatalogLicense, ImportedSource, Target } from '../../model/types'
import type { TargetScope } from '../target-recipe-editor'
import type { WorkbenchCopy } from './workbench-types'
import type { WorkbenchTranslator } from './translators'
import type { useDisplayPreferences } from './use-display-preferences'
import { alphaPercentage } from './format'
import { targetScopeMessageIds } from './app-defaults'
import { translateLocalizedMessage } from '../../presentation/display-locale'
import { translateStoredWorkbenchMessage } from '../../presentation/workbench-messages'

type CreateWorkbenchDisplayDeps = Readonly<{
  displayLocale: ReturnType<typeof useDisplayPreferences>['displayLocale']
  wt: WorkbenchTranslator
}>

export function createWorkbenchDisplay({
  displayLocale,
  wt,
}: CreateWorkbenchDisplayDeps) {
  const displayWorkbenchCopy = (copy: WorkbenchCopy): string => (
    typeof copy === 'string'
      ? copy
      : 'kind' in copy
        ? translateStoredWorkbenchMessage(displayLocale, copy)
        : translateLocalizedMessage(displayLocale, copy)
  )
  const displayTargetScopeLabel = (scope: TargetScope): string => wt(targetScopeMessageIds[scope])
  const displayTargetScopeParentLabel = (target: Target, scope: TargetScope): string => {
    if ((target === 'android' && scope === 'adaptive')
      || (target === 'ios' && scope === 'any')
      || (target === 'web' && scope === 'base')) return wt('targets.sharedParent')
    if (target === 'android') return wt('scope.adaptive')
    if (target === 'ios') return wt('scope.any')
    return wt('scope.base')
  }
  const displayCatalogLicenseLabel = (license: CatalogLicense): string => (
    license.status === 'known' ? license.spdxId ?? license.name : wt('source.licenseUnavailable')
  )
  const displaySourceAssetDetail = (source: ImportedSource): string => {
    if (source.kind === 'catalog') {
      return source.canonicalAsset.kind === 'path-only-svg'
        ? wt('source.detail.catalogPaths', { count: source.canonicalAsset.paths.length })
        : wt('source.detail.catalogElements', { count: source.canonicalAsset.elementCount })
    }
    return source.kind === 'path-only-svg'
      ? wt('source.detail.paths', { count: source.paths.length })
      : source.kind === 'text'
        ? wt('source.detail.text', { width: source.canonicalAsset.width, height: source.canonicalAsset.height })
        : source.kind === 'safe-svg'
          ? wt('source.detail.svgElements', { count: source.elementCount })
          : wt('source.detail.raster', { width: source.width, height: source.height })
  }
  const displayBackgroundAlphaSummary = (value: BackgroundRecipe): string => {
    if (value.kind === 'solid') return wt('background.alpha', { value: alphaPercentage(value.color.alpha) })
    if (value.kind === 'linear-gradient') {
      const start = alphaPercentage(value.startColor.alpha)
      const end = alphaPercentage(value.endColor.alpha)
      return start === end
        ? wt('background.alpha', { value: start })
        : wt('background.alphaRange', { start, end })
    }
    return wt('background.imageAlpha')
  }

  return {
    displayBackgroundAlphaSummary,
    displayCatalogLicenseLabel,
    displaySourceAssetDetail,
    displayTargetScopeLabel,
    displayTargetScopeParentLabel,
    displayWorkbenchCopy,
  }
}
