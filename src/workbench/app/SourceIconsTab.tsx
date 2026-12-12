import type { Dispatch, RefObject, SetStateAction } from 'react'
import sharedStyles from '../../App.module.css'
import styles from './SourceIconsTab.module.css'
import type { CatalogLicense, ProjectDocument } from '../../model/types'
import { performanceMetricNames } from '../../performance/metrics'
import type { PwaRuntime } from '../../pwa/runtime'
import type { createSourceIconsService, SourceIconResult } from '../../source-icons/service'
import { CatalogIconPreview } from './CatalogIconPreview'
import { colorHex } from './format'
import {
  catalogCategories,
  type CatalogCategory,
  type CatalogSearchState,
  type SourceView,
} from './source-catalog'
import type { WorkbenchTranslator } from './translators'

type SourceIconsService = ReturnType<typeof createSourceIconsService>

type SourceIconsTabProps = Readonly<{
  busy: boolean
  catalogAction: 'select' | 'style' | 'color' | undefined
  catalogCategory: CatalogCategory
  catalogPerformanceMeasureRef: RefObject<Readonly<{ name: string; startedAt: number; visibleCount: number }> | undefined>
  catalogQuery: string
  catalogSearch: CatalogSearchState
  currentCatalogResult: SourceIconResult | undefined
  displayCatalogLicenseLabel: (license: CatalogLicense) => string
  handleCatalogColor: (value: string) => void
  handleCatalogSelect: (result: SourceIconResult) => void
  handleCatalogStyle: (variant: string) => void
  project: ProjectDocument | undefined
  pwa: PwaRuntime
  setCatalogCategory: Dispatch<SetStateAction<CatalogCategory>>
  setCatalogQuery: Dispatch<SetStateAction<string>>
  setCatalogSearch: Dispatch<SetStateAction<CatalogSearchState>>
  sourceIcons: SourceIconsService
  sourceView: SourceView
  wt: WorkbenchTranslator
}>

