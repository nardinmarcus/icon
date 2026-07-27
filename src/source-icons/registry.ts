import { z } from 'zod'
import offlineCoreAuthority from '../../fixtures/source-icons/authority.v1.json'
import { canonicalJson } from '../core/canonical-json'
import { IconError } from '../core/IconError'
import { deepFreeze } from '../core/freeze'
import { sha256Hex, textBytes } from '../export/artifact'
import type { CatalogLicense } from '../model/types'
import type { CatalogIconRecord } from './compiler'
import { sourceLicenseBinding } from './license-corpus-manifest'

export const OFFLINE_SOURCE_ICON_REGISTRY_URL = '/catalog/offline-core/registry.v1.json'

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/)
const fixtureHashSchema = z.string().regex(/^sha256-[a-f0-9]{64}$/)
const providerSchema = z.enum(['material-symbols', 'twemoji'])
const variantSchema = z.enum(['filled', 'outline', 'round', 'color'])
const safeIdSchema = z.string().regex(/^[a-z0-9][a-z0-9+_-]*$/)
const shardIdSchema = z.string().regex(/^(?:material-symbols|twemoji)-(?:index|assets)-\d{3}$/)
const shardPathSchema = z.string().regex(/^\/catalog\/offline-core\/(?:material-symbols|twemoji)-(?:index|assets)-\d{3}\.json$/)

const evidenceSchema = z.object({
  relativePath: z.string().regex(/^(?:NOTICE\.md|licenses\/[A-Za-z0-9.-]+\.txt|metadata\/[A-Za-z0-9.-]+\.txt)$/),
  byteLength: z.number().int().positive(),
  sha256: sha256Schema,
  sourceUrl: z.string().min(1),
}).strict()

const collectionLicenseSchema = z.object({
  spdxId: z.enum(['Apache-2.0', 'CC-BY-4.0']),
  name: z.string().min(1),
  url: z.string().url(),
  attributionRequired: z.boolean(),
  attribution: z.string().min(1).optional(),
  evidence: evidenceSchema,
}).strict()

const materialCollectionSchema = z.object({
  provider: z.literal('material-symbols'),
  collectionId: z.literal('material-symbols'),
  collectionName: z.literal('Material Symbols'),
  version: z.literal('0.45.9'),
  snapshot: z.object({
    kind: z.literal('npm'),
    package: z.literal('@material-symbols/svg-400'),
    version: z.literal('0.45.9'),
    integrity: z.literal('sha512-zVe6N/1m+1dSW+Hh89pflVjQO46sRsxVgqVkQ+9Wbm8rOdtcIxZQhFKfMulS1B9a9p/b/QKP+w1Y/VqdVYuyWw=='),
    shasum: z.literal('26407670b67486ecc057ebea0eac2fb9ea488366'),
    tarballSha256: z.literal('3b75f35b170ae3e08587e006129a27a7b89540011d9d44392c05d6c49f21c3e9'),
    repository: z.string().url(),
    upstreamSvgCount: z.literal(23_370),
    includedRelationshipCount: z.literal(3_895),
    includedVariants: z.tuple([z.literal('filled'), z.literal('outline'), z.literal('round')]),
    excludedPackageVariants: z.tuple([z.literal('rounded-fill'), z.literal('sharp'), z.literal('sharp-fill')]),
  }).strict(),
  author: z.literal('Google'),
  license: collectionLicenseSchema.extend({
    spdxId: z.literal('Apache-2.0'),
    attributionRequired: z.literal(false),
  }).strict(),
  sourceUrl: z.string().url(),
  colorMode: z.literal('monochrome'),
  nativeVariants: z.tuple([z.literal('filled'), z.literal('outline'), z.literal('round')]),
  brand: z.literal(false),
}).strict()

