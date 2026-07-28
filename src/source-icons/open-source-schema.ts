import { z } from 'zod'

export const OPEN_SOURCE_ICON_REGISTRY_URL = '/catalog/open-source/registry.v1.json'
export const OPEN_SOURCE_ICON_CACHE_NAME = 'icon-source-icons-open-source-v1'
export const OPEN_SOURCE_ICON_MAX_RESPONSE_BYTES = 512 * 1024

export const openSourceSha256Schema = z.string().regex(/^[a-f0-9]{64}$/)
const fixtureHashSchema = z.string().regex(/^sha256-[a-f0-9]{64}$/)
export const openSourceProviderSchema = z.enum(['lucide', 'tabler', 'phosphor', 'heroicons'])
const safeIdSchema = z.string().regex(/^[a-z0-9][a-z0-9+_-]*$/)
const variantSchema = z.string().regex(/^[a-z0-9][a-z0-9-]*$/)
const shardIdSchema = z.string().regex(/^(?:lucide|tabler|phosphor|heroicons)-(?:index|assets)-\d{3}$/)
const shardPathSchema = z.string().regex(/^\/catalog\/open-source\/(?:lucide|tabler|phosphor|heroicons)-(?:index|assets)-\d{3}\.json$/)

const evidenceSchema = z.object({
  relativePath: z.string().regex(/^(?:open-source-NOTICE\.md|licenses\/[A-Za-z0-9.-]+\.txt)$/),
  byteLength: z.number().int().positive(),
  sha256: openSourceSha256Schema,
  sourceUrl: z.string().min(1),
}).strict()

const collectionSchema = z.object({
  provider: openSourceProviderSchema,
  collectionId: openSourceProviderSchema,
  collectionName: z.string().min(1).max(80),
  version: z.string().min(1).max(40),
  snapshot: z.object({
    kind: z.literal('npm'),
    package: z.string().min(1).max(80),
    version: z.string().min(1).max(40),
    integrity: z.string().startsWith('sha512-'),
    shasum: z.string().regex(/^[a-f0-9]{40}$/),
    tarballSha256: openSourceSha256Schema,
    repository: z.string().url(),
    icons: z.number().int().positive(),
    assets: z.number().int().positive(),
  }).strict(),
  author: z.string().min(1).max(200),
  license: z.object({
    spdxId: z.enum(['ISC', 'MIT']),
    name: z.string().min(1).max(120),
    url: z.string().url(),
    attributionRequired: z.literal(true),
    evidence: evidenceSchema,
  }).strict(),
  sourceUrl: z.string().url(),
  colorMode: z.literal('monochrome'),
  brand: z.literal(false),
}).strict()

export const openSourceShardDescriptorSchema = z.object({
  id: shardIdSchema,
  kind: z.enum(['index', 'assets']),
  provider: openSourceProviderSchema,
  path: shardPathSchema,
  recordCount: z.number().int().positive().max(256),
  assetCount: z.number().int().nonnegative().max(576),
  byteLength: z.number().int().positive().max(OPEN_SOURCE_ICON_MAX_RESPONSE_BYTES),
  sha256: openSourceSha256Schema,
  firstId: safeIdSchema,
  lastId: safeIdSchema,
}).strict()

const compatibilityAliasesSchema = z.object({
  provider: z.literal('lucide'),
  count: z.literal(251),
  mappingSha256: openSourceSha256Schema,
  entries: z.array(z.object({
    alias: safeIdSchema,
    canonicalIconId: safeIdSchema,
    rawAssetSha256: openSourceSha256Schema,
  }).strict()).length(251),
}).strict()

export const openSourceRegistrySchema = z.object({
  schemaVersion: z.literal(1),
  registryId: z.literal('source-icons-open-source'),
  registryVersion: z.literal('1.0.0'),
  checkedAt: z.literal('2026-07-28'),
  baseUrl: z.literal('/catalog/open-source/'),
  cacheName: z.literal(OPEN_SOURCE_ICON_CACHE_NAME),
  limits: z.object({
    maxShardBytes: z.literal(OPEN_SOURCE_ICON_MAX_RESPONSE_BYTES),
    indexEntriesPerShard: z.literal(256),
    assetIconsPerShard: z.literal(96),
  }).strict(),
  search: z.object({
    defaultLimit: z.literal(512),
    routing: z.object({
      id: z.literal('open-source-ngram-v1'),
      path: z.literal('/catalog/open-source/search-routes.v1.json'),
      byteLength: z.number().int().positive().max(OPEN_SOURCE_ICON_MAX_RESPONSE_BYTES),
      sha256: openSourceSha256Schema,
      ngramLengths: z.tuple([z.literal(1), z.literal(2), z.literal(3)]),
      indexShardCount: z.literal(35),
      defaultShardCount: z.literal(4),
    }).strict(),
  }).strict(),
  resolver: z.object({
    id: z.literal('icon-catalog-safe-svg-v1'),
    version: z.literal('1.0.0'),
    hash: fixtureHashSchema,
  }).strict(),
  collections: z.array(collectionSchema).length(4),
  notices: z.object({
    notice: evidenceSchema,
    licenses: z.array(evidenceSchema).length(4),
  }).strict(),
  compatibilityAliases: compatibilityAliasesSchema,
  totals: z.object({
    icons: z.literal(8_704),
    assets: z.literal(18_282),
    indexShards: z.literal(35),
    assetShards: z.literal(93),
    routingFiles: z.literal(1),
    publicFiles: z.literal(130),
  }).strict(),
  shards: z.array(openSourceShardDescriptorSchema).length(128),
  fixtureHash: fixtureHashSchema,
}).strict()

