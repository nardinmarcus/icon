import openSourceAuthority from '../../fixtures/source-icons/open-source-authority.v1.json'
import { canonicalJson } from '../core/canonical-json'
import { IconError } from '../core/IconError'
import { deepFreeze } from '../core/freeze'
import { sha256Hex, textBytes } from '../export/artifact'
import type { CatalogLicense } from '../model/types'
import type { CatalogIconRecord } from './compiler'
import { sourceLicenseBinding } from './license-corpus-manifest'
import {
  hasExactOpenSourceIntegrity,
  OPEN_SOURCE_ICON_CACHE_NAME,
  OPEN_SOURCE_ICON_MAX_RESPONSE_BYTES,
  OPEN_SOURCE_ICON_REGISTRY_URL,
  openSourceAssetShardSchema,
  openSourceIndexShardSchema,
  openSourceProviderSchema,
  openSourceRegistrySchema,
  openSourceSearchRoutesSchema,
  type OpenSourceAssetShard,
  type OpenSourceIndexShard,
  type OpenSourceProvider,
  type OpenSourceRegistryManifest,
  type OpenSourceSearchRoutes,
  type OpenSourceShard,
  type OpenSourceShardDescriptor,
} from './open-source-schema'
import type { SourceIconIdentity, SourceIconRegistryEntry, SourceIconRegistrySearchResponse } from './service'

export { OPEN_SOURCE_ICON_CACHE_NAME, OPEN_SOURCE_ICON_REGISTRY_URL }
export type {
  OpenSourceAssetShard,
  OpenSourceIndexShard,
  OpenSourceRegistryManifest,
  OpenSourceSearchRoutes,
  OpenSourceShard,
  OpenSourceShardDescriptor,
}
export type OpenSourceIconByteCache = Readonly<{
  get(url: string): Promise<Uint8Array | undefined>
  put(url: string, bytes: Uint8Array): Promise<void>
  delete(url: string): Promise<void>
}>

function fail(code: string, message: string, details?: Readonly<Record<string, unknown>>): never {
  throw new IconError(code, message, details)
}

function parseJson(bytes: Uint8Array, description: string): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch (caught) {
    fail('catalog.open-source-json', `${description} is not valid UTF-8 JSON.`, {
      cause: caught instanceof Error ? caught.message : 'unknown error',
    })
  }
}