const twemojiCollectionSchema = z.object({
  provider: z.literal('twemoji'),
  collectionId: z.literal('twemoji'),
  collectionName: z.literal('Twemoji'),
  version: z.literal('17.0.3'),
  snapshot: z.object({
    kind: z.literal('git'),
    repository: z.literal('https://github.com/jdecked/twemoji'),
    tag: z.literal('v17.0.3'),
    commit: z.literal('b6b55fef1e8636b540a6d016a4729ca8cdf2e60b'),
    archiveSha256: z.literal('705d79de1460e5e775f362f0d0f01fbe3ef8d65bf4648c490e4649704584f747'),
    svgCount: z.literal(4_009),
  }).strict(),
  author: z.literal('jdecked/Twemoji contributors and Twitter'),
  license: collectionLicenseSchema.extend({
    spdxId: z.literal('CC-BY-4.0'),
    attributionRequired: z.literal(true),
    attribution: z.string().min(1),
  }).strict(),
  codeLicense: z.object({
    spdxId: z.literal('MIT'),
    evidence: evidenceSchema,
  }).strict(),
  naming: z.object({
    source: z.literal('Unicode Emoji Keyboard/Display Test Data'),
    version: z.literal('17.0'),
    evidence: evidenceSchema.extend({
      relativePath: z.literal('metadata/unicode-emoji-test-17.0.txt'),
      byteLength: z.literal(669_326),
      sha256: z.literal('1d8a944f88d7952f7ef7c5167fef3c67995bcae24543949710231b03a201acda'),
      sourceUrl: z.literal('https://www.unicode.org/Public/17.0.0/emoji/emoji-test.txt'),
    }).strict(),
    license: z.object({
      spdxId: z.literal('Unicode-3.0'),
      evidence: evidenceSchema.extend({
        relativePath: z.literal('licenses/unicode-data-Unicode-3.0.txt'),
        byteLength: z.literal(1_995),
        sha256: z.literal('e7a93b009565cfce55919a381437ac4db883e9da2126fa28b91d12732bc53d96'),
        sourceUrl: z.literal('https://www.unicode.org/license.txt'),
      }).strict(),
    }).strict(),
    matchedAssets: z.literal(3_953),
    legacyFallbackAssets: z.literal(56),
  }).strict(),
  sourceUrl: z.literal('https://github.com/jdecked/twemoji'),
  colorMode: z.literal('preserve-palette'),
  nativeVariants: z.tuple([z.literal('color')]),
  brand: z.literal(false),
}).strict()

const shardDescriptorSchema = z.object({
  id: shardIdSchema,
  kind: z.enum(['index', 'assets']),
  provider: providerSchema,
  path: shardPathSchema,
  recordCount: z.number().int().positive().max(256),
  assetCount: z.number().int().nonnegative().max(384),
  byteLength: z.number().int().positive().max(512 * 1024),
  sha256: sha256Schema,
  firstId: safeIdSchema,
  lastId: safeIdSchema,
}).strict()

const searchRoutingDescriptorSchema = z.object({
  id: z.literal('offline-core-ngram-v1'),
  path: z.literal('/catalog/offline-core/search-routes.v1.json'),
  byteLength: z.number().int().positive().max(512 * 1024),
  sha256: sha256Schema,
  ngramLengths: z.tuple([z.literal(1), z.literal(2), z.literal(3)]),
  indexShardCount: z.literal(32),
  defaultShardCount: z.literal(2),
}).strict()

