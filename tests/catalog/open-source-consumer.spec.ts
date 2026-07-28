import { expect, test } from '@playwright/test'

test('all pinned open-source variants pass the production Catalog consumer', async ({ page }) => {
  test.setTimeout(600_000)
  await page.goto('/', { waitUntil: 'domcontentloaded' })

  const result = await page.evaluate(async () => {
    const registryModule = await import('/src/source-icons/open-source-registry.ts')
    const compilerModule = await import('/src/source-icons/compiler.ts')
    const registry = registryModule.createOpenSourceIconRegistry()
    const compiler = compilerModule.createCatalogSourceCompiler()
    const manifestResponse = await fetch(registryModule.OPEN_SOURCE_ICON_REGISTRY_URL)
    const manifest = await registryModule.parseOpenSourceRegistry(
      new Uint8Array(await manifestResponse.arrayBuffer()),
    )
    const identities: Array<{ provider: string; collectionId: string; iconId: string; variant: string }> = []
    for (const descriptor of manifest.shards.filter(({ kind }) => kind === 'index')) {
      const response = await fetch(descriptor.path)
      const shard = await registryModule.verifyOpenSourceShard(
        manifest,
        descriptor,
        new Uint8Array(await response.arrayBuffer()),
      )
      if (shard.kind !== 'index') throw new Error(`Expected index shard: ${descriptor.id}`)
      for (const entry of shard.records) {
        for (const variant of entry.variants) {
          identities.push({
            provider: entry.provider,
            collectionId: entry.collectionId,
            iconId: entry.iconId,
            variant: variant.id,
          })
        }
      }
    }

    const rejected: string[] = []
    const providerCounts: Record<string, number> = {}
    for (const [index, identity] of identities.entries()) {
      try {
        const record = await registry.resolve(identity)
        const source = await compiler.compileCatalogSource(record, {
          color: { red: 18, green: 52, blue: 86, alpha: 255 },
        })
        if (
          source.intent.provider !== identity.provider
          || source.intent.iconId !== identity.iconId
          || source.intent.variant !== identity.variant
          || source.canonicalAsset.kind !== 'safe-svg'
          || !source.canonicalAsset.alphaBounds
        ) throw new Error('Compiled Catalog Source identity or visible geometry changed.')
        providerCounts[identity.provider] = (providerCounts[identity.provider] ?? 0) + 1
      } catch (caught) {
        rejected.push(`${identity.provider}:${identity.iconId}:${identity.variant}: ${caught instanceof Error ? caught.message : String(caught)}`)
        if (rejected.length >= 20) break
      }
      if (index % 64 === 63) await new Promise((resolve) => setTimeout(resolve, 0))
    }
    return { identities: identities.length, rejected, providerCounts }
  })

  expect(result.identities).toBe(18_282)
  expect(result.rejected).toEqual([])
  expect(result.providerCounts).toEqual({
    heroicons: 1_288,
    lucide: 1_756,
    phosphor: 9_072,
    tabler: 6_166,
  })
})
