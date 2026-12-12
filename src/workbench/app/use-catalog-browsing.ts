import type { CatalogCategory, CatalogSearchState } from './source-catalog'
import type { PwaRuntime } from '../../pwa/runtime'
import type { SourceIconSearchWindow, createSourceIconsService } from '../../source-icons/service'
import { performanceMetricNames, recordPerformanceMeasure } from '../../performance/metrics'
import { type Dispatch, type RefObject, type SetStateAction, useEffect } from 'react'

type UseCatalogBrowsingDeps = Readonly<{
  catalogCategory: CatalogCategory
  catalogPerformanceMeasureRef: RefObject<Readonly<{
    name: string
    startedAt: number
    visibleCount: number
  }> | undefined>
  catalogQuery: string
  catalogSearch: CatalogSearchState
  pwa: PwaRuntime
  setCatalogSearch: Dispatch<SetStateAction<CatalogSearchState>>
  sourceIcons: ReturnType<typeof createSourceIconsService>
}>

export function useCatalogBrowsing({
  catalogCategory,
  catalogPerformanceMeasureRef,
  catalogQuery,
  catalogSearch,
  pwa,
  setCatalogSearch,
  sourceIcons,
}: UseCatalogBrowsingDeps) {
  useEffect(() => {
    let active = true
    const catalogBrowseStartedAt = performance.now()
    catalogPerformanceMeasureRef.current = undefined
    void Promise.resolve().then(async () => {
      if (!active) return
      if (!sourceIcons) {
        setCatalogSearch({ state: 'idle' })
        return
      }
      setCatalogSearch({ state: 'loading' })
      if (pwa.offline) {
        const cachedOutcome = await sourceIcons.searchCached({ query: catalogQuery, category: catalogCategory })
        if (!active || cachedOutcome.status === 'superseded') return
        const cachedWindow = cachedOutcome.status === 'applied' ? cachedOutcome.value : undefined
        if (cachedWindow) setCatalogSearch({ state: 'ready', window: cachedWindow })
        if (!cachedWindow && cachedOutcome.status === 'failed') {
          setCatalogSearch({ state: 'error', message: cachedOutcome.error.message })
        }
        return
      }
      let cachedWindow: SourceIconSearchWindow | undefined
      const outcome = await sourceIcons.searchProgressive(
        { query: catalogQuery, category: catalogCategory },
        (window) => {
          cachedWindow = window
          if (active && window.results.length > 0) {
            setCatalogSearch({ state: 'ready', window, onlineLoading: true })
          }
        },
      )
      if (!active || outcome.status === 'superseded') return
      if (outcome.status === 'applied') {
        catalogPerformanceMeasureRef.current = Object.freeze({
          name: performanceMetricNames.catalogBrowseReady,
          startedAt: catalogBrowseStartedAt,
          visibleCount: outcome.value.visibleCount,
        })
      }
      setCatalogSearch(outcome.status === 'applied'
        ? { state: 'ready', window: outcome.value }
        : cachedWindow
          ? { state: 'ready', window: cachedWindow }
          : { state: 'error', message: outcome.error.message })
    })
    return () => { active = false }
  }, [catalogCategory, catalogQuery, pwa.offline, sourceIcons, catalogPerformanceMeasureRef, setCatalogSearch])

  useEffect(() => {
    const pending = catalogPerformanceMeasureRef.current
    if (
      !pending
      || catalogSearch.state !== 'ready'
      || catalogSearch.window.visibleCount !== pending.visibleCount
    ) return
    let secondFrame: number | undefined
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        if (catalogPerformanceMeasureRef.current !== pending) return
        recordPerformanceMeasure(pending.name, pending.startedAt)
        catalogPerformanceMeasureRef.current = undefined
      })
    })
    return () => {
      window.cancelAnimationFrame(firstFrame)
      if (secondFrame !== undefined) window.cancelAnimationFrame(secondFrame)
    }
  }, [catalogSearch, catalogPerformanceMeasureRef])
}