const registrySchema = z.object({
  schemaVersion: z.literal(1),
  registryId: z.literal('source-icons-offline-core'),
  registryVersion: z.literal('1.0.0'),
  checkedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  baseUrl: z.literal('/catalog/offline-core/'),
  limits: z.object({
    maxShardBytes: z.literal(512 * 1024),
    indexEntriesPerShard: z.literal(256),
    assetIconsPerShard: z.literal(128),
  }).strict(),
  search: z.object({
    defaultLimit: z.literal(512),
    routing: searchRoutingDescriptorSchema,
  }).strict(),
  resolver: z.object({
    id: z.literal('icon-catalog-safe-svg-v1'),
    version: z.literal('1.0.0'),
    hash: fixtureHashSchema,
  }).strict(),
  collections: z.tuple([materialCollectionSchema, twemojiCollectionSchema]),
  notices: z.object({
    notice: evidenceSchema,
    licenses: z.tuple([evidenceSchema, evidenceSchema, evidenceSchema, evidenceSchema]),
  }).strict(),
  totals: z.object({
    icons: z.literal(7_904),
    assets: z.literal(15_694),
    indexShards: z.literal(32),
    assetShards: z.literal(63),
    routingFiles: z.literal(1),
    publicFiles: z.literal(97),
  }).strict(),
  shards: z.array(shardDescriptorSchema).length(95),
  fixtureHash: fixtureHashSchema,
}).strict()

const searchRoutesSchema = z.object({
  schemaVersion: z.literal(1),
  kind: z.literal('search-routes'),
  routeId: z.literal('offline-core-ngram-v1'),
  ngramLengths: z.tuple([z.literal(1), z.literal(2), z.literal(3)]),
  indexShardIds: z.array(shardIdSchema).length(32),
  defaultShardIds: z.array(shardIdSchema).length(2),
  grams: z.record(z.string().min(1), z.string().regex(/^[a-f0-9]{8}$/)),
}).strict()

const assetReferenceSchema = z.object({
  shardId: shardIdSchema,
  assetKey: z.string().regex(/^(?:material-symbols|twemoji):[a-z0-9][a-z0-9+_-]*:(?:filled|outline|round|color)$/),
}).strict()

const indexVariantSchema = z.object({
  id: variantSchema,
  asset: assetReferenceSchema,
}).strict()

const indexLicenseSchema = z.object({
  spdxId: z.enum(['Apache-2.0', 'CC-BY-4.0']),
  name: z.string().min(1),
  url: z.string().url(),
  attributionRequired: z.boolean(),
}).strict()

const indexRecordSchema = z.object({
  provider: providerSchema,
  collectionId: z.enum(['material-symbols', 'twemoji']),
  collectionName: z.enum(['Material Symbols', 'Twemoji']),
  iconId: safeIdSchema,
  name: z.string().min(1).max(160),
  searchTerms: z.array(z.string().min(1).max(160)).min(1).max(24),
  colorMode: z.enum(['monochrome', 'preserve-palette']),
  variants: z.array(indexVariantSchema).min(1).max(3),
  author: z.string().min(1).max(160),
  license: indexLicenseSchema,
  sourceUrl: z.string().url(),
  attribution: z.string().min(1).max(300).optional(),
  brand: z.boolean(),
}).strict()

const indexShardSchema = z.object({
  schemaVersion: z.literal(1),
  kind: z.literal('index'),
  shardId: shardIdSchema,
  provider: providerSchema,
  records: z.array(indexRecordSchema).min(1).max(256),
}).strict()

const assetSchema = z.object({
  assetKey: z.string().min(1),
  variant: variantSchema,
  byteLength: z.number().int().positive().max(1024 * 1024),
  sha256: sha256Schema,
  rawSvg: z.string().startsWith('<svg'),
}).strict()

const assetRecordSchema = z.object({
  iconId: safeIdSchema,
  assets: z.array(assetSchema).min(1).max(3),
}).strict()

const assetShardSchema = z.object({
  schemaVersion: z.literal(1),
  kind: z.literal('assets'),
  shardId: shardIdSchema,
  provider: providerSchema,
  records: z.array(assetRecordSchema).min(1).max(128),
}).strict()

