import { describe, expect, it } from 'vitest'
import type { Color, ImportedCatalog } from '../model/types'
import type { CatalogIconRecord } from './compiler'
import {
  createSourceIconsService,
  sourceIconResultFromCatalogSource,
  sourceIconReplacementIdentity,
  sourceIconResultIdentity,
  type SourceIconRegistryEntry,
  type SourceIconResult,
} from './service'

const black: Color = { red: 0, green: 0, blue: 0, alpha: 255 }

type TestEntryInput = Partial<Omit<SourceIconRegistryEntry, 'iconId' | 'name' | 'variants'>>
  & Pick<SourceIconRegistryEntry, 'iconId' | 'name'>
  & Readonly<{ variant?: string; variants?: SourceIconRegistryEntry['variants'] }>

function entry(input: TestEntryInput): SourceIconRegistryEntry {
  const { variant = 'filled', variants, ...metadata } = input
  return {
    provider: 'material-symbols',
    collectionId: 'material-symbols',
    collectionName: 'Material Symbols',
    colorMode: 'monochrome',
    brand: false,
    searchTerms: [],
    variants: variants ?? [{ id: variant, asset: { shardId: 'test-shard', assetKey: `${input.iconId}:${variant}` } }],
    author: 'Test author',
    license: { status: 'unavailable', text: { status: 'unavailable' } },
    sourceUrl: 'https://example.com/source',
    ...metadata,
  }
}

function searchedResult(icon: SourceIconRegistryEntry, variant = icon.variants[0].id): SourceIconResult {
  const selectedVariant = icon.variants.find((candidate) => candidate.id === variant)
  if (!selectedVariant) throw new Error(`Missing test variant: ${variant}.`)
  const identity = { ...icon, variant }
  return {
    provider: icon.provider,
    collectionId: icon.collectionId,
    collectionName: icon.collectionName,
    iconId: icon.iconId,
    name: icon.name,
    variant,
    category: icon.brand
      ? 'brands'
      : icon.provider === 'twemoji' || icon.collectionId === 'twemoji'
        ? 'emoji'
        : 'open-source',
    colorMode: icon.colorMode,
    brand: icon.brand,
    author: icon.author,
    license: icon.license,
    sourceUrl: icon.sourceUrl,
    ...(icon.attribution ? { attribution: icon.attribution } : {}),
    variants: icon.variants,
    asset: selectedVariant.asset,
    resultIdentity: sourceIconResultIdentity(identity),
    sourceReplacementIdentity: sourceIconReplacementIdentity(identity),
  }
}

function record(result: SourceIconResult): CatalogIconRecord {
  return {
    provider: result.provider,
    collectionId: result.collectionId,
    collectionName: result.collectionName,
    iconId: result.iconId,
    name: result.name,
    variant: result.variant,
    nativeVariants: result.variants.map(({ id }) => id),
    colorMode: result.colorMode,
    registryId: 'source-icons-test',
    registryVersion: '1.0.0',
    registryHash: `sha256-${'1'.repeat(64)}`,
    resolverId: 'source-icons-test-resolver',
    resolverVersion: '1.0.0',
    resolverHash: `sha256-${'2'.repeat(64)}`,
    rawAssetSha256: '3'.repeat(64),
    rawSvg: '<svg/>',
    author: 'Test author',
    license: { status: 'unavailable', text: { status: 'unavailable' } },
    sourceUrl: 'https://example.com/source',
    brand: result.brand,
  }
}