function exactValues(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function expectedVariants(provider: OpenSourceProvider, variants: readonly string[]): boolean {
  if (provider === 'lucide') return exactValues(variants, ['outline'])
  if (provider === 'tabler') {
    return exactValues(variants, ['outline']) || exactValues(variants, ['outline', 'filled'])
  }
  if (provider === 'phosphor') return exactValues(variants, ['thin', 'light', 'regular', 'bold', 'fill', 'duotone'])
  const allowed = ['24-outline', '24-solid', '20-solid', '16-solid']
  return exactValues(variants, allowed) || exactValues(variants, allowed.slice(0, 3))
}

function validateManifestClosure(manifest: OpenSourceRegistryManifest): void {
  const expectedCollections = [
    ['lucide', '1.27.0', 1_756, 1_756],
    ['tabler', '3.45.0', 5_112, 6_166],
    ['phosphor', '2.1.1', 1_512, 9_072],
    ['heroicons', '2.2.0', 324, 1_288],
  ] as const
  for (const [index, [provider, version, icons, assets]] of expectedCollections.entries()) {
    const collection = manifest.collections[index]
    if (
      collection.provider !== provider
      || collection.collectionId !== provider
      || collection.version !== version
      || collection.snapshot.version !== version
      || collection.snapshot.icons !== icons
      || collection.snapshot.assets !== assets
    ) fail('catalog.open-source-closure', `Open-source collection identity changed: ${provider}.`)
  }
  const ids = manifest.shards.map(({ id }) => id)
  const paths = manifest.shards.map(({ path }) => path)
  if (new Set(ids).size !== ids.length || new Set(paths).size !== paths.length) {
    fail('catalog.open-source-closure', 'Open-source registry contains duplicate shard identity or path.')
  }
  for (const descriptor of manifest.shards) {
    if (
      descriptor.path !== `${manifest.baseUrl}${descriptor.id}.json`
      || !descriptor.id.startsWith(`${descriptor.provider}-${descriptor.kind}-`)
      || (descriptor.kind === 'index' && descriptor.assetCount !== 0)
    ) fail('catalog.open-source-closure', `Open-source shard descriptor changed: ${descriptor.id}.`)
  }
  const indexShards = manifest.shards.filter(({ kind }) => kind === 'index')
  const assetShards = manifest.shards.filter(({ kind }) => kind === 'assets')
  if (
    indexShards.length !== manifest.totals.indexShards
    || assetShards.length !== manifest.totals.assetShards
    || indexShards.reduce((sum, descriptor) => sum + descriptor.recordCount, 0) !== manifest.totals.icons
    || assetShards.reduce((sum, descriptor) => sum + descriptor.assetCount, 0) !== manifest.totals.assets
    || manifest.totals.publicFiles !== manifest.shards.length + manifest.totals.routingFiles + 1
  ) fail('catalog.open-source-closure', 'Open-source registry totals do not match its shard descriptors.')
}

export async function parseOpenSourceRegistry(bytes: Uint8Array): Promise<OpenSourceRegistryManifest> {
  if (
    openSourceAuthority.registry.path !== OPEN_SOURCE_ICON_REGISTRY_URL
    || !hasExactOpenSourceIntegrity(bytes.byteLength, await sha256Hex(bytes), openSourceAuthority.registry)
  ) fail('catalog.open-source-authority', 'Open-source icon registry raw bytes are outside the approved root authority.')
  let manifest: OpenSourceRegistryManifest
  try {
    manifest = openSourceRegistrySchema.parse(parseJson(bytes, 'Open-source icon registry'))
  } catch (caught) {
    if (caught instanceof IconError) throw caught
    fail('catalog.open-source-schema', 'Open-source icon registry does not match the versioned schema.', {
      cause: caught instanceof Error ? caught.message : 'unknown error',
    })
  }
  if (
    manifest.registryId !== openSourceAuthority.registryId
    || manifest.registryVersion !== openSourceAuthority.registryVersion
    || manifest.fixtureHash !== openSourceAuthority.fixtureHash
  ) fail('catalog.open-source-authority', 'Open-source icon registry is outside the approved root authority.')
  const { fixtureHash, ...content } = manifest
  const actualHash = `sha256-${await sha256Hex(textBytes(canonicalJson(content)))}`
  if (actualHash !== fixtureHash) fail('catalog.open-source-integrity', 'Open-source icon registry hash does not match its canonical content.')
  const aliases = manifest.compatibilityAliases.entries
  const aliasIds = aliases.map(({ alias }) => alias)
  if (
    await sha256Hex(textBytes(canonicalJson(aliases))) !== manifest.compatibilityAliases.mappingSha256
    || !exactValues(aliasIds, [...aliasIds].sort())
    || new Set(aliasIds).size !== aliasIds.length
  ) fail('catalog.open-source-closure', 'Lucide compatibility-alias mapping changed.')
  validateManifestClosure(manifest)
  return deepFreeze(manifest)
}

export async function verifyOpenSourceShard(
  manifest: OpenSourceRegistryManifest,
  descriptor: OpenSourceShardDescriptor,
  bytes: Uint8Array,
): Promise<OpenSourceShard> {
  if (!hasExactOpenSourceIntegrity(bytes.byteLength, await sha256Hex(bytes), descriptor)) {
    fail('catalog.open-source-shard-integrity', `Open-source icon shard bytes changed: ${descriptor.id}.`)
  }
  let shard: OpenSourceShard
  try {
    shard = descriptor.kind === 'index'
      ? openSourceIndexShardSchema.parse(parseJson(bytes, `Open-source index shard ${descriptor.id}`))
      : openSourceAssetShardSchema.parse(parseJson(bytes, `Open-source asset shard ${descriptor.id}`))
  } catch (caught) {
    if (caught instanceof IconError) throw caught
    fail('catalog.open-source-shard-schema', `Open-source icon shard does not match its schema: ${descriptor.id}.`, {
      cause: caught instanceof Error ? caught.message : 'unknown error',
    })
  }
  if (
    shard.shardId !== descriptor.id
    || shard.kind !== descriptor.kind
    || shard.provider !== descriptor.provider
    || shard.records.length !== descriptor.recordCount
  ) fail('catalog.open-source-shard-closure', `Open-source icon shard identity changed: ${descriptor.id}.`)
  const ids = shard.records.map(({ iconId }) => iconId)
  if (
    !exactValues(ids, [...ids].sort())
    || new Set(ids).size !== ids.length
    || ids[0] !== descriptor.firstId
    || ids.at(-1) !== descriptor.lastId
  ) fail('catalog.open-source-shard-closure', `Open-source icon shard range changed: ${descriptor.id}.`)
  if (shard.kind === 'index') {
    for (const record of shard.records) {
      const variants = record.variants.map(({ id }) => id)
      if (
        record.provider !== descriptor.provider
        || record.collectionId !== descriptor.provider
        || !expectedVariants(record.provider, variants)
      ) fail('catalog.open-source-shard-closure', `Open-source icon variants changed: ${record.iconId}.`)
      for (const variant of record.variants) {
        if (
          !variant.asset.shardId.startsWith(`${record.provider}-assets-`)
          || variant.asset.assetKey !== `${record.provider}:${record.iconId}:${variant.id}`
        ) fail('catalog.open-source-shard-closure', `Open-source asset reference changed: ${record.iconId}.`)
      }
    }
  } else {
    let assets = 0
    for (const record of shard.records) {
      const variants = record.assets.map(({ variant }) => variant)
      if (!expectedVariants(descriptor.provider, variants)) {
        fail('catalog.open-source-shard-closure', `Open-source asset variants changed: ${record.iconId}.`)
      }
      for (const asset of record.assets) {
        const rawBytes = textBytes(asset.rawSvg)
        if (
          asset.assetKey !== `${descriptor.provider}:${record.iconId}:${asset.variant}`
          || rawBytes.byteLength !== asset.byteLength
          || await sha256Hex(rawBytes) !== asset.sha256
        ) fail('catalog.open-source-asset-integrity', `Open-source icon asset changed: ${asset.assetKey}.`)
        assets += 1
      }
    }
    if (assets !== descriptor.assetCount) fail('catalog.open-source-shard-closure', `Open-source asset count changed: ${descriptor.id}.`)
  }
  if (bytes.byteLength > manifest.limits.maxShardBytes) {
    fail('catalog.open-source-shard-size', `Open-source icon shard exceeds its byte limit: ${descriptor.id}.`)
  }
  return deepFreeze(shard)
}

export async function readBoundedOpenSourceResponse(
  response: Response,
  url: string,
): Promise<Uint8Array> {
  const declaredLength = response.headers.get('Content-Length')
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength)
    if (!Number.isSafeInteger(parsedLength) || parsedLength < 0 || parsedLength > OPEN_SOURCE_ICON_MAX_RESPONSE_BYTES) {
      fail('catalog.open-source-response-size', 'Open-source icon catalog response exceeds its byte limit.', { url })
    }
  }
  if (!response.body) return new Uint8Array()

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let byteLength = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      byteLength += value.byteLength
      if (byteLength > OPEN_SOURCE_ICON_MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined)
        fail('catalog.open-source-response-size', 'Open-source icon catalog response exceeds its byte limit.', { url })
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(byteLength)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

