import type { PwaRuntime } from '../../pwa/runtime'
import { isFontAssetCached } from '../../pwa/font-cache'
import { sourceFonts } from './recipe-catalog'
import { sourceTextCatalog } from '../../source-text/catalog'
import { useCallback, useEffect, useState } from 'react'

type UseFontCacheDeps = Readonly<{
  pwa: PwaRuntime
}>

export function useFontCache({
  pwa,
}: UseFontCacheDeps) {
  const [cachedFontIds, setCachedFontIds] = useState<ReadonlySet<string>>(() => new Set())
  const [fontCacheChecked, setFontCacheChecked] = useState(false)
  const refreshFontCacheState = useCallback(async () => {
    const states = await Promise.all(sourceFonts.map(async (font) => {
      try {
        return [font.id, await isFontAssetCached(sourceTextCatalog.assetUrl(font.id))] as const
      } catch {
        return [font.id, false] as const
      }
    }))
    // Merge monotonically: nothing in-session evicts icon-font-assets-v1, so a
    // transient Cache Storage error must not revoke a font already proven cached
    // (a revoked set would permanently disable offline text updates).
    setCachedFontIds((previous) => new Set([...previous, ...states.flatMap(([id, cached]) => cached ? [id] : [])]))
    setFontCacheChecked(true)
  }, [])
  useEffect(() => {
    if (!pwa.offline) return
    let active = true
    void Promise.all(sourceFonts.map(async (font) => {
      try {
        return [font.id, await isFontAssetCached(sourceTextCatalog.assetUrl(font.id))] as const
      } catch {
        return [font.id, false] as const
      }
    })).then((states) => {
      if (!active) return
      // Monotonic merge — see refreshFontCacheState: cached cannot honestly
      // become uncached while the session holds the cache.
      setCachedFontIds((previous) => new Set([...previous, ...states.flatMap(([id, cached]) => cached ? [id] : [])]))
      setFontCacheChecked(true)
    })
    return () => { active = false }
  }, [pwa.offline])

  return {
    cachedFontIds,
    fontCacheChecked,
    refreshFontCacheState,
  }
}
