import type { CatalogLicense, Color, ImportedCatalog } from '../model/types'
import type { CatalogIconRecord } from './compiler'

export type SourceIconCategory = 'all' | 'open-source' | 'brands' | 'emoji'
export type SourceIconResultCategory = Exclude<SourceIconCategory, 'all'>
export type SourceIconActivity = 'idle' | 'search' | 'select' | 'style' | 'color'

export type SourceIconAssetReference = Readonly<{
  shardId: string
  assetKey: string
}>

export type SourceIconRegistryEntry = Readonly<{
  provider: string
  collectionId: string
  collectionName: string
  iconId: string
  name: string
  searchTerms: readonly string[]
  colorMode: 'monochrome' | 'preserve-palette'
  resultCategory?: SourceIconResultCategory
  variants: readonly Readonly<{
    id: string
    asset: SourceIconAssetReference
  }>[]
  author: string
  license: CatalogLicense
  sourceUrl: string
  attribution?: string
  brand: boolean
}>

export type SourceIconIdentity = Readonly<{
  provider: string
  collectionId: string
  iconId: string
  variant: string
}>

export type SourceIconReplacementIdentity = Omit<SourceIconIdentity, 'variant'>

export type SourceIconResult = Readonly<SourceIconIdentity & {
  collectionName: string
  name: string
  category: SourceIconResultCategory
  colorMode: SourceIconRegistryEntry['colorMode']
  author: string
  license: CatalogLicense
  sourceUrl: string
  attribution?: string
  brand: boolean
  variants: SourceIconRegistryEntry['variants']
  asset: SourceIconAssetReference
  resultIdentity: string
  sourceReplacementIdentity: string
}>

export type SourceIconSearchWindow = Readonly<{
  query: string
  category: SourceIconCategory
  results: readonly SourceIconResult[]
  matchedCount: number
  retainedCount: number
  visibleCount: number
  hasMore: boolean
  truncated: boolean
  notices: readonly string[]
}>

export type SourceIconRegistrySearchResponse = Readonly<{
  entries: readonly SourceIconRegistryEntry[]
  notices: readonly string[]
}>

export type SourceIconRegistrySearchOutput =
  | readonly SourceIconRegistryEntry[]
  | SourceIconRegistrySearchResponse

export type SourceIconActionOutcome<T> = Readonly<
  | { status: 'applied'; generation: number; value: T }
  | { status: 'superseded'; generation: number }
  | { status: 'failed'; generation: number; error: Error }
>

export type SourceIconsRegistry = Readonly<{
  search(request: Readonly<{
    query: string
    category: SourceIconCategory
    limit?: number
    signal?: AbortSignal
  }>): Promise<SourceIconRegistrySearchOutput>
  searchCached?(request: Readonly<{
    query: string
    category: SourceIconCategory
    limit?: number
    signal?: AbortSignal
  }>): Promise<SourceIconRegistrySearchOutput>
  resolve(identity: SourceIconIdentity, options?: Readonly<{ signal?: AbortSignal }>): Promise<CatalogIconRecord>
}>

export type SourceIconResolver = (
  record: CatalogIconRecord,
  options: Readonly<{ color?: Color }>,
) => Promise<ImportedCatalog>

export type SourceIconsServiceSnapshot = Readonly<{
  generation: number
  activity: SourceIconActivity
  search?: SourceIconSearchWindow
  selection?: ImportedCatalog
  error?: Error
}>

type RetainedSearch = Readonly<{
  query: string
  category: SourceIconCategory
  results: readonly SourceIconResult[]
  matchedCount: number
  visibleCount: number
  truncated: boolean
  notices: readonly string[]
}>

function identitySegment(value: string): string {
  return encodeURIComponent(value)
}

export function sourceIconResultIdentity(identity: SourceIconIdentity): string {
  return [identity.provider, identity.collectionId, identity.iconId, identity.variant]
    .map(identitySegment)
    .join('::')
}

export function sourceIconReplacementIdentity(identity: SourceIconReplacementIdentity): string {
  return [identity.provider, identity.collectionId, identity.iconId]
    .map(identitySegment)
    .join('::')
}

export function normalizeSourceIconQuery(value: string): string {
  return value.normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ')
}

function resultCategory(entry: SourceIconRegistryEntry): SourceIconResultCategory {
  if (entry.resultCategory) return entry.resultCategory
  if (entry.brand) return 'brands'
  if (entry.provider === 'twemoji' || entry.collectionId === 'twemoji') return 'emoji'
  return 'open-source'
}