async function defaultFetchBytes(url: string, signal?: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(url, { signal })
  if (!response.ok) fail('catalog.open-source-fetch', `Open-source icon catalog request failed with HTTP ${response.status}.`, { url })
  return readBoundedOpenSourceResponse(response, url)
}

const browserByteCache: OpenSourceIconByteCache = Object.freeze({
  async get(url) {
    if (!('caches' in globalThis)) return undefined
    let cache: Cache | undefined
    try {
      cache = await globalThis.caches.open(OPEN_SOURCE_ICON_CACHE_NAME)
      const response = await cache.match(url)
      return response ? await readBoundedOpenSourceResponse(response, url) : undefined
    } catch {
      await cache?.delete(url).catch(() => undefined)
      return undefined
    }
  },
  async put(url, bytes) {
    if (!('caches' in globalThis)) return
    const cache = await globalThis.caches.open(OPEN_SOURCE_ICON_CACHE_NAME)
    await cache.put(url, new Response(bytes.slice(), { headers: { 'Content-Type': 'application/json' } }))
  },
  async delete(url) {
    if (!('caches' in globalThis)) return
    await globalThis.caches.open(OPEN_SOURCE_ICON_CACHE_NAME).then((cache) => cache.delete(url))
  },
})

async function parseSearchRoutes(
  manifest: OpenSourceRegistryManifest,
  bytes: Uint8Array,
): Promise<OpenSourceSearchRoutes> {
  const descriptor = manifest.search.routing
  if (!hasExactOpenSourceIntegrity(bytes.byteLength, await sha256Hex(bytes), descriptor)) {
    fail('catalog.open-source-routing-integrity', 'Open-source icon search routing bytes changed.')
  }
  let routes: OpenSourceSearchRoutes
  try {
    routes = openSourceSearchRoutesSchema.parse(parseJson(bytes, 'Open-source icon search routing'))
  } catch (caught) {
    if (caught instanceof IconError) throw caught
    fail('catalog.open-source-routing-schema', 'Open-source icon search routing does not match its schema.', {
      cause: caught instanceof Error ? caught.message : 'unknown error',
    })
  }
  const indexShardIds = manifest.shards.filter(({ kind }) => kind === 'index').map(({ id }) => id).sort()
  if (
    !exactValues(routes.indexShardIds, indexShardIds)
    || routes.defaultShardIds.some((id) => !indexShardIds.includes(id))
  ) fail('catalog.open-source-routing-closure', 'Open-source icon search routing changed its index closure.')
  return deepFreeze(routes)
}

