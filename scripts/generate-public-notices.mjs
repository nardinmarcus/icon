import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const root = process.cwd()
const packageLock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'))
const publicRoot = path.join(root, 'public')

const shippedPackages = [
  { name: 'react', role: 'runtime UI' },
  { name: 'react-dom', role: 'runtime UI' },
  { name: 'scheduler', role: 'React runtime scheduling' },
  { name: 'zod', role: 'runtime fixture validation' },
  { name: 'fflate', role: 'runtime ZIP and DEFLATE support' },
  { name: 'opentype.js', role: 'built-in font parsing and glyph outlines' },
  { name: 'pathkit-wasm', role: 'Skia PathOps filled-region bounds' },
  { name: 'unicode-segmenter', role: 'Unicode 17 UAX #29 grapheme segmentation' },
  { name: 'idb', role: 'transitive IndexedDB helper embedded by Workbox expiration' },
  { name: 'workbox-core', role: 'generated Service Worker runtime' },
  { name: 'workbox-routing', role: 'generated Service Worker routing' },
  { name: 'workbox-cacheable-response', role: 'generated font-cache response validation' },
  { name: 'workbox-expiration', role: 'generated font-cache expiration' },
  { name: 'workbox-strategies', role: 'generated font-cache strategy' },
  { name: 'workbox-precaching', role: 'generated app-shell precaching' },
  { name: 'workbox-window', role: 'runtime Service Worker update handoff' },
  { name: 'vite-plugin-pwa', role: 'Service Worker code generation' },
]

async function packageNotice({ name, role }) {
  const packageRoot = path.join(root, 'node_modules', name)
  const packageJson = JSON.parse(await readFile(path.join(packageRoot, 'package.json'), 'utf8'))
  const locked = packageLock.packages?.[`node_modules/${name}`]
  if (!locked || locked.version !== packageJson.version) {
    throw new Error(`Installed ${name} does not match package-lock.json.`)
  }
  const licenseFile = (await readdir(packageRoot))
    .filter((entry) => /^licen[cs]e(?:\.|$)/i.test(entry))
    .sort()[0]
  if (!licenseFile) throw new Error(`${name} does not provide a license file.`)
  const license = await readFile(path.join(packageRoot, licenseFile), 'utf8')
  return [
    `PACKAGE: ${name} ${packageJson.version}`,
    `ROLE: ${role}`,
    `LICENSE: ${packageJson.license ?? 'See reproduced license text'}`,
    '',
    license.trim(),
  ].join('\n')
}

const packageNotices = []
for (const entry of shippedPackages) packageNotices.push(await packageNotice(entry))

const fontLicenseRoot = path.join(root, 'fixtures', 'source-text', 'licenses')
const fontLicenseFiles = (await readdir(fontLicenseRoot))
  .filter((entry) => entry.endsWith('.txt'))
  .sort()
const fontLicenses = []
for (const filename of fontLicenseFiles) {
  fontLicenses.push([
    `FONT LICENSE FILE: ${filename}`,
    '',
    (await readFile(path.join(fontLicenseRoot, filename), 'utf8')).trim(),
  ].join('\n'))
}

const sourceExampleNotice = await readFile(
  path.join(root, 'fixtures', 'source-examples', 'NOTICE.md'),
  'utf8',
)
const codecRoot = path.join(root, 'public', 'codecs', 'libwebp-1.6.0')
const codecCopying = (await readFile(path.join(codecRoot, 'COPYING'), 'utf8')).trim()
const codecPatents = (await readFile(path.join(codecRoot, 'PATENTS'), 'utf8')).trim()
const codecNotice = [
  'REPO-OWNED WEBP ENCODER CODEC: libwebp 1.6.0 (encoder-only WASM build)',
  'ROLE: Extras Bundle lossless WebP encoding',
  'LICENSE: BSD-3-Clause; Google additional IP Rights Grant (PATENTS) included below.',
  'UPSTREAM: https://storage.googleapis.com/downloads.webmproject.org/releases/webp/libwebp-1.6.0.tar.gz',
  'LICENSE FILE: libwebp COPYING',
  '',
  codecCopying,
  '',
  'LICENSE FILE: libwebp PATENTS',
  '',
  codecPatents,
].join('\n')
const fontNotice = await readFile(
  path.join(root, 'fixtures', 'source-text', 'NOTICE.md'),
  'utf8',
)
const sourceIconNotice = await readFile(
  path.join(root, 'fixtures', 'source-icons', 'NOTICE.md'),
  'utf8',
)
const openSourceIconNotice = await readFile(
  path.join(root, 'fixtures', 'source-icons', 'open-source-NOTICE.md'),
  'utf8',
)
const sourceIconLicenseFiles = [
  'heroicons-2.2.0-MIT.txt',
  'lucide-1.27.0-ISC-MIT.txt',
  'material-symbols-Apache-2.0.txt',
  'phosphor-icons-2.1.1-MIT.txt',
  'tabler-icons-3.45.0-MIT.txt',
  'twemoji-MIT.txt',
  'twemoji-CC-BY-4.0.txt',
  'unicode-data-Unicode-3.0.txt',
]
const sourceIconLicenses = []
for (const filename of sourceIconLicenseFiles) {
  sourceIconLicenses.push([
    `SOURCE ICON LICENSE FILE: ${filename}`,
    '',
    (await readFile(path.join(root, 'fixtures', 'source-icons', 'licenses', filename), 'utf8')).trim(),
  ].join('\n'))
}

const separator = `\n\n${'='.repeat(80)}\n\n`
const notice = [
  'ICON THIRD-PARTY NOTICES',
  '',
  'Generated deterministically from package-lock.json, installed package license files,',
  'and versioned asset notices. The Icon project itself is private and does not grant',
  'a general public source-code license through this notice.',
  '',
  packageNotices.join(separator),
  separator,
  codecNotice,
  separator,
  'SOURCE EXAMPLE ASSETS',
  '',
  sourceExampleNotice.trim(),
  separator,
  'BUILT-IN FONT INVENTORY',
  '',
  fontNotice.trim(),
  separator,
  fontLicenses.join(separator),
  separator,
  'OFFLINE SOURCE ICON CATALOGS',
  '',
  sourceIconNotice.trim(),
  separator,
  'PINNED OPEN-SOURCE ICON CATALOGS',
  '',
  openSourceIconNotice.trim(),
  separator,
  sourceIconLicenses.join(separator),
  '',
].join('\n')

await mkdir(publicRoot, { recursive: true })
await writeFile(path.join(publicRoot, 'third-party-notices.txt'), notice)