export type OfflineCoreRegistryManifest = z.infer<typeof registrySchema>
export type OfflineCoreShardDescriptor = z.infer<typeof shardDescriptorSchema>
export type OfflineCoreSearchRoutes = z.infer<typeof searchRoutesSchema>
type OfflineCoreIndexRecord = Readonly<z.infer<typeof indexRecordSchema>>
export type SourceIconRegistryEntry = Readonly<Omit<OfflineCoreIndexRecord, 'license'> & {
  license: CatalogLicense
}>
export type OfflineCoreIndexShard = Readonly<z.infer<typeof indexShardSchema>>
export type OfflineCoreAssetShard = Readonly<z.infer<typeof assetShardSchema>>
export type OfflineCoreShard = OfflineCoreIndexShard | OfflineCoreAssetShard

export type SourceIconSearchInput = Readonly<{
  query: string
  provider?: 'material-symbols' | 'twemoji'
  collectionId?: 'material-symbols' | 'twemoji'
  limit?: number
}>

export type SourceIconIdentity = Readonly<{
  provider: string
  collectionId: string
  iconId: string
  variant: string
}>

type RegistryDependencies = Readonly<{
  fetchBytes?: (url: string) => Promise<Uint8Array>
}>

function fail(code: string, message: string, details?: Readonly<Record<string, unknown>>): never {
  throw new IconError(code, message, details)
}

function exactValues(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

async function defaultFetchBytes(url: string): Promise<Uint8Array> {
  const response = await fetch(url)
  if (!response.ok) fail('catalog.registry-fetch', `Offline icon catalog request failed with HTTP ${response.status}.`, { url })
  return new Uint8Array(await response.arrayBuffer())
}

function parseJson(bytes: Uint8Array, description: string): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch (caught) {
    fail('catalog.registry-json', `${description} is not valid UTF-8 JSON.`, {
      cause: caught instanceof Error ? caught.message : 'unknown error',
    })
  }
}

function validateManifestClosure(manifest: OfflineCoreRegistryManifest): void {
  const ids = manifest.shards.map((descriptor) => descriptor.id)
  const paths = manifest.shards.map((descriptor) => descriptor.path)
  if (new Set(ids).size !== ids.length || new Set(paths).size !== paths.length) {
    fail('catalog.registry-closure', 'Offline icon registry contains duplicate shard identity or path.')
  }
  for (const descriptor of manifest.shards) {
    if (descriptor.path !== `${manifest.baseUrl}${descriptor.id}.json`) {
      fail('catalog.registry-closure', `Offline icon shard path does not match its identity: ${descriptor.id}.`)
    }
    if (descriptor.kind === 'index' && descriptor.assetCount !== 0) {
      fail('catalog.registry-closure', `Offline icon index shard declares assets: ${descriptor.id}.`)
    }
    if (!descriptor.id.startsWith(`${descriptor.provider}-${descriptor.kind}-`)) {
      fail('catalog.registry-closure', `Offline icon shard provider or kind does not match its identity: ${descriptor.id}.`)
    }
  }
  const indexDescriptors = manifest.shards.filter((descriptor) => descriptor.kind === 'index')
  const assetDescriptors = manifest.shards.filter((descriptor) => descriptor.kind === 'assets')
  if (
    indexDescriptors.length !== manifest.totals.indexShards
    || assetDescriptors.length !== manifest.totals.assetShards
    || indexDescriptors.reduce((sum, descriptor) => sum + descriptor.recordCount, 0) !== manifest.totals.icons
    || assetDescriptors.reduce((sum, descriptor) => sum + descriptor.assetCount, 0) !== manifest.totals.assets
    || manifest.totals.publicFiles !== manifest.shards.length + manifest.totals.routingFiles + 1
  ) {
    fail('catalog.registry-closure', 'Offline icon registry totals do not match its shard descriptors.')
  }
}

function normalizedNgrams(value: string): readonly string[] {
  const symbols = Array.from(normalizedSearchText(value))
  if (symbols.length <= 3) return symbols.length === 0 ? [] : [symbols.join('')]
  return Array.from(
    { length: symbols.length - 2 },
    (_, index) => symbols.slice(index, index + 3).join(''),
  )
}