function normalizedSearchText(value: string): string {
  return value.normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ')
}

function normalizedNgrams(value: string): readonly string[] {
  const symbols = Array.from(normalizedSearchText(value))
  if (symbols.length <= 3) return symbols.length === 0 ? [] : [symbols.join('')]
  return Array.from({ length: symbols.length - 2 }, (_, index) => symbols.slice(index, index + 3).join(''))
}

function licenseForProvider(provider: OpenSourceProvider, entry: OpenSourceIndexShard['records'][number]): CatalogLicense {
  const textId = provider === 'lucide'
    ? 'lucide-1.27.0'
    : provider === 'tabler'
      ? 'tabler-3.45.0'
      : provider === 'phosphor'
        ? 'phosphor-2.1.1'
        : 'heroicons-2.2.0'
  return deepFreeze({
    status: 'known' as const,
    spdxId: entry.license.spdxId,
    name: entry.license.name,
    url: entry.license.url,
    text: sourceLicenseBinding(textId),
  })
}

function publicEntry(entry: OpenSourceIndexShard['records'][number]): SourceIconRegistryEntry {
  return deepFreeze({ ...entry, license: licenseForProvider(entry.provider, entry) })
}

export function createOpenSourceIconRegistry(dependencies: Readonly<{
  fetchBytes?: (url: string, signal?: AbortSignal) => Promise<Uint8Array>
  cache?: OpenSourceIconByteCache
}> = {}) {
  const fetchBytes = dependencies.fetchBytes ?? defaultFetchBytes
  const cache = dependencies.cache ?? browserByteCache
  const verifiedValues = new Map<string, unknown>()
  type LoadConsumer = Readonly<{ signal?: AbortSignal; notices?: Set<string> }>
  type PendingLoad = {
    consumers: Set<LoadConsumer>
    controller: AbortController
    generation: number
    promise: Promise<unknown>
  }
  const pendingLoads = new Map<string, PendingLoad>()
  const cacheWrites = new Map<string, Map<number, Promise<void>>>()
  const cacheRollbacks = new Map<string, Promise<void>>()
  const authorizedCacheGenerations = new Map<string, number>()
  let nextPendingGeneration = 0

  function abortError(signal?: AbortSignal): Error {
    return signal?.reason instanceof Error
      ? signal.reason
      : new DOMException('Open-source icon catalog request was superseded.', 'AbortError')
  }

  function throwIfAborted(signal?: AbortSignal): void {
    if (signal?.aborted) throw abortError(signal)
  }

  function throwSuperseded(): never {
    throw new DOMException('Open-source icon catalog request was superseded.', 'AbortError')
  }

  function hasActiveConsumer(pending: PendingLoad): boolean {
    return [...pending.consumers].some(({ signal }) => !signal?.aborted)
  }

  async function persistVerifiedBytes(pending: PendingLoad, url: string, bytes: Uint8Array): Promise<void> {
    const rollback = cacheRollbacks.get(url)
    if (rollback) await rollback
    const writes = cacheWrites.get(url) ?? new Map<number, Promise<void>>()
    cacheWrites.set(url, writes)
    const write = (async () => {
      await cache.put(url, bytes)
      if (hasActiveConsumer(pending)) {
        authorizedCacheGenerations.set(
          url,
          Math.max(authorizedCacheGenerations.get(url) ?? 0, pending.generation),
        )
      }
    })()
    writes.set(pending.generation, write)
    try {
      await write
    } finally {
      if (writes.get(pending.generation) === write) writes.delete(pending.generation)
      if (writes.size === 0 && cacheWrites.get(url) === writes) cacheWrites.delete(url)
    }
  }

  function hasNewerLivePending(url: string, generation: number): boolean {
    for (const [key, other] of pendingLoads) {
      if (key.endsWith(url) && other.generation > generation && hasActiveConsumer(other)) return true
    }
    return false
  }

  async function rollbackPersistedBytes(pending: PendingLoad, url: string): Promise<void> {
    while (true) {
      const rollback = cacheRollbacks.get(url)
      if (rollback) {
        await rollback
        continue
      }
      const newerWrites = [...(cacheWrites.get(url)?.entries() ?? [])]
        .filter(([generation]) => generation > pending.generation)
        .map(([, write]) => write)
      if (newerWrites.length > 0) {
        await Promise.allSettled(newerWrites)
        continue
      }
      if ((authorizedCacheGenerations.get(url) ?? 0) > pending.generation) return
      // A live consumer may already have adopted these exact verified bytes through a
      // cache hit (into the in-memory verified layer) or be resolving them in flight.
      // The entry then backs that live authority and the offline-repeat contract, so it
      // is no longer this superseded load's trace to remove.
      if (verifiedValues.has(url) || hasNewerLivePending(url, pending.generation)) return
      const ownedRollback = cache.delete(url).catch(() => undefined)
      cacheRollbacks.set(url, ownedRollback)
      try {
        await ownedRollback
      } finally {
        if (cacheRollbacks.get(url) === ownedRollback) cacheRollbacks.delete(url)
      }
      if ((authorizedCacheGenerations.get(url) ?? 0) <= pending.generation) {
        authorizedCacheGenerations.delete(url)
      }
      return
    }
  }

  async function runVerifiedLoad<T>(
    pending: PendingLoad,
    url: string,
    verify: (bytes: Uint8Array) => Promise<T>,
    allowNetwork: boolean,
  ): Promise<T | undefined> {
    const cachedBytes = await cache.get(url)
    if (cachedBytes) {
      let verified: T | undefined
      try {
        verified = await verify(cachedBytes)
      } catch {
        await cache.delete(url).catch(() => undefined)
      }
      if (verified !== undefined) {
        if (!hasActiveConsumer(pending)) throwSuperseded()
        verifiedValues.set(url, verified)
        return verified
      }
    }
    if (!allowNetwork) return undefined
    const networkBytes = await fetchBytes(url, pending.controller.signal)
    if (!hasActiveConsumer(pending)) throwSuperseded()
    const verified = await verify(networkBytes)
    if (!hasActiveConsumer(pending)) throwSuperseded()
    let persisted = false
    try {
      await persistVerifiedBytes(pending, url, networkBytes)
      persisted = true
    } catch {
      for (const consumer of pending.consumers) {
        if (!consumer.signal?.aborted) {
          consumer.notices?.add('Open-source catalog verified · offline cache persistence unavailable.')
        }
      }
    }
    if (!hasActiveConsumer(pending)) {
      if (persisted) await rollbackPersistedBytes(pending, url)
      throwSuperseded()
    }
    verifiedValues.set(url, verified)
    return verified
  }

  async function loadVerified<T>(
    url: string,
    verify: (bytes: Uint8Array) => Promise<T>,
    allowNetwork: boolean,
    signal?: AbortSignal,
    notices?: Set<string>,
  ): Promise<T | undefined> {
    throwIfAborted(signal)
    if (verifiedValues.has(url)) return verifiedValues.get(url) as T
    const key = `${allowNetwork ? 'network' : 'cache'}:${url}`
    const consumer: LoadConsumer = {
      ...(signal ? { signal } : {}),
      ...(notices ? { notices } : {}),
    }
    let pending = pendingLoads.get(key)
    if (!pending) {
      pending = {
        consumers: new Set([consumer]),
        controller: new AbortController(),
        generation: ++nextPendingGeneration,
        promise: Promise.resolve(undefined),
      }
      const ownedPending = pending
      pendingLoads.set(key, ownedPending)
      ownedPending.promise = runVerifiedLoad(ownedPending, url, verify, allowNetwork)
        .finally(() => {
          if (pendingLoads.get(key) === ownedPending) pendingLoads.delete(key)
        })
      void ownedPending.promise.catch(() => undefined)
    } else {
      pending.consumers.add(consumer)
    }
    const ownedPending = pending
    const releaseConsumer = () => {
      if (!ownedPending.consumers.delete(consumer)) return
      if (!hasActiveConsumer(ownedPending) && pendingLoads.get(key) === ownedPending) {
        pendingLoads.delete(key)
        ownedPending.controller.abort(signal?.reason)
      }
    }
    let removeAbortListener: () => void = () => undefined
    const consumerAbort = signal
      ? new Promise<never>((_resolve, reject) => {
          const onAbort = () => {
            releaseConsumer()
            reject(abortError(signal))
          }
          signal.addEventListener('abort', onAbort, { once: true })
          removeAbortListener = () => signal.removeEventListener('abort', onAbort)
        })
      : undefined
    try {
      const shared = ownedPending.promise as Promise<T | undefined>
      const value = await (consumerAbort ? Promise.race([shared, consumerAbort]) : shared)
      throwIfAborted(signal)
      return value
    } finally {
      removeAbortListener()
      releaseConsumer()
    }
  }

  function manifest(
    allowNetwork: boolean,
    signal?: AbortSignal,
    notices?: Set<string>,
  ): Promise<OpenSourceRegistryManifest | undefined> {
    return loadVerified(OPEN_SOURCE_ICON_REGISTRY_URL, parseOpenSourceRegistry, allowNetwork, signal, notices)
  }

  async function routes(
    current: OpenSourceRegistryManifest,
    allowNetwork: boolean,
    signal?: AbortSignal,
    notices?: Set<string>,
  ): Promise<OpenSourceSearchRoutes | undefined> {
    return loadVerified(
      current.search.routing.path,
      (bytes) => parseSearchRoutes(current, bytes),
      allowNetwork,
      signal,
      notices,
    )
  }

  async function shard(
    current: OpenSourceRegistryManifest,
    descriptor: OpenSourceShardDescriptor,
    allowNetwork: boolean,
    signal?: AbortSignal,
    notices?: Set<string>,
  ): Promise<OpenSourceShard | undefined> {
    return loadVerified(
      descriptor.path,
      (bytes) => verifyOpenSourceShard(current, descriptor, bytes),
      allowNetwork,
      signal,
      notices,
    )
  }

  async function searchDescriptors(
    current: OpenSourceRegistryManifest,
    searchRoutes: OpenSourceSearchRoutes,
    query: string,
    provider?: OpenSourceProvider,
    brand?: boolean,
  ): Promise<readonly OpenSourceShardDescriptor[]> {
    const descriptors = new Map(current.shards.filter(({ kind }) => kind === 'index').map((descriptor) => [descriptor.id, descriptor]))
    const ids = query.length === 0
      ? brand === true ? searchRoutes.indexShardIds : searchRoutes.defaultShardIds
      : (() => {
          const grams = [...new Set(query.split(' ').flatMap(normalizedNgrams))]
          const bitsets = grams.map((gram) => searchRoutes.grams[gram])
          if (bitsets.some((bits) => bits === undefined)) return []
          const candidates = bitsets.map((bits) => BigInt(`0x${bits}`)).reduce((left, right) => left & right)
          return searchRoutes.indexShardIds.filter((_, index) => (candidates & (1n << BigInt(index))) !== 0n)
        })()
    return ids.flatMap((id) => {
      const descriptor = descriptors.get(id)
      return descriptor && (!provider || descriptor.provider === provider) ? [descriptor] : []
    })
  }

  async function searchInternal(
    input: Readonly<{
      query: string
      provider?: OpenSourceProvider
      brand?: boolean
      limit?: number
      signal?: AbortSignal
    }>,
    allowNetwork: boolean,
  ): Promise<SourceIconRegistrySearchResponse> {
    if (input.limit !== undefined && (!Number.isInteger(input.limit) || input.limit <= 0)) {
      fail('catalog.open-source-search-limit', 'Open-source icon search limit must be a positive integer.')
    }
    const notices = new Set<string>()
    const response = (entries: readonly SourceIconRegistryEntry[]): SourceIconRegistrySearchResponse => deepFreeze({
      entries,
      notices: [...notices],
    })
    const current = await manifest(allowNetwork, input.signal, notices)
    if (!current) return response([])
    const searchRoutes = await routes(current, allowNetwork, input.signal, notices)
    if (!searchRoutes) return response([])
    const query = normalizedSearchText(input.query)
    const queryParts = query ? query.split(' ') : []
    const limit = input.limit ?? current.search.defaultLimit
    const matchesByProvider = new Map<OpenSourceProvider, SourceIconRegistryEntry[]>()
    const cachedAssetShards = new Map<string, Promise<OpenSourceAssetShard | undefined>>()
    const cachedAssetsFor = (descriptor: OpenSourceShardDescriptor) => {
      const existing = cachedAssetShards.get(descriptor.id)
      if (existing) return existing
      const pending = shard(current, descriptor, false, input.signal, notices).then((loaded) => (
        loaded?.kind === 'assets' ? loaded : undefined
      ))
      cachedAssetShards.set(descriptor.id, pending)
      return pending
    }
    for (const descriptor of await searchDescriptors(current, searchRoutes, query, input.provider, input.brand)) {
      const providerMatches = matchesByProvider.get(descriptor.provider) ?? []
      if (providerMatches.length >= limit) continue
      const loaded = await shard(current, descriptor, allowNetwork, input.signal, notices)
      if (!loaded) continue
      if (loaded.kind !== 'index') fail('catalog.open-source-shard-kind', `Expected index shard: ${descriptor.id}.`)
      for (const rawEntry of loaded.records) {
        if (input.brand !== undefined && rawEntry.brand !== input.brand) continue
        if (query) {
          const searchable = [
            rawEntry.name,
            rawEntry.iconId,
            rawEntry.collectionName,
            rawEntry.provider,
            ...rawEntry.searchTerms,
          ].map(normalizedSearchText)
          if (!queryParts.every((part) => searchable.some((value) => value.includes(part)))) continue
        }
        if (!allowNetwork) {
          const assetDescriptors = [...new Set(rawEntry.variants.map(({ asset }) => asset.shardId))]
            .map((id) => current.shards.find((candidate) => candidate.id === id && candidate.kind === 'assets'))
          if (assetDescriptors.some((candidate) => candidate === undefined)) continue
          let selectable = true
          for (const assetDescriptor of assetDescriptors) {
            const assetShard = await cachedAssetsFor(assetDescriptor as OpenSourceShardDescriptor)
            if (!assetShard) {
              selectable = false
              break
            }
            const assets = assetShard.records.find(({ iconId }) => iconId === rawEntry.iconId)?.assets ?? []
            if (rawEntry.variants.some(({ asset }) => !assets.some(({ assetKey }) => assetKey === asset.assetKey))) {
              selectable = false
              break
            }
          }
          if (!selectable) continue
        }
        providerMatches.push(publicEntry(rawEntry))
        if (providerMatches.length >= limit) break
      }
      matchesByProvider.set(descriptor.provider, providerMatches)
    }
    const matches: SourceIconRegistryEntry[] = []
    const providerOrder = current.collections.map(({ provider }) => provider)
    for (let index = 0; matches.length < limit; index += 1) {
      let added = false
      for (const provider of providerOrder) {
        const entry = matchesByProvider.get(provider)?.[index]
        if (!entry) continue
        matches.push(entry)
        added = true
        if (matches.length >= limit) break
      }
      if (!added) break
    }
    const identities = matches.map(({ provider, collectionId, iconId }) => `${provider}:${collectionId}:${iconId}`)
    if (new Set(identities).size !== identities.length) {
      fail('catalog.open-source-closure', 'Open-source icon search contains duplicate result identities.')
    }
    return response(matches)
  }

  async function indexEntry(
    identity: SourceIconIdentity,
    allowNetwork: boolean,
    signal?: AbortSignal,
  ): Promise<Readonly<SourceIconRegistryEntry> | undefined> {
    const current = await manifest(allowNetwork, signal)
    if (!current || !openSourceProviderSchema.safeParse(identity.provider).success) return undefined
    const descriptor = current.shards.find((candidate) => (
      candidate.kind === 'index'
      && candidate.provider === identity.provider
      && candidate.firstId <= identity.iconId
      && candidate.lastId >= identity.iconId
    ))
    if (!descriptor) return undefined
    const loaded = await shard(current, descriptor, allowNetwork, signal)
    if (!loaded) return undefined
    if (loaded.kind !== 'index') fail('catalog.open-source-shard-kind', `Expected index shard: ${descriptor.id}.`)
    const entry = loaded.records.find((candidate) => (
      candidate.provider === identity.provider
      && candidate.collectionId === identity.collectionId
      && candidate.iconId === identity.iconId
    ))
    return entry ? publicEntry(entry) : undefined
  }

  return Object.freeze({
    search(input: Readonly<{
      query: string
      provider?: OpenSourceProvider
      brand?: boolean
      limit?: number
      signal?: AbortSignal
    }>) {
      return searchInternal(input, true)
    },
    searchCached(input: Readonly<{
      query: string
      provider?: OpenSourceProvider
      brand?: boolean
      limit?: number
      signal?: AbortSignal
    }>) {
      return searchInternal(input, false)
    },
    async resolve(
      identity: SourceIconIdentity,
      options: Readonly<{ signal?: AbortSignal }> = {},
    ): Promise<CatalogIconRecord> {
      const entry = await indexEntry(identity, true, options.signal)
      if (!entry) fail('catalog.open-source-unknown-icon', 'Unknown open-source icon identity.', { identity })
      const variant = entry.variants.find(({ id }) => id === identity.variant)
      if (!variant) fail('catalog.open-source-unknown-variant', 'Unknown open-source icon variant.', { identity })
      const current = await manifest(true, options.signal)
      if (!current) fail('catalog.open-source-registry', 'Open-source icon registry is unavailable.')
      const descriptor = current.shards.find(({ id }) => id === variant.asset.shardId)
      if (!descriptor || descriptor.kind !== 'assets') {
        fail('catalog.open-source-asset-reference', 'Open-source icon asset shard is not registered.', { identity })
      }
      const loaded = await shard(current, descriptor, true, options.signal)
      if (!loaded || loaded.kind !== 'assets') fail('catalog.open-source-shard-kind', `Expected asset shard: ${descriptor.id}.`)
      const record = loaded.records.find(({ iconId }) => iconId === identity.iconId)
      const asset = record?.assets.find(({ assetKey }) => assetKey === variant.asset.assetKey)
      if (!asset || asset.variant !== identity.variant) {
        fail('catalog.open-source-asset-reference', 'Open-source icon asset is missing from its registered shard.', { identity })
      }
      return deepFreeze({
        provider: entry.provider,
        collectionId: entry.collectionId,
        collectionName: entry.collectionName,
        iconId: entry.iconId,
        name: entry.name,
        variant: asset.variant,
        nativeVariants: entry.variants.map(({ id }) => id),
        colorMode: entry.colorMode,
        geometryMode: 'safe-svg',
        registryId: current.registryId,
        registryVersion: current.registryVersion,
        registryHash: current.fixtureHash,
        resolverId: current.resolver.id,
        resolverVersion: current.resolver.version,
        resolverHash: current.resolver.hash,
        rawAssetSha256: asset.sha256,
        rawSvg: asset.rawSvg,
        author: entry.author,
        license: entry.license,
        sourceUrl: entry.sourceUrl,
        brand: entry.brand,
      })
    },
  })
}

export const openSourceIconRegistry = createOpenSourceIconRegistry()