function resultFor(
  entry: SourceIconRegistryEntry,
  variant: SourceIconRegistryEntry['variants'][number],
): SourceIconResult {
  const variants = Object.freeze(entry.variants.map((candidate) => Object.freeze({
    id: candidate.id,
    asset: Object.freeze({ ...candidate.asset }),
  })))
  const selectedVariant = variants.find((candidate) => candidate.id === variant.id)
  if (!selectedVariant) throw new Error(`Source Icons variant is missing: ${variant.id}.`)
  const identity = {
    provider: entry.provider,
    collectionId: entry.collectionId,
    iconId: entry.iconId,
    variant: variant.id,
  }
  return Object.freeze({
    ...identity,
    collectionName: entry.collectionName,
    name: entry.name,
    category: resultCategory(entry),
    colorMode: entry.colorMode,
    author: entry.author,
    license: entry.license,
    sourceUrl: entry.sourceUrl,
    ...(entry.attribution ? { attribution: entry.attribution } : {}),
    brand: entry.brand,
    variants,
    asset: selectedVariant.asset,
    resultIdentity: sourceIconResultIdentity(identity),
    sourceReplacementIdentity: sourceIconReplacementIdentity(identity),
  })
}

export function sourceIconResultFromCatalogSource(source: ImportedCatalog): SourceIconResult {
  const variants = source.provenance.nativeVariants.map((id) => Object.freeze({
    id,
    asset: Object.freeze({
      shardId: 'embedded-project',
      assetKey: `${source.provenance.rawAssetSha256}:${id}`,
    }),
  }))
  const entry: SourceIconRegistryEntry = Object.freeze({
    provider: source.intent.provider,
    collectionId: source.intent.collectionId,
    collectionName: source.provenance.collectionName,
    iconId: source.intent.iconId,
    name: source.name,
    searchTerms: Object.freeze([]),
    colorMode: source.intent.colorMode,
    variants: Object.freeze(variants),
    author: source.provenance.author,
    license: source.provenance.license,
    sourceUrl: source.provenance.sourceUrl,
    ...(source.provenance.attribution ? { attribution: source.provenance.attribution } : {}),
    brand: source.provenance.brand,
  })
  const selected = entry.variants.find(({ id }) => id === source.intent.variant)
  if (!selected) throw new Error('Persisted Catalog Source is missing its selected native variant.')
  return resultFor(entry, selected)
}

function lexicalCompare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function searchableValues(entry: SourceIconRegistryEntry): readonly string[] {
  return [entry.name, entry.iconId, entry.collectionName, entry.provider, ...entry.searchTerms]
    .map(normalizeSourceIconQuery)
}

function matchRank(entry: SourceIconRegistryEntry, query: string): number | undefined {
  if (!query) return 0
  const values = searchableValues(entry)
  if (values[0] === query || values[1] === query) return 0
  if (values[0].startsWith(query) || values[1].startsWith(query)) return 1
  const queryParts = query.split(' ')
  const tokens = values.flatMap((value) => value.split(/[^\p{L}\p{N}]+/u).filter(Boolean))
  if (queryParts.every((part) => tokens.some((token) => token.startsWith(part)))) return 2
  if (queryParts.every((part) => values.some((value) => value.includes(part)))) return 3
  return undefined
}

function stableResults(
  entries: readonly SourceIconRegistryEntry[],
  query: string,
  category: SourceIconCategory,
): readonly SourceIconResult[] {
  const ranked = entries.flatMap((entry) => {
    const categoryMatches = category === 'all' || category === resultCategory(entry)
    if (!categoryMatches) return []
    const rank = matchRank(entry, query)
    return rank === undefined ? [] : [{ entry, rank }]
  })
  const providerOrder = [...new Set(ranked.map(({ entry }) => entry.provider))]
  ranked.sort((left, right) => (
    left.rank - right.rank
    || lexicalCompare(normalizeSourceIconQuery(left.entry.name), normalizeSourceIconQuery(right.entry.name))
    || lexicalCompare(left.entry.provider, right.entry.provider)
    || lexicalCompare(left.entry.collectionId, right.entry.collectionId)
    || lexicalCompare(left.entry.iconId, right.entry.iconId)
  ))

  const identities = new Set<string>()
  const results: SourceIconResult[] = []
  for (const { entry } of ranked) {
    for (const variant of [...entry.variants].sort((left, right) => lexicalCompare(left.id, right.id))) {
      const result = resultFor(entry, variant)
      if (identities.has(result.resultIdentity)) continue
      identities.add(result.resultIdentity)
      results.push(result)
    }
  }
  if (query.length > 0) return Object.freeze(results)

  const byProvider = new Map(providerOrder.map((provider) => [
    provider,
    results.filter((result) => result.provider === provider),
  ]))
  const fair: SourceIconResult[] = []
  for (let index = 0; fair.length < results.length; index += 1) {
    for (const provider of providerOrder) {
      const candidate = byProvider.get(provider)?.[index]
      if (candidate) fair.push(candidate)
    }
  }
  return Object.freeze(fair)
}

