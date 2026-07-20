export const FONT_ASSET_CACHE_NAME = 'icon-font-assets-v1'

type FontAssetCache = Readonly<{
  match: (url: string) => Promise<unknown>
  put: (url: string, response: Response) => Promise<void>
}>

type FontAssetCacheStorage = Readonly<{
  open: (name: string) => Promise<FontAssetCache>
}>

function cacheStorage(): FontAssetCacheStorage | undefined {
  return (globalThis as typeof globalThis & { caches?: FontAssetCacheStorage }).caches
}

export async function cacheVerifiedFontAsset(url: string, bytes: Uint8Array): Promise<void> {
  const storage = cacheStorage()
  if (!storage) return

  try {
    const cache = await storage.open(FONT_ASSET_CACHE_NAME)
    await cache.put(url, new Response(Uint8Array.from(bytes), {
      status: 200,
      headers: { 'Content-Type': 'font/ttf' },
    }))
  } catch {
    // CacheStorage is an offline optimization, never the font integrity source of truth.
  }
}

export async function isFontAssetCached(url: string): Promise<boolean> {
  const storage = cacheStorage()
  if (!storage) return false

  try {
    const cache = await storage.open(FONT_ASSET_CACHE_NAME)
    return Boolean(await cache.match(url))
  } catch {
    return false
  }
}
