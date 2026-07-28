import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { canonicalJson } from '../core/canonical-json'
import { sha256Hex, textBytes } from '../export/artifact'
import { createSafeSvgImporter } from '../import/safe-svg'
import { createCatalogSourceCompiler } from './compiler'
import {
  createOfflineSourceIconRegistry,
  parseOfflineCoreRegistry,
  verifyOfflineCoreShard,
} from './registry'

const root = process.cwd()
const fixtureRegistryPath = path.join(root, 'fixtures/source-icons/registry.v1.json')
const publicRoot = path.join(root, 'public')

async function publicBytes(url: string): Promise<Uint8Array> {
  if (!url.startsWith('/catalog/offline-core/')) throw new Error(`Unexpected catalog URL: ${url}`)
  return new Uint8Array(await readFile(path.join(publicRoot, url.slice(1))))
}

describe('offline Source icon registry', () => {
  it('rejects an internally self-consistent registry outside the approved root authority', async () => {
    const manifest = JSON.parse(await readFile(fixtureRegistryPath, 'utf8')) as Record<string, unknown>
    manifest.checkedAt = '2026-07-29'
    const content = Object.fromEntries(Object.entries(manifest).filter(([key]) => key !== 'fixtureHash'))
    manifest.fixtureHash = `sha256-${await sha256Hex(textBytes(canonicalJson(content)))}`

    await expect(parseOfflineCoreRegistry(textBytes(canonicalJson(manifest)))).rejects.toMatchObject({
      code: 'catalog.registry-authority',
    })
  })

  it('verifies the exact Material relationships and complete Twemoji SVG closure', async () => {
    const fixtureBytes = new Uint8Array(await readFile(fixtureRegistryPath))
    const publicRegistryBytes = await publicBytes('/catalog/offline-core/registry.v1.json')
    expect(publicRegistryBytes).toEqual(fixtureBytes)

    const manifest = await parseOfflineCoreRegistry(fixtureBytes)
    expect(manifest.registryId).toBe('source-icons-offline-core')
    expect(manifest.collections.map((collection) => [collection.provider, collection.version])).toEqual([
      ['material-symbols', '0.45.9'],
      ['twemoji', '17.0.3'],
    ])
    expect(manifest.totals).toEqual({
      icons: 7_904,
      assets: 15_694,
      indexShards: 32,
      assetShards: 63,
      routingFiles: 1,
      publicFiles: 97,
    })

    const indexRecords = []
    let verifiedAssets = 0
    const assetReferences = new Set<string>()
    const registeredAssets = new Set<string>()
    for (const descriptor of manifest.shards) {
      expect(descriptor.byteLength).toBeLessThanOrEqual(manifest.limits.maxShardBytes)
      const shard = await verifyOfflineCoreShard(manifest, descriptor, await publicBytes(descriptor.path))
      if (shard.kind === 'index') {
        indexRecords.push(...shard.records)
        for (const record of shard.records) {
          for (const variant of record.variants) {
            expect(assetReferences.has(variant.asset.assetKey)).toBe(false)
            assetReferences.add(variant.asset.assetKey)
          }
        }
      } else {
        verifiedAssets += shard.records.reduce((sum, record) => sum + record.assets.length, 0)
        for (const record of shard.records) {
          for (const asset of record.assets) {
            expect(registeredAssets.has(asset.assetKey)).toBe(false)
            registeredAssets.add(asset.assetKey)
          }
        }
      }
    }

    const material = indexRecords.filter((record) => record.provider === 'material-symbols')
    const emoji = indexRecords.filter((record) => record.provider === 'twemoji')
    expect(material).toHaveLength(3_895)
    expect(material.every((record) => record.variants.map((variant) => variant.id).join(',') === 'filled,outline,round')).toBe(true)
    expect(emoji).toHaveLength(4_009)
    expect(emoji.every((record) => record.variants.map((variant) => variant.id).join(',') === 'color')).toBe(true)
    expect(verifiedAssets).toBe(15_694)
    expect([...assetReferences].sort()).toEqual([...registeredAssets].sort())
  }, 120_000)

  it('searches index shards without loading artwork and resolves one exact verified asset shard', async () => {
    const requested: string[] = []
    const registry = createOfflineSourceIconRegistry({
      fetchBytes: async (url) => {
        requested.push(url)
        return publicBytes(url)
      },
    })

    const results = await registry.search({ query: 'home', limit: 12 })
    expect(results.some((entry) => entry.provider === 'material-symbols' && entry.iconId === 'home')).toBe(true)
    expect(requested.some((url) => /-assets-/.test(url))).toBe(false)

    const home = results.find((entry) => entry.provider === 'material-symbols' && entry.iconId === 'home')
    if (!home) throw new Error('Expected Material Symbols home result.')
    expect(home.license).toMatchObject({
      status: 'known',
      spdxId: 'Apache-2.0',
      text: { status: 'included', textId: 'apache-2.0' },
    })
    const resolved = await registry.resolve({
      provider: home.provider,
      collectionId: home.collectionId,
      iconId: home.iconId,
      variant: 'round',
    })
    expect(resolved).toMatchObject({
      provider: 'material-symbols',
      collectionId: 'material-symbols',
      iconId: 'home',
      variant: 'round',
      colorMode: 'monochrome',
      nativeVariants: ['filled', 'outline', 'round'],
    })
    expect(resolved.rawSvg).toMatch(/^<svg\b/)
    expect(resolved.rawAssetSha256).toMatch(/^[a-f0-9]{64}$/)
    expect(requested.filter((url) => /-assets-/.test(url))).toHaveLength(1)

    const unboundedResults = await registry.search({ query: 'home' })
    expect(unboundedResults.length).toBeGreaterThan(0)
  })

  it('routes bounded default, exact, and semantic Emoji searches without loading every index shard', async () => {
    async function searched(
      input: Parameters<ReturnType<typeof createOfflineSourceIconRegistry>['search']>[0],
    ) {
      const requested: string[] = []
      const registry = createOfflineSourceIconRegistry({
        fetchBytes: async (url) => {
          requested.push(url)
          return publicBytes(url)
        },
      })
      const results = await registry.search(input)
      return {
        results,
        indexRequests: requested.filter((url) => /-index-/.test(url)),
      }
    }

    const blank = await searched({ query: '', limit: 512 })
    expect(blank.results.some((entry) => entry.provider === 'material-symbols')).toBe(true)
    expect(blank.results.some((entry) => entry.provider === 'twemoji')).toBe(true)
    expect(blank.indexRequests).toHaveLength(2)

    const home = await searched({ query: 'home', provider: 'material-symbols', limit: 512 })
    expect(home.results.some((entry) => entry.iconId === 'home')).toBe(true)
    expect(home.indexRequests).toHaveLength(7)

    const grinning = await searched({ query: 'grinning face', provider: 'twemoji', limit: 64 })
    expect(grinning.results).toEqual(expect.arrayContaining([
      expect.objectContaining({ iconId: '1f600', name: 'Grinning face' }),
    ]))
    expect(grinning.indexRequests).toHaveLength(1)

    const reversedGrinning = await searched({ query: 'face grinning', provider: 'twemoji', limit: 64 })
    expect(reversedGrinning.results).toEqual(expect.arrayContaining([
      expect.objectContaining({ iconId: '1f600', name: 'Grinning face' }),
    ]))
    expect(reversedGrinning.indexRequests).toHaveLength(1)
  })

  it('compiles Catalog XML without selector-engine listener registration', async () => {
    const listener = () => undefined
    const addEventListener = vi.spyOn(window.EventTarget.prototype, 'addEventListener')
    try {
      const probeTarget = new window.EventTarget()
      probeTarget.addEventListener('issue89-listener-probe', listener)
      probeTarget.removeEventListener('issue89-listener-probe', listener)
      expect(addEventListener).toHaveBeenCalledOnce()
      addEventListener.mockClear()

      const fixtureBytes = new Uint8Array(await readFile(fixtureRegistryPath))
      const manifest = await parseOfflineCoreRegistry(fixtureBytes)
      const registry = createOfflineSourceIconRegistry({ fetchBytes: publicBytes })
      const compiler = createCatalogSourceCompiler({
        safeSvgImporter: createSafeSvgImporter(async (_normalizedSource, width, height) => ({
          width,
          height,
          rgba: new Uint8ClampedArray(width * height * 4).fill(255),
        })),
      })
      const compiledProviders: string[] = []

      for (const provider of ['material-symbols', 'twemoji'] as const) {
        const descriptor = manifest.shards.find((candidate) => (
          candidate.kind === 'index' && candidate.provider === provider
        ))
        if (!descriptor) throw new Error(`Expected an index shard for ${provider}.`)
        const shard = await verifyOfflineCoreShard(manifest, descriptor, await publicBytes(descriptor.path))
        if (shard.kind !== 'index') throw new Error(`Expected index shard ${descriptor.id}.`)
        const entry = shard.records[0]
        const variant = entry?.variants[0]
        if (!entry || !variant) throw new Error(`Expected a registered ${provider} asset.`)
        const record = await registry.resolve({
          provider: entry.provider,
          collectionId: entry.collectionId,
          iconId: entry.iconId,
          variant: variant.id,
        })
        await compiler.compileCatalogSource(record, {
          ...(record.colorMode === 'monochrome'
            ? { color: { red: 18, green: 52, blue: 86, alpha: 255 } }
            : {}),
        })
        compiledProviders.push(provider)
      }

      expect(compiledProviders).toEqual(['material-symbols', 'twemoji'])
      expect(addEventListener).not.toHaveBeenCalled()
    } finally {
      addEventListener.mockRestore()
    }
  })

  it('compiles every registered public asset through the production Catalog consumer path', async () => {
    const fixtureBytes = new Uint8Array(await readFile(fixtureRegistryPath))
    const manifest = await parseOfflineCoreRegistry(fixtureBytes)
    const registry = createOfflineSourceIconRegistry({ fetchBytes: publicBytes })
    const compiler = createCatalogSourceCompiler({
      safeSvgImporter: createSafeSvgImporter(async (_normalizedSource, width, height) => {
        const rgba = new Uint8ClampedArray(width * height * 4)
        rgba.fill(255)
        return { width, height, rgba }
      }),
    })
    let compiledAssets = 0
    const rejectedAssets: string[] = []

    for (const descriptor of manifest.shards.filter((candidate) => candidate.kind === 'index')) {
      const shard = await verifyOfflineCoreShard(manifest, descriptor, await publicBytes(descriptor.path))
      if (shard.kind !== 'index') throw new Error(`Expected index shard ${descriptor.id}.`)
      for (const entry of shard.records) {
        for (const variant of entry.variants) {
          const record = await registry.resolve({
            provider: entry.provider,
            collectionId: entry.collectionId,
            iconId: entry.iconId,
            variant: variant.id,
          })
          let source
          try {
            source = await compiler.compileCatalogSource(record, {
              ...(record.colorMode === 'monochrome'
                ? { color: { red: 18, green: 52, blue: 86, alpha: 255 } }
                : {}),
            })
          } catch (caught) {
            rejectedAssets.push(
              `${variant.asset.assetKey}: ${caught instanceof Error ? caught.message : 'unknown error'}`,
            )
            continue
          }
          if (
            source.intent.provider !== entry.provider
            || source.intent.collectionId !== entry.collectionId
            || source.intent.iconId !== entry.iconId
            || source.intent.variant !== variant.id
          ) {
            rejectedAssets.push(`${variant.asset.assetKey}: compiler changed the catalog identity`)
            continue
          }
          const expectedNativeVariants = entry.variants.map((candidate) => candidate.id)
          const nativeVariants = source.provenance.nativeVariants
          if (
            nativeVariants.length !== expectedNativeVariants.length
            || nativeVariants.some((candidate, index) => candidate !== expectedNativeVariants[index])
          ) {
            rejectedAssets.push(`${variant.asset.assetKey}: compiler changed the native variants`)
            continue
          }
          if (!/^[a-f0-9]{64}$/.test(source.sha256)) {
            rejectedAssets.push(`${variant.asset.assetKey}: compiler returned an invalid SHA-256`)
            continue
          }
          compiledAssets += 1
        }
      }
    }

    expect(rejectedAssets).toEqual([])
    expect(compiledAssets).toBe(15_694)
  }, 300_000)

  it('rejects a mutated manifest and mutated shard atomically', async () => {
    const fixtureBytes = new Uint8Array(await readFile(fixtureRegistryPath))
    const manifest = await parseOfflineCoreRegistry(fixtureBytes)
    const mutatedManifest = JSON.parse(new TextDecoder().decode(fixtureBytes)) as Record<string, unknown>
    mutatedManifest.checkedAt = '2000-01-01'
    await expect(parseOfflineCoreRegistry(new TextEncoder().encode(JSON.stringify(mutatedManifest))))
      .rejects.toThrow('registry hash')

    const descriptor = manifest.shards[0]
    if (!descriptor) throw new Error('Expected at least one offline-core shard.')
    const shardBytes = await publicBytes(descriptor.path)
    const mutatedShard = Uint8Array.from(shardBytes)
    mutatedShard[mutatedShard.length - 2] ^= 1
    await expect(verifyOfflineCoreShard(manifest, descriptor, mutatedShard))
      .rejects.toThrow('shard bytes')
  })

  it('retries transient manifest and search-routing failures instead of caching a rejected request', async () => {
    const attempts = new Map<string, number>()
    const registry = createOfflineSourceIconRegistry({
      fetchBytes: async (url) => {
        const attempt = (attempts.get(url) ?? 0) + 1
        attempts.set(url, attempt)
        if (
          attempt === 1
          && (
            url === '/catalog/offline-core/registry.v1.json'
            || url.endsWith('/search-routes.v1.json')
            || url.endsWith('/material-symbols-index-000.json')
          )
        ) {
          throw new Error(`Transient failure: ${url}`)
        }
        return publicBytes(url)
      },
    })

    await expect(registry.manifest()).rejects.toThrow('Transient failure')
    await expect(registry.manifest()).resolves.toMatchObject({ registryId: 'source-icons-offline-core' })
    await expect(registry.search({ query: 'home', provider: 'material-symbols' })).rejects.toThrow('Transient failure')
    await expect(registry.search({ query: 'home', provider: 'material-symbols' })).rejects.toThrow('Transient failure')
    await expect(registry.search({ query: 'home', provider: 'material-symbols' })).resolves.toEqual(
      expect.arrayContaining([expect.objectContaining({ iconId: 'home' })]),
    )
    expect(attempts.get('/catalog/offline-core/registry.v1.json')).toBe(2)
    expect(attempts.get('/catalog/offline-core/search-routes.v1.json')).toBe(2)
    expect(attempts.get('/catalog/offline-core/material-symbols-index-000.json')).toBe(2)
  })
})
