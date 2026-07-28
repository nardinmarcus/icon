import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'

const run = promisify(execFile)
const root = process.cwd()
const checkOnly = process.argv.includes('--check')
const unexpectedArguments = process.argv.slice(2).filter((argument) => argument !== '--check')
if (unexpectedArguments.length > 0) throw new Error(`Unexpected arguments: ${unexpectedArguments.join(' ')}`)

const publicRelativeRoot = 'public/catalog/open-source'
const registryRelativePath = 'fixtures/source-icons/open-source-registry.v1.json'
const authorityRelativePath = 'fixtures/source-icons/open-source-authority.v1.json'
const noticeRelativePath = 'open-source-NOTICE.md'
const maxShardBytes = 512 * 1024
const indexEntriesPerShard = 256
const assetIconsPerShard = 96
const {
  hasExactOpenSourceIntegrity,
  openSourceAssetShardSchema,
  openSourceIndexShardSchema,
  openSourceRegistrySchema,
  openSourceSearchRoutesSchema,
} = await import(pathToFileURL(path.join(root, 'src/source-icons/open-source-schema.ts')).href)

const packages = Object.freeze([
  Object.freeze({
    provider: 'lucide', collectionName: 'Lucide', package: 'lucide-static', version: '1.27.0',
    integrity: 'sha512-ev1Wufm+RsKpQ6CfmS0PgYF+NTB1aaltfE+jUgBYGB8PV5b5qqHpzsTLPsMWFRFdpVMv66eIK8/Xf9d8cl3HhA==',
    shasum: '73194bcc81697110053a6b6fe30db30803605190',
    tarballSha256: '706bc3cd84574409b25a06e28598eadf8076a7792e5a7708162111aba008ef84',
    repository: 'https://github.com/lucide-icons/lucide', author: 'Lucide Icons contributors and Cole Bemis',
    spdxId: 'ISC', licenseName: 'ISC License with bundled Feather MIT notice',
    licenseUrl: 'https://github.com/lucide-icons/lucide/blob/1.27.0/LICENSE',
    licenseFilename: 'lucide-1.27.0-ISC-MIT.txt', expectedIcons: 1_756, expectedAssets: 1_756,
  }),
  Object.freeze({
    provider: 'tabler', collectionName: 'Tabler Icons', package: '@tabler/icons', version: '3.45.0',
    integrity: 'sha512-jiATwV8+zGYLTZ7gMLGivCic+KtsMZXcDmufIG8umlLxoHhI6902hGYIEt0Oa9Y9SXblNzUlrisHm5jOFMxOQA==',
    shasum: '0eae44189827b8426796a74afa8219c2e597b847',
    tarballSha256: 'be37aa0f2037449c1c381794b33ce4b77bea21f3ec333f14d7030136b89bf4e5',
    repository: 'https://github.com/tabler/tabler-icons', author: 'Paweł Kuna and Tabler Icons contributors',
    spdxId: 'MIT', licenseName: 'MIT License (Tabler Icons 3.45.0)',
    licenseUrl: 'https://github.com/tabler/tabler-icons/blob/v3.45.0/LICENSE',
    licenseFilename: 'tabler-icons-3.45.0-MIT.txt', expectedIcons: 5_112, expectedAssets: 6_166,
  }),
  Object.freeze({
    provider: 'phosphor', collectionName: 'Phosphor Icons', package: '@phosphor-icons/core', version: '2.1.1',
    integrity: 'sha512-v4ARvrip4qBCImOE5rmPUylOEK4iiED9ZyKjcvzuezqMaiRASCHKcRIuvvxL/twvLpkfnEODCOJp5dM4eZilxQ==',
    shasum: '62a4cfbec9772f1a613a647da214fbb96f3ad39d',
    tarballSha256: '313332be6190b724da24107addd781799b48bf76b13963f24501112ffe1baadd',
    repository: 'https://github.com/phosphor-icons/core', author: 'Tobias Fried and Phosphor Icons contributors',
    spdxId: 'MIT', licenseName: 'MIT License (Phosphor Icons 2.1.1)',
    licenseUrl: 'https://www.npmjs.com/package/@phosphor-icons/core/v/2.1.1',
    licenseFilename: 'phosphor-icons-2.1.1-MIT.txt', expectedIcons: 1_512, expectedAssets: 9_072,
  }),
  Object.freeze({
    provider: 'heroicons', collectionName: 'Heroicons', package: 'heroicons', version: '2.2.0',
    integrity: 'sha512-yOwvztmNiBWqR946t+JdgZmyzEmnRMC2nxvHFC90bF1SUttwB6yJKYeme1JeEcBfobdOs827nCyiWBS2z/brog==',
    shasum: 'f1f554155152b4ec4d1b7165363d7c583690f77d',
    tarballSha256: '6c3e9d04b8495c9512a91b0b08804f2c3614a8e5d7df39bbfe02b6450fb7c640',
    repository: 'https://github.com/tailwindlabs/heroicons', author: 'Tailwind Labs, Inc.',
    spdxId: 'MIT', licenseName: 'MIT License (Heroicons 2.2.0)',
    licenseUrl: 'https://github.com/tailwindlabs/heroicons/blob/v2.2.0/LICENSE',
    licenseFilename: 'heroicons-2.2.0-MIT.txt', expectedIcons: 324, expectedAssets: 1_288,
  }),
])

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function jsonBytes(value, pretty = false) {
  return Buffer.from(`${pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value)}\n`)
}