function searchWindow(search: RetainedSearch): SourceIconSearchWindow {
  const results = Object.freeze(search.results.slice(0, search.visibleCount))
  return Object.freeze({
    query: search.query,
    category: search.category,
    results,
    matchedCount: search.matchedCount,
    retainedCount: search.results.length,
    visibleCount: results.length,
    hasMore: results.length < search.results.length,
    truncated: search.truncated,
    notices: search.notices,
  })
}

function normalizedError(caught: unknown): Error {
  return caught instanceof Error ? caught : new Error('Source Icons action failed.')
}

function normalizedRegistrySearchOutput(output: SourceIconRegistrySearchOutput): SourceIconRegistrySearchResponse {
  if (Array.isArray(output)) {
    return Object.freeze({ entries: output, notices: Object.freeze([]) })
  }
  const response = output as SourceIconRegistrySearchResponse
  return Object.freeze({
    entries: Object.freeze([...response.entries]),
    notices: Object.freeze([...response.notices]),
  })
}

function positiveInteger(value: number, label: string): number {
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${label} must be a positive integer.`)
  return value
}

function sameIdentity(left: SourceIconIdentity, right: SourceIconIdentity): boolean {
  return sourceIconResultIdentity(left) === sourceIconResultIdentity(right)
}

export function createSourceIconsService(dependencies: Readonly<{
  registry: SourceIconsRegistry
  resolver: SourceIconResolver
  resultLimit?: number
  windowSize?: number
}>) {
  const resultLimit = positiveInteger(dependencies.resultLimit ?? 200, 'Source Icons result limit')
  const windowSize = positiveInteger(dependencies.windowSize ?? 100, 'Source Icons window size')
  let generation = 0
  let activeActionController: AbortController | undefined
  let retainedSearch: RetainedSearch | undefined
  let snapshot: SourceIconsServiceSnapshot = Object.freeze({ generation, activity: 'idle' })

  function begin(activity: Exclude<SourceIconActivity, 'idle'>) {
    activeActionController?.abort()
    const controller = new AbortController()
    activeActionController = controller
    generation += 1
    snapshot = Object.freeze({ ...snapshot, generation, activity, error: undefined })
    return Object.freeze({ generation, controller, signal: controller.signal })
  }

  function finish(action: Readonly<{ generation: number; controller: AbortController }>): void {
    if (generation !== action.generation) return
    if (activeActionController === action.controller) activeActionController = undefined
    snapshot = Object.freeze({ ...snapshot, activity: 'idle' })
  }

  function superseded(actionGeneration: number): SourceIconActionOutcome<never> {
    return Object.freeze({ status: 'superseded', generation: actionGeneration })
  }

  function publishSearch(
    registryResult: SourceIconRegistrySearchResponse,
    query: string,
    category: SourceIconCategory,
  ): SourceIconSearchWindow {
    const allResults = stableResults(registryResult.entries, query, category)
    const results = Object.freeze(allResults.slice(0, resultLimit))
    retainedSearch = Object.freeze({
      query,
      category,
      results,
      matchedCount: allResults.length,
      visibleCount: Math.min(windowSize, results.length),
      truncated: allResults.length > resultLimit,
      notices: registryResult.notices,
    })
    const value = searchWindow(retainedSearch)
    snapshot = Object.freeze({ ...snapshot, search: value, error: undefined })
    return value
  }

  async function resolveAction(
    activity: 'select' | 'style' | 'color',
    identity: SourceIconIdentity,
    color?: Color,
  ): Promise<SourceIconActionOutcome<ImportedCatalog>> {
    const action = begin(activity)
    try {
      const record = await dependencies.registry.resolve(identity, { signal: action.signal })
      if (generation !== action.generation) return superseded(action.generation)
      if (!sameIdentity(record, identity)) throw new Error('Source Icons resolver returned a different result identity.')
      const source = await dependencies.resolver(record, { ...(color ? { color } : {}) })
      if (generation !== action.generation) return superseded(action.generation)
      snapshot = Object.freeze({ ...snapshot, selection: source, error: undefined })
      return Object.freeze({ status: 'applied', generation: action.generation, value: source })
    } catch (caught) {
      if (generation !== action.generation) return superseded(action.generation)
      const error = normalizedError(caught)
      snapshot = Object.freeze({ ...snapshot, error })
      return Object.freeze({ status: 'failed', generation: action.generation, error })
    } finally {
      finish(action)
    }
  }

  async function runSearch(
    mode: 'cached' | 'complete',
    request: Readonly<{ query: string; category: SourceIconCategory }>,
  ): Promise<SourceIconActionOutcome<SourceIconSearchWindow>> {
    const action = begin('search')
    try {
      const query = normalizeSourceIconQuery(request.query)
      const registrySearch = mode === 'cached' && dependencies.registry.searchCached
        ? dependencies.registry.searchCached
        : dependencies.registry.search
      const registryResult = normalizedRegistrySearchOutput(await registrySearch({
        query,
        category: request.category,
        limit: resultLimit + 1,
        signal: action.signal,
      }))
      if (generation !== action.generation) return superseded(action.generation)
      const value = publishSearch(registryResult, query, request.category)
      return Object.freeze({ status: 'applied', generation: action.generation, value })
    } catch (caught) {
      if (generation !== action.generation) return superseded(action.generation)
      const error = normalizedError(caught)
      snapshot = Object.freeze({ ...snapshot, error })
      return Object.freeze({ status: 'failed', generation: action.generation, error })
    } finally {
      finish(action)
    }
  }

  return Object.freeze({
    async preview(
      result: SourceIconResult,
      options: Readonly<{ signal?: AbortSignal }> = {},
    ): Promise<string> {
      const record = await dependencies.registry.resolve(result, options)
      if (!sameIdentity(record, result)) {
        throw new Error('Source Icons preview resolver returned a different result identity.')
      }
      const source = await dependencies.resolver(record, {})
      return source.canonicalAsset.normalizedSource
    },

    async searchCached(request: Readonly<{
      query: string
      category: SourceIconCategory
    }>): Promise<SourceIconActionOutcome<SourceIconSearchWindow>> {
      return runSearch('cached', request)
    },

    async search(request: Readonly<{
      query: string
      category: SourceIconCategory
    }>): Promise<SourceIconActionOutcome<SourceIconSearchWindow>> {
      return runSearch('complete', request)
    },

    async searchProgressive(
      request: Readonly<{ query: string; category: SourceIconCategory }>,
      onCached: (window: SourceIconSearchWindow) => void,
    ): Promise<SourceIconActionOutcome<SourceIconSearchWindow>> {
      const action = begin('search')
      const query = normalizeSourceIconQuery(request.query)
      const registryInput = {
        query,
        category: request.category,
        limit: resultLimit + 1,
        signal: action.signal,
      }
      const settle = (promise: Promise<SourceIconRegistrySearchOutput>) => promise.then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason: unknown) => ({ status: 'rejected' as const, reason }),
      )
      const cached = dependencies.registry.searchCached
        ? settle(dependencies.registry.searchCached(registryInput))
        : Promise.resolve(undefined)
      const complete = settle(dependencies.registry.search(registryInput))
      try {
        const cachedResult = await cached
        if (generation !== action.generation) return superseded(action.generation)
        if (cachedResult?.status === 'fulfilled') {
          const cachedWindow = publishSearch(
            normalizedRegistrySearchOutput(cachedResult.value),
            query,
            request.category,
          )
          onCached(cachedWindow)
        }
        const completeResult = await complete
        if (generation !== action.generation) return superseded(action.generation)
        if (completeResult.status === 'rejected') throw completeResult.reason
        const value = publishSearch(
          normalizedRegistrySearchOutput(completeResult.value),
          query,
          request.category,
        )
        return Object.freeze({ status: 'applied', generation: action.generation, value })
      } catch (caught) {
        if (generation !== action.generation) return superseded(action.generation)
        const error = normalizedError(caught)
        snapshot = Object.freeze({ ...snapshot, error })
        return Object.freeze({ status: 'failed', generation: action.generation, error })
      } finally {
        finish(action)
      }
    },

    loadMore(): SourceIconSearchWindow | undefined {
      if (!retainedSearch) return undefined
      const action = begin('search')
      retainedSearch = Object.freeze({
        ...retainedSearch,
        visibleCount: Math.min(retainedSearch.visibleCount + windowSize, retainedSearch.results.length),
      })
      const value = searchWindow(retainedSearch)
      snapshot = Object.freeze({ ...snapshot, search: value })
      finish(action)
      return value
    },

    select(result: SourceIconResult): Promise<SourceIconActionOutcome<ImportedCatalog>> {
      return resolveAction('select', result)
    },

    style(
      result: SourceIconResult,
      variant: string,
      color?: Color,
    ): Promise<SourceIconActionOutcome<ImportedCatalog>> {
      return resolveAction('style', { ...result, variant }, color)
    },

    color(result: SourceIconResult, color: Color): Promise<SourceIconActionOutcome<ImportedCatalog>> {
      if (result.colorMode !== 'monochrome') {
        const action = begin('color')
        const error = new Error('Palette-preserving Source Icons cannot be recolored.')
        snapshot = Object.freeze({ ...snapshot, error })
        finish(action)
        return Promise.resolve(Object.freeze({ status: 'failed', generation: action.generation, error }))
      }
      return resolveAction('color', result, color)
    },

    snapshot(): SourceIconsServiceSnapshot {
      return snapshot
    },
  })
}