const assetReferenceSchema = z.object({
  shardId: shardIdSchema,
  assetKey: z.string().regex(/^(?:lucide|tabler|phosphor|heroicons):[a-z0-9][a-z0-9+_-]*:[a-z0-9][a-z0-9-]*$/),
}).strict()

const indexRecordSchema = z.object({
  provider: openSourceProviderSchema,
  collectionId: openSourceProviderSchema,
  collectionName: z.string().min(1).max(80),
  iconId: safeIdSchema,
  name: z.string().min(1).max(160),
  searchTerms: z.array(z.string().min(1).max(160)).min(1).max(24),
  colorMode: z.literal('monochrome'),
  geometryMode: z.literal('safe-svg'),
  variants: z.array(z.object({ id: variantSchema, asset: assetReferenceSchema }).strict()).min(1).max(6),
  author: z.string().min(1).max(200),
  license: z.object({
    spdxId: z.enum(['ISC', 'MIT']),
    name: z.string().min(1).max(120),
    url: z.string().url(),
    attributionRequired: z.literal(true),
  }).strict(),
  sourceUrl: z.string().url(),
  brand: z.boolean(),
}).strict()

export const openSourceIndexShardSchema = z.object({
  schemaVersion: z.literal(1),
  kind: z.literal('index'),
  shardId: shardIdSchema,
  provider: openSourceProviderSchema,
  records: z.array(indexRecordSchema).min(1).max(256),
}).strict()

const assetSchema = z.object({
  assetKey: z.string().min(1),
  variant: variantSchema,
  byteLength: z.number().int().positive().max(1024 * 1024),
  sha256: openSourceSha256Schema,
  rawSvg: z.string().refine((value) => /<svg\b/.test(value), 'Catalog asset must contain an SVG root.'),
}).strict()

export const openSourceAssetShardSchema = z.object({
  schemaVersion: z.literal(1),
  kind: z.literal('assets'),
  shardId: shardIdSchema,
  provider: openSourceProviderSchema,
  records: z.array(z.object({
    iconId: safeIdSchema,
    assets: z.array(assetSchema).min(1).max(6),
  }).strict()).min(1).max(96),
}).strict()

export const openSourceSearchRoutesSchema = z.object({
  schemaVersion: z.literal(1),
  kind: z.literal('search-routes'),
  routeId: z.literal('open-source-ngram-v1'),
  ngramLengths: z.tuple([z.literal(1), z.literal(2), z.literal(3)]),
  indexShardIds: z.array(shardIdSchema).length(35),
  defaultShardIds: z.array(shardIdSchema).length(4),
  grams: z.record(z.string().min(1), z.string().regex(/^[a-f0-9]{9}$/)),
}).strict()

export function hasExactOpenSourceIntegrity(
  actualByteLength: number,
  actualSha256: string,
  expected: Readonly<{ byteLength: number; sha256: string }>,
): boolean {
  return actualByteLength === expected.byteLength && actualSha256 === expected.sha256
}

export type OpenSourceProvider = z.infer<typeof openSourceProviderSchema>
export type OpenSourceRegistryManifest = z.infer<typeof openSourceRegistrySchema>
export type OpenSourceShardDescriptor = z.infer<typeof openSourceShardDescriptorSchema>
export type OpenSourceIndexShard = z.infer<typeof openSourceIndexShardSchema>
export type OpenSourceAssetShard = z.infer<typeof openSourceAssetShardSchema>
export type OpenSourceShard = OpenSourceIndexShard | OpenSourceAssetShard
export type OpenSourceSearchRoutes = z.infer<typeof openSourceSearchRoutesSchema>
