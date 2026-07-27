import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const root = process.cwd()
const checkOnly = process.argv.includes('--check')
const unexpectedArguments = process.argv.slice(2).filter((argument) => argument !== '--check')
if (unexpectedArguments.length > 0) throw new Error(`Unknown arguments: ${unexpectedArguments.join(', ')}`)

const registryRelativePath = 'fixtures/source-icons/registry.v1.json'
const authorityRelativePath = 'fixtures/source-icons/authority.v1.json'
const publicRelativeRoot = 'public/catalog/offline-core'
const materialVersion = '0.45.9'
const materialPackage = '@material-symbols/svg-400'
const materialIntegrity = 'sha512-zVe6N/1m+1dSW+Hh89pflVjQO46sRsxVgqVkQ+9Wbm8rOdtcIxZQhFKfMulS1B9a9p/b/QKP+w1Y/VqdVYuyWw=='
const materialTarballSha256 = '3b75f35b170ae3e08587e006129a27a7b89540011d9d44392c05d6c49f21c3e9'
const materialShasum = '26407670b67486ecc057ebea0eac2fb9ea488366'
const twemojiVersion = '17.0.3'
const twemojiTag = 'v17.0.3'
const twemojiCommit = 'b6b55fef1e8636b540a6d016a4729ca8cdf2e60b'
const twemojiArchiveSha256 = '705d79de1460e5e775f362f0d0f01fbe3ef8d65bf4648c490e4649704584f747'
const unicodeEmojiVersion = '17.0'
const unicodeEmojiDataUrl = 'https://www.unicode.org/Public/17.0.0/emoji/emoji-test.txt'
const unicodeEmojiDataSha256 = '1d8a944f88d7952f7ef7c5167fef3c67995bcae24543949710231b03a201acda'
const unicodeEmojiDataBytes = 669_326
const unicodeLicenseUrl = 'https://www.unicode.org/license.txt'
const unicodeLicenseSha256 = 'e7a93b009565cfce55919a381437ac4db883e9da2126fa28b91d12732bc53d96'
const unicodeLicenseBytes = 1_995
const maxShardBytes = 512 * 1024
const indexEntriesPerShard = 256
const assetIconsPerShard = 128
const expectedMaterialIcons = 3_895
const expectedMaterialPackageAssets = expectedMaterialIcons * 6
const expectedTwemojiIcons = 4_009
const expectedUnicodeNamedTwemojiIcons = 3_953

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const record = value
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`
}

function jsonBytes(value, pretty = false) {
  return Buffer.from(`${JSON.stringify(value, null, pretty ? 2 : undefined)}\n`)
}

function chunks(values, size) {
  const result = []
  for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size))
  return result
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function fetchBytes(url) {
  const response = await fetch(url, { headers: { 'User-Agent': 'Icon catalog fixture generator' } })
  if (!response.ok) throw new Error(`Request failed with HTTP ${response.status}: ${url}`)
  return Buffer.from(await response.arrayBuffer())
}

async function writeAtomic(target, bytes) {
  await mkdir(path.dirname(target), { recursive: true })
  const temporary = `${target}.tmp-source-icons`
  await rm(temporary, { force: true })
  await writeFile(temporary, bytes, { flag: 'wx' })
  await rename(temporary, target)
}

async function extractTarGz(archivePath, destination) {
  await mkdir(destination, { recursive: true })
  const result = spawnSync('tar', ['-xzf', archivePath, '-C', destination], {
    cwd: root,
    encoding: 'utf8',
  })
  if (result.status !== 0) throw new Error(`tar extraction failed: ${result.stderr.trim()}`)
}

async function files(directory, suffix) {
  return (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith(suffix))
    .map((entry) => entry.name)
    .sort()
}

function materialIds(filenames, filled) {
  return filenames
    .filter((filename) => filename.endsWith('-fill.svg') === filled)
    .map((filename) => filename.replace(filled ? /-fill\.svg$/ : /\.svg$/, ''))
    .sort()
}

function sameValues(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function normalizeSearchText(value) {
  return String(value).normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ')
}

function searchNgrams(value) {
  const symbols = Array.from(normalizeSearchText(value))
  const grams = new Set()
  for (let length = 1; length <= 3; length += 1) {
    for (let index = 0; index + length <= symbols.length; index += 1) {
      grams.add(symbols.slice(index, index + length).join(''))
    }
  }
  return [...grams]
}

function searchableValues(record) {
  return [record.name, record.iconId, ...record.searchTerms]
}

function canonicalEmojiSequence(value) {
  return value
    .trim()
    .split(/[ -]+/)
    .filter((component) => component.toLowerCase() !== 'fe0f')
    .map((component) => Number.parseInt(component, 16).toString(16))
    .join('-')
}

function unicodeEmojiNames(bytes) {
  const text = bytes.toString('utf8')
  assert(text.includes(`# Version: ${unicodeEmojiVersion}`), 'Unicode Emoji name data version changed.')
  const names = new Map()
  let group = ''
  let subgroup = ''
  for (const line of text.split(/\r?\n/)) {
    const groupMatch = line.match(/^# group: (.+)$/)
    if (groupMatch) {
      group = groupMatch[1]
      continue
    }
    const subgroupMatch = line.match(/^# subgroup: (.+)$/)
    if (subgroupMatch) {
      subgroup = subgroupMatch[1]
      continue
    }
    const entry = line.match(/^([0-9A-F ]+)\s*;\s*([^#]+)#\s+\S+\s+E[0-9.]+\s+(.+)$/)
    if (!entry) continue
    const id = canonicalEmojiSequence(entry[1])
    if (!names.has(id)) names.set(id, { name: entry[3], group, subgroup })
  }
  assert(names.get('1f600')?.name === 'grinning face', 'Unicode Emoji semantic name for U+1F600 changed.')
  return names
}

function displayEmojiName(value) {
  return value.length === 0 ? value : `${value[0].toUpperCase()}${value.slice(1)}`
}

function uniqueTerms(values) {
  return [...new Set(values
    .map(normalizeSearchText)
    .filter(Boolean))]
    .slice(0, 24)
}

function displayMaterialName(id) {
  return id.split('_').map((token) => token.length > 0 ? `${token[0].toUpperCase()}${token.slice(1)}` : token).join(' ')
}

function emojiGlyph(id) {
  return String.fromCodePoint(...id.split('-').map((component) => Number.parseInt(component, 16)))
}

function assetKey(provider, iconId, variant) {
  return `${provider}:${iconId}:${variant}`
}

function assetShardRecord(record) {
  return {
    iconId: record.id,
    assets: record.variants.map(({ variant, key, byteLength, sha256: assetSha256, rawSvg }) => ({
      assetKey: key,
      variant,
      byteLength,
      sha256: assetSha256,
      rawSvg,
    })),
  }
}

function boundedAssetGroups(provider, sourceRecords) {
  const groups = []
  let current = []
  for (const sourceRecord of sourceRecords) {
    const record = assetShardRecord(sourceRecord)
    const candidate = [...current, record]
    const probe = jsonBytes({
      schemaVersion: 1,
      kind: 'assets',
      shardId: `${provider}-assets-999`,
      provider,
      records: candidate,
    })
    if (current.length > 0 && (candidate.length > assetIconsPerShard || probe.byteLength > maxShardBytes)) {
      groups.push(current)
      current = [record]
    } else {
      current = candidate
    }
    const singleProbe = jsonBytes({
      schemaVersion: 1,
      kind: 'assets',
      shardId: `${provider}-assets-999`,
      provider,
      records: current,
    })
    assert(singleProbe.byteLength <= maxShardBytes, `One ${provider} asset record exceeds the shard byte limit: ${record.iconId}.`)
  }
  if (current.length > 0) groups.push(current)
  return groups
}

function shardDescriptor(shard, shardPath, bytes) {
  return {
    id: shard.shardId,
    kind: shard.kind,
    provider: shard.provider,
    path: `/catalog/offline-core/${shardPath}`,
    recordCount: shard.records.length,
    assetCount: shard.kind === 'assets'
      ? shard.records.reduce((sum, record) => sum + record.assets.length, 0)
      : 0,
    byteLength: bytes.byteLength,
    sha256: sha256(bytes),
    firstId: shard.records[0]?.iconId,
    lastId: shard.records.at(-1)?.iconId,
  }
}

async function materialSource(extractedRoot) {
  const packageRoot = path.join(extractedRoot, 'package')
  const packageJson = JSON.parse(await readFile(path.join(packageRoot, 'package.json'), 'utf8'))
  assert(packageJson.name === materialPackage && packageJson.version === materialVersion, 'Material package identity changed.')
  assert(packageJson.license === 'Apache-2.0', 'Material package license metadata changed.')

  const byStyle = {}
  for (const style of ['outlined', 'rounded', 'sharp']) {
    const names = await files(path.join(packageRoot, style), '.svg')
    assert(names.length === expectedMaterialIcons * 2, `Material ${style} asset count changed.`)
    const outline = materialIds(names, false)
    const filled = materialIds(names, true)
    assert(outline.length === expectedMaterialIcons && filled.length === expectedMaterialIcons, `Material ${style} fill closure changed.`)
    assert(sameValues(outline, filled), `Material ${style} filled/unfilled identities diverged.`)
    byStyle[style] = { outline, filled }
  }
  assert(sameValues(byStyle.outlined.outline, byStyle.rounded.outline), 'Material outlined/rounded identities diverged.')
  assert(sameValues(byStyle.outlined.outline, byStyle.sharp.outline), 'Material outlined/sharp identities diverged.')

  const ids = byStyle.outlined.outline
  const records = []
  for (const id of ids) {
    const variants = []
    for (const [variant, relativePath] of [
      ['filled', path.join('outlined', `${id}-fill.svg`)],
      ['outline', path.join('outlined', `${id}.svg`)],
      ['round', path.join('rounded', `${id}.svg`)],
    ]) {
      const rawSvg = await readFile(path.join(packageRoot, relativePath), 'utf8')
      const bytes = Buffer.from(rawSvg)
      assert(/^<svg\b/.test(rawSvg), `Material asset is not an SVG: ${relativePath}`)
      variants.push({
        variant,
        key: assetKey('material-symbols', id, variant),
        byteLength: bytes.byteLength,
        sha256: sha256(bytes),
        rawSvg,
      })
    }
    records.push({ id, variants })
  }
  return {
    records,
    packageLicense: await readFile(path.join(packageRoot, 'LICENSE')),
    packageAssetCount: expectedMaterialPackageAssets,
  }
}

async function twemojiSource(extractedRoot, emojiNames) {
  const archiveRoot = path.join(extractedRoot, `twemoji-${twemojiCommit}`)
  const packageJson = JSON.parse(await readFile(path.join(archiveRoot, 'package.json'), 'utf8'))
  assert(packageJson.version === twemojiVersion && packageJson.name === '@twemoji/api', 'Twemoji package identity changed.')
  assert(packageJson.license === 'MIT AND CC-BY-4.0', 'Twemoji code/artwork license metadata changed.')
  const svgRoot = path.join(archiveRoot, 'assets', 'svg')
  const names = await files(svgRoot, '.svg')
  assert(names.length === expectedTwemojiIcons, `Twemoji SVG closure changed: ${names.length}.`)
  const records = []
  const ids = names.map((filename) => filename.slice(0, -4)).sort()
  let unicodeNamedAssets = 0
  for (const id of ids) {
    const filename = `${id}.svg`
    assert(/^[0-9a-f]+(?:-[0-9a-f]+)*\.svg$/.test(filename), `Unexpected Twemoji SVG filename: ${filename}`)
    const rawSvg = await readFile(path.join(svgRoot, filename), 'utf8')
    const bytes = Buffer.from(rawSvg)
    assert(/^<svg\b/.test(rawSvg), `Twemoji asset is not an SVG: ${filename}`)
    const unicodeName = emojiNames.get(canonicalEmojiSequence(id))
    if (unicodeName) unicodeNamedAssets += 1
    const fallbackName = `Legacy Twemoji sequence ${id.toUpperCase()}`
    const name = unicodeName ? displayEmojiName(unicodeName.name) : fallbackName
    const semanticTerms = unicodeName
      ? [unicodeName.name, unicodeName.group, unicodeName.subgroup]
      : ['legacy twemoji sequence']
    records.push({
      id,
      glyph: emojiGlyph(id),
      name,
      searchTerms: uniqueTerms([
        id,
        emojiGlyph(id),
        ...id.split('-').map((component) => `u+${component}`),
        ...semanticTerms,
        ...semanticTerms.flatMap((term) => term.split(/[^\p{L}\p{N}]+/u)),
      ]),
      variants: [{
        variant: 'color',
        key: assetKey('twemoji', id, 'color'),
        byteLength: bytes.byteLength,
        sha256: sha256(bytes),
        rawSvg,
      }],
    })
  }
  assert(unicodeNamedAssets === expectedUnicodeNamedTwemojiIcons, `Unicode Emoji name coverage changed: ${unicodeNamedAssets}.`)
  return {
    records,
    unicodeNamedAssets,
    legacyAssets: records.length - unicodeNamedAssets,
    codeLicense: await readFile(path.join(archiveRoot, 'LICENSE')),
    graphicsLicense: await readFile(path.join(archiveRoot, 'LICENSE-GRAPHICS')),
  }
}

function collectionDefinitions(evidence) {
  return [
    {
      provider: 'material-symbols',
      collectionId: 'material-symbols',
      collectionName: 'Material Symbols',
      version: materialVersion,
      snapshot: {
        kind: 'npm',
        package: materialPackage,
        version: materialVersion,
        integrity: materialIntegrity,
        shasum: materialShasum,
        tarballSha256: materialTarballSha256,
        repository: 'https://github.com/marella/material-symbols/tree/main/svg/400',
        upstreamSvgCount: expectedMaterialPackageAssets,
        includedRelationshipCount: expectedMaterialIcons,
        includedVariants: ['filled', 'outline', 'round'],
        excludedPackageVariants: ['rounded-fill', 'sharp', 'sharp-fill'],
      },
      author: 'Google',
      license: {
        spdxId: 'Apache-2.0',
        name: 'Apache License 2.0',
        url: 'https://www.apache.org/licenses/LICENSE-2.0',
        attributionRequired: false,
        evidence: evidence.materialLicense,
      },
      sourceUrl: 'https://fonts.google.com/icons',
      colorMode: 'monochrome',
      nativeVariants: ['filled', 'outline', 'round'],
      brand: false,
    },
    {
      provider: 'twemoji',
      collectionId: 'twemoji',
      collectionName: 'Twemoji',
      version: twemojiVersion,
      snapshot: {
        kind: 'git',
        repository: 'https://github.com/jdecked/twemoji',
        tag: twemojiTag,
        commit: twemojiCommit,
        archiveSha256: twemojiArchiveSha256,
        svgCount: expectedTwemojiIcons,
      },
      author: 'jdecked/Twemoji contributors and Twitter',
      license: {
        spdxId: 'CC-BY-4.0',
        name: 'Creative Commons Attribution 4.0 International',
        url: 'https://creativecommons.org/licenses/by/4.0/',
        attributionRequired: true,
        attribution: 'Twemoji graphics are licensed under CC-BY-4.0 by the Twemoji contributors and Twitter.',
        evidence: evidence.twemojiGraphicsLicense,
      },
      codeLicense: {
        spdxId: 'MIT',
        evidence: evidence.twemojiCodeLicense,
      },
      naming: {
        source: 'Unicode Emoji Keyboard/Display Test Data',
        version: unicodeEmojiVersion,
        evidence: evidence.unicodeEmojiData,
        license: {
          spdxId: 'Unicode-3.0',
          evidence: evidence.unicodeLicense,
        },
        matchedAssets: expectedUnicodeNamedTwemojiIcons,
        legacyFallbackAssets: expectedTwemojiIcons - expectedUnicodeNamedTwemojiIcons,
      },
      sourceUrl: 'https://github.com/jdecked/twemoji',
      colorMode: 'preserve-palette',
      nativeVariants: ['color'],
      brand: false,
    },
  ]
}

function evidenceEntry(relativePath, bytes, sourceUrl) {
  return { relativePath, byteLength: bytes.byteLength, sha256: sha256(bytes), sourceUrl }
}

function noticeText(evidence) {
  return `# Offline Source icon notices

This directory records the exact upstream identity and license split for the deterministic offline icon core.

## Material Symbols

- Package: \`${materialPackage}@${materialVersion}\`
- npm integrity: \`${materialIntegrity}\`
- npm tarball SHA-256: \`${materialTarballSha256}\`
- Included inventory: ${expectedMaterialIcons} identities, each with Filled, Outline, and Round artwork (${expectedMaterialIcons * 3} SVG assets).
- Verified upstream package closure: ${expectedMaterialPackageAssets} SVG files across outlined, rounded, and sharp styles, filled and unfilled.
- Artwork and documentation license: Apache-2.0. Exact package license evidence: \`${evidence.materialLicense.relativePath}\`, ${evidence.materialLicense.byteLength} bytes, SHA-256 \`${evidence.materialLicense.sha256}\`.

The product exposes Filled as \`outlined/*-fill.svg\`, Outline as \`outlined/*.svg\`, and Round as \`rounded/*.svg\`. Rounded-filled and Sharp package variants are verified as part of the upstream relationship closure but are not exposed by this product contract.

## Twemoji

- Repository: \`https://github.com/jdecked/twemoji\`
- Tag/version: \`${twemojiTag}\` / \`${twemojiVersion}\`
- Exact commit: \`${twemojiCommit}\`
- Commit archive SHA-256: \`${twemojiArchiveSha256}\`
- Included artwork closure: ${expectedTwemojiIcons} SVG files from \`assets/svg\`.
- Code license: MIT. Exact evidence: \`${evidence.twemojiCodeLicense.relativePath}\`, ${evidence.twemojiCodeLicense.byteLength} bytes, SHA-256 \`${evidence.twemojiCodeLicense.sha256}\`.
- Graphics license: CC-BY-4.0. Exact evidence: \`${evidence.twemojiGraphicsLicense.relativePath}\`, ${evidence.twemojiGraphicsLicense.byteLength} bytes, SHA-256 \`${evidence.twemojiGraphicsLicense.sha256}\`.
- English names and search vocabulary: Unicode Emoji ${unicodeEmojiVersion} Keyboard/Display Test Data, exact evidence \`${evidence.unicodeEmojiData.relativePath}\`, ${evidence.unicodeEmojiData.byteLength} bytes, SHA-256 \`${evidence.unicodeEmojiData.sha256}\`.
- Unicode name-data license: Unicode-3.0, exact evidence \`${evidence.unicodeLicense.relativePath}\`, ${evidence.unicodeLicense.byteLength} bytes, SHA-256 \`${evidence.unicodeLicense.sha256}\`.
- Exact Unicode semantic-name coverage: ${expectedUnicodeNamedTwemojiIcons} assets. The remaining ${expectedTwemojiIcons - expectedUnicodeNamedTwemojiIcons} Twemoji legacy assets retain their exact codepoint identity and an explicit legacy-sequence fallback instead of an invented Unicode name.

Twemoji code and Twemoji artwork have separate licenses. The shipped catalog contains the SVG artwork, not the Twemoji runtime code. Required artwork attribution remains recorded in the registry and export license material.
`
}

function indexRecord(provider, record, assetShardId) {
  if (provider === 'material-symbols') {
    const tokens = record.id.split('_')
    return {
      provider,
      collectionId: 'material-symbols',
      collectionName: 'Material Symbols',
      iconId: record.id,
      name: displayMaterialName(record.id),
      searchTerms: [...new Set([record.id, record.id.replaceAll('_', ' '), ...tokens])],
      colorMode: 'monochrome',
      variants: record.variants.map(({ variant, key }) => ({ id: variant, asset: { shardId: assetShardId, assetKey: key } })),
      author: 'Google',
      license: {
        spdxId: 'Apache-2.0',
        name: 'Apache License 2.0',
        url: 'https://www.apache.org/licenses/LICENSE-2.0',
        attributionRequired: false,
      },
      sourceUrl: 'https://fonts.google.com/icons',
      brand: false,
    }
  }
  return {
    provider,
    collectionId: 'twemoji',
    collectionName: 'Twemoji',
    iconId: record.id,
    name: record.name,
    searchTerms: record.searchTerms,
    colorMode: 'preserve-palette',
    variants: [{ id: 'color', asset: { shardId: assetShardId, assetKey: record.variants[0].key } }],
    author: 'jdecked/Twemoji contributors and Twitter',
    license: {
      spdxId: 'CC-BY-4.0',
      name: 'Creative Commons Attribution 4.0 International',
      url: 'https://creativecommons.org/licenses/by/4.0/',
      attributionRequired: true,
    },
    sourceUrl: 'https://github.com/jdecked/twemoji',
    attribution: 'Twemoji graphics are licensed under CC-BY-4.0 by the Twemoji contributors and Twitter.',
    brand: false,
  }
}

function bitsetHex(indexes, bitCount) {
  let bits = 0n
  for (const index of indexes) bits |= 1n << BigInt(index)
  return bits.toString(16).padStart(Math.ceil(bitCount / 4), '0')
}

function buildSearchRoutes(indexShards) {
  const indexShardIds = indexShards.map((shard) => shard.shardId)
  const shardIndex = new Map(indexShardIds.map((id, index) => [id, index]))
  const routes = new Map()
  for (const shard of indexShards) {
    const index = shardIndex.get(shard.shardId)
    assert(index !== undefined, `Search route shard is not indexed: ${shard.shardId}.`)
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
  const grams = Object.fromEntries([...routes.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([gram, indexes]) => [gram, bitsetHex(indexes, indexShardIds.length)]))
  const defaultShardIds = ['material-symbols-index-000', 'twemoji-index-000']
  assert(defaultShardIds.every((id) => shardIndex.has(id)), 'Default search route changed.')
  return {
    schemaVersion: 1,
    kind: 'search-routes',
    routeId: 'offline-core-ngram-v1',
    ngramLengths: [1, 2, 3],
    indexShardIds,
    defaultShardIds,
    grams,
  }
}

async function generate() {
  const temporaryRoot = await mkdtemp(path.join(tmpdir(), 'icon-source-icons-'))
  try {
    const materialMetadata = await (await fetch(`https://registry.npmjs.org/${encodeURIComponent(materialPackage)}/${materialVersion}`)).json()
    assert(materialMetadata.name === materialPackage && materialMetadata.version === materialVersion, 'npm returned a different Material package version.')
    assert(materialMetadata.dist?.integrity === materialIntegrity, 'Material npm integrity changed.')
    assert(materialMetadata.dist?.shasum === materialShasum, 'Material npm shasum changed.')
    const materialArchive = await fetchBytes(materialMetadata.dist.tarball)
    assert(`sha512-${createHash('sha512').update(materialArchive).digest('base64')}` === materialIntegrity, 'Material tarball failed npm integrity verification.')
    assert(sha256(materialArchive) === materialTarballSha256, 'Material tarball SHA-256 changed.')

    const tag = await (await fetch(`https://api.github.com/repos/jdecked/twemoji/git/ref/tags/${twemojiTag}`, {
      headers: { 'User-Agent': 'Icon catalog fixture generator' },
    })).json()
    assert(tag.object?.type === 'commit' && tag.object?.sha === twemojiCommit, 'Twemoji tag no longer resolves to the pinned commit.')
    const twemojiArchive = await fetchBytes(`https://codeload.github.com/jdecked/twemoji/tar.gz/${twemojiCommit}`)
    assert(sha256(twemojiArchive) === twemojiArchiveSha256, 'Twemoji commit archive SHA-256 changed.')
    const unicodeEmojiData = await fetchBytes(unicodeEmojiDataUrl)
    assert(
      unicodeEmojiData.byteLength === unicodeEmojiDataBytes && sha256(unicodeEmojiData) === unicodeEmojiDataSha256,
      'Unicode Emoji semantic-name data changed.',
    )
    const unicodeLicense = await fetchBytes(unicodeLicenseUrl)
    assert(
      unicodeLicense.byteLength === unicodeLicenseBytes && sha256(unicodeLicense) === unicodeLicenseSha256,
      'Unicode data license changed.',
    )
    const emojiNames = unicodeEmojiNames(unicodeEmojiData)

    const materialArchivePath = path.join(temporaryRoot, 'material.tgz')
    const twemojiArchivePath = path.join(temporaryRoot, 'twemoji.tar.gz')
    await writeFile(materialArchivePath, materialArchive)
    await writeFile(twemojiArchivePath, twemojiArchive)
    const materialExtracted = path.join(temporaryRoot, 'material')
    const twemojiExtracted = path.join(temporaryRoot, 'twemoji')
    await extractTarGz(materialArchivePath, materialExtracted)
    await extractTarGz(twemojiArchivePath, twemojiExtracted)
    const material = await materialSource(materialExtracted)
    const twemoji = await twemojiSource(twemojiExtracted, emojiNames)

    const evidence = {
      materialLicense: evidenceEntry(
        'licenses/material-symbols-Apache-2.0.txt', material.packageLicense,
        `https://www.npmjs.com/package/${materialPackage}/v/${materialVersion}`,
      ),
      twemojiCodeLicense: evidenceEntry(
        'licenses/twemoji-MIT.txt', twemoji.codeLicense,
        `https://github.com/jdecked/twemoji/blob/${twemojiCommit}/LICENSE`,
      ),
      twemojiGraphicsLicense: evidenceEntry(
        'licenses/twemoji-CC-BY-4.0.txt', twemoji.graphicsLicense,
        `https://github.com/jdecked/twemoji/blob/${twemojiCommit}/LICENSE-GRAPHICS`,
      ),
      unicodeEmojiData: evidenceEntry(
        'metadata/unicode-emoji-test-17.0.txt', unicodeEmojiData, unicodeEmojiDataUrl,
      ),
      unicodeLicense: evidenceEntry(
        'licenses/unicode-data-Unicode-3.0.txt', unicodeLicense, unicodeLicenseUrl,
      ),
    }
    const notice = Buffer.from(noticeText(evidence))
    const noticeEvidence = evidenceEntry('NOTICE.md', notice, 'generated from pinned upstream evidence')

    const generatedPublic = path.join(temporaryRoot, 'public')
    await mkdir(generatedPublic, { recursive: true })
    const descriptors = []
    const indexRecords = []
    const indexShards = []
    for (const [provider, sourceRecords] of [
      ['material-symbols', material.records],
      ['twemoji', twemoji.records],
    ]) {
      const assetGroups = boundedAssetGroups(provider, sourceRecords)
      const sourceById = new Map(sourceRecords.map((record) => [record.id, record]))
      for (const [index, records] of assetGroups.entries()) {
        const suffix = String(index).padStart(3, '0')
        const shardId = `${provider}-assets-${suffix}`
        const shard = {
          schemaVersion: 1,
          kind: 'assets',
          shardId,
          provider,
          records,
        }
        const filename = `${shardId}.json`
        const bytes = jsonBytes(shard)
        assert(bytes.byteLength <= maxShardBytes, `${filename} exceeds the ${maxShardBytes}-byte shard limit.`)
        await writeFile(path.join(generatedPublic, filename), bytes)
        descriptors.push(shardDescriptor(shard, filename, bytes))
        indexRecords.push(...records.map((record) => indexRecord(provider, sourceById.get(record.iconId), shardId)))
      }
    }

    for (const provider of ['material-symbols', 'twemoji']) {
      const providerRecords = indexRecords.filter((record) => record.provider === provider)
      for (const [index, records] of chunks(providerRecords, indexEntriesPerShard).entries()) {
        const suffix = String(index).padStart(3, '0')
        const shardId = `${provider}-index-${suffix}`
        const shard = { schemaVersion: 1, kind: 'index', shardId, provider, records }
        indexShards.push(shard)
        const filename = `${shardId}.json`
        const bytes = jsonBytes(shard)
        assert(bytes.byteLength <= maxShardBytes, `${filename} exceeds the ${maxShardBytes}-byte shard limit.`)
        await writeFile(path.join(generatedPublic, filename), bytes)
        descriptors.push(shardDescriptor(shard, filename, bytes))
      }
    }

    indexShards.sort((left, right) => left.shardId.localeCompare(right.shardId))
    const searchRoutes = buildSearchRoutes(indexShards)
    const searchRoutesFilename = 'search-routes.v1.json'
    const searchRoutesBytes = jsonBytes(searchRoutes)
    assert(searchRoutesBytes.byteLength <= maxShardBytes, `${searchRoutesFilename} exceeds the ${maxShardBytes}-byte routing limit.`)
    await writeFile(path.join(generatedPublic, searchRoutesFilename), searchRoutesBytes)
    const searchRouting = {
      id: searchRoutes.routeId,
      path: `/catalog/offline-core/${searchRoutesFilename}`,
      byteLength: searchRoutesBytes.byteLength,
      sha256: sha256(searchRoutesBytes),
      ngramLengths: searchRoutes.ngramLengths,
      indexShardCount: searchRoutes.indexShardIds.length,
      defaultShardCount: searchRoutes.defaultShardIds.length,
    }

    descriptors.sort((left, right) => left.id.localeCompare(right.id))
    const content = {
      schemaVersion: 1,
      registryId: 'source-icons-offline-core',
      registryVersion: '1.0.0',
      checkedAt: '2026-07-28',
      baseUrl: '/catalog/offline-core/',
      limits: { maxShardBytes, indexEntriesPerShard, assetIconsPerShard },
      search: {
        defaultLimit: 512,
        routing: searchRouting,
      },
      resolver: {
        id: 'icon-catalog-safe-svg-v1',
        version: '1.0.0',
        hash: `sha256-${sha256(Buffer.from(`${canonicalJson({
          id: 'icon-catalog-safe-svg-v1',
          version: '1.0.0',
          monochrome: 'path-only-svg-recolor',
          multicolor: 'safe-svg-preserve-palette',
        })}\n`))}`,
      },
      collections: collectionDefinitions(evidence),
      notices: {
        notice: noticeEvidence,
        licenses: [
          evidence.materialLicense,
          evidence.twemojiCodeLicense,
          evidence.twemojiGraphicsLicense,
          evidence.unicodeLicense,
        ],
      },
      totals: {
        icons: indexRecords.length,
        assets: descriptors.filter((descriptor) => descriptor.kind === 'assets').reduce((sum, descriptor) => sum + descriptor.assetCount, 0),
        indexShards: descriptors.filter((descriptor) => descriptor.kind === 'index').length,
        assetShards: descriptors.filter((descriptor) => descriptor.kind === 'assets').length,
        routingFiles: 1,
        publicFiles: descriptors.length + 2,
      },
      shards: descriptors,
    }
    const manifest = {
      ...content,
      fixtureHash: `sha256-${sha256(Buffer.from(`${canonicalJson(content)}\n`))}`,
    }
    const manifestBytes = jsonBytes(manifest, true)
    await writeFile(path.join(generatedPublic, 'registry.v1.json'), manifestBytes)

    await verifyCommittedOutput({
      manifestBytes,
      publicRoot: generatedPublic,
      evidenceFiles: new Map([
        ['NOTICE.md', notice],
        [evidence.materialLicense.relativePath, material.packageLicense],
        [evidence.twemojiCodeLicense.relativePath, twemoji.codeLicense],
        [evidence.twemojiGraphicsLicense.relativePath, twemoji.graphicsLicense],
        [evidence.unicodeEmojiData.relativePath, unicodeEmojiData],
        [evidence.unicodeLicense.relativePath, unicodeLicense],
      ]),
    })

    const destinationPublic = path.join(root, publicRelativeRoot)
    await mkdir(path.dirname(destinationPublic), { recursive: true })
    await rm(destinationPublic, { recursive: true, force: true })
    await rename(generatedPublic, destinationPublic)
    await writeAtomic(path.join(root, registryRelativePath), manifestBytes)
    await writeAtomic(path.join(root, 'fixtures/source-icons/NOTICE.md'), notice)
    await writeAtomic(path.join(root, 'fixtures/source-icons', evidence.materialLicense.relativePath), material.packageLicense)
    await writeAtomic(path.join(root, 'fixtures/source-icons', evidence.twemojiCodeLicense.relativePath), twemoji.codeLicense)
    await writeAtomic(path.join(root, 'fixtures/source-icons', evidence.twemojiGraphicsLicense.relativePath), twemoji.graphicsLicense)
    await writeAtomic(path.join(root, 'fixtures/source-icons', evidence.unicodeEmojiData.relativePath), unicodeEmojiData)
    await writeAtomic(path.join(root, 'fixtures/source-icons', evidence.unicodeLicense.relativePath), unicodeLicense)

    console.log(JSON.stringify({ status: 'generated', fixtureHash: manifest.fixtureHash, ...manifest.totals }, null, 2))
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true })
  }
}

async function verifyCommittedOutput(overrides = {}) {
  const manifestBytes = overrides.manifestBytes ?? await readFile(path.join(root, registryRelativePath))
  const publicRoot = overrides.publicRoot ?? path.join(root, publicRelativeRoot)
  const manifest = JSON.parse(manifestBytes)
  const authority = JSON.parse(await readFile(path.join(root, authorityRelativePath)))
  const { fixtureHash, ...content } = manifest
  assert(fixtureHash === `sha256-${sha256(Buffer.from(`${canonicalJson(content)}\n`))}`, 'Offline-core registry hash changed.')
  assert(
    manifest.registryId === authority.registryId
      && manifest.registryVersion === authority.registryVersion
      && fixtureHash === authority.fixtureHash,
    'Offline-core registry is outside the approved root authority.',
  )
  assert(manifest.totals.icons === expectedMaterialIcons + expectedTwemojiIcons, 'Offline-core icon total changed.')
  assert(manifest.totals.assets === expectedMaterialIcons * 3 + expectedTwemojiIcons, 'Offline-core asset total changed.')
  assert(manifest.totals.routingFiles === 1 && manifest.totals.publicFiles === manifest.shards.length + 2, 'Offline-core public totals changed.')
  const expectedPaths = [
    'registry.v1.json',
    path.basename(manifest.search.routing.path),
    ...manifest.shards.map((descriptor) => path.basename(descriptor.path)),
  ].sort()
  const actualPaths = (await readdir(publicRoot)).sort()
  assert(sameValues(actualPaths, expectedPaths), 'Offline-core public file closure changed.')
  if (!overrides.manifestBytes) {
    const publicManifest = await readFile(path.join(publicRoot, 'registry.v1.json'))
    assert(Buffer.compare(publicManifest, manifestBytes) === 0, 'Fixture and public offline-core registries differ.')
  }
  let icons = 0
  let assets = 0
  const indexShards = []
  const assetReferences = new Set()
  const registeredAssets = new Set()
  for (const descriptor of manifest.shards) {
    const bytes = await readFile(path.join(publicRoot, path.basename(descriptor.path)))
    assert(bytes.byteLength === descriptor.byteLength && sha256(bytes) === descriptor.sha256, `Offline-core shard bytes changed: ${descriptor.id}.`)
    assert(bytes.byteLength <= manifest.limits.maxShardBytes, `Offline-core shard exceeds limit: ${descriptor.id}.`)
    const shard = JSON.parse(bytes)
    assert(shard.shardId === descriptor.id && shard.kind === descriptor.kind && shard.provider === descriptor.provider, `Offline-core shard identity changed: ${descriptor.id}.`)
    assert(shard.records.length === descriptor.recordCount, `Offline-core shard record count changed: ${descriptor.id}.`)
    if (shard.kind === 'index') {
      icons += shard.records.length
      indexShards.push(shard)
      for (const record of shard.records) {
        for (const variant of record.variants) {
          assert(!assetReferences.has(variant.asset.assetKey), `Duplicate offline-core asset reference: ${variant.asset.assetKey}.`)
          assetReferences.add(variant.asset.assetKey)
        }
      }
    } else {
      for (const record of shard.records) {
        for (const asset of record.assets) {
          const rawBytes = Buffer.from(asset.rawSvg)
          assert(rawBytes.byteLength === asset.byteLength && sha256(rawBytes) === asset.sha256, `Offline-core asset changed: ${asset.assetKey}.`)
          assert(!registeredAssets.has(asset.assetKey), `Duplicate offline-core registered asset: ${asset.assetKey}.`)
          registeredAssets.add(asset.assetKey)
          assets += 1
        }
      }
    }
  }
  assert(icons === manifest.totals.icons && assets === manifest.totals.assets, 'Offline-core shard totals changed.')
  assert(
    sameValues([...assetReferences].sort(), [...registeredAssets].sort()),
    'Offline-core index references and registered assets do not form one exact bidirectional closure.',
  )

  const routeBytes = await readFile(path.join(publicRoot, path.basename(manifest.search.routing.path)))
  assert(
    routeBytes.byteLength === manifest.search.routing.byteLength
    && sha256(routeBytes) === manifest.search.routing.sha256
    && routeBytes.byteLength <= manifest.limits.maxShardBytes,
    'Offline-core search routing bytes changed.',
  )
  const routes = JSON.parse(routeBytes)
  indexShards.sort((left, right) => left.shardId.localeCompare(right.shardId))
  const indexShardIds = indexShards.map((shard) => shard.shardId)
  assert(sameValues(routes.indexShardIds, indexShardIds), 'Offline-core search routing index closure changed.')
  assert(routes.defaultShardIds.length === 2 && routes.defaultShardIds.every((id) => indexShardIds.includes(id)), 'Offline-core default search route changed.')
  const bitWidth = Math.ceil(indexShardIds.length / 4)
  for (const [index, shard] of indexShards.entries()) {
    const expectedBit = 1n << BigInt(index)
    for (const record of shard.records) {
      for (const value of searchableValues(record)) {
        for (const gram of searchNgrams(value)) {
          const bits = routes.grams[gram]
          assert(typeof bits === 'string' && bits.length === bitWidth, `Offline-core search gram is missing: ${gram}.`)
          assert((BigInt(`0x${bits}`) & expectedBit) !== 0n, `Offline-core search route has a false negative: ${gram} / ${shard.shardId}.`)
        }
      }
    }
  }

  const evidenceFiles = overrides.evidenceFiles
  const fixtureRoot = path.join(root, 'fixtures', 'source-icons')
  const evidenceEntries = [
    manifest.notices.notice,
    ...manifest.notices.licenses,
    manifest.collections.find((collection) => collection.provider === 'twemoji')?.naming?.evidence,
  ].filter(Boolean)
  for (const evidence of evidenceEntries) {
    const bytes = evidenceFiles?.get(evidence.relativePath)
      ?? await readFile(path.join(fixtureRoot, evidence.relativePath))
    assert(
      bytes.byteLength === evidence.byteLength && sha256(bytes) === evidence.sha256,
      `Offline-core versioned evidence changed: ${evidence.relativePath}.`,
    )
  }
  return manifest
}

if (checkOnly) {
  const manifest = await verifyCommittedOutput()
  console.log(JSON.stringify({ status: 'passed', fixtureHash: manifest.fixtureHash, ...manifest.totals }, null, 2))
} else {
  await generate()
}