function chunks(values, size) {
  return Array.from({ length: Math.ceil(values.length / size) }, (_, index) => values.slice(index * size, (index + 1) * size))
}

function sameValues(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function displayName(id) {
  return id.split('-').map((part) => part ? `${part[0].toUpperCase()}${part.slice(1)}` : '').join(' ')
}

function uniqueTerms(values) {
  return [...new Set(values.flatMap((value) => String(value).trim().toLocaleLowerCase('en-US').split(/\s+/)).filter(Boolean))].slice(0, 24)
}

function normalizedSearchText(value) {
  return value.normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ')
}

function searchNgrams(value) {
  const symbols = Array.from(normalizedSearchText(value))
  if (symbols.length === 0) return []
  const grams = []
  for (const length of [1, 2, 3]) {
    if (symbols.length < length) continue
    for (let index = 0; index <= symbols.length - length; index += 1) grams.push(symbols.slice(index, index + length).join(''))
  }
  return [...new Set(grams)]
}

function searchableValues(record) {
  return [record.name, record.iconId, record.collectionName, record.provider, ...record.searchTerms]
}

async function fetchBytes(url) {
  const response = await fetch(url, { headers: { 'User-Agent': 'Icon open-source catalog fixture generator' } })
  assert(response.ok, `Request failed with HTTP ${response.status}: ${url}`)
  return Buffer.from(await response.arrayBuffer())
}

async function writeAtomic(target, bytes) {
  await mkdir(path.dirname(target), { recursive: true })
  const temporary = `${target}.tmp-${process.pid}`
  await writeFile(temporary, bytes)
  await rename(temporary, target)
}

async function extractTarGz(archivePath, destination) {
  await mkdir(destination, { recursive: true })
  await run('tar', ['-xzf', archivePath, '-C', destination], { maxBuffer: 1024 * 1024 })
}

async function svgNames(directory) {
  return (await readdir(directory)).filter((entry) => entry.endsWith('.svg')).map((entry) => entry.slice(0, -4)).sort()
}

async function packageSource(definition, temporaryRoot) {
  const metadataUrl = `https://registry.npmjs.org/${encodeURIComponent(definition.package)}/${definition.version}`
  const metadata = await (await fetch(metadataUrl)).json()
  assert(metadata.name === definition.package && metadata.version === definition.version, `npm returned a different ${definition.provider} package.`)
  assert(metadata.dist?.integrity === definition.integrity, `${definition.provider} npm integrity changed.`)
  assert(metadata.dist?.shasum === definition.shasum, `${definition.provider} npm shasum changed.`)
  const archive = await fetchBytes(metadata.dist.tarball)
  assert(`sha512-${createHash('sha512').update(archive).digest('base64')}` === definition.integrity, `${definition.provider} tarball failed npm integrity.`)
  assert(createHash('sha1').update(archive).digest('hex') === definition.shasum, `${definition.provider} tarball failed npm shasum.`)
  assert(sha256(archive) === definition.tarballSha256, `${definition.provider} tarball SHA-256 changed.`)
  const archivePath = path.join(temporaryRoot, `${definition.provider}.tgz`)
  const extracted = path.join(temporaryRoot, definition.provider)
  await writeFile(archivePath, archive)
  await extractTarGz(archivePath, extracted)
  const packageRoot = path.join(extracted, 'package')
  const license = await readFile(path.join(packageRoot, 'LICENSE'))
  return { definition, packageRoot, license }
}

async function lucideRecords(source) {
  const iconNodes = JSON.parse(await readFile(path.join(source.packageRoot, 'icon-nodes.json'), 'utf8'))
  const tags = JSON.parse(await readFile(path.join(source.packageRoot, 'tags.json'), 'utf8'))
  const ids = Object.keys(iconNodes).sort()
  const shipped = await svgNames(path.join(source.packageRoot, 'icons'))
  assert(ids.length === source.definition.expectedIcons, 'Lucide canonical icon count changed.')
  assert(shipped.length === 2_007 && shipped.filter((id) => !Object.hasOwn(iconNodes, id)).length === 251, 'Lucide compatibility-alias closure changed.')
  const records = await Promise.all(ids.map(async (id) => ({
    id,
    name: displayName(id),
    searchTerms: uniqueTerms([...(tags[id] ?? []), ...id.split('-')]),
    brand: false,
    variants: [{ id: 'outline', rawSvg: await readFile(path.join(source.packageRoot, 'icons', `${id}.svg`), 'utf8') }],
  })))
  const normalizeAliasSvg = (rawSvg) => rawSvg
    .replace(/\sclass="[^"]*"/g, '')
    .replace(/>\s+</g, '><')
    .trim()
  const canonicalBySvg = new Map()
  for (const record of records) {
    const normalized = normalizeAliasSvg(record.variants[0].rawSvg)
    canonicalBySvg.set(normalized, [...(canonicalBySvg.get(normalized) ?? []), record.id])
  }
  const entries = await Promise.all(shipped.filter((id) => !Object.hasOwn(iconNodes, id)).map(async (alias) => {
    const rawSvg = await readFile(path.join(source.packageRoot, 'icons', `${alias}.svg`), 'utf8')
    const canonicalIconIds = canonicalBySvg.get(normalizeAliasSvg(rawSvg)) ?? []
    assert(canonicalIconIds.length === 1, `Lucide compatibility alias has no unique exact canonical SVG: ${alias}.`)
    return { alias, canonicalIconId: canonicalIconIds[0], rawAssetSha256: sha256(Buffer.from(rawSvg)) }
  }))
  return {
    records,
    compatibilityAliases: {
      provider: 'lucide',
      count: entries.length,
      mappingSha256: sha256(Buffer.from(`${canonicalJson(entries)}\n`)),
      entries,
    },
  }
}

async function tablerRecords(source) {
  const metadata = JSON.parse(await readFile(path.join(source.packageRoot, 'icons.json'), 'utf8'))
  const ids = Object.keys(metadata).sort()
  assert(ids.length === source.definition.expectedIcons, 'Tabler icon count changed.')
  return Promise.all(ids.map(async (id) => {
    const entry = metadata[id]
    const variantIds = ['outline', ...(entry.styles?.filled ? ['filled'] : [])]
    return {
      id,
      name: displayName(id),
      searchTerms: uniqueTerms([...(entry.tags ?? []), entry.category ?? '', ...id.split('-')]),
      brand: String(entry.category).toLocaleLowerCase('en-US') === 'brand',
      variants: await Promise.all(variantIds.map(async (variant) => ({
        id: variant,
        rawSvg: await readFile(path.join(source.packageRoot, 'icons', variant, `${id}.svg`), 'utf8'),
      }))),
    }
  }))
}

async function phosphorRecords(source) {
  const module = await import(`${pathToFileURL(path.join(source.packageRoot, 'dist', 'index.mjs')).href}?fixture=${Date.now()}`)
  const metadata = [...module.icons].sort((left, right) => left.name.localeCompare(right.name))
  assert(metadata.length === source.definition.expectedIcons, 'Phosphor icon count changed.')
  const variantIds = ['thin', 'light', 'regular', 'bold', 'fill', 'duotone']
  return Promise.all(metadata.map(async (entry) => ({
    id: entry.name,
    name: displayName(entry.name),
    searchTerms: uniqueTerms([...(entry.tags ?? []), ...(entry.categories ?? []), entry.figma_category ?? '', ...entry.name.split('-')]),
    brand: (entry.categories ?? []).includes('brands'),
    variants: await Promise.all(variantIds.map(async (variant) => ({
      id: variant,
      rawSvg: await readFile(path.join(
        source.packageRoot,
        'assets',
        variant,
        `${entry.name}${variant === 'regular' ? '' : `-${variant}`}.svg`,
      ), 'utf8'),
    }))),
  })))
}

async function heroiconsRecords(source) {
  const variants = [
    ['24-outline', '24/outline'],
    ['24-solid', '24/solid'],
    ['20-solid', '20/solid'],
    ['16-solid', '16/solid'],
  ]
  const byVariant = new Map()
  for (const [variant, relativeDirectory] of variants) {
    byVariant.set(variant, new Set(await svgNames(path.join(source.packageRoot, relativeDirectory))))
  }
  const ids = [...byVariant.get('24-outline')].sort()
  assert(ids.length === source.definition.expectedIcons, 'Heroicons logical icon count changed.')
  assert(byVariant.get('24-solid').size === 324 && byVariant.get('20-solid').size === 324 && byVariant.get('16-solid').size === 316, 'Heroicons variant closure changed.')
  return Promise.all(ids.map(async (id) => ({
    id,
    name: displayName(id),
    searchTerms: uniqueTerms(id.split('-')),
    brand: false,
    variants: await Promise.all(variants.flatMap(([variant, relativeDirectory]) => (
      byVariant.get(variant).has(id)
        ? [{ id: variant, rawSvg: readFile(path.join(source.packageRoot, relativeDirectory, `${id}.svg`), 'utf8') }]
        : []
    )).map(async ({ id: variant, rawSvg }) => ({ id: variant, rawSvg: await rawSvg }))),
  })))
}

function assetKey(provider, iconId, variant) {
  return `${provider}:${iconId}:${variant}`
}

function assetShardRecord(provider, record) {
  return {
    iconId: record.id,
    assets: record.variants.map((variant) => {
      const bytes = Buffer.from(variant.rawSvg)
      return {
        assetKey: assetKey(provider, record.id, variant.id),
        variant: variant.id,
        byteLength: bytes.byteLength,
        sha256: sha256(bytes),
        rawSvg: variant.rawSvg,
      }
    }),
  }
}

function boundedAssetGroups(provider, records) {
  const groups = []
  let current = []
  for (const record of records) {
    const candidate = [...current, assetShardRecord(provider, record)]
    const probe = jsonBytes({ schemaVersion: 1, kind: 'assets', shardId: `${provider}-assets-000`, provider, records: candidate })
    if (current.length > 0 && (current.length >= assetIconsPerShard || probe.byteLength > maxShardBytes)) {
      groups.push(current)
      current = [assetShardRecord(provider, record)]
    } else {
      current = candidate
    }
  }
  if (current.length > 0) groups.push(current)
  return groups
}

function indexRecord(source, record, assetShardId) {
  const definition = source.definition
  return {
    provider: definition.provider,
    collectionId: definition.provider,
    collectionName: definition.collectionName,
    iconId: record.id,
    name: record.name,
    searchTerms: record.searchTerms,
    colorMode: 'monochrome',
    geometryMode: 'safe-svg',
    variants: record.variants.map((variant) => ({
      id: variant.id,
      asset: { shardId: assetShardId, assetKey: assetKey(definition.provider, record.id, variant.id) },
    })),
    author: definition.author,
    license: {
      spdxId: definition.spdxId,
      name: definition.licenseName,
      url: definition.licenseUrl,
      attributionRequired: true,
    },
    sourceUrl: definition.repository,
    brand: record.brand,
  }
}

function shardDescriptor(shard, filename, bytes) {
  const ids = shard.records.map((record) => record.iconId)
  return {
    id: shard.shardId,
    kind: shard.kind,
    provider: shard.provider,
    path: `/catalog/open-source/${filename}`,
    recordCount: shard.records.length,
    assetCount: shard.kind === 'assets' ? shard.records.reduce((sum, record) => sum + record.assets.length, 0) : 0,
    byteLength: bytes.byteLength,
    sha256: sha256(bytes),
    firstId: ids[0],
    lastId: ids.at(-1),
  }
}

function bitsetHex(indexes, bitCount) {
  let bits = 0n
  for (const index of indexes) bits |= 1n << BigInt(index)
  return bits.toString(16).padStart(Math.ceil(bitCount / 4), '0')
}

function buildSearchRoutes(indexShards) {
  const routes = new Map()
  for (const [index, shard] of indexShards.entries()) {
    for (const record of shard.records) {
      for (const value of searchableValues(record)) {
        for (const gram of searchNgrams(value)) {
          const indexes = routes.get(gram) ?? new Set()
          indexes.add(index)
          routes.set(gram, indexes)
        }
      }
    }
  }
  const grams = Object.fromEntries([...routes.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([gram, indexes]) => (
    [gram, bitsetHex(indexes, indexShards.length)]
  )))
  return {
    schemaVersion: 1,
    kind: 'search-routes',
    routeId: 'open-source-ngram-v1',
    ngramLengths: [1, 2, 3],
    indexShardIds: indexShards.map((shard) => shard.shardId),
    defaultShardIds: packages.map(({ provider }) => `${provider}-index-000`),
    grams,
  }
}

function evidenceEntry(relativePath, bytes, sourceUrl) {
  return { relativePath, byteLength: bytes.byteLength, sha256: sha256(bytes), sourceUrl }
}

function noticeText(sources) {
  const rows = sources.map(({ definition }) => (
    `- ${definition.collectionName} ${definition.version}: ${definition.author}; ${definition.licenseName}; ${definition.repository}`
  ))
  return Buffer.from([
    '# Pinned open-source Source icon catalogs',
    '',
    'These catalogs are versioned same-origin discovery data. Every selected icon is embedded into its Icon Project and export provenance.',
    '',
    ...rows,
    '',
    'The exact upstream license bytes named by the registry are reproduced in the application third-party notice and in Catalog Source exports.',
    '',
  ].join('\n'))
}

async function verifyOutput({ manifestBytes, publicRoot, evidenceFiles, requireAuthority }) {
  const manifest = openSourceRegistrySchema.parse(JSON.parse(manifestBytes))
  const { fixtureHash, ...content } = manifest
  assert(fixtureHash === `sha256-${sha256(Buffer.from(`${canonicalJson(content)}\n`))}`, 'Open-source registry hash changed.')
  if (requireAuthority) {
    const authority = JSON.parse(await readFile(path.join(root, authorityRelativePath)))
    assert(
      authority.registryId === manifest.registryId
        && authority.registryVersion === manifest.registryVersion
        && authority.fixtureHash === fixtureHash
        && authority.registry?.path === '/catalog/open-source/registry.v1.json'
        && authority.registry.byteLength === manifestBytes.byteLength
        && authority.registry.sha256 === sha256(manifestBytes),
      'Open-source registry is outside the approved root authority.',
    )
  }
  const expectedPaths = ['registry.v1.json', path.basename(manifest.search.routing.path), ...manifest.shards.map(({ path: shardPath }) => path.basename(shardPath))].sort()
  assert(sameValues((await readdir(publicRoot)).sort(), expectedPaths), 'Open-source public file closure changed.')
  const routingBytes = await readFile(path.join(publicRoot, path.basename(manifest.search.routing.path)))
  assert(
    hasExactOpenSourceIntegrity(routingBytes.byteLength, sha256(routingBytes), manifest.search.routing),
    'Open-source search routing changed.',
  )
  openSourceSearchRoutesSchema.parse(JSON.parse(routingBytes))
  const references = new Set()
  const registered = new Set()
  const canonicalIconIds = new Set()
  let icons = 0
  let assets = 0
  for (const descriptor of manifest.shards) {
    const bytes = await readFile(path.join(publicRoot, path.basename(descriptor.path)))
    assert(hasExactOpenSourceIntegrity(bytes.byteLength, sha256(bytes), descriptor) && bytes.byteLength <= maxShardBytes, `Open-source shard changed: ${descriptor.id}.`)
    const shard = descriptor.kind === 'index'
      ? openSourceIndexShardSchema.parse(JSON.parse(bytes))
      : openSourceAssetShardSchema.parse(JSON.parse(bytes))
    assert(shard.shardId === descriptor.id && shard.provider === descriptor.provider && shard.kind === descriptor.kind, `Open-source shard identity changed: ${descriptor.id}.`)
    if (shard.kind === 'index') {
      icons += shard.records.length
      for (const record of shard.records) {
        canonicalIconIds.add(`${record.provider}:${record.iconId}`)
        for (const variant of record.variants) {
          assert(!references.has(variant.asset.assetKey), `Duplicate open-source asset reference: ${variant.asset.assetKey}.`)
          references.add(variant.asset.assetKey)
        }
      }
    } else {
      for (const record of shard.records) for (const asset of record.assets) {
        const rawBytes = Buffer.from(asset.rawSvg)
        assert(rawBytes.byteLength === asset.byteLength && sha256(rawBytes) === asset.sha256, `Open-source asset changed: ${asset.assetKey}.`)
        assert(!registered.has(asset.assetKey), `Duplicate open-source asset: ${asset.assetKey}.`)
        registered.add(asset.assetKey)
        assets += 1
      }
    }
  }
  assert(icons === manifest.totals.icons && assets === manifest.totals.assets, 'Open-source totals changed.')
  assert(sameValues([...references].sort(), [...registered].sort()), 'Open-source index and asset closure changed.')
  const aliases = manifest.compatibilityAliases
  assert(
    aliases.provider === 'lucide'
      && aliases.count === 251
      && aliases.entries.length === aliases.count
      && aliases.mappingSha256 === sha256(Buffer.from(`${canonicalJson(aliases.entries)}\n`)),
    'Lucide compatibility-alias mapping changed.',
  )
  const aliasIds = aliases.entries.map(({ alias }) => alias)
  assert(sameValues(aliasIds, [...aliasIds].sort()) && new Set(aliasIds).size === aliasIds.length, 'Lucide compatibility aliases are not unique and sorted.')
  for (const alias of aliases.entries) {
    assert(canonicalIconIds.has(`lucide:${alias.canonicalIconId}`), `Lucide compatibility alias target is unregistered: ${alias.alias}.`)
  }
  for (const evidence of [manifest.notices.notice, ...manifest.notices.licenses]) {
    const bytes = evidenceFiles?.get(evidence.relativePath) ?? await readFile(path.join(root, 'fixtures/source-icons', evidence.relativePath))
    assert(bytes.byteLength === evidence.byteLength && sha256(bytes) === evidence.sha256, `Open-source evidence changed: ${evidence.relativePath}.`)
  }
  return manifest
}

async function generate() {
  const temporaryRoot = await mkdtemp(path.join(tmpdir(), 'icon-open-source-icons-'))
  try {
    const sources = []
    for (const definition of packages) sources.push(await packageSource(definition, temporaryRoot))
    const lucide = await lucideRecords(sources[0])
    const recordsByProvider = new Map([
      ['lucide', lucide.records],
      ['tabler', await tablerRecords(sources[1])],
      ['phosphor', await phosphorRecords(sources[2])],
      ['heroicons', await heroiconsRecords(sources[3])],
    ])
    for (const source of sources) {
      const records = recordsByProvider.get(source.definition.provider)
      assert(records.length === source.definition.expectedIcons, `${source.definition.provider} icon total changed.`)
      assert(records.reduce((sum, record) => sum + record.variants.length, 0) === source.definition.expectedAssets, `${source.definition.provider} asset total changed.`)
    }

    const notice = noticeText(sources)
    const noticeEvidence = evidenceEntry(noticeRelativePath, notice, 'generated from pinned upstream npm evidence')
    const licenseEvidence = new Map(sources.map((source) => [
      source.definition.provider,
      evidenceEntry(`licenses/${source.definition.licenseFilename}`, source.license, source.definition.licenseUrl),
    ]))
    const generatedPublic = path.join(temporaryRoot, 'public')
    await mkdir(generatedPublic, { recursive: true })
    const descriptors = []
    const indexRecords = []
    const indexShards = []
    for (const source of sources) {
      const provider = source.definition.provider
      const sourceRecords = recordsByProvider.get(provider)
      const sourceById = new Map(sourceRecords.map((record) => [record.id, record]))
      for (const [index, records] of boundedAssetGroups(provider, sourceRecords).entries()) {
        const shardId = `${provider}-assets-${String(index).padStart(3, '0')}`
        const shard = { schemaVersion: 1, kind: 'assets', shardId, provider, records }
        const filename = `${shardId}.json`
        const bytes = jsonBytes(shard)
        assert(bytes.byteLength <= maxShardBytes, `${filename} exceeds the shard limit.`)
        await writeFile(path.join(generatedPublic, filename), bytes)
        descriptors.push(shardDescriptor(shard, filename, bytes))
        indexRecords.push(...records.map((record) => indexRecord(source, sourceById.get(record.iconId), shardId)))
      }
    }
    for (const { provider } of packages) {
      for (const [index, records] of chunks(indexRecords.filter((record) => record.provider === provider), indexEntriesPerShard).entries()) {
        const shardId = `${provider}-index-${String(index).padStart(3, '0')}`
        const shard = { schemaVersion: 1, kind: 'index', shardId, provider, records }
        const filename = `${shardId}.json`
        const bytes = jsonBytes(shard)
        assert(bytes.byteLength <= maxShardBytes, `${filename} exceeds the shard limit.`)
        await writeFile(path.join(generatedPublic, filename), bytes)
        descriptors.push(shardDescriptor(shard, filename, bytes))
        indexShards.push(shard)
      }
    }
    indexShards.sort((left, right) => left.shardId.localeCompare(right.shardId))
    const routes = buildSearchRoutes(indexShards)
    const routeBytes = jsonBytes(routes)
    assert(routeBytes.byteLength <= maxShardBytes, 'Open-source search routing exceeds the shard limit.')
    await writeFile(path.join(generatedPublic, 'search-routes.v1.json'), routeBytes)
    descriptors.sort((left, right) => left.id.localeCompare(right.id))
    const collections = sources.map(({ definition }) => ({
      provider: definition.provider,
      collectionId: definition.provider,
      collectionName: definition.collectionName,
      version: definition.version,
      snapshot: {
        kind: 'npm', package: definition.package, version: definition.version, integrity: definition.integrity,
        shasum: definition.shasum, tarballSha256: definition.tarballSha256, repository: definition.repository,
        icons: definition.expectedIcons, assets: definition.expectedAssets,
      },
      author: definition.author,
      license: {
        spdxId: definition.spdxId, name: definition.licenseName, url: definition.licenseUrl,
        attributionRequired: true, evidence: licenseEvidence.get(definition.provider),
      },
      sourceUrl: definition.repository,
      colorMode: 'monochrome',
      brand: false,
    }))
    const content = {
      schemaVersion: 1,
      registryId: 'source-icons-open-source',
      registryVersion: '1.0.0',
      checkedAt: '2026-07-28',
      baseUrl: '/catalog/open-source/',
      cacheName: 'icon-source-icons-open-source-v1',
      limits: { maxShardBytes, indexEntriesPerShard, assetIconsPerShard },
      search: {
        defaultLimit: 512,
        routing: {
          id: routes.routeId, path: '/catalog/open-source/search-routes.v1.json', byteLength: routeBytes.byteLength,
          sha256: sha256(routeBytes), ngramLengths: routes.ngramLengths,
          indexShardCount: routes.indexShardIds.length, defaultShardCount: routes.defaultShardIds.length,
        },
      },
      resolver: {
        id: 'icon-catalog-safe-svg-v1', version: '1.0.0',
        hash: `sha256-${sha256(Buffer.from(`${canonicalJson({ id: 'icon-catalog-safe-svg-v1', version: '1.0.0', monochrome: 'safe-svg-solid-color', multicolor: 'safe-svg-preserve-palette' })}\n`))}`,
      },
      collections,
      notices: { notice: noticeEvidence, licenses: sources.map(({ definition }) => licenseEvidence.get(definition.provider)) },
      compatibilityAliases: lucide.compatibilityAliases,
      totals: {
        icons: indexRecords.length,
        assets: descriptors.filter(({ kind }) => kind === 'assets').reduce((sum, descriptor) => sum + descriptor.assetCount, 0),
        indexShards: descriptors.filter(({ kind }) => kind === 'index').length,
        assetShards: descriptors.filter(({ kind }) => kind === 'assets').length,
        routingFiles: 1,
        publicFiles: descriptors.length + 2,
      },
      shards: descriptors,
    }
    const manifest = { ...content, fixtureHash: `sha256-${sha256(Buffer.from(`${canonicalJson(content)}\n`))}` }
    const manifestBytes = jsonBytes(manifest, true)
    const authority = {
      schemaVersion: 1,
      registryId: manifest.registryId,
      registryVersion: manifest.registryVersion,
      fixtureHash: manifest.fixtureHash,
      registry: {
        path: '/catalog/open-source/registry.v1.json',
        byteLength: manifestBytes.byteLength,
        sha256: sha256(manifestBytes),
      },
    }
    await writeFile(path.join(generatedPublic, 'registry.v1.json'), manifestBytes)
    await verifyOutput({
      manifestBytes,
      publicRoot: generatedPublic,
      evidenceFiles: new Map([[noticeRelativePath, notice], ...sources.map(({ definition, license }) => [`licenses/${definition.licenseFilename}`, license])]),
      requireAuthority: false,
    })
    const destinationPublic = path.join(root, publicRelativeRoot)
    await mkdir(path.dirname(destinationPublic), { recursive: true })
    await rm(destinationPublic, { recursive: true, force: true })
    await rename(generatedPublic, destinationPublic)
    await writeAtomic(path.join(root, registryRelativePath), manifestBytes)
    await writeAtomic(path.join(root, authorityRelativePath), jsonBytes(authority, true))
    await writeAtomic(path.join(root, 'fixtures/source-icons', noticeRelativePath), notice)
    for (const source of sources) {
      await writeAtomic(path.join(root, 'fixtures/source-icons/licenses', source.definition.licenseFilename), source.license)
    }
    console.log(JSON.stringify({ status: 'generated', fixtureHash: manifest.fixtureHash, ...manifest.totals }, null, 2))
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true })
  }
}

if (checkOnly) {
  const manifestBytes = await readFile(path.join(root, registryRelativePath))
  const manifest = await verifyOutput({
    manifestBytes,
    publicRoot: path.join(root, publicRelativeRoot),
    requireAuthority: true,
  })
  console.log(JSON.stringify({ status: 'passed', fixtureHash: manifest.fixtureHash, ...manifest.totals }, null, 2))
} else {
  await generate()
}
