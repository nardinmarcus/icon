import type { CatalogIconRecord } from './compiler'
import type {
  SourceIconCategory,
  SourceIconIdentity,
  SourceIconRegistryEntry,
  SourceIconRegistrySearchOutput,
  SourceIconRegistrySearchResponse,
} from './service'

type SearchInput = Readonly<{
  query: string
  category: SourceIconCategory
  limit?: number
  signal?: AbortSignal
}>

type OfflineCoreRegistry = Readonly<{
  search(input: Readonly<{ query: string; provider?: 'material-symbols' | 'twemoji'; limit?: number; signal?: AbortSignal }>): Promise<readonly SourceIconRegistryEntry[]>
  resolve(identity: SourceIconIdentity, options?: Readonly<{ signal?: AbortSignal }>): Promise<CatalogIconRecord>
}>

type OpenSourceRegistry = Readonly<{
  search(input: Readonly<{ query: string; brand?: boolean; limit?: number; signal?: AbortSignal }>): Promise<SourceIconRegistrySearchOutput>
  searchCached(input: Readonly<{ query: string; brand?: boolean; limit?: number; signal?: AbortSignal }>): Promise<SourceIconRegistrySearchOutput>
  resolve(identity: SourceIconIdentity, options?: Readonly<{ signal?: AbortSignal }>): Promise<CatalogIconRecord>
}>

type IconifyRegistry = Readonly<{
  search(input: SearchInput): Promise<SourceIconRegistrySearchOutput>
  resolve(identity: SourceIconIdentity, options?: Readonly<{ signal?: AbortSignal }>): Promise<CatalogIconRecord>
}>

const openSourceProviders = new Set(['lucide', 'tabler', 'phosphor', 'heroicons'])

export function createCompositeSourceIconRegistry(dependencies: Readonly<{
  offlineCore: OfflineCoreRegistry
  openSource: OpenSourceRegistry
  iconify?: IconifyRegistry
}>) {
  function response(
    entries: readonly SourceIconRegistryEntry[],
    notices: readonly string[] = [],
  ): SourceIconRegistrySearchResponse {
    return Object.freeze({ entries: Object.freeze([...entries]), notices: Object.freeze([...notices]) })
  }

  function normalize(output: SourceIconRegistrySearchOutput): SourceIconRegistrySearchResponse {
    if (Array.isArray(output)) return response(output)
    const result = output as SourceIconRegistrySearchResponse
    return response(result.entries, result.notices)
  }

  function throwIfAborted(signal?: AbortSignal): void {
    if (!signal?.aborted) return
    throw signal.reason instanceof Error
      ? signal.reason
      : new DOMException('Source icon search was superseded.', 'AbortError')
  }

  async function coreSearch(input: SearchInput): Promise<readonly SourceIconRegistryEntry[]> {
    if (input.category === 'brands') return []
    const provider = input.category === 'emoji'
      ? 'twemoji' as const
      : input.category === 'open-source'
        ? 'material-symbols' as const
        : undefined
    return dependencies.offlineCore.search({
      query: input.query,
      ...(provider ? { provider } : {}),
      ...(input.limit ? { limit: input.limit } : {}),
      ...(input.signal ? { signal: input.signal } : {}),
    })
  }

  async function openSearch(
    input: SearchInput,
    mode: 'cached' | 'complete',
  ): Promise<SourceIconRegistrySearchResponse> {
    if (input.category === 'emoji') return response([])
    return normalize(await (mode === 'cached' ? dependencies.openSource.searchCached : dependencies.openSource.search)({
      query: input.query,
      ...(input.category === 'brands'
        ? { brand: true }
        : input.category === 'open-source'
          ? { brand: false }
          : {}),
      ...(input.limit ? { limit: input.limit } : {}),
      ...(input.signal ? { signal: input.signal } : {}),
    }))
  }

  async function resilientOpenSearch(
    input: SearchInput,
    mode: 'cached' | 'complete',
  ): Promise<SourceIconRegistrySearchResponse> {
    let cached = response([])
    if (mode === 'complete') {
      try {
        cached = await openSearch(input, 'cached')
      } catch {
        throwIfAborted(input.signal)
      }
    }
    try {
      const open = await openSearch(input, mode)
      return open
    } catch {
      throwIfAborted(input.signal)
      return response(cached.entries, [
        ...cached.notices,
        'Open-source catalogs unavailable · verified cached results remain available.',
      ])
    }
  }

  async function iconifySearch(
    input: SearchInput,
    mode: 'cached' | 'complete',
  ): Promise<SourceIconRegistrySearchResponse> {
    if (mode === 'cached' || !dependencies.iconify || !input.query) return response([])
    try {
      return normalize(await dependencies.iconify.search(input))
    } catch {
      throwIfAborted(input.signal)
      return response([], ['Iconify unavailable · local and verified cached results remain available.'])
    }
  }

  async function search(input: SearchInput, mode: 'cached' | 'complete') {
    const [core, open, iconify] = await Promise.all([
      coreSearch(input),
      resilientOpenSearch(input, mode),
      iconifySearch(input, mode),
    ])
    return response(
      [...core, ...open.entries, ...iconify.entries],
      [...open.notices, ...iconify.notices],
    )
  }

  return Object.freeze({
    search(input: SearchInput) {
      return search(input, 'complete')
    },
    searchCached(input: SearchInput) {
      return search(input, 'cached')
    },
    resolve(identity: SourceIconIdentity, options?: Readonly<{ signal?: AbortSignal }>) {
      return identity.provider === 'iconify' && dependencies.iconify
        ? dependencies.iconify.resolve(identity, options)
        : openSourceProviders.has(identity.provider)
        ? dependencies.openSource.resolve(identity, options)
        : dependencies.offlineCore.resolve(identity, options)
    },
  })
}
