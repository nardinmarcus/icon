import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { textBytes } from '../export/artifact'
import { createSafeSvgImporter } from '../import/safe-svg'
import { createCatalogSourceCompiler } from './compiler'
import {
  createOpenSourceIconRegistry,
  OPEN_SOURCE_ICON_REGISTRY_URL,
  parseOpenSourceRegistry,
  readBoundedOpenSourceResponse,
  verifyOpenSourceShard,
  type OpenSourceIconByteCache,
} from './open-source-registry'

const root = process.cwd()
const fixtureRegistryPath = path.join(root, 'fixtures/source-icons/open-source-registry.v1.json')
const publicRoot = path.join(root, 'public')

async function publicBytes(url: string): Promise<Uint8Array> {
  if (!url.startsWith('/catalog/open-source/')) throw new Error(`Unexpected catalog URL: ${url}`)
  return new Uint8Array(await readFile(path.join(publicRoot, url.slice(1))))
}

describe('pinned open-source icon registry', () => {
  it('bounds declared and streamed response bytes before catalog parsing', async () => {
    const declaredOversize = new Response('{}', {
      headers: { 'Content-Length': String(512 * 1024 + 1) },
    })
    await expect(readBoundedOpenSourceResponse(declaredOversize, '/declared.json')).rejects.toMatchObject({
      code: 'catalog.open-source-response-size',
    })

    const streamedOversize = new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(300 * 1024))
        controller.enqueue(new Uint8Array(300 * 1024))
        controller.close()
      },
    }))
    await expect(readBoundedOpenSourceResponse(streamedOversize, '/streamed.json')).rejects.toMatchObject({
      code: 'catalog.open-source-response-size',
    })

    await expect(readBoundedOpenSourceResponse(new Response('ok'), '/valid.json').then(Array.from))
      .resolves.toEqual(Array.from(textBytes('ok')))
  })

  it('rejects any root registry raw-byte mutation before accepting canonical JSON', async () => {
    const fixtureBytes = new Uint8Array(await readFile(fixtureRegistryPath))
    const whitespaceOnlyMutation = new Uint8Array(fixtureBytes.byteLength + 1)
    whitespaceOnlyMutation.set(fixtureBytes)
    whitespaceOnlyMutation[fixtureBytes.byteLength] = 0x20

    await expect(parseOpenSourceRegistry(whitespaceOnlyMutation)).rejects.toMatchObject({
      code: 'catalog.open-source-authority',
    })
  })

  it('verifies the exact four-catalog identity, shard limits, and bidirectional asset closure', async () => {
    const fixtureBytes = new Uint8Array(await readFile(fixtureRegistryPath))
    expect(await publicBytes('/catalog/open-source/registry.v1.json')).toEqual(fixtureBytes)

    const manifest = await parseOpenSourceRegistry(fixtureBytes)
    expect(manifest.collections.map(({ provider, version }) => [provider, version])).toEqual([
      ['lucide', '1.27.0'],
      ['tabler', '3.45.0'],
      ['phosphor', '2.1.1'],
      ['heroicons', '2.2.0'],
    ])
    expect(manifest.totals).toEqual({
      icons: 8_704,
      assets: 18_282,
      indexShards: 35,
      assetShards: 93,
      routingFiles: 1,
      publicFiles: 130,
    })
    expect(manifest.compatibilityAliases).toMatchObject({
      provider: 'lucide',
      count: 251,
      entries: expect.arrayContaining([
        expect.objectContaining({ alias: 'activity-square', canonicalIconId: 'square-activity' }),
      ]),
    })

    const references = new Set<string>()
    const registered = new Set<string>()
    const providerIcons = new Map<string, number>()
    const providerAssets = new Map<string, number>()
    const svgElements = new Set<string>()
    const svgAttributes = new Set<string>()
    for (const descriptor of manifest.shards) {
      expect(descriptor.byteLength).toBeLessThanOrEqual(manifest.limits.maxShardBytes)
      const shard = await verifyOpenSourceShard(manifest, descriptor, await publicBytes(descriptor.path))
      if (shard.kind === 'index') {
        providerIcons.set(shard.provider, (providerIcons.get(shard.provider) ?? 0) + shard.records.length)
        for (const record of shard.records) {
          for (const variant of record.variants) {
            expect(references.has(variant.asset.assetKey)).toBe(false)
            references.add(variant.asset.assetKey)
          }
        }
      } else {
        const count = shard.records.reduce((sum, record) => sum + record.assets.length, 0)
        providerAssets.set(shard.provider, (providerAssets.get(shard.provider) ?? 0) + count)
        for (const record of shard.records) {
          for (const asset of record.assets) {
            expect(registered.has(asset.assetKey)).toBe(false)
            registered.add(asset.assetKey)
            for (const match of asset.rawSvg.matchAll(/<([A-Za-z][\w:-]*)(?:\s|>)/g)) svgElements.add(match[1])
            for (const match of asset.rawSvg.matchAll(/\s([A-Za-z_:][\w:.-]*)\s*=/g)) svgAttributes.add(match[1])
          }
        }
      }
    }

    expect(Object.fromEntries(providerIcons)).toEqual({ lucide: 1_756, tabler: 5_112, phosphor: 1_512, heroicons: 324 })
    expect(Object.fromEntries(providerAssets)).toEqual({ lucide: 1_756, tabler: 6_166, phosphor: 9_072, heroicons: 1_288 })
    expect([...references].sort()).toEqual([...registered].sort())
    expect([...svgElements].sort()).toEqual([
      'circle', 'ellipse', 'line', 'path', 'polygon', 'polyline', 'rect', 'svg',
    ])
    expect([...svgAttributes].sort()).toEqual([
      'aria-hidden', 'class', 'clip-rule', 'cx', 'cy', 'd', 'data-slot', 'fill', 'fill-rule',
      'height', 'opacity', 'points', 'r', 'rx', 'ry', 'stroke', 'stroke-linecap',
      'stroke-linejoin', 'stroke-width', 'viewBox', 'width', 'x', 'x1', 'x2', 'xmlns', 'y',
      'y1', 'y2',
    ])
  }, 120_000)

  it('compiles every native variant template through the real Catalog raster work-copy path', async () => {
    const registry = createOpenSourceIconRegistry({ fetchBytes: publicBytes })
    const renderer = async (_normalizedSource: string, width: number, height: number) => ({
        width,
        height,
        rgba: Uint8ClampedArray.from({ length: width * height * 4 }, (_, index) => (
          [18, 52, 86, 255][index % 4]
        )),
      })
    const compiler = createCatalogSourceCompiler({
      safeSvgImporter: createSafeSvgImporter(renderer),
    })
    const templates = [
      { provider: 'lucide', iconId: 'a-arrow-down', variants: ['outline'] },
      { provider: 'tabler', iconId: 'accessible', variants: ['outline', 'filled'] },
      { provider: 'phosphor', iconId: 'acorn', variants: ['thin', 'light', 'regular', 'bold', 'fill', 'duotone'] },
      { provider: 'heroicons', iconId: 'academic-cap', variants: ['24-outline', '24-solid', '20-solid', '16-solid'] },
    ] as const
    const compiledAssets: string[] = []

    for (const template of templates) {
      for (const variant of template.variants) {
        const record = await registry.resolve({
          provider: template.provider,
          collectionId: template.provider,
          iconId: template.iconId,
          variant,
        })
        const source = await compiler.compileCatalogSource(record, {
          color: { red: 18, green: 52, blue: 86, alpha: 255 },
        })
        expect(source).toMatchObject({
          intent: { provider: template.provider, iconId: template.iconId, variant },
          provenance: { nativeVariants: template.variants },
          canonicalAsset: { kind: 'safe-svg', normalizedPng: expect.any(Uint8Array) },
        })
        compiledAssets.push(`${template.provider}:${template.iconId}:${variant}`)
      }
    }

    expect(compiledAssets).toHaveLength(13)
  })

  it('filters Brands before the result limit, including explicit empty-query browsing', async () => {
    const registry = createOpenSourceIconRegistry({ fetchBytes: publicBytes })
    const brandBrowse = { query: '', brand: true, limit: 24 } as const
    const { entries: results } = await registry.search(brandBrowse)

    expect(results.length).toBeGreaterThan(0)
    expect(results.every((entry) => entry.brand)).toBe(true)
    expect(results.some((entry) => entry.provider === 'tabler' || entry.provider === 'phosphor')).toBe(true)
  })

  it('fairly browses every pinned provider and searches collection vocabulary before limiting', async () => {
    const registry = createOpenSourceIconRegistry({ fetchBytes: publicBytes })

    const { entries: browse } = await registry.search({ query: '', brand: false, limit: 24 })
    expect(new Set(browse.map(({ provider }) => provider))).toEqual(new Set([
      'lucide', 'tabler', 'phosphor', 'heroicons',
    ]))

    const { entries: byCollection } = await registry.search({ query: 'lucide', brand: false, limit: 24 })
    expect(byCollection).toHaveLength(24)
    expect(byCollection.every(({ provider }) => provider === 'lucide')).toBe(true)
  })

  it('hides an index-only cache hit offline until its exact asset shard is also verified', async () => {
    const stored = new Map<string, Uint8Array>()
    const cache: OpenSourceIconByteCache = {
      async get(url) { return stored.get(url)?.slice() },
      async put(url, bytes) { stored.set(url, bytes.slice()) },
      async delete(url) { stored.delete(url) },
    }
    const online = createOpenSourceIconRegistry({ cache, fetchBytes: publicBytes })
    await online.search({ query: 'air vent', limit: 24 })
    expect([...stored.keys()].some((url) => /lucide-index-/.test(url))).toBe(true)
    expect([...stored.keys()].some((url) => /lucide-assets-/.test(url))).toBe(false)

    const offline = createOpenSourceIconRegistry({
      cache,
      async fetchBytes() { throw new Error('network unavailable') },
    })
    await expect(offline.searchCached({ query: 'air vent', limit: 24 })).resolves.toEqual({ entries: [], notices: [] })
  })

  it('does not promote bytes from an aborted older search into either cache layer', async () => {
    const stored = new Map<string, Uint8Array>()
    const cache: OpenSourceIconByteCache = {
      async get(url) { return stored.get(url)?.slice() },
      async put(url, bytes) { stored.set(url, bytes.slice()) },
      async delete(url) { stored.delete(url) },
    }
    let releaseIndex!: () => void
    let markIndexStarted!: () => void
    const indexStarted = new Promise<void>((resolve) => { markIndexStarted = resolve })
    const indexGate = new Promise<void>((resolve) => { releaseIndex = resolve })
    const registry = createOpenSourceIconRegistry({
      cache,
      fetchBytes: async (url) => {
        if (/lucide-index-/.test(url)) {
          markIndexStarted()
          await indexGate
        }
        return publicBytes(url)
      },
    })
    const controller = new AbortController()
    const request = { query: 'air vent', limit: 24, signal: controller.signal } as const
    const pending = registry.search(request)
    await indexStarted
    controller.abort()
    releaseIndex()

    await expect(pending).rejects.toBeDefined()
    expect([...stored.keys()].some((url) => /lucide-index-/.test(url))).toBe(false)
  })

  it('aborts the shared transport when its last consumer is cancelled', async () => {
    let releaseRegistry!: () => void
    let markRegistryStarted!: () => void
    const registryStarted = new Promise<void>((resolve) => { markRegistryStarted = resolve })
    const registryGate = new Promise<void>((resolve) => { releaseRegistry = resolve })
    let transportSignal: AbortSignal | undefined
    const registry = createOpenSourceIconRegistry({
      fetchBytes: async (url, signal) => {
        if (url === OPEN_SOURCE_ICON_REGISTRY_URL) {
          transportSignal = signal
          markRegistryStarted()
          await registryGate
        }
        return publicBytes(url)
      },
    })
    const controller = new AbortController()
    const pending = registry.search({ query: 'air vent', limit: 24, signal: controller.signal })
    await registryStarted

    controller.abort(new DOMException('superseded', 'AbortError'))
    await Promise.resolve()
    const transportWasAborted = transportSignal?.aborted ?? false
    releaseRegistry()

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(transportWasAborted).toBe(true)
  })

  it('keeps a shared transport alive when one consumer is cancelled and another remains active', async () => {
    let releaseRegistry!: () => void
    let markRegistryStarted!: () => void
    const registryStarted = new Promise<void>((resolve) => { markRegistryStarted = resolve })
    const registryGate = new Promise<void>((resolve) => { releaseRegistry = resolve })
    let registryRequests = 0
    let transportSignal: AbortSignal | undefined
    const registry = createOpenSourceIconRegistry({
      fetchBytes: async (url, signal) => {
        if (url === OPEN_SOURCE_ICON_REGISTRY_URL) {
          registryRequests += 1
          transportSignal = signal
          markRegistryStarted()
          await registryGate
        }
        return publicBytes(url)
      },
    })
    const cancelledController = new AbortController()
    const activeController = new AbortController()
    const cancelled = registry.search({ query: 'air vent', limit: 24, signal: cancelledController.signal })
    await registryStarted
    const active = registry.search({ query: 'air vent', limit: 24, signal: activeController.signal })
    await Promise.resolve()

    cancelledController.abort(new DOMException('superseded', 'AbortError'))
    await Promise.resolve()
    const transportWasAborted = transportSignal?.aborted ?? false
    releaseRegistry()

    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
    await expect(active).resolves.toMatchObject({
      entries: expect.arrayContaining([expect.objectContaining({ provider: 'lucide', iconId: 'air-vent' })]),
    })
    expect(registryRequests).toBe(1)
    expect(transportSignal).toBeInstanceOf(AbortSignal)
    expect(transportWasAborted).toBe(false)
  })

  it('starts a fresh transport for a replacement consumer while the aborted transport is still settling', async () => {
    let releaseFirstRegistry!: () => void
    let markFirstRegistryStarted!: () => void
    const firstRegistryStarted = new Promise<void>((resolve) => { markFirstRegistryStarted = resolve })
    const firstRegistryGate = new Promise<void>((resolve) => { releaseFirstRegistry = resolve })
    let registryRequests = 0
    const registry = createOpenSourceIconRegistry({
      fetchBytes: async (url) => {
        if (url === OPEN_SOURCE_ICON_REGISTRY_URL) {
          registryRequests += 1
          if (registryRequests === 1) {
            markFirstRegistryStarted()
            await firstRegistryGate
          }
        }
        return publicBytes(url)
      },
    })
    const supersededController = new AbortController()
    const superseded = registry.search({ query: 'air vent', limit: 24, signal: supersededController.signal })
    await firstRegistryStarted

    supersededController.abort(new DOMException('old superseded', 'AbortError'))
    const replacement = registry.search({ query: 'air vent', limit: 24 })

    await expect(superseded).rejects.toMatchObject({ name: 'AbortError' })
    await Promise.resolve()
    const requestsBeforeOldTransportSettled = registryRequests
    releaseFirstRegistry()
    await expect(replacement).resolves.toMatchObject({
      entries: expect.arrayContaining([expect.objectContaining({ provider: 'lucide', iconId: 'air-vent' })]),
    })
    expect(requestsBeforeOldTransportSettled).toBe(2)
    expect(registryRequests).toBe(2)
  })

  it('does not let a superseded deferred cache write delete replacement persistence', async () => {
    const stored = new Map<string, Uint8Array>()
    let releaseFirstManifestPut!: () => void
    let markFirstManifestPutStarted!: () => void
    let markFirstManifestPutSettled!: () => void
    const firstManifestPutStarted = new Promise<void>((resolve) => { markFirstManifestPutStarted = resolve })
    const firstManifestPutGate = new Promise<void>((resolve) => { releaseFirstManifestPut = resolve })
    const firstManifestPutSettled = new Promise<void>((resolve) => { markFirstManifestPutSettled = resolve })
    let manifestPuts = 0
    const cache: OpenSourceIconByteCache = {
      async get(url) { return stored.get(url)?.slice() },
      async put(url, bytes) {
        let manifestPut = 0
        if (url === OPEN_SOURCE_ICON_REGISTRY_URL) {
          manifestPuts += 1
          manifestPut = manifestPuts
          if (manifestPut === 1) {
            markFirstManifestPutStarted()
            await firstManifestPutGate
          }
        }
        stored.set(url, bytes.slice())
        if (manifestPut === 1) markFirstManifestPutSettled()
      },
      async delete(url) { stored.delete(url) },
    }
    const registry = createOpenSourceIconRegistry({ cache, fetchBytes: publicBytes })
    const supersededController = new AbortController()
    const superseded = registry.search({ query: 'air vent', limit: 24, signal: supersededController.signal })
    await firstManifestPutStarted

    supersededController.abort(new DOMException('old superseded', 'AbortError'))
    const replacement = registry.search({ query: 'air vent', limit: 24 })

    await expect(superseded).rejects.toMatchObject({ name: 'AbortError' })
    await expect(replacement).resolves.toMatchObject({
      entries: expect.arrayContaining([expect.objectContaining({ provider: 'lucide', iconId: 'air-vent' })]),
    })
    expect(stored.has(OPEN_SOURCE_ICON_REGISTRY_URL)).toBe(true)
    releaseFirstManifestPut()
    await firstManifestPutSettled
    await Promise.resolve()
    await Promise.resolve()

    expect(manifestPuts).toBe(2)
    expect(stored.has(OPEN_SOURCE_ICON_REGISTRY_URL)).toBe(true)
    const offline = createOpenSourceIconRegistry({
      cache,
      async fetchBytes() { throw new Error('network unavailable') },
    })
    await expect(offline.search({ query: 'air vent', limit: 24 })).resolves.toMatchObject({
      entries: expect.arrayContaining([expect.objectContaining({ provider: 'lucide', iconId: 'air-vent' })]),
    })
  })

  it('deduplicates concurrent resolution of the same verified asset shard', async () => {
    const assetRequests: string[] = []
    let releaseAsset!: () => void
    let markAssetStarted!: () => void
    const assetStarted = new Promise<void>((resolve) => { markAssetStarted = resolve })
    const assetGate = new Promise<void>((resolve) => { releaseAsset = resolve })
    const registry = createOpenSourceIconRegistry({
      fetchBytes: async (url) => {
        if (/lucide-assets-/.test(url)) {
          assetRequests.push(url)
          markAssetStarted()
          await assetGate
        }
        return publicBytes(url)
      },
    })
    await registry.search({ query: 'air vent', limit: 24 })
    const identity = { provider: 'lucide', collectionId: 'lucide', iconId: 'air-vent', variant: 'outline' } as const

    const first = registry.resolve(identity)
    const second = registry.resolve(identity)
    await assetStarted
    await Promise.resolve()
    releaseAsset()

    await expect(Promise.all([first, second])).resolves.toHaveLength(2)
    expect(assetRequests).toHaveLength(1)
  })

  it('rolls back a deferred cache write when its only consumer is aborted', async () => {
    const stored = new Map<string, Uint8Array>()
    let releasePut!: () => void
    let markPutStarted!: () => void
    const putStarted = new Promise<void>((resolve) => { markPutStarted = resolve })
    const putGate = new Promise<void>((resolve) => { releasePut = resolve })
    const cache: OpenSourceIconByteCache = {
      async get(url) { return stored.get(url)?.slice() },
      async put(url, bytes) {
        if (/lucide-index-/.test(url)) {
          markPutStarted()
          await putGate
        }
        stored.set(url, bytes.slice())
      },
      async delete(url) { stored.delete(url) },
    }
    const registry = createOpenSourceIconRegistry({ cache, fetchBytes: publicBytes })
    const controller = new AbortController()
    const pending = registry.search({ query: 'air vent', limit: 24, signal: controller.signal })
    await putStarted
    controller.abort()
    releasePut()

    await expect(pending).rejects.toBeDefined()
    expect([...stored.keys()].some((url) => /lucide-index-/.test(url))).toBe(false)
  })

  it('keeps verified bytes adopted by a replacement consumer when the superseded writer rolls back', async () => {
    const stored = new Map<string, Uint8Array>()
    let releaseRegistryPut!: () => void
    let markRegistryPutStarted!: () => void
    const registryPutStarted = new Promise<void>((resolve) => { markRegistryPutStarted = resolve })
    const registryPutGate = new Promise<void>((resolve) => { releaseRegistryPut = resolve })
    const cache: OpenSourceIconByteCache = {
      async get(url) { return stored.get(url)?.slice() },
      async put(url, bytes) {
        stored.set(url, bytes.slice())
        if (url === OPEN_SOURCE_ICON_REGISTRY_URL) {
          markRegistryPutStarted()
          await registryPutGate
        }
      },
      async delete(url) { stored.delete(url) },
    }
    const registry = createOpenSourceIconRegistry({ cache, fetchBytes: publicBytes })
    const supersededController = new AbortController()
    const superseded = registry.search({ query: 'air vent', limit: 24, signal: supersededController.signal })
    await registryPutStarted

    supersededController.abort(new DOMException('old superseded', 'AbortError'))
    const replacement = registry.search({ query: 'air vent', limit: 24 })
    releaseRegistryPut()

    await expect(superseded).rejects.toMatchObject({ name: 'AbortError' })
    await expect(replacement).resolves.toMatchObject({
      entries: expect.arrayContaining([expect.objectContaining({ provider: 'lucide', iconId: 'air-vent' })]),
    })
    await registry.resolve({ provider: 'lucide', collectionId: 'lucide', iconId: 'air-vent', variant: 'outline' })

    expect(stored.has(OPEN_SOURCE_ICON_REGISTRY_URL)).toBe(true)
    const offline = createOpenSourceIconRegistry({
      cache,
      async fetchBytes() { throw new Error('network unavailable') },
    })
    await expect(offline.searchCached({ query: 'air vent', limit: 24 })).resolves.toMatchObject({
      entries: expect.arrayContaining([expect.objectContaining({ provider: 'lucide', iconId: 'air-vent' })]),
    })
    await expect(offline.resolve({
      provider: 'lucide', collectionId: 'lucide', iconId: 'air-vent', variant: 'outline',
    })).resolves.toMatchObject({ rawSvg: expect.stringContaining('lucide-air-vent') })
  })

  it('keeps verified search results usable while announcing that cache persistence failed', async () => {
    const registry = createOpenSourceIconRegistry({
      cache: {
        async get() { return undefined },
        async put() { throw new Error('quota exceeded') },
        async delete() {},
      },
      fetchBytes: publicBytes,
    })

    const result = await registry.search({ query: 'air vent', limit: 24 })
    expect(result.entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ provider: 'lucide', iconId: 'air-vent' }),
    ]))
    expect(result.notices).toEqual([
      'Open-source catalog verified · offline cache persistence unavailable.',
    ])
  })

  it('writes only verified bytes and reuses verified index and artwork offline', async () => {
    const stored = new Map<string, Uint8Array>()
    const cache: OpenSourceIconByteCache = {
      async get(url) { return stored.get(url)?.slice() },
      async put(url, bytes) { stored.set(url, bytes.slice()) },
      async delete(url) { stored.delete(url) },
    }
    const networkRequests: string[] = []
    const online = createOpenSourceIconRegistry({
      cache,
      fetchBytes: async (url) => {
        networkRequests.push(url)
        return publicBytes(url)
      },
    })

    const { entries: results } = await online.search({ query: 'air vent', limit: 24 })
    const lucide = results.find((entry) => entry.provider === 'lucide' && entry.iconId === 'air-vent')
    expect(lucide).toBeDefined()
    expect(networkRequests.some((url) => /-assets-/.test(url))).toBe(false)
    if (!lucide) throw new Error('Expected Lucide air-vent.')
    const resolved = await online.resolve({
      provider: lucide.provider,
      collectionId: lucide.collectionId,
      iconId: lucide.iconId,
      variant: 'outline',
    })
    expect(resolved).toMatchObject({
      provider: 'lucide',
      iconId: 'air-vent',
      variant: 'outline',
      geometryMode: 'safe-svg',
      license: { status: 'known', spdxId: 'ISC', text: { textId: 'lucide-1.27.0' } },
    })
    expect(networkRequests.some((url) => /-assets-/.test(url))).toBe(true)

    const offline = createOpenSourceIconRegistry({
      cache,
      async fetchBytes() { throw new Error('network unavailable') },
    })
    const { entries: cached } = await offline.searchCached({ query: 'air vent', limit: 24 })
    expect(cached).toEqual(expect.arrayContaining([
      expect.objectContaining({ provider: 'lucide', iconId: 'air-vent' }),
    ]))
    await expect(offline.resolve({
      provider: 'lucide', collectionId: 'lucide', iconId: 'air-vent', variant: 'outline',
    })).resolves.toMatchObject({ rawSvg: expect.stringContaining('lucide-air-vent') })
  })

  it('deletes corrupt cached bytes and never promotes an unverified network shard', async () => {
    const stored = new Map<string, Uint8Array>()
    const cache: OpenSourceIconByteCache = {
      async get(url) { return stored.get(url)?.slice() },
      async put(url, bytes) { stored.set(url, bytes.slice()) },
      async delete(url) { stored.delete(url) },
    }
    const warm = createOpenSourceIconRegistry({ cache, fetchBytes: publicBytes })
    await warm.search({ query: 'air vent', limit: 24 })
    const lucideIndexUrl = [...stored.keys()].find((url) => /lucide-index-/.test(url))
    if (!lucideIndexUrl) throw new Error('Expected a cached Lucide index shard.')
    stored.set(lucideIndexUrl, textBytes('{"tampered":true}\n'))

    const offline = createOpenSourceIconRegistry({
      cache,
      async fetchBytes() { throw new Error('network unavailable') },
    })
    const { entries: cached } = await offline.searchCached({ query: 'air vent', limit: 24 })
    expect(cached.some((entry) => entry.provider === 'lucide' && entry.iconId === 'air-vent')).toBe(false)
    expect(stored.has(lucideIndexUrl)).toBe(false)

    const rejectedCache = new Map<string, Uint8Array>()
    const rejected = createOpenSourceIconRegistry({
      cache: {
        async get(url) { return rejectedCache.get(url)?.slice() },
        async put(url, bytes) { rejectedCache.set(url, bytes.slice()) },
        async delete(url) { rejectedCache.delete(url) },
      },
      fetchBytes: async (url) => /lucide-index-/.test(url)
        ? textBytes('{"tampered":true}\n')
        : publicBytes(url),
    })
    await expect(rejected.search({ query: 'air vent', limit: 24 }))
      .rejects.toMatchObject({ code: 'catalog.open-source-shard-integrity' })
    expect([...rejectedCache.keys()].some((url) => /lucide-index-/.test(url))).toBe(false)
  })
})
