import { z } from 'zod'
import { canonicalJson } from '../core/canonical-json'
import { IconError } from '../core/IconError'
import { sha256Hex, textBytes } from '../export/artifact'
import type { CatalogLicense } from '../model/types'
import type { CatalogIconRecord } from './compiler'
import { sourceLicenseBinding } from './license-corpus-manifest'
import {
  normalizeSourceIconQuery,
  sourceIconResultIdentity,
  type SourceIconCategory,
  type SourceIconIdentity,
  type SourceIconRegistryEntry,
  type SourceIconRegistrySearchResponse,
  type SourceIconResultCategory,
} from './service'

export const ICONIFY_API_ORIGIN = 'https://api.iconify.design'
export const ICONIFY_SEARCH_DEBOUNCE_MS = 350
export const ICONIFY_REQUEST_TIMEOUT_MS = 6_000
export const ICONIFY_MAX_SEARCH_BYTES = 512 * 1024
export const ICONIFY_MAX_ICON_BYTES = 256 * 1024

const iconNameSchema = z.string().regex(/^[a-z0-9][a-z0-9+_-]*:[a-z0-9][a-z0-9+_-]*$/)
function manifestScalarIsSafe(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0
    if (
      codePoint <= 0x1f
      || (codePoint >= 0x7f && codePoint <= 0x9f)
      || codePoint === 0x2028
      || codePoint === 0x2029
    ) return false
  }
  return true
}
const manifestScalarSchema = (maximumLength: number) => z.string()
  .min(1)
  .max(maximumLength)
  .refine(manifestScalarIsSafe)
const manifestUrlSchema = z.string()
  .url()
  .max(2_048)
  .refine(manifestScalarIsSafe)
const authorSchema = z.object({
  name: manifestScalarSchema(200),
  url: manifestUrlSchema.optional(),
}).strict()
const licenseSchema = z.object({
  title: manifestScalarSchema(160),
  spdx: manifestScalarSchema(80).optional(),
  url: manifestUrlSchema,
}).strict()
const collectionSchema = z.object({
  name: manifestScalarSchema(160),
  total: z.number().int().nonnegative(),
  version: manifestScalarSchema(80).optional(),
  author: authorSchema,
  license: licenseSchema.optional(),
  height: z.number().positive().max(8_192).optional(),
  displayHeight: z.number().positive().max(8_192).optional(),
  category: manifestScalarSchema(80).optional(),
  palette: z.boolean().optional(),
  samples: z.array(z.string()).max(32).optional(),
  tags: z.array(z.string()).max(32).optional(),
}).passthrough()
const searchResponseSchema = z.object({
  icons: z.array(iconNameSchema).max(999),
  total: z.number().int().nonnegative().max(999),
  limit: z.number().int().min(32).max(999),
  start: z.number().int().nonnegative(),
  collections: z.record(z.string().regex(/^[a-z0-9][a-z0-9+_-]*$/), collectionSchema),
  request: z.record(z.string(), z.string()),
}).strict()
const iconDataSchema = z.object({
  body: z.string().min(1).max(192 * 1024),
  width: z.number().positive().max(8_192).optional(),
  height: z.number().positive().max(8_192).optional(),
  left: z.number().finite().optional(),
  top: z.number().finite().optional(),
  rotate: z.number().int().min(0).max(3).optional(),
  hFlip: z.boolean().optional(),
  vFlip: z.boolean().optional(),
}).strict()
const iconAliasSchema = z.object({
  parent: z.string().regex(/^[a-z0-9][a-z0-9+_-]*$/),
  rotate: z.number().int().min(0).max(3).optional(),
  hFlip: z.boolean().optional(),
  vFlip: z.boolean().optional(),
}).strict()
const iconResponseSchema = z.object({
  prefix: z.string().regex(/^[a-z0-9][a-z0-9+_-]*$/),
  lastModified: z.number().int().nonnegative().optional(),
  width: z.number().positive().max(8_192).optional(),
  height: z.number().positive().max(8_192).optional(),
  icons: z.record(z.string().regex(/^[a-z0-9][a-z0-9+_-]*$/), iconDataSchema),
  aliases: z.record(z.string().regex(/^[a-z0-9][a-z0-9+_-]*$/), iconAliasSchema).optional(),
  not_found: z.array(z.string()).nullable().optional(),
}).passthrough()

type IconifyCollection = z.infer<typeof collectionSchema>
type IconifySearchResponse = z.infer<typeof searchResponseSchema>

type StoredEntry = Readonly<{
  entry: SourceIconRegistryEntry
  collection: IconifyCollection
  discoveryGeneration: number
}>

type ResolvedEntry = Readonly<{
  discoveryGeneration: number
  record: CatalogIconRecord
}>

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

function fail(code: string, message: string, details?: Readonly<Record<string, unknown>>): never {
  throw new IconError(code, message, details)
}