async function parseSearchRoutes(
  manifest: OfflineCoreRegistryManifest,
  bytes: Uint8Array,
): Promise<OfflineCoreSearchRoutes> {
  const descriptor = manifest.search.routing
  if (bytes.byteLength !== descriptor.byteLength || await sha256Hex(bytes) !== descriptor.sha256) {
    fail('catalog.search-routing-integrity', 'Offline icon search routing bytes do not match the registry.')
  }
  let routes: OfflineCoreSearchRoutes
  try {
    routes = searchRoutesSchema.parse(parseJson(bytes, 'Offline icon search routing'))
  } catch (caught) {
    if (caught instanceof IconError) throw caught
    fail('catalog.search-routing-schema', 'Offline icon search routing does not match the versioned schema.', {
      cause: caught instanceof Error ? caught.message : 'unknown error',
    })
  }
  const indexShardIds = manifest.shards
    .filter((candidate) => candidate.kind === 'index')
    .map((candidate) => candidate.id)
    .sort()
  if (
    routes.routeId !== descriptor.id
    || !exactValues(routes.ngramLengths.map(String), descriptor.ngramLengths.map(String))
    || !exactValues(routes.indexShardIds, indexShardIds)
    || routes.defaultShardIds.some((id) => !indexShardIds.includes(id))
  ) {
    fail('catalog.search-routing-closure', 'Offline icon search routing does not match the registered index closure.')
  }
  return deepFreeze(routes)
}

export async function parseOfflineCoreRegistry(bytes: Uint8Array): Promise<OfflineCoreRegistryManifest> {
  let manifest: OfflineCoreRegistryManifest
  try {
    manifest = registrySchema.parse(parseJson(bytes, 'Offline icon registry'))
  } catch (caught) {
    if (caught instanceof IconError) throw caught
    fail('catalog.registry-schema', 'Offline icon registry does not match the versioned schema.', {
      cause: caught instanceof Error ? caught.message : 'unknown error',
    })
  }
  if (
    manifest.registryId !== offlineCoreAuthority.registryId
    || manifest.registryVersion !== offlineCoreAuthority.registryVersion
    || manifest.fixtureHash !== offlineCoreAuthority.fixtureHash
  ) {
    fail('catalog.registry-authority', 'Offline icon registry is outside the approved root authority.', {
      expected: offlineCoreAuthority.fixtureHash,
      actual: manifest.fixtureHash,
    })
  }
  const { fixtureHash, ...content } = manifest
  const actualHash = `sha256-${await sha256Hex(textBytes(canonicalJson(content)))}`
  if (actualHash !== fixtureHash) {
    fail('catalog.registry-integrity', 'Offline icon registry hash does not match the versioned fixture.', {
      expected: fixtureHash,
      actual: actualHash,
    })
  }
  validateManifestClosure(manifest)
  return deepFreeze(manifest)
}

function validateSortedUniqueIds(records: readonly Readonly<{ iconId: string }>[], descriptor: OfflineCoreShardDescriptor): void {
  const ids = records.map((record) => record.iconId)
  const sorted = [...ids].sort()
  if (!exactValues(ids, sorted) || new Set(ids).size !== ids.length) {
    fail('catalog.shard-closure', `Offline icon shard records are not unique and sorted: ${descriptor.id}.`)
  }
  if (ids[0] !== descriptor.firstId || ids.at(-1) !== descriptor.lastId) {
    fail('catalog.shard-closure', `Offline icon shard range does not match its descriptor: ${descriptor.id}.`)
  }
}