function sourceFor(result: SourceIconResult, color: Color = black): ImportedCatalog {
  const sha256 = `${result.variant === 'round' ? '5' : color.red === 255 ? '6' : '4'}`.repeat(64)
  return {
    kind: 'catalog',
    name: result.name,
    intent: result.colorMode === 'monochrome'
      ? {
          provider: result.provider,
          collectionId: result.collectionId,
          iconId: result.iconId,
          variant: result.variant,
          colorMode: 'monochrome',
          color,
        }
      : {
          provider: result.provider,
          collectionId: result.collectionId,
          iconId: result.iconId,
          variant: result.variant,
          colorMode: 'preserve-palette',
        },
    provenance: {
      collectionName: result.collectionName,
      nativeVariants: result.variants.map(({ id }) => id),
      registryId: 'source-icons-test',
      registryVersion: '1.0.0',
      registryHash: `sha256-${'1'.repeat(64)}`,
      resolverId: 'source-icons-test-resolver',
      resolverVersion: '1.0.0',
      resolverHash: `sha256-${'2'.repeat(64)}`,
      rawAssetSha256: '3'.repeat(64),
      normalizedAssetSha256: sha256,
      author: 'Test author',
      license: { status: 'unavailable', text: { status: 'unavailable' } },
      sourceUrl: 'https://example.com/source',
      brand: result.brand,
    },
    canonicalAsset: {
      kind: 'path-only-svg',
      name: result.name,
      byteLength: 1,
      viewBox: { minX: 0, minY: 0, width: 1, height: 1 },
      paths: [{ d: 'M 0 0 H 1 V 1 Z', fill: color, fillRule: 'nonzero', opacity: 1 }],
      filledBounds: { minX: 0, minY: 0, width: 1, height: 1 },
      normalizedSource: '<svg/>',
      sha256,
    },
    sha256,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

describe('Source Icons service', () => {
  it('publishes a verified cached search before the complete same-origin search', async () => {
    const cached = entry({ provider: 'lucide', collectionId: 'lucide', collectionName: 'Lucide', iconId: 'home-lucide', name: 'Home Lucide', variant: 'outline' })
    const network = entry({ provider: 'tabler', collectionId: 'tabler', collectionName: 'Tabler Icons', iconId: 'home', name: 'Home', variant: 'outline' })
    const service = createSourceIconsService({
      registry: {
        async searchCached() { return [cached] },
        async search() { return [cached, network] },
        async resolve() { throw new Error('not used') },
      },
      async resolver() { throw new Error('not used') },
    })

    const immediate = await service.searchCached({ query: 'home', category: 'all' })
    expect(immediate.status).toBe('applied')
    if (immediate.status === 'applied') expect(immediate.value.results.map(({ provider }) => provider)).toEqual(['lucide'])
    const complete = await service.search({ query: 'home', category: 'all' })
    expect(complete.status).toBe('applied')
    if (complete.status === 'applied') expect(complete.value.results.map(({ provider }) => provider)).toEqual(['tabler', 'lucide'])
  })

  it('starts complete discovery from the newest edit without waiting for the cached stage', async () => {
    const cached = deferred<readonly SourceIconRegistryEntry[]>()
    const complete = deferred<readonly SourceIconRegistryEntry[]>()
    const cachedEntry = entry({ iconId: 'cached-home', name: 'Cached Home' })
    const remoteEntry = entry({ provider: 'iconify', collectionId: 'mdi', iconId: 'home', name: 'Home' })
    let completeStarted = false
    const cachedWindows: SourceIconResult[][] = []
    const service = createSourceIconsService({
      registry: {
        searchCached() { return cached.promise },
        search() {
          completeStarted = true
          return complete.promise
        },
        async resolve() { throw new Error('not used') },
      },
      async resolver() { throw new Error('not used') },
    })

    const pending = service.searchProgressive(
      { query: 'home', category: 'all' },
      (window) => cachedWindows.push([...window.results]),
    )
    expect(completeStarted).toBe(true)
    cached.resolve([cachedEntry])
    await Promise.resolve()
    await Promise.resolve()
    expect(cachedWindows.map((results) => results.map(({ iconId }) => iconId))).toEqual([['cached-home']])
    complete.resolve([cachedEntry, remoteEntry])

    await expect(pending).resolves.toMatchObject({
      status: 'applied',
      generation: 1,
      value: { results: [{ iconId: 'home' }, { iconId: 'cached-home' }] },
    })
  })

  it('normalizes search, filters every category, and returns a stable local order', async () => {
    const entries = [
      entry({ iconId: 'home-work', name: 'Home Work' }),
      entry({ iconId: 'home', name: 'Home' }),
      entry({ provider: 'twemoji', collectionId: 'twemoji', collectionName: 'Twemoji', iconId: '1f3e0', name: 'House Emoji', variant: 'color', colorMode: 'preserve-palette' }),
      entry({ provider: 'simple-icons', collectionId: 'simple-icons', collectionName: 'Simple Icons', iconId: 'home-assistant', name: 'Home Assistant', brand: true }),
      entry({ iconId: 'apartment', name: 'Apartment', searchTerms: ['home', 'building'] }),
    ]
    const seenQueries: string[] = []
    const service = createSourceIconsService({
      registry: {
        async search({ query }) {
          seenQueries.push(query)
          return entries
        },
        async resolve() { throw new Error('not used') },
      },
      async resolver() { throw new Error('not used') },
    })

    const all = await service.search({ query: '  HOME\u3000 ', category: 'all' })
    expect(all.status).toBe('applied')
    if (all.status !== 'applied') throw new Error('Expected an applied search.')
    expect(seenQueries).toEqual(['home'])
    expect(all.value.results.map(({ iconId }) => iconId)).toEqual([
      'home',
      'home-assistant',
      'home-work',
      'apartment',
    ])

    for (const [category, expected] of [
      ['open-source', ['home', 'home-work', 'apartment']],
      ['brands', ['home-assistant']],
      ['emoji', []],
    ] as const) {
      const outcome = await service.search({ query: 'home', category })
      expect(outcome.status).toBe('applied')
      if (outcome.status === 'applied') expect(outcome.value.results.map(({ iconId }) => iconId)).toEqual(expected)
    }
  })

  it('uses distinct result and Source replacement identities', () => {
    const filled = { provider: 'material-symbols', collectionId: 'material-symbols', iconId: 'home', variant: 'filled' }
    const round = { provider: 'material-symbols', collectionId: 'material-symbols', iconId: 'home', variant: 'round' }

    expect(sourceIconResultIdentity(filled)).not.toBe(sourceIconResultIdentity(round))
    expect(sourceIconReplacementIdentity(filled)).toBe(sourceIconReplacementIdentity(round))
    expect(sourceIconResultIdentity(filled)).toContain('filled')
  })

  it('selects a same-name result by its stable catalog identity', () => {
    const lucide = searchedResult(entry({
      provider: 'lucide',
      collectionId: 'lucide',
      collectionName: 'Lucide',
      iconId: 'air-vent',
      name: 'Air Vent',
      variant: 'outline',
    }))
    const material = searchedResult(entry({ iconId: 'air_vent', name: 'Air Vent' }))
    const results = [lucide, material]
    const nameOnlySelection = results.find((result) => result.name === 'Air Vent')
    const stableSelection = results.find(
      (result) => result.resultIdentity === sourceIconResultIdentity(material),
    )

    expect(nameOnlySelection).toMatchObject({
      provider: 'lucide',
      collectionId: 'lucide',
      iconId: 'air-vent',
      variant: 'outline',
    })
    expect(stableSelection).toMatchObject({
      provider: 'material-symbols',
      collectionId: 'material-symbols',
      iconId: 'air_vent',
      variant: 'filled',
    })
  })

  it('reconstructs an exact persisted Source result without consulting the registry', () => {
    const home = entry({
      iconId: 'home',
      name: 'Home',
      variants: [
        { id: 'filled', asset: { shardId: 'material', assetKey: 'home:filled' } },
        { id: 'round', asset: { shardId: 'material', assetKey: 'home:round' } },
      ],
    })
    const restored = sourceIconResultFromCatalogSource(sourceFor(searchedResult(home, 'round')))

    expect(restored).toMatchObject({
      iconId: 'home',
      variant: 'round',
      variants: [{ id: 'filled' }, { id: 'round' }],
    })
  })

  it('resolves preview artwork through the Catalog compiler without changing the action generation or selection snapshot', async () => {
    const home = entry({ iconId: 'home', name: 'Home' })
    let compiled = false
    const resolve = async (identity: SourceIconResult): Promise<CatalogIconRecord> => ({
      ...record(identity),
      rawSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>',
    })
    const service = createSourceIconsService({
      registry: { async search() { return [home] }, resolve },
      async resolver(iconRecord) {
        compiled = true
        expect(iconRecord.rawSvg).toContain('<path')
        return sourceFor(searchedResult(home))
      },
    })
    const searched = await service.search({ query: 'home', category: 'all' })
    if (searched.status !== 'applied') throw new Error('Expected an applied search.')
    const before = service.snapshot()

    const artwork = await service.preview(searched.value.results[0])

    expect(compiled).toBe(true)
    expect(artwork).toBe('<svg/>')
    expect(service.snapshot()).toBe(before)
  })

  it('does not expose remote preview markup when the Catalog compiler rejects it', async () => {
    const home = entry({ provider: 'iconify', collectionId: 'mdi', iconId: 'home', name: 'Home' })
    const service = createSourceIconsService({
      registry: {
        async search() { return [home] },
        async resolve(identity) {
          return {
            ...record(searchedResult(home)),
            ...identity,
            rawSvg: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
          }
        },
      },
      async resolver(iconRecord) {
        if (iconRecord.rawSvg.includes('<script>')) throw new Error('Unsafe SVG element: script')
        return sourceFor(searchedResult(home))
      },
    })
    const searched = await service.search({ query: 'home', category: 'all' })
    if (searched.status !== 'applied') throw new Error('Expected an applied search.')

    await expect(service.preview(searched.value.results[0])).rejects.toThrow('Unsafe SVG element: script')
  })

  it('bounds the retained results and exposes them through incremental windows', async () => {
    const service = createSourceIconsService({
      registry: {
        async search() {
          return Array.from({ length: 9 }, (_, index) => entry({
            iconId: `icon-${String(index).padStart(2, '0')}`,
            name: `Icon ${String(index).padStart(2, '0')}`,
          }))
        },
        async resolve() { throw new Error('not used') },
      },
      async resolver() { throw new Error('not used') },
      resultLimit: 7,
      windowSize: 3,
    })

    const searched = await service.search({ query: '', category: 'all' })
    expect(searched.status).toBe('applied')
    if (searched.status !== 'applied') throw new Error('Expected an applied search.')
    expect(searched.value).toMatchObject({ matchedCount: 9, retainedCount: 7, visibleCount: 3, hasMore: true, truncated: true })
    expect(searched.value.results).toHaveLength(3)
    expect(service.loadMore()).toMatchObject({ visibleCount: 6, hasMore: true })
    const complete = service.loadMore()
    if (!complete) throw new Error('Expected the final search window.')
    expect(complete).toMatchObject({ visibleCount: 7, retainedCount: 7, hasMore: false })
    expect(complete.results).toHaveLength(7)
  })

  it('makes pagination the newest action so an older complete search cannot reset its window', async () => {
    const cached = Array.from({ length: 5 }, (_, index) => entry({
      iconId: `cached-${index}`,
      name: `Cached ${index}`,
    }))
    const complete = deferred<readonly SourceIconRegistryEntry[]>()
    let completeSignal: AbortSignal | undefined
    const service = createSourceIconsService({
      registry: {
        async searchCached() { return cached },
        search({ signal }) {
          completeSignal = signal
          return complete.promise
        },
        async resolve() { throw new Error('not used') },
      },
      async resolver() { throw new Error('not used') },
      windowSize: 2,
    })
    const immediate = await service.searchCached({ query: 'cached', category: 'all' })
    expect(immediate).toMatchObject({ status: 'applied', generation: 1, value: { visibleCount: 2 } })
    const pending = service.search({ query: 'cached', category: 'all' })

    expect(service.loadMore()).toMatchObject({ visibleCount: 4 })
    expect(service.snapshot()).toMatchObject({ generation: 3, activity: 'idle', search: { visibleCount: 4 } })
    expect(completeSignal?.aborted).toBe(true)
    complete.resolve([entry({ iconId: 'remote', name: 'Remote' })])
    await expect(pending).resolves.toMatchObject({ status: 'superseded', generation: 2 })
    expect(service.snapshot()).toMatchObject({ generation: 3, search: { visibleCount: 4 } })
  })

  it('keeps deterministic provider fairness through initial and retained public windows without weakening rank, category, or native variants', async () => {
    const material = Array.from({ length: 20 }, (_, index) => entry({
      iconId: `alpha-${String(index).padStart(3, '0')}`,
      name: `Alpha ${String(index).padStart(3, '0')}`,
    }))
    const providerEntries = (provider: 'lucide' | 'tabler' | 'heroicons', collectionName: string, variant: string) => (
      Array.from({ length: 4 }, (_, index) => entry({
        provider,
        collectionId: provider,
        collectionName,
        iconId: `${provider}-${index}`,
        name: `Zulu ${collectionName} ${index}`,
        variant,
      }))
    )
    const phosphorVariants = ['thin', 'light', 'regular', 'bold', 'fill', 'duotone'].map((id) => ({
      id,
      asset: { shardId: 'phosphor-assets', assetKey: `phosphor-0:${id}` },
    }))
    const browseEntries = [
      ...material,
      ...providerEntries('lucide', 'Lucide', 'outline'),
      ...providerEntries('tabler', 'Tabler Icons', 'outline'),
      entry({
        provider: 'phosphor',
        collectionId: 'phosphor',
        collectionName: 'Phosphor Icons',
        iconId: 'phosphor-0',
        name: 'Zulu Phosphor',
        variants: phosphorVariants,
      }),
      ...providerEntries('heroicons', 'Heroicons', '24-outline'),
    ]
    const service = createSourceIconsService({
      registry: {
        async search(request) {
          if (request.category === 'brands') {
            return [entry({ provider: 'simple-icons', collectionId: 'simple-icons', collectionName: 'Simple Icons', iconId: 'brand-only', name: 'Brand only', brand: true })]
          }
          if (request.query.length > 0) {
            return [
              entry({ provider: 'tabler', collectionId: 'tabler', collectionName: 'Tabler Icons', iconId: 'exact-target', name: 'Exact target', variant: 'outline' }),
              entry({ provider: 'heroicons', collectionId: 'heroicons', collectionName: 'Heroicons', iconId: 'exact-target-extra', name: 'Exact target extra', variant: '24-outline' }),
            ]
          }
          return browseEntries
        },
        async resolve() { throw new Error('not used') },
      },
      async resolver() { throw new Error('not used') },
      resultLimit: 20,
      windowSize: 10,
    })

    const browsed = await service.search({ query: '', category: 'all' })
    if (browsed.status !== 'applied') throw new Error('Expected an applied browse.')
    const pinnedProviders = ['material-symbols', 'lucide', 'tabler', 'phosphor', 'heroicons']
    expect(browsed.value.results.map(({ provider }) => provider)).toEqual([
      ...pinnedProviders,
      ...pinnedProviders,
    ])
    let retained = browsed.value
    while (retained.hasMore) retained = service.loadMore() ?? retained
    expect(retained.retainedCount).toBe(20)
    expect(Object.fromEntries(pinnedProviders.map((provider) => [
      provider,
      retained.results.filter((result) => result.provider === provider).length,
    ]))).toEqual(Object.fromEntries(pinnedProviders.map((provider) => [provider, 4])))
    expect(retained.results.filter(({ provider }) => provider === 'phosphor').every(({ variants }) => (
      variants.map(({ id }) => id).join(',') === phosphorVariants.map(({ id }) => id).join(',')
    ))).toBe(true)
    const repeated = await service.search({ query: '', category: 'all' })
    if (repeated.status !== 'applied') throw new Error('Expected a repeated applied browse.')
    expect(repeated.value.results.map(({ resultIdentity }) => resultIdentity)).toEqual(
      browsed.value.results.map(({ resultIdentity }) => resultIdentity),
    )

    const ranked = await service.search({ query: 'exact target', category: 'all' })
    if (ranked.status !== 'applied') throw new Error('Expected an applied ranked search.')
    expect(ranked.value.results.slice(0, 2).map(({ iconId }) => iconId)).toEqual(['exact-target', 'exact-target-extra'])

    const brands = await service.search({ query: '', category: 'brands' })
    if (brands.status !== 'applied') throw new Error('Expected an applied brand search.')
    expect(brands.value.results.map(({ iconId }) => iconId)).toEqual(['brand-only'])
  })

  it('routes category searches through one bounded registry-agnostic request', async () => {
    const requests: Array<{ query: string; category: string; limit?: number; signal?: AbortSignal }> = []
    const service = createSourceIconsService({
      registry: {
        async search(request) {
          requests.push(request)
          return []
        },
        async resolve() { throw new Error('not used') },
      },
      async resolver() { throw new Error('not used') },
      resultLimit: 7,
    })

    await service.search({ query: 'grinning face', category: 'emoji' })
    await service.search({ query: 'home', category: 'open-source' })
    await service.search({ query: 'logo', category: 'brands' })
    await service.search({ query: '', category: 'all' })

    expect(requests.map(({ query, category, limit }) => ({ query, category, limit }))).toEqual([
      { query: 'grinning face', category: 'emoji', limit: 8 },
      { query: 'home', category: 'open-source', limit: 8 },
      { query: 'logo', category: 'brands', limit: 8 },
      { query: '', category: 'all', limit: 8 },
    ])
    expect(requests.every(({ signal }) => signal instanceof AbortSignal)).toBe(true)
  })

  it('passes lazy-preview cancellation ownership to the registry resolver', async () => {
    const home = entry({ iconId: 'home', name: 'Home' })
    let previewSignal: AbortSignal | undefined
    const service = createSourceIconsService({
      registry: {
        async search() { return [home] },
        async resolve(_identity, options) {
          previewSignal = options?.signal
          return record(searchedResult(home))
        },
      },
      async resolver() { return sourceFor(searchedResult(home)) },
    })
    const controller = new AbortController()

    await expect(service.preview(searchedResult(home), { signal: controller.signal }))
      .resolves.toContain('<svg')
    expect(previewSignal).toBe(controller.signal)
  })

  it('shares one generation across search, select, style, and color', async () => {
    const home = entry({
      iconId: 'home',
      name: 'Home',
      variants: [
        { id: 'filled', asset: { shardId: 'test-shard', assetKey: 'home:filled' } },
        { id: 'round', asset: { shardId: 'test-shard', assetKey: 'home:round' } },
      ],
    })
    const resolved: string[] = []
    const service = createSourceIconsService({
      registry: {
        async search() { return [home] },
        async resolve(identity) {
          resolved.push(identity.variant)
          const result: SourceIconResult = {
            ...searchedResult(home, identity.variant),
          }
          return record({
            ...result,
          })
        },
      },
      async resolver(iconRecord, options) {
        const result = searchedResult(home, iconRecord.variant)
        return sourceFor(result, options.color)
      },
    })

    const searched = await service.search({ query: 'home', category: 'all' })
    if (searched.status !== 'applied') throw new Error('Expected an applied search.')
    const result = searched.value.results[0]
    const selected = await service.select(result)
    const styled = await service.style(result, 'round')
    const colored = await service.color(result, { red: 255, green: 0, blue: 0, alpha: 255 })

    expect([searched, selected, styled, colored].map(({ generation }) => generation)).toEqual([1, 2, 3, 4])
    expect(resolved).toEqual(['filled', 'round', 'filled'])
    expect(service.snapshot()).toMatchObject({ generation: 4, activity: 'idle', selection: { intent: { color: { red: 255 } } } })
  })

  it('keeps stale success, failure, and cleanup from replacing the newest action', async () => {
    const home = entry({ iconId: 'home', name: 'Home' })
    const staleResolution = deferred<CatalogIconRecord>()
    const currentResolution = deferred<CatalogIconRecord>()
    let resolves = 0
    const service = createSourceIconsService({
      registry: {
        async search() { return [home] },
        resolve() {
          resolves += 1
          return resolves === 1 ? staleResolution.promise : currentResolution.promise
        },
      },
      async resolver(iconRecord, options) {
        const result = searchedResult(home, iconRecord.variant)
        return sourceFor(result, options.color)
      },
    })
    const searched = await service.search({ query: '', category: 'all' })
    if (searched.status !== 'applied') throw new Error('Expected an applied search.')
    const result = searched.value.results[0]

    const stale = service.select(result)
    const current = service.color(result, { red: 255, green: 0, blue: 0, alpha: 255 })
    staleResolution.reject(new Error('stale failure'))
    await expect(stale).resolves.toMatchObject({ status: 'superseded', generation: 2 })
    expect(service.snapshot()).toMatchObject({ generation: 3, activity: 'color', error: undefined })

    currentResolution.resolve(record(result))
    await expect(current).resolves.toMatchObject({ status: 'applied', generation: 3 })
    expect(service.snapshot()).toMatchObject({ generation: 3, activity: 'idle', selection: { intent: { color: { red: 255 } } }, error: undefined })
  })

  it('does not apply a stale successful resolution over a newer pending action', async () => {
    const home = entry({ iconId: 'home', name: 'Home' })
    const staleResolution = deferred<CatalogIconRecord>()
    const currentResolution = deferred<CatalogIconRecord>()
    let resolves = 0
    const service = createSourceIconsService({
      registry: {
        async search() { return [home] },
        resolve() {
          resolves += 1
          return resolves === 1 ? staleResolution.promise : currentResolution.promise
        },
      },
      async resolver(iconRecord, options) {
        return sourceFor(searchedResult(home, iconRecord.variant), options.color)
      },
    })
    const searched = await service.search({ query: '', category: 'all' })
    if (searched.status !== 'applied') throw new Error('Expected an applied search.')
    const result = searched.value.results[0]

    const stale = service.select(result)
    const current = service.color(result, { red: 255, green: 0, blue: 0, alpha: 255 })
    staleResolution.resolve(record(result))
    await expect(stale).resolves.toMatchObject({ status: 'superseded', generation: 2 })
    expect(service.snapshot()).toMatchObject({ generation: 3, activity: 'color' })
    expect(service.snapshot()).not.toHaveProperty('selection')

    currentResolution.resolve(record(result))
    await expect(current).resolves.toMatchObject({ status: 'applied', generation: 3 })
    expect(service.snapshot()).toMatchObject({ generation: 3, activity: 'idle', selection: { intent: { color: { red: 255 } } } })
  })

  it('supersedes an older search when a selection becomes the newest action', async () => {
    const home = entry({ iconId: 'home', name: 'Home' })
    const staleSearch = deferred<readonly SourceIconRegistryEntry[]>()
    const result = searchedResult(home)
    let staleSignal: AbortSignal | undefined
    const service = createSourceIconsService({
      registry: {
        search(request) {
          staleSignal = request.signal
          return staleSearch.promise
        },
        async resolve() { return record(result) },
      },
      async resolver(iconRecord, options) {
        return sourceFor(searchedResult(home, iconRecord.variant), options.color)
      },
    })

    const searching = service.search({ query: 'home', category: 'all' })
    const selecting = service.select(result)
    staleSearch.resolve([home])

    await expect(searching).resolves.toMatchObject({ status: 'superseded', generation: 1 })
    expect(staleSignal?.aborted).toBe(true)
    await expect(selecting).resolves.toMatchObject({ status: 'applied', generation: 2 })
    expect(service.snapshot()).toMatchObject({ generation: 2, activity: 'idle', selection: { intent: { iconId: 'home' } } })
    expect(service.snapshot()).not.toHaveProperty('search')
  })

  it('returns a current failure without clearing the last valid search or selection', async () => {
    const home = entry({ iconId: 'home', name: 'Home' })
    let shouldFail = false
    const service = createSourceIconsService({
      registry: {
        async search() { return [home] },
        async resolve(identity) {
          if (shouldFail) throw new Error('asset unavailable')
          return record(searchedResult(home, identity.variant))
        },
      },
      async resolver(iconRecord, options) {
        return sourceFor(searchedResult(home, iconRecord.variant), options.color)
      },
    })
    const searched = await service.search({ query: '', category: 'all' })
    if (searched.status !== 'applied') throw new Error('Expected an applied search.')
    const selected = await service.select(searched.value.results[0])
    expect(selected.status).toBe('applied')

    shouldFail = true
    const failed = await service.select(searched.value.results[0])
    expect(failed).toMatchObject({ status: 'failed', error: { message: 'asset unavailable' } })
    expect(service.snapshot()).toMatchObject({
      activity: 'idle',
      search: { results: [{ iconId: 'home' }] },
      selection: { intent: { iconId: 'home' } },
      error: { message: 'asset unavailable' },
    })
  })
})