function abortReason(signal?: AbortSignal): unknown {
  return signal?.reason ?? new DOMException('Iconify request was superseded.', 'AbortError')
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortReason(signal)
}

function waitForDebounce(signal?: AbortSignal): Promise<void> {
  throwIfAborted(signal)
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ICONIFY_SEARCH_DEBOUNCE_MS)
    const onAbort = () => {
      window.clearTimeout(timeout)
      reject(abortReason(signal))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function readBoundedResponse(response: Response, url: string, maximumBytes: number): Promise<Uint8Array> {
  const declaredLength = response.headers.get('Content-Length')
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength)
    if (!Number.isSafeInteger(parsedLength) || parsedLength < 0 || parsedLength > maximumBytes) {
      fail('catalog.iconify-response-size', 'Iconify response exceeds its byte limit.', { url })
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
      if (byteLength > maximumBytes) {
        await reader.cancel().catch(() => undefined)
        fail('catalog.iconify-response-size', 'Iconify response exceeds its byte limit.', { url })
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

function parseJson(bytes: Uint8Array, description: string): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch (caught) {
    fail('catalog.iconify-json', `${description} is not valid UTF-8 JSON.`, {
      cause: caught instanceof Error ? caught.message : 'unknown error',
    })
  }
}

async function fetchJson(
  fetcher: FetchLike,
  url: URL,
  maximumBytes: number,
  parentSignal?: AbortSignal,
): Promise<unknown> {
  throwIfAborted(parentSignal)
  const controller = new AbortController()
  let timedOut = false
  const onAbort = () => controller.abort(abortReason(parentSignal))
  parentSignal?.addEventListener('abort', onAbort, { once: true })
  const timeout = window.setTimeout(() => {
    timedOut = true
    controller.abort(new DOMException('Iconify request timed out.', 'TimeoutError'))
  }, ICONIFY_REQUEST_TIMEOUT_MS)
  try {
    const response = await fetcher(url, {
      method: 'GET',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
    throwIfAborted(parentSignal)
    if (!response.ok) {
      fail('catalog.iconify-http', `Iconify request failed with HTTP ${response.status}.`, {
        url: url.toString(),
        status: response.status,
      })
    }
    return parseJson(await readBoundedResponse(response, url.toString(), maximumBytes), 'Iconify response')
  } catch (caught) {
    if (parentSignal?.aborted) throw abortReason(parentSignal)
    if (timedOut) fail('catalog.iconify-timeout', 'Iconify request timed out.', { url: url.toString() })
    throw caught
  } finally {
    window.clearTimeout(timeout)
    parentSignal?.removeEventListener('abort', onAbort)
  }
}

function laneFor(collection: IconifyCollection): SourceIconResultCategory {
  if (collection.category === 'Logos') return 'brands'
  if (collection.category === 'Emoji') return 'emoji'
  return 'open-source'
}

function catalogLicense(collection: IconifyCollection): CatalogLicense {
  const license = collection.license
  if (!license) return { status: 'unavailable', text: { status: 'unavailable' } }
  if (
    license.spdx === 'Apache-2.0'
    && license.title === 'Apache License 2.0'
    && license.url === 'https://www.apache.org/licenses/LICENSE-2.0'
  ) {
    return {
      status: 'known',
      spdxId: 'Apache-2.0',
      name: 'Apache License 2.0',
      url: 'https://www.apache.org/licenses/LICENSE-2.0',
      text: sourceLicenseBinding('apache-2.0'),
    }
  }
  if (
    license.spdx === 'CC-BY-4.0'
    && license.title === 'Creative Commons Attribution 4.0 International'
    && license.url === 'https://creativecommons.org/licenses/by/4.0/'
  ) {
    return {
      status: 'known',
      spdxId: 'CC-BY-4.0',
      name: 'Creative Commons Attribution 4.0 International',
      url: 'https://creativecommons.org/licenses/by/4.0/',
      text: sourceLicenseBinding('cc-by-4.0'),
    }
  }
  return {
    status: 'known',
    ...(license.spdx ? { spdxId: license.spdx } : {}),
    name: license.title,
    url: license.url,
    text: { status: 'unavailable' },
  }
}

function splitIconName(value: string): readonly [collectionId: string, iconId: string] {
  const separator = value.indexOf(':')
  if (separator <= 0 || separator === value.length - 1) {
    fail('catalog.iconify-identity', 'Iconify returned an invalid icon identity.')
  }
  return [value.slice(0, separator), value.slice(separator + 1)]
}

function validateRequestEcho(
  response: IconifySearchResponse,
  expected: Readonly<Record<string, string>>,
): void {
  const keys = Object.keys(response.request).sort()
  const expectedKeys = Object.keys(expected).sort()
  if (
    JSON.stringify(keys) !== JSON.stringify(expectedKeys)
    || expectedKeys.some((key) => response.request[key] !== expected[key])
  ) fail('catalog.iconify-request-echo', 'Iconify response does not match the exact discovery request.')
}

function searchControls(category: SourceIconCategory): Readonly<Record<string, string>> {
  if (category === 'brands') return { category: 'Logos' }
  if (category === 'emoji') return { category: 'Emoji' }
  return {}
}

function sourceUrl(collectionId: string, iconId: string): string {
  return `https://icon-sets.iconify.design/${encodeURIComponent(collectionId)}/${encodeURIComponent(iconId)}/`
}

function attributionFor(collection: IconifyCollection): string {
  return `${collection.name} by ${collection.author.name}`
}

function rawSvgFor(
  icon: z.infer<typeof iconDataSchema>,
  defaults: Readonly<{ width?: number; height?: number }>,
): string {
  if (icon.rotate || icon.hFlip || icon.vFlip) {
    fail('catalog.iconify-transform', 'Iconify artwork with runtime transforms is not supported.')
  }
  const width = icon.width ?? defaults.width
  const height = icon.height ?? defaults.height
  if (!width || !height) fail('catalog.iconify-size', 'Iconify artwork is missing a bounded width or height.')
  const left = icon.left ?? 0
  const top = icon.top ?? 0
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} ${top} ${width} ${height}">${icon.body}</svg>`
}

function exactIconData(
  response: z.infer<typeof iconResponseSchema>,
  iconId: string,
): z.infer<typeof iconDataSchema> {
  const visited = new Set<string>()
  let current = iconId
  let aliasHasTransform = false
  for (let depth = 0; depth < 32; depth += 1) {
    if (visited.has(current)) fail('catalog.iconify-alias', 'Iconify returned a cyclic icon alias.')
    visited.add(current)
    const icon = response.icons[current]
    if (icon) {
      return aliasHasTransform ? { ...icon, rotate: icon.rotate || 1 } : icon
    }
    const alias = response.aliases?.[current]
    if (!alias) fail('catalog.iconify-icon-missing', 'Iconify did not return the exact requested icon.')
    aliasHasTransform ||= Boolean(alias.rotate || alias.hFlip || alias.vFlip)
    current = alias.parent
  }
  fail('catalog.iconify-alias', 'Iconify icon alias depth exceeds the supported boundary.')
}

export function createIconifySourceIconRegistry(dependencies: Readonly<{
  fetch?: FetchLike
}> = {}) {
  const fetcher = dependencies.fetch ?? globalThis.fetch.bind(globalThis)
  let discoveryGeneration = 0
  let searchableEntries = new Map<string, StoredEntry>()
  const resolvedEntries = new Map<string, ResolvedEntry>()

  async function search(input: Readonly<{
    query: string
    category: SourceIconCategory
    limit?: number
    signal?: AbortSignal
  }>): Promise<SourceIconRegistrySearchResponse> {
    const query = normalizeSourceIconQuery(input.query)
    if (!query) return Object.freeze({ entries: Object.freeze([]), notices: Object.freeze([]) })
    await waitForDebounce(input.signal)
    throwIfAborted(input.signal)
    const limit = Math.min(999, Math.max(32, input.limit ?? 64))
    const controls = searchControls(input.category)
    const url = new URL('/search', ICONIFY_API_ORIGIN)
    const expectedRequest = { query, limit: String(limit), ...controls }
    for (const [key, value] of Object.entries(expectedRequest)) url.searchParams.set(key, value)
    let parsed: IconifySearchResponse
    try {
      parsed = searchResponseSchema.parse(await fetchJson(fetcher, url, ICONIFY_MAX_SEARCH_BYTES, input.signal))
    } catch (caught) {
      if (caught instanceof IconError || input.signal?.aborted) throw caught
      fail('catalog.iconify-search-schema', 'Iconify search response does not match the expected schema.', {
        cause: caught instanceof Error ? caught.message : 'unknown error',
      })
    }
    validateRequestEcho(parsed, expectedRequest)
    const nextDiscoveryGeneration = discoveryGeneration + 1
    const nextEntries = new Map<string, StoredEntry>()
    for (const value of parsed.icons) {
      const [collectionId, iconId] = splitIconName(value)
      const collection = parsed.collections[collectionId]
      if (!collection) fail('catalog.iconify-collection', `Iconify search metadata is missing for ${collectionId}.`)
      const lane = laneFor(collection)
      if (input.category !== 'all' && lane !== input.category) continue
      const entry: SourceIconRegistryEntry = Object.freeze({
        provider: 'iconify',
        collectionId,
        collectionName: collection.name,
        iconId,
        name: iconId.split(/[-_]+/).filter(Boolean).map((part) => `${part[0]?.toUpperCase() ?? ''}${part.slice(1)}`).join(' '),
        searchTerms: Object.freeze(iconId.split(/[-_]+/).filter(Boolean)),
        colorMode: collection.palette ? 'preserve-palette' : 'monochrome',
        resultCategory: lane,
        variants: Object.freeze([Object.freeze({
          id: 'default',
          asset: Object.freeze({ shardId: 'iconify-live', assetKey: `${collectionId}:${iconId}:default` }),
        })]),
        author: collection.author.name,
        license: catalogLicense(collection),
        sourceUrl: sourceUrl(collectionId, iconId),
        attribution: attributionFor(collection),
        brand: lane === 'brands',
      })
      nextEntries.set(sourceIconResultIdentity({ provider: 'iconify', collectionId, iconId, variant: 'default' }), {
        entry,
        collection,
        discoveryGeneration: nextDiscoveryGeneration,
      })
    }
    throwIfAborted(input.signal)
    discoveryGeneration = nextDiscoveryGeneration
    searchableEntries = nextEntries
    return Object.freeze({
      entries: Object.freeze([...nextEntries.values()].map(({ entry }) => entry)),
      notices: Object.freeze([]),
    })
  }

  async function resolve(
    identity: SourceIconIdentity,
    options: Readonly<{ signal?: AbortSignal }> = {},
  ): Promise<CatalogIconRecord> {
    if (identity.provider !== 'iconify' || identity.variant !== 'default') {
      fail('catalog.iconify-identity', 'Iconify resolver received an unsupported result identity.')
    }
    const key = sourceIconResultIdentity(identity)
    const stored = searchableEntries.get(key)
    if (!stored) fail('catalog.iconify-metadata', 'Iconify result metadata is no longer available for exact resolution.')
    const existing = resolvedEntries.get(key)
    if (existing?.discoveryGeneration === stored.discoveryGeneration) return existing.record
    const url = new URL(`/${encodeURIComponent(identity.collectionId)}.json`, ICONIFY_API_ORIGIN)
    url.searchParams.set('icons', identity.iconId)
    let parsed: z.infer<typeof iconResponseSchema>
    try {
      parsed = iconResponseSchema.parse(await fetchJson(fetcher, url, ICONIFY_MAX_ICON_BYTES, options.signal))
    } catch (caught) {
      if (caught instanceof IconError || options.signal?.aborted) throw caught
      fail('catalog.iconify-icon-schema', 'Iconify icon response does not match the expected schema.', {
        cause: caught instanceof Error ? caught.message : 'unknown error',
      })
    }
    if (parsed.prefix !== identity.collectionId || parsed.not_found?.includes(identity.iconId)) {
      fail('catalog.iconify-icon-missing', 'Iconify did not return the exact requested icon.')
    }
    const icon = exactIconData(parsed, identity.iconId)
    const rawSvg = rawSvgFor(icon, parsed)
    const rawAssetSha256 = await sha256Hex(textBytes(rawSvg))
    const registryEnvelope = {
      provider: 'iconify',
      collectionId: identity.collectionId,
      iconId: identity.iconId,
      collection: stored.collection,
      lastModified: parsed.lastModified ?? null,
    }
    const registryHash = `sha256-${await sha256Hex(textBytes(canonicalJson(registryEnvelope)))}`
    const resolverHash = `sha256-${await sha256Hex(textBytes('iconify-json-safe-svg:1.0.0'))}`
    throwIfAborted(options.signal)
    const record: CatalogIconRecord = Object.freeze({
      provider: 'iconify',
      collectionId: identity.collectionId,
      collectionName: stored.entry.collectionName,
      iconId: identity.iconId,
      name: stored.entry.name,
      variant: 'default',
      nativeVariants: Object.freeze(['default']),
      colorMode: stored.entry.colorMode,
      geometryMode: 'safe-svg',
      registryId: 'iconify-public-api',
      registryVersion: parsed.lastModified ? `last-modified-${parsed.lastModified}` : stored.collection.version ?? 'live',
      registryHash,
      resolverId: 'iconify-json-safe-svg',
      resolverVersion: '1.0.0',
      resolverHash,
      rawAssetSha256,
      rawSvg,
      author: stored.entry.author,
      license: stored.entry.license,
      sourceUrl: stored.entry.sourceUrl,
      ...(stored.entry.attribution ? { attribution: stored.entry.attribution } : {}),
      brand: stored.entry.brand,
    })
    resolvedEntries.set(key, { discoveryGeneration: stored.discoveryGeneration, record })
    while (resolvedEntries.size > 256) {
      const oldest = resolvedEntries.keys().next().value
      if (oldest === undefined) break
      resolvedEntries.delete(oldest)
    }
    return record
  }

  return Object.freeze({ search, resolve })
}

export const iconifySourceIconRegistry = createIconifySourceIconRegistry()