function validateIndexRecord(record: OfflineCoreIndexRecord, descriptor: OfflineCoreShardDescriptor): void {
  if (record.provider !== descriptor.provider || record.collectionId !== descriptor.provider) {
    fail('catalog.shard-closure', `Offline icon index identity does not match its shard: ${record.iconId}.`)
  }
  const expectedVariants = record.provider === 'material-symbols'
    ? ['filled', 'outline', 'round']
    : ['color']
  if (!exactValues(record.variants.map((variant) => variant.id), expectedVariants)) {
    fail('catalog.shard-closure', `Offline icon variants do not match the pinned collection: ${record.iconId}.`)
  }
  for (const variant of record.variants) {
    if (
      !variant.asset.shardId.startsWith(`${record.provider}-assets-`)
      || variant.asset.assetKey !== `${record.provider}:${record.iconId}:${variant.id}`
    ) {
      fail('catalog.shard-closure', `Offline icon asset reference does not match its identity: ${record.iconId}.`)
    }
  }
}

export async function verifyOfflineCoreShard(
  manifest: OfflineCoreRegistryManifest,
  descriptor: OfflineCoreShardDescriptor,
  bytes: Uint8Array,
): Promise<OfflineCoreShard> {
  if (bytes.byteLength !== descriptor.byteLength || await sha256Hex(bytes) !== descriptor.sha256) {
    fail('catalog.shard-integrity', `Offline icon shard bytes do not match the registry: ${descriptor.id}.`)
  }
  let shard: z.infer<typeof indexShardSchema> | z.infer<typeof assetShardSchema>
  try {
    shard = descriptor.kind === 'index'
      ? indexShardSchema.parse(parseJson(bytes, `Offline icon index shard ${descriptor.id}`))
      : assetShardSchema.parse(parseJson(bytes, `Offline icon asset shard ${descriptor.id}`))
  } catch (caught) {
    if (caught instanceof IconError) throw caught
    fail('catalog.shard-schema', `Offline icon shard does not match the versioned schema: ${descriptor.id}.`, {
      cause: caught instanceof Error ? caught.message : 'unknown error',
    })
  }
  if (
    shard.shardId !== descriptor.id
    || shard.kind !== descriptor.kind
    || shard.provider !== descriptor.provider
    || shard.records.length !== descriptor.recordCount
  ) {
    fail('catalog.shard-closure', `Offline icon shard identity or record count changed: ${descriptor.id}.`)
  }
  validateSortedUniqueIds(shard.records, descriptor)
  if (shard.kind === 'index') {
    for (const record of shard.records) validateIndexRecord(record, descriptor)
  } else {
    let assetCount = 0
    for (const record of shard.records) {
      const expectedVariants = descriptor.provider === 'material-symbols'
        ? ['filled', 'outline', 'round']
        : ['color']
      if (!exactValues(record.assets.map((asset) => asset.variant), expectedVariants)) {
        fail('catalog.shard-closure', `Offline icon asset variants changed: ${record.iconId}.`)
      }
      for (const asset of record.assets) {
        const rawBytes = textBytes(asset.rawSvg)
        if (
          asset.assetKey !== `${descriptor.provider}:${record.iconId}:${asset.variant}`
          || rawBytes.byteLength !== asset.byteLength
          || await sha256Hex(rawBytes) !== asset.sha256
        ) {
          fail('catalog.asset-integrity', `Offline icon asset bytes changed: ${asset.assetKey}.`)
        }
        assetCount += 1
      }
    }
    if (assetCount !== descriptor.assetCount) {
      fail('catalog.shard-closure', `Offline icon asset count changed: ${descriptor.id}.`)
    }
  }
  if (bytes.byteLength > manifest.limits.maxShardBytes) {
    fail('catalog.shard-size', `Offline icon shard exceeds the versioned byte limit: ${descriptor.id}.`)
  }
  return deepFreeze(shard)
}

function normalizedSearchText(value: string): string {
  return value.normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ')
}

