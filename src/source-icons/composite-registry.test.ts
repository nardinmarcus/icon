import { describe, expect, it } from 'vitest'
import type { CatalogIconRecord } from './compiler'
import { createCompositeSourceIconRegistry } from './composite-registry'
import type { SourceIconRegistryEntry } from './service'

function entry(provider: string, iconId: string): SourceIconRegistryEntry {
  return {
    provider,
    collectionId: provider,
    collectionName: provider,
    iconId,
    name: iconId,
    searchTerms: [iconId],
    colorMode: 'monochrome',
    variants: [{ id: 'outline', asset: { shardId: `${provider}-index`, assetKey: `${provider}:${iconId}:outline` } }],
    author: 'Test author',
    license: { status: 'unavailable', text: { status: 'unavailable' } },
    sourceUrl: 'https://example.com',
    brand: false,
  }
}

function record(icon: SourceIconRegistryEntry): CatalogIconRecord {
  return {
    ...icon,
    variant: icon.variants[0].id,
    nativeVariants: icon.variants.map(({ id }) => id),
    registryId: 'test',
    registryVersion: '1.0.0',
    registryHash: `sha256-${'1'.repeat(64)}`,
    resolverId: 'test',
    resolverVersion: '1.0.0',
    resolverHash: `sha256-${'2'.repeat(64)}`,
    rawAssetSha256: '3'.repeat(64),
    rawSvg: '<svg/>',
  }
}

describe('composite Source icon registry', () => {
  it('returns offline-core and verified-cache results first, then adds required same-origin catalogs', async () => {
    const material = entry('material-symbols', 'home')
    const lucide = entry('lucide', 'house')
    const tabler = entry('tabler', 'home')
    const openCalls: string[] = []
    const composite = createCompositeSourceIconRegistry({
      offlineCore: {
        async search() { return [material] },
        async resolve() { return record(material) },
      },
      openSource: {
        async search({ query }) { openCalls.push(`network:${query}`); return [tabler] },
        async searchCached({ query }) { openCalls.push(`cache:${query}`); return [lucide] },
        async resolve() { return record(tabler) },
      },
    })

    await expect(composite.searchCached({ query: 'home', category: 'all', limit: 20 }))
      .resolves.toEqual({ entries: [material, lucide], notices: [] })
    await expect(composite.search({ query: 'home', category: 'all', limit: 20 }))
      .resolves.toEqual({ entries: [material, tabler], notices: [] })

    await composite.search({ query: '', category: 'all', limit: 20 })
    expect(openCalls.at(-1)).toBe('network:')
    await composite.search({ query: '', category: 'open-source', limit: 20 })
    expect(openCalls.at(-1)).toBe('network:')
  })

  it('keeps offline-core results and announces a same-origin catalog failure', async () => {
    const material = entry('material-symbols', 'home')
    const composite = createCompositeSourceIconRegistry({
      offlineCore: {
        async search() { return [material] },
        async resolve() { return record(material) },
      },
      openSource: {
        async search() { throw new Error('shard hash mismatch') },
        async searchCached() { return [entry('lucide', 'house')] },
        async resolve() { throw new Error('not used') },
      },
    })

    await expect(composite.search({ query: 'home', category: 'all', limit: 20 })).resolves.toEqual({
      entries: [material, entry('lucide', 'house')],
      notices: ['Open-source catalogs unavailable · verified cached results remain available.'],
    })
  })

  it('keeps failure notices request-local and propagates superseded aborts', async () => {
    const controller = new AbortController()
    const composite = createCompositeSourceIconRegistry({
      offlineCore: {
        async search() { return [] },
        async resolve() { throw new Error('not used') },
      },
      openSource: {
        async search() { throw new Error('stale catalog failure') },
        async searchCached() { return [] },
        async resolve() { throw new Error('not used') },
      },
    })
    controller.abort(new DOMException('superseded', 'AbortError'))

    await expect(composite.search({
      query: 'old', category: 'all', limit: 20, signal: controller.signal,
    })).rejects.toMatchObject({ name: 'AbortError' })
    await expect(composite.search({ query: 'new', category: 'all', limit: 20 })).resolves.toEqual({
      entries: [],
      notices: ['Open-source catalogs unavailable · verified cached results remain available.'],
    })
  })

  it('keeps Iconify out of cache-only search, merges it only online, and contains remote failure', async () => {
    const material = entry('material-symbols', 'home')
    const lucide = entry('lucide', 'house')
    const remote = {
      ...entry('iconify', 'home-variant'),
      collectionId: 'mdi',
      collectionName: 'Material Design Icons',
      variants: [{ id: 'default', asset: { shardId: 'iconify-live', assetKey: 'mdi:home-variant:default' } }],
    }
    let iconifyCalls = 0
    let failRemote = false
    const composite = createCompositeSourceIconRegistry({
      offlineCore: {
        async search() { return [material] },
        async resolve() { return record(material) },
      },
      openSource: {
        async search() { return [lucide] },
        async searchCached() { return [lucide] },
        async resolve() { return record(lucide) },
      },
      iconify: {
        async search() {
          iconifyCalls += 1
          if (failRemote) throw new Error('Iconify timeout')
          return { entries: [remote], notices: [] }
        },
        async resolve() { return record(remote) },
      },
    })

    await expect(composite.searchCached({ query: 'home', category: 'all', limit: 32 })).resolves.toEqual({
      entries: [material, lucide],
      notices: [],
    })
    expect(iconifyCalls).toBe(0)

    await expect(composite.search({ query: 'home', category: 'all', limit: 32 })).resolves.toEqual({
      entries: [material, lucide, remote],
      notices: [],
    })
    expect(iconifyCalls).toBe(1)

    failRemote = true
    await expect(composite.search({ query: 'home', category: 'all', limit: 32 })).resolves.toEqual({
      entries: [material, lucide],
      notices: ['Iconify unavailable · local and verified cached results remain available.'],
    })
  })
})
