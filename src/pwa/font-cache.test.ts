import { afterEach, describe, expect, it, vi } from 'vitest'
import { FONT_ASSET_CACHE_NAME, isFontAssetCached } from './font-cache'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('font asset cache', () => {
  it('checks only the shared font cache for the exact asset URL', async () => {
    const match = vi.fn().mockResolvedValue(new Response())
    const open = vi.fn().mockResolvedValue({ match })
    vi.stubGlobal('caches', { open })

    await expect(isFontAssetCached('/assets/abeezee.ttf')).resolves.toBe(true)
    expect(open).toHaveBeenCalledWith(FONT_ASSET_CACHE_NAME)
    expect(match).toHaveBeenCalledWith('/assets/abeezee.ttf')
  })

  it('treats unavailable or failed CacheStorage as a cache miss', async () => {
    vi.stubGlobal('caches', undefined)
    await expect(isFontAssetCached('/assets/abeezee.ttf')).resolves.toBe(false)

    vi.stubGlobal('caches', { open: vi.fn().mockRejectedValue(new Error('storage unavailable')) })
    await expect(isFontAssetCached('/assets/abeezee.ttf')).resolves.toBe(false)
  })
})
