import { createHash } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'

const root = process.cwd()
const distRoot = path.join(root, 'dist')
const pages = [
  { path: 'privacy.html', heading: 'Privacy', marker: 'Files stay in your browser' },
  { path: 'notices.html', heading: 'Third-party notices', marker: 'Complete license text' },
  { path: 'sources.html', heading: 'Specification sources', marker: '2026-07-18' },
  { path: 'integration.html', heading: 'Integration help', marker: 'manifest-icons.fragment.json' },
]
const releaseStatusLabel = 'Web technical preview'
const releaseBoundaryMarker = 'Public MVP certification remains incomplete'

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
}

function sameValues(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

async function mustRead(relativePath) {
  try {
    return await readFile(path.join(distRoot, relativePath), 'utf8')
  } catch {
    throw new Error(`Production build is missing ${relativePath}.`)
  }
}

async function verifyVersionedFile(relativePath, expected) {
  const bytes = await readFile(path.join(root, relativePath))
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  if (bytes.byteLength !== expected.byteLength || sha256 !== expected.sha256) {
    throw new Error(`${relativePath} does not match its versioned byte length and SHA-256.`)
  }
  return bytes
}

for (const page of pages) {
  const html = await mustRead(page.path)
  for (const required of [
    '<!doctype html>',
    '<html lang="en">',
    '<meta name="viewport"',
    '<link rel="stylesheet" href="/public-info.css">',
    `<h1>${page.heading}</h1>`,
    page.marker,
    releaseStatusLabel,
  ]) {
    if (!html.includes(required)) throw new Error(`${page.path} is missing ${required}.`)
  }
  if (/<script\b/i.test(html) || /<(?:form|iframe|object|embed)\b/i.test(html)) {
    throw new Error(`${page.path} contains an unnecessary active or embedded element.`)
  }
  for (const match of html.matchAll(/href="(\/[^"]+)"/g)) {
    const target = match[1].replace(/^\//, '') || 'index.html'
    if (/^(?:https?:)?\/\//.test(match[1]) || match[1].startsWith('/#')) continue
    await stat(path.join(distRoot, target)).catch(() => {
      throw new Error(`${page.path} links to missing local target ${match[1]}.`)
    })
  }
}

const plan = await readFile(path.join(root, 'PLAN.md'), 'utf8')
for (const contract of [
  '| MVP 完整性 | Android、iOS、Web 必须一起达到公共 MVP；单平台只能称技术预览 |',
  '只有 Slice 0–5 全部通过，才能称公共 MVP。',
  '当前线上 Web 仅为 **Web technical preview / limited release**',
]) {
  if (!plan.includes(contract)) throw new Error(`PLAN.md is missing the frozen release contract: ${contract}`)
}
const definitionOfDone = plan.match(/### 17\.1 公共 MVP\s*\n([\s\S]*?)\n### 17\.2 /)?.[1]
if (!definitionOfDone) throw new Error('PLAN.md must contain bounded public MVP Definition of Done status.')
const checklist = [...definitionOfDone.matchAll(/^- \[([ x])\] (.+)$/gm)]
const stillOpen = [
  'Android、iOS、Web 同时通过资产合同与真实项目验证。',
  'iOS Any 及显式启用的 Dark/Tinted 通过当前 Xcode。',
  '支持矩阵中的全部浏览器可完整离线导出默认三目标。',
  '桌面 3 分钟任务、性能、移动功能和 WCAG 2.2 AA 有证据。',
]
if (
  checklist.length !== 14
  || checklist.filter(([, status]) => status === 'x').length !== 10
  || JSON.stringify(checklist.filter(([, status]) => status === ' ').map(([, , text]) => text)) !== JSON.stringify(stillOpen)
  || !definitionOfDone.includes('不代表当前 Git 可见源码已获得 candidate-bound 认证')
) {
  throw new Error('PLAN.md public MVP Definition of Done is not reconciled to durable historical evidence and current blockers.')
}

const taskLedger = await readFile(path.join(root, 'tasks', 'todo.md'), 'utf8')
if (taskLedger.includes('可正式使用的 Web MVP')) {
  throw new Error('Task ledger must not describe the current Web deployment as a completed Web MVP.')
}
for (const marker of [
  'Web technical preview / limited release',
  '旧候选与 runtime cache 都不作为当前源码证明',
]) {
  if (!taskLedger.includes(marker)) throw new Error(`Task ledger is missing release-status marker: ${marker}`)
}

const shellHtml = await mustRead('index.html')
if (!shellHtml.includes(releaseStatusLabel)) {
  throw new Error('Production workbench metadata must identify the Web technical preview.')
}
const entryMatch = shellHtml.match(/<script[^>]+src="\/(assets\/[^"?]+\.js)"/)
if (!entryMatch) throw new Error('Production workbench is missing its fingerprinted entry bundle.')
const entryBundle = await mustRead(entryMatch[1])
for (const marker of [
  releaseStatusLabel,
  'limited release',
  releaseBoundaryMarker,
  'Xcode',
  'physical iOS Safari',
  'human',
  'target-hardware',
]) {
  if (!entryBundle.includes(marker)) throw new Error(`Production workbench is missing release-boundary marker: ${marker}`)
}

const privacyHtml = await mustRead('privacy.html')
if (privacyHtml.includes('Public MVP workbench') || !privacyHtml.includes(releaseBoundaryMarker)) {
  throw new Error('Privacy page must distinguish the live Web preview from completed public MVP certification.')
}
const integrationStatusHtml = await mustRead('integration.html')
for (const marker of [releaseBoundaryMarker, 'physical iOS Safari', 'human', 'target-hardware']) {
  if (!integrationStatusHtml.includes(marker)) {
    throw new Error(`Integration page is missing public MVP boundary marker: ${marker}`)
  }
}

const packageLock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'))
const packageMetadata = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
const updateMetadata = JSON.parse(await mustRead('update.json'))
if (
  Object.keys(updateMetadata).sort().join(',') !== 'severity,version'
  || updateMetadata.version !== packageMetadata.version
  || updateMetadata.severity !== 'normal'
) {
  throw new Error('update.json must contain only the current package version and normal severity.')
}
const notices = await mustRead('third-party-notices.txt')
const expectedPackages = [
  'react',
  'react-dom',
  'scheduler',
  'zod',
  'fflate',
  'opentype.js',
  'pathkit-wasm',
  'idb',
  'workbox-core',
  'workbox-routing',
  'workbox-cacheable-response',
  'workbox-expiration',
  'workbox-strategies',
  'workbox-precaching',
  'workbox-window',
  'vite-plugin-pwa',
]
for (const packageName of expectedPackages) {
  const version = packageLock.packages?.[`node_modules/${packageName}`]?.version
  if (!version || !notices.includes(`PACKAGE: ${packageName} ${version}`)) {
    throw new Error(`Public notice is missing locked package ${packageName}.`)
  }
}
if (!notices.includes('PACKAGE: pathkit-wasm 1.0.0\nROLE: Skia PathOps filled-region bounds\nLICENSE: BSD-3-Clause')) {
  throw new Error('Public notice must identify PathKit 1.0.0 and its BSD-3-Clause license.')
}

const noticesHtml = await mustRead('notices.html')
for (const [label, packageName] of [
  ['React / React DOM', 'react'],
  ['Scheduler', 'scheduler'],
  ['Zod', 'zod'],
  ['fflate', 'fflate'],
  ['opentype.js', 'opentype.js'],
  ['PathKit', 'pathkit-wasm'],
  ['idb', 'idb'],
  ['Workbox modules', 'workbox-core'],
  ['vite-plugin-pwa', 'vite-plugin-pwa'],
]) {
  const version = packageLock.packages?.[`node_modules/${packageName}`]?.version
  if (!noticesHtml.includes(`<td>${label}</td><td>${version}</td>`)) {
    throw new Error(`Readable notice table is missing ${label} ${version}.`)
  }
}
if (!noticesHtml.includes('<td>PathKit</td><td>1.0.0</td><td>Skia PathOps filled-region bounds</td><td>BSD-3-Clause</td>')) {
  throw new Error('Readable notice table must identify the shipped PathKit role and BSD-3-Clause license.')
}

const fontRegistry = JSON.parse(await readFile(
  path.join(root, 'fixtures', 'source-text', 'font-registry.v1.json'),
  'utf8',
))
for (const font of fontRegistry.fonts) {
  if (!notices.includes(font.family)) throw new Error(`Public notice is missing font ${font.family}.`)
  const licensePath = path.join('fixtures', 'source-text', font.license.licensePath)
  const licenseBytes = await verifyVersionedFile(licensePath, font.license)
  if (!notices.includes(licenseBytes.toString('utf8').trim())) {
    throw new Error(`Public notice does not reproduce ${font.license.licensePath}.`)
  }
}
const fontNoticeBytes = await verifyVersionedFile(
  path.join('fixtures', 'source-text', fontRegistry.notice.path),
  fontRegistry.notice,
)
if (!notices.includes(fontNoticeBytes.toString('utf8').trim())) {
  throw new Error('Public notice does not reproduce the built-in font notice.')
}

const sourceExampleRegistry = JSON.parse(await readFile(
  path.join(root, 'fixtures', 'source-examples', 'source-examples.v1.json'),
  'utf8',
))
const sourceExampleNotice = await verifyVersionedFile(
  path.join('fixtures', 'source-examples', sourceExampleRegistry.licenseNotice.path),
  sourceExampleRegistry.licenseNotice,
)
if (!notices.includes(sourceExampleNotice.toString('utf8').trim())) {
  throw new Error('Public notice does not reproduce the source-example notice.')
}
for (const sampleName of ['Orbit', 'Spark', 'Brackets']) {
  if (!notices.includes(sampleName)) throw new Error(`Public notice is missing source example ${sampleName}.`)
}

const sourceIconFixtureBytes = await readFile(path.join(root, 'fixtures', 'source-icons', 'registry.v1.json'))
const sourceIconAuthority = JSON.parse(await readFile(path.join(root, 'fixtures', 'source-icons', 'authority.v1.json')))
const sourceIconPublicBytes = await readFile(path.join(root, 'public', 'catalog', 'offline-core', 'registry.v1.json'))
const sourceIconDistBytes = await readFile(path.join(distRoot, 'catalog', 'offline-core', 'registry.v1.json'))
if (
  Buffer.compare(sourceIconFixtureBytes, sourceIconPublicBytes) !== 0
  || Buffer.compare(sourceIconFixtureBytes, sourceIconDistBytes) !== 0
) {
  throw new Error('Offline source-icon fixture, public registry, and production registry must be byte-identical.')
}
const sourceIconRegistry = JSON.parse(sourceIconFixtureBytes)
const { fixtureHash: sourceIconFixtureHash, ...sourceIconRegistryContent } = sourceIconRegistry
const actualSourceIconFixtureHash = `sha256-${sha256(Buffer.from(`${canonicalJson(sourceIconRegistryContent)}\n`))}`
if (sourceIconFixtureHash !== actualSourceIconFixtureHash) {
  throw new Error('Offline source-icon registry hash does not match its canonical versioned content.')
}
if (
  sourceIconRegistry.registryId !== sourceIconAuthority.registryId
  || sourceIconRegistry.registryVersion !== sourceIconAuthority.registryVersion
  || sourceIconFixtureHash !== sourceIconAuthority.fixtureHash
) {
  throw new Error('Offline source-icon registry is outside the approved root authority.')
}
const expectedSourceIconFiles = [
  'registry.v1.json',
  path.basename(sourceIconRegistry.search.routing.path),
  ...sourceIconRegistry.shards.map((descriptor) => path.basename(descriptor.path)),
].sort()
const actualSourceIconFiles = (await readdir(path.join(distRoot, 'catalog', 'offline-core'))).sort()
if (!sameValues(actualSourceIconFiles, expectedSourceIconFiles)) {
  throw new Error('Production offline source-icon file closure does not match the versioned registry.')
}

let sourceIconCount = 0
let sourceIconAssetCount = 0
let sourceIconAssetProbe
const sourceIconAssetReferences = new Set()
const sourceIconRegisteredAssets = new Set()
for (const descriptor of sourceIconRegistry.shards) {
  const relativePath = path.join('catalog', 'offline-core', path.basename(descriptor.path))
  const bytes = await readFile(path.join(distRoot, relativePath))
  if (
    bytes.byteLength !== descriptor.byteLength
    || sha256(bytes) !== descriptor.sha256
    || bytes.byteLength > sourceIconRegistry.limits.maxShardBytes
  ) {
    throw new Error(`Production offline source-icon shard failed integrity or size verification: ${descriptor.id}.`)
  }
  const shard = JSON.parse(bytes)
  if (
    shard.shardId !== descriptor.id
    || shard.kind !== descriptor.kind
    || shard.provider !== descriptor.provider
    || shard.records.length !== descriptor.recordCount
  ) {
    throw new Error(`Production offline source-icon shard identity changed: ${descriptor.id}.`)
  }
  if (shard.kind === 'index') {
    sourceIconCount += shard.records.length
    for (const record of shard.records) {
      for (const variant of record.variants) {
        if (sourceIconAssetReferences.has(variant.asset.assetKey)) {
          throw new Error(`Production offline source-icon asset reference is duplicated: ${variant.asset.assetKey}.`)
        }
        sourceIconAssetReferences.add(variant.asset.assetKey)
      }
    }
  } else {
    let descriptorAssetCount = 0
    for (const record of shard.records) {
      for (const asset of record.assets) {
        const rawBytes = Buffer.from(asset.rawSvg)
        if (rawBytes.byteLength !== asset.byteLength || sha256(rawBytes) !== asset.sha256) {
          throw new Error(`Production offline source-icon asset changed: ${asset.assetKey}.`)
        }
        if (sourceIconRegisteredAssets.has(asset.assetKey)) {
          throw new Error(`Production offline source-icon asset is duplicated: ${asset.assetKey}.`)
        }
        sourceIconRegisteredAssets.add(asset.assetKey)
        sourceIconAssetProbe ??= asset
        descriptorAssetCount += 1
      }
    }
    if (descriptorAssetCount !== descriptor.assetCount) {
      throw new Error(`Production offline source-icon asset count changed: ${descriptor.id}.`)
    }
    sourceIconAssetCount += descriptorAssetCount
  }
}
if (!sameValues([...sourceIconAssetReferences].sort(), [...sourceIconRegisteredAssets].sort())) {
  throw new Error('Production offline source-icon index and asset shards do not form an exact bidirectional closure.')
}

const sourceIconRoutingBytes = await readFile(path.join(
  distRoot,
  'catalog',
  'offline-core',
  path.basename(sourceIconRegistry.search.routing.path),
))
if (
  sourceIconRoutingBytes.byteLength !== sourceIconRegistry.search.routing.byteLength
  || sha256(sourceIconRoutingBytes) !== sourceIconRegistry.search.routing.sha256
  || sourceIconRoutingBytes.byteLength > sourceIconRegistry.limits.maxShardBytes
) {
  throw new Error('Production offline source-icon search routing failed integrity or size verification.')
}
if (
  sourceIconCount !== sourceIconRegistry.totals.icons
  || sourceIconAssetCount !== sourceIconRegistry.totals.assets
) {
  throw new Error('Production offline source-icon totals do not match the versioned registry.')
}

const sourceIconEvidence = [sourceIconRegistry.notices.notice, ...sourceIconRegistry.notices.licenses]
for (const evidence of sourceIconEvidence) {
  const evidenceBytes = await verifyVersionedFile(
    path.join('fixtures', 'source-icons', evidence.relativePath),
    evidence,
  )
  if (!notices.includes(evidenceBytes.toString('utf8').trim())) {
    throw new Error(`Public notice does not reproduce offline source-icon evidence ${evidence.relativePath}.`)
  }
}
const twemojiCollection = sourceIconRegistry.collections.find((collection) => collection.provider === 'twemoji')
if (!twemojiCollection?.naming) throw new Error('Offline Twemoji collection is missing its versioned Unicode naming source.')
await verifyVersionedFile(
  path.join('fixtures', 'source-icons', twemojiCollection.naming.evidence.relativePath),
  twemojiCollection.naming.evidence,
)

const integrationContract = JSON.parse(await readFile(
  path.join(root, 'fixtures', 'public-info', 'integration-copy.v1.json'),
  'utf8',
))
const integrationHtml = await mustRead('integration.html')
const integrationText = integrationHtml
  .replace(/<[^>]+>/g, ' ')
  .replaceAll('&amp;', '&')
  .replaceAll('&quot;', '"')
  .replace(/\s+/g, ' ')
for (const [platform, phrases] of Object.entries(integrationContract.platforms)) {
  for (const phrase of phrases) {
    if (!integrationText.includes(phrase)) {
      throw new Error(`Integration page is missing ${platform} contract phrase: ${phrase}`)
    }
  }
}

const sourcesHtml = await mustRead('sources.html')
for (const fixturePath of [
  'fixtures/platform-specs/android-launcher.v1.json',
  'fixtures/platform-specs/ios-appicon.v1.json',
  'fixtures/platform-specs/web-pwa-icons.v1.json',
]) {
  const fixture = JSON.parse(await readFile(path.join(root, fixturePath), 'utf8'))
  if (!sourcesHtml.includes(fixture.checkedAt)) {
    throw new Error(`Specification page is missing ${fixturePath} checkedAt.`)
  }
  for (const source of fixture.sources) {
    if (!sourcesHtml.includes(source.sourceUrl)) {
      throw new Error(`Specification page is missing ${source.sourceId}.`)
    }
  }
}

const headers = await mustRead('_headers')
for (const directive of [
  "Content-Security-Policy: default-src 'self'",
  'X-Content-Type-Options: nosniff',
  'Referrer-Policy: no-referrer',
  "frame-ancestors 'none'",
  'Permissions-Policy:',
]) {
  if (!headers.includes(directive)) throw new Error(`Cloudflare Pages headers are missing ${directive}.`)
}
if (!headers.includes('/update.json\n  Cache-Control: no-store')) {
  throw new Error('Cloudflare Pages headers must prevent update metadata caching.')
}
if (!headers.includes("script-src 'self' 'wasm-unsafe-eval'")) {
  throw new Error('Cloudflare Pages CSP must allow same-origin WebAssembly compilation.')
}

const serviceWorker = await mustRead('sw.js')
if (serviceWorker.includes('update.json')) {
  throw new Error('Service Worker must not precache or runtime-cache update.json.')
}
for (const publicPath of pages.map((page) => page.path).concat(['public-info.css', 'third-party-notices.txt'])) {
  if (!serviceWorker.includes(`url:"${publicPath}"`)) {
    throw new Error(`Service Worker precache is missing ${publicPath}.`)
  }
}
for (const publicPath of expectedSourceIconFiles.map((filename) => `catalog/offline-core/${filename}`)) {
  if (!serviceWorker.includes(`url:"${publicPath}"`)) {
    throw new Error(`Service Worker precache is missing offline source-icon file ${publicPath}.`)
  }
}
if (!sourceIconAssetProbe || entryBundle.includes(sourceIconAssetProbe.sha256)) {
  throw new Error('Offline source-icon artwork must ship as catalog data instead of being embedded in the initial JavaScript bundle.')
}

const distWasmPaths = (await readdir(distRoot, { recursive: true }))
  .filter((relativePath) => relativePath.endsWith('.wasm'))
  .sort()
if (distWasmPaths.length !== 1 || !path.basename(distWasmPaths[0]).startsWith('pathkit-')) {
  throw new Error(`Production build must contain exactly one fingerprinted PathKit WASM; found ${distWasmPaths.join(', ') || 'none'}.`)
}
const pathKitPackage = packageLock.packages?.['node_modules/pathkit-wasm']
if (!pathKitPackage || pathKitPackage.version !== '1.0.0') {
  throw new Error('pathkit-wasm must remain locked to 1.0.0.')
}
const sourcePathKitWasm = await readFile(path.join(root, 'node_modules', 'pathkit-wasm', 'bin', 'pathkit.wasm'))
const distPathKitWasm = await readFile(path.join(distRoot, distWasmPaths[0]))
const sourcePathKitSha256 = createHash('sha256').update(sourcePathKitWasm).digest('hex')
const distPathKitSha256 = createHash('sha256').update(distPathKitWasm).digest('hex')
if (
  distPathKitWasm.byteLength !== sourcePathKitWasm.byteLength
  || distPathKitSha256 !== sourcePathKitSha256
) {
  throw new Error('Production PathKit WASM does not match the locked installed package bytes.')
}
const pathKitWasmUrl = distWasmPaths[0].split(path.sep).join('/')
if (!serviceWorker.includes(`url:"${pathKitWasmUrl}"`)) {
  throw new Error(`Service Worker precache is missing ${pathKitWasmUrl}.`)
}

console.log(JSON.stringify({
  status: 'passed',
  pages: pages.map((page) => `/${page.path}`),
  packages: expectedPackages.length,
  fonts: fontRegistry.fonts.length,
  sourceExamples: 3,
  sourceIcons: {
    fixtureHash: sourceIconFixtureHash,
    icons: sourceIconCount,
    assets: sourceIconAssetCount,
    files: expectedSourceIconFiles.length,
    precached: true,
    initialJavaScriptArtwork: false,
  },
  pathKitWasm: {
    url: `/${pathKitWasmUrl}`,
    bytes: distPathKitWasm.byteLength,
    sha256: distPathKitSha256,
    precached: true,
  },
  cloudflareHeaders: 'present in production artifact; online enforcement still requires deployment',
}, null, 2))