export function SourceIconsTab({
  busy,
  catalogAction,
  catalogCategory,
  catalogPerformanceMeasureRef,
  catalogQuery,
  catalogSearch,
  currentCatalogResult,
  displayCatalogLicenseLabel,
  handleCatalogColor,
  handleCatalogSelect,
  handleCatalogStyle,
  project,
  pwa,
  setCatalogCategory,
  setCatalogQuery,
  setCatalogSearch,
  sourceIcons,
  sourceView,
  wt,
}: SourceIconsTabProps) {
  return (
    <div
      id="source-panel-icons"
      className={sharedStyles.sourceTabPanel}
      role="tabpanel"
      aria-labelledby="source-tab-icons"
      hidden={sourceView !== 'icons'}
    >
      <div className={styles.iconCatalog}>
        <div className={styles.iconCatalogSearch}>
          <label htmlFor="source-icon-search" className={sharedStyles.visuallyHidden}>{wt('source.search.label')}</label>
          <input
            id="source-icon-search"
            type="search"
            value={catalogQuery}
            autoComplete="off"
            spellCheck={false}
            placeholder={wt('source.search.placeholder')}
            disabled={busy}
            onChange={(event) => setCatalogQuery(event.target.value)}
          />
        </div>
        <fieldset className={styles.iconCatalogFilters} disabled={busy}>
          <legend>{wt('source.category.legend')}</legend>
          <div>
            {catalogCategories.map((category) => (
              <label key={category.id}>
                <input
                  type="radio"
                  name="icon-category"
                  value={category.id}
                  checked={catalogCategory === category.id}
                  onChange={() => setCatalogCategory(category.id)}
                />
                <span>{wt(category.messageId)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {catalogSearch.state === 'error' ? (
          <p className={styles.iconCatalogError} aria-live="polite">{catalogSearch.message}</p>
        ) : null}
        {catalogSearch.state === 'ready' ? catalogSearch.window.notices.map((notice) => (
          <p key={notice} className={styles.iconCatalogError} aria-live="polite">{notice}</p>
        )) : null}
        {catalogSearch.state === 'loading' ? (
          <div className={styles.iconCatalogResults} aria-hidden="true">
            {Array.from({ length: 24 }, (_, index) => (
              <span key={index} className={styles.iconCatalogSkeleton} aria-hidden="true" />
            ))}
          </div>
        ) : null}
        {catalogSearch.state === 'ready' && catalogSearch.window.results.length > 0 ? (
          <div className={styles.iconCatalogResults} aria-label={wt('source.results')}>
            {catalogSearch.window.results.map((result) => {
              const selected = project?.source.kind === 'catalog'
                && project.source.intent.provider === result.provider
                && project.source.intent.collectionId === result.collectionId
                && project.source.intent.iconId === result.iconId
                && project.source.intent.variant === result.variant
              return (
                <button
                  key={result.resultIdentity}
                  type="button"
                  aria-pressed={selected}
                  disabled={busy || catalogAction !== undefined}
                  onClick={() => handleCatalogSelect(result)}
                >
                  {sourceIcons ? <CatalogIconPreview result={result} sourceIcons={sourceIcons} /> : null}
                  <span className={styles.iconCatalogResultCopy}>
                    <strong>{result.name}</strong>
                    <small>{result.provider} · {result.collectionName} · {result.variant}</small>
                    <small>{displayCatalogLicenseLabel(result.license)}{result.brand ? ` · ${wt('source.selected.brand')}` : ''}</small>
                    {result.attribution ? <small>{result.attribution}</small> : null}
                  </span>
                </button>
              )
            })}
          </div>
        ) : null}
        {catalogSearch.state === 'ready' && catalogSearch.window.hasMore ? (
          <button
            className={styles.iconCatalogMore}
            type="button"
            disabled={busy || catalogAction !== undefined}
            onClick={() => {
              const startedAt = performance.now()
              const window = sourceIcons?.loadMore()
              if (window) {
                catalogPerformanceMeasureRef.current = Object.freeze({
                  name: performanceMetricNames.catalogWindowReady,
                  startedAt,
                  visibleCount: window.visibleCount,
                })
                setCatalogSearch({ state: 'ready', window })
              }
            }}
          >
            {wt('source.results.more')}
          </button>
        ) : null}
        {project?.source.kind === 'catalog' ? (
          <div className={styles.iconCatalogSelection} role="group" aria-label={wt('source.selected.controls')}>
            {currentCatalogResult && currentCatalogResult.variants.length > 1 ? (
              <label>
                <span>{wt('source.selected.style')}</span>
                <select
                  aria-label={wt('source.selected.styleLabel')}
                  value={project.source.intent.variant}
                  disabled={busy || catalogAction !== undefined}
                  onChange={(event) => handleCatalogStyle(event.target.value)}
                >
                  {currentCatalogResult.variants.map((variant) => (
                    <option key={variant.id} value={variant.id}>{variant.id}</option>
                  ))}
                </select>
              </label>
            ) : null}
            {project.source.intent.colorMode === 'monochrome' ? (
              <label>
                <span>{wt('source.selected.color')}</span>
                <input
                  type="color"
                  aria-label={wt('source.selected.color')}
                  value={colorHex(project.source.intent.color)}
                  disabled={busy || catalogAction !== undefined || !currentCatalogResult}
                  onChange={(event) => handleCatalogColor(event.target.value)}
                />
              </label>
            ) : null}
            <span className={styles.iconCatalogInfo} tabIndex={0}>
              <span aria-hidden="true">ⓘ</span>
              <span className={styles.iconCatalogInfoTip} role="tooltip">
                <strong>{project.source.provenance.collectionName}</strong>
                <small>{wt('source.selected.provider', { provider: project.source.intent.provider })}</small>
                <small>{project.source.provenance.author} · {displayCatalogLicenseLabel(project.source.provenance.license)}{project.source.provenance.brand ? ` · ${wt('source.selected.brand')}` : ''}</small>
                {project.source.provenance.attribution ? <small>{project.source.provenance.attribution}</small> : null}
                {project.source.intent.colorMode !== 'monochrome' ? (
                  <small>{wt('source.selected.palette')}</small>
                ) : null}
                {project.source.provenance.brand ? (
                  <small>{wt('source.selected.trademark')}</small>
                ) : null}
              </span>
            </span>
          </div>
        ) : null}
        <p className={`${styles.iconCatalogStatus} ${sharedStyles.visuallyHidden}`} aria-live="polite" aria-atomic="true">
          {catalogAction
            ? wt(catalogAction === 'select' ? 'source.results.selecting' : catalogAction === 'style' ? 'source.results.changingStyle' : 'source.results.changingColor')
            : catalogSearch.state === 'loading'
              ? wt('source.results.loading')
              : catalogSearch.state === 'ready'
                ? catalogSearch.onlineLoading
                  ? wt('source.results.onlineLoading', {
                      visible: catalogSearch.window.visibleCount,
                      retained: catalogSearch.window.retainedCount,
                    })
                  : catalogSearch.window.results.length === 0
                  ? wt('source.results.none', { offline: pwa.offline })
                  : wt('source.results.count', { offline: pwa.offline, visible: catalogSearch.window.visibleCount, retained: catalogSearch.window.retainedCount })
                : sourceIcons
                  ? wt('source.results.choose')
                  : wt('source.results.waiting')}
        </p>
      </div>
    </div>
  )
}