function catalogLicense(entry: OfflineCoreIndexRecord): CatalogLicense {
  return entry.license.spdxId === 'Apache-2.0'
    ? {
        status: 'known',
        spdxId: 'Apache-2.0',
        name: entry.license.name,
        url: entry.license.url,
        text: sourceLicenseBinding('apache-2.0'),
      }
    : {
        status: 'known',
        spdxId: 'CC-BY-4.0',
        name: entry.license.name,
        url: entry.license.url,
        text: sourceLicenseBinding('cc-by-4.0'),
      }
}

function publicRegistryEntry(entry: OfflineCoreIndexRecord): SourceIconRegistryEntry {
  return deepFreeze({
    ...entry,
    license: catalogLicense(entry),
  })
}

export function createOfflineSourceIconRegistry(dependencies: RegistryDependencies = {}) {
  const fetchBytes = dependencies.fetchBytes ?? defaultFetchBytes
  let manifestRequest: Promise<OfflineCoreRegistryManifest> | undefined
  const shardRequests = new Map<string, Promise<OfflineCoreShard>>()
  let routesRequest: Promise<OfflineCoreSearchRoutes> | undefined

  function manifest(): Promise<OfflineCoreRegistryManifest> {
    if (manifestRequest) return manifestRequest
    const pending = Promise.resolve()
      .then(() => fetchBytes(OFFLINE_SOURCE_ICON_REGISTRY_URL))
      .then(parseOfflineCoreRegistry)
    manifestRequest = pending
    void pending.catch(() => {
      if (manifestRequest === pending) manifestRequest = undefined
    })
    return pending
  }

  async function shard(descriptor: OfflineCoreShardDescriptor): Promise<OfflineCoreShard> {
    const cached = shardRequests.get(descriptor.id)
    if (cached) return cached
    const pending = Promise.resolve()
      .then(() => fetchBytes(descriptor.path))
      .then(async (bytes) => verifyOfflineCoreShard(await manifest(), descriptor, bytes))
    shardRequests.set(descriptor.id, pending)
    void pending.catch(() => {
      if (shardRequests.get(descriptor.id) === pending) shardRequests.delete(descriptor.id)
    })
    return pending
  }

  async function routes(): Promise<OfflineCoreSearchRoutes> {
    if (routesRequest) return routesRequest
    const pending = manifest().then(async (current) => (
      parseSearchRoutes(current, await fetchBytes(current.search.routing.path))
    ))
    routesRequest = pending
    void pending.catch(() => {
      if (routesRequest === pending) routesRequest = undefined
    })
    return pending
  }

  async function searchDescriptors(
    query: string,
    provider?: SourceIconSearchInput['provider'],
  ): Promise<readonly OfflineCoreShardDescriptor[]> {
    const [current, searchRoutes] = await Promise.all([manifest(), routes()])
    const descriptors = new Map(current.shards
      .filter((candidate) => candidate.kind === 'index')
      .map((candidate) => [candidate.id, candidate]))
    const ids = query.length === 0
      ? searchRoutes.defaultShardIds
      : (() => {
          const grams = [...new Set(query.split(' ').flatMap(normalizedNgrams))]
          const bitsets = grams.map((gram) => searchRoutes.grams[gram])
          if (bitsets.some((bits) => bits === undefined)) return []
          const candidates = bitsets
            .map((bits) => BigInt(`0x${bits}`))
            .reduce((left, right) => left & right)
          return searchRoutes.indexShardIds.filter((_, index) => (
            (candidates & (1n << BigInt(index))) !== 0n
          ))
        })()
    return ids.flatMap((id) => {
      const descriptor = descriptors.get(id)
      if (!descriptor || (provider && descriptor.provider !== provider)) return []
      return [descriptor]
    })
  }

  async function indexEntry(identity: SourceIconIdentity): Promise<SourceIconRegistryEntry | undefined> {
    const current = await manifest()
    const descriptor = current.shards.find((candidate) => (
      candidate.kind === 'index'
      && candidate.provider === identity.provider
      && candidate.firstId <= identity.iconId
      && candidate.lastId >= identity.iconId
    ))
    if (!descriptor) return undefined
    const loaded = await shard(descriptor)
    if (loaded.kind !== 'index') fail('catalog.shard-kind', `Expected index shard: ${descriptor.id}.`)
    const entry = loaded.records.find((candidate) => (
      candidate.provider === identity.provider
      && candidate.collectionId === identity.collectionId
      && candidate.iconId === identity.iconId
    ))
    return entry ? publicRegistryEntry(entry) : undefined
  }

  return Object.freeze({
    manifest,
    async search(input: SourceIconSearchInput): Promise<readonly SourceIconRegistryEntry[]> {
      const query = normalizedSearchText(input.query)
      if (input.limit !== undefined && (!Number.isInteger(input.limit) || input.limit <= 0)) {
        fail('catalog.search-limit', 'Offline icon search limit must be a positive integer.')
      }
      const current = await manifest()
      const limit = input.limit ?? current.search.defaultLimit
      const queryParts = query ? query.split(' ') : []
      const matches: SourceIconRegistryEntry[] = []
      for (const descriptor of await searchDescriptors(query, input.provider)) {
        const loaded = await shard(descriptor)
        if (loaded.kind !== 'index') fail('catalog.shard-kind', `Expected index shard: ${descriptor.id}.`)
        for (const rawEntry of loaded.records) {
          const entry = publicRegistryEntry(rawEntry)
          if (input.collectionId && entry.collectionId !== input.collectionId) continue
          if (query) {
            const searchable = [entry.name, entry.iconId, ...entry.searchTerms]
              .map(normalizedSearchText)
            if (!queryParts.every((part) => searchable.some((value) => value.includes(part)))) continue
          }
          matches.push(entry)
        }
        if (matches.length >= limit) break
      }
      const identities = matches.map((entry) => `${entry.provider}:${entry.collectionId}:${entry.iconId}`)
      if (new Set(identities).size !== identities.length) {
        fail('catalog.registry-closure', 'Offline icon search contains duplicate result identities.')
      }
      return deepFreeze(matches.slice(0, limit))
    },
    async resolve(identity: SourceIconIdentity): Promise<CatalogIconRecord> {
      const entry = await indexEntry(identity)
      if (!entry) fail('catalog.unknown-icon', 'Unknown offline icon identity.', { identity })
      const variant = entry.variants.find((candidate) => candidate.id === identity.variant)
      if (!variant) fail('catalog.unknown-variant', 'Unknown offline icon variant.', { identity })
      const current = await manifest()
      const descriptor = current.shards.find((candidate) => candidate.id === variant.asset.shardId)
      if (!descriptor || descriptor.kind !== 'assets') {
        fail('catalog.asset-reference', 'Offline icon asset shard is not registered.', { identity })
      }
      const loaded = await shard(descriptor)
      if (loaded.kind !== 'assets') fail('catalog.shard-kind', `Expected asset shard: ${descriptor.id}.`)
      const record = loaded.records.find((candidate) => candidate.iconId === identity.iconId)
      const asset = record?.assets.find((candidate) => candidate.assetKey === variant.asset.assetKey)
      if (!asset || asset.variant !== identity.variant) {
        fail('catalog.asset-reference', 'Offline icon asset is missing from its registered shard.', { identity })
      }
      return deepFreeze({
        provider: entry.provider,
        collectionId: entry.collectionId,
        collectionName: entry.collectionName,
        iconId: entry.iconId,
        name: entry.name,
        variant: asset.variant,
        nativeVariants: entry.variants.map((candidate) => candidate.id),
        colorMode: entry.colorMode,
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
        ...(entry.attribution ? { attribution: entry.attribution } : {}),
        brand: entry.brand,
      })
    },
  })
}

export const offlineSourceIconRegistry = createOfflineSourceIconRegistry()
