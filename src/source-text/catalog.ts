import { parse, type Font } from 'opentype.js/dist/opentype.mjs'
import { z } from 'zod'
import registryData from '../../fixtures/source-text/font-registry.v2.json'
import rendererData from '../../fixtures/source-text/renderer.v1.json'
import noticeMarkdown from '../../fixtures/source-text/NOTICE.md?raw'
import abeezeeLicense from '../../fixtures/source-text/licenses/abeezee-OFL.txt?raw'
import antonLicense from '../../fixtures/source-text/licenses/anton-OFL.txt?raw'
import bungeeLicense from '../../fixtures/source-text/licenses/bungee-OFL.txt?raw'
import crimsonTextLicense from '../../fixtures/source-text/licenses/crimson-text-OFL.txt?raw'
import dmSerifDisplayLicense from '../../fixtures/source-text/licenses/dm-serif-display-OFL.txt?raw'
import pacificoLicense from '../../fixtures/source-text/licenses/pacifico-OFL.txt?raw'
import pressStart2pLicense from '../../fixtures/source-text/licenses/press-start-2p-OFL.txt?raw'
import righteousLicense from '../../fixtures/source-text/licenses/righteous-OFL.txt?raw'
import rubikMonoOneLicense from '../../fixtures/source-text/licenses/rubik-mono-one-OFL.txt?raw'
import sairaStencilOneLicense from '../../fixtures/source-text/licenses/saira-stencil-one-OFL.txt?raw'
import spaceMonoLicense from '../../fixtures/source-text/licenses/space-mono-OFL.txt?raw'
import unifrakturcookLicense from '../../fixtures/source-text/licenses/unifrakturcook-OFL.txt?raw'
import notoSansScLicense from '../../fixtures/source-text/licenses/noto-sans-sc-OFL.txt?raw'
import notoSansScBoldLicense from '../../fixtures/source-text/licenses/noto-sans-sc-bold-OFL.txt?raw'
import notoSansKrLicense from '../../fixtures/source-text/licenses/noto-sans-kr-OFL.txt?raw'
import zcoolKuaileLicense from '../../fixtures/source-text/licenses/zcool-kuaile-OFL.txt?raw'
import dotgothic16License from '../../fixtures/source-text/licenses/dotgothic16-OFL.txt?raw'
import abeezeeUrl from '../../fixtures/source-text/fonts/abeezee-regular.ttf?url'
import antonUrl from '../../fixtures/source-text/fonts/anton-regular.ttf?url'
import bungeeUrl from '../../fixtures/source-text/fonts/bungee-regular.ttf?url'
import crimsonTextUrl from '../../fixtures/source-text/fonts/crimson-text-regular.ttf?url'
import dmSerifDisplayUrl from '../../fixtures/source-text/fonts/dm-serif-display-regular.ttf?url'
import pacificoUrl from '../../fixtures/source-text/fonts/pacifico-regular.ttf?url'
import pressStart2pUrl from '../../fixtures/source-text/fonts/press-start-2p-regular.ttf?url'
import righteousUrl from '../../fixtures/source-text/fonts/righteous-regular.ttf?url'
import rubikMonoOneUrl from '../../fixtures/source-text/fonts/rubik-mono-one-regular.ttf?url'
import sairaStencilOneUrl from '../../fixtures/source-text/fonts/saira-stencil-one-regular.ttf?url'
import spaceMonoUrl from '../../fixtures/source-text/fonts/space-mono-regular.ttf?url'
import unifrakturcookUrl from '../../fixtures/source-text/fonts/unifrakturcook-bold.ttf?url'
import notoSansScUrl from '../../fixtures/source-text/fonts/noto-sans-sc-regular.ttf?url'
import notoSansScBoldUrl from '../../fixtures/source-text/fonts/noto-sans-sc-bold.ttf?url'
import notoSansKrUrl from '../../fixtures/source-text/fonts/noto-sans-kr-regular.ttf?url'
import zcoolKuaileUrl from '../../fixtures/source-text/fonts/zcool-kuaile-regular.ttf?url'
import dotgothic16Url from '../../fixtures/source-text/fonts/dotgothic16-regular.ttf?url'
import { IconError } from '../core/IconError'
import { deepFreeze } from '../core/freeze'
import { sha256Hex } from '../export/artifact'
import { cacheVerifiedFontAsset } from '../pwa/font-cache'

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/)
const fixtureHashSchema = z.string().regex(/^sha256-[a-f0-9]{64}$/)
const safeFontPathSchema = z.string().regex(/^fonts\/[a-z0-9-]+-(?:regular|bold)\.ttf$/)
const safeLicensePathSchema = z.string().regex(/^licenses\/[a-z0-9-]+-OFL\.txt$/)
const sourceCommitSchema = z.string().regex(/^[a-f0-9]{40}$/)

const coverageRangeSchema = z.object({
  start: z.number().int().min(0).max(0x10ffff),
  end: z.number().int().min(0).max(0x10ffff),
}).strict()

const derivationSchema = z.discriminatedUnion('method', [
  z.object({
    method: z.literal('verbatim'),
    sourceFontSha256: sha256Schema,
  }).strict(),
  z.object({
    method: z.literal('instance+subset'),
    instanceWeights: z.array(z.number().int().positive()).max(4),
    subsetTool: z.literal('pyftsubset'),
    subsetToolVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    governedUnicodesSha256: sha256Schema,
    sourceFontSha256: sha256Schema,
  }).strict(),
])

const referenceSchema = z.object({
  id: z.string().min(1),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  hash: fixtureHashSchema,
}).strict()

const fontSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  family: z.string().min(1).max(80),
  style: z.enum(['Regular', 'Bold']),
  version: z.string().min(1).max(40),
  versionString: z.string().min(1).max(160),
  postScriptName: z.string().regex(/^[A-Za-z0-9-]+$/),
  unitsPerEm: z.number().int().positive().max(16_384),
  assetPath: safeFontPathSchema,
  byteLength: z.number().int().positive().max(20 * 1024 * 1024),
  sha256: sha256Schema,
  sourceUrl: z.string().url(),
  sourceCommit: sourceCommitSchema,
  copyright: z.string().min(1).max(300),
  coverage: z.object({
    ranges: z.array(coverageRangeSchema).min(1),
    claims: z.array(z.object({
      script: z.literal('Han'),
      range: coverageRangeSchema,
      codePoints: z.number().int().positive(),
    }).strict()).max(4),
  }).strict(),
  derivation: derivationSchema,
  license: z.object({
    spdx: z.literal('OFL-1.1'),
    licensePath: safeLicensePathSchema,
    sourceUrl: z.string().url(),
    byteLength: z.number().int().positive().max(1024 * 1024),
    sha256: sha256Schema,
    reservedFontNames: z.array(z.string().min(1).max(80)).max(8),
  }).strict(),
}).strict()

const registrySchema = z.object({
  schemaVersion: z.literal(1),
  fixtureId: z.literal('source-text-fonts'),
  fixtureVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  fixtureHash: fixtureHashSchema,
  checkedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sourceRepository: z.literal('https://github.com/google/fonts'),
  rendererFixture: referenceSchema.extend({ id: z.literal('source-text-renderer') }).strict(),
  notice: z.object({
    path: z.literal('NOTICE.md'),
    byteLength: z.number().int().positive().max(1024 * 1024),
    sha256: sha256Schema,
  }).strict(),
  fonts: z.array(fontSchema).min(12),
}).strict().superRefine((registry, context) => {
  const ids = new Set<string>()
  const assets = new Set<string>()
  const licenses = new Set<string>()
  for (const [index, font] of registry.fonts.entries()) {
    const pinnedPrefix = `https://raw.githubusercontent.com/google/fonts/${font.sourceCommit}/`
    for (const [value, seen, field] of [
      [font.id, ids, 'id'],
      [font.assetPath, assets, 'assetPath'],
      [font.license.licensePath, licenses, 'licensePath'],
    ] as const) {
      if (seen.has(value)) context.addIssue({ code: 'custom', message: `Duplicate font ${field}: ${value}.`, path: ['fonts', index] })
      seen.add(value)
    }
    if (!font.sourceUrl.startsWith(pinnedPrefix)) {
      context.addIssue({ code: 'custom', message: `Font source is not pinned to sourceCommit: ${font.id}.`, path: ['fonts', index, 'sourceUrl'] })
    }
    if (!font.license.sourceUrl.startsWith(pinnedPrefix)) {
      context.addIssue({ code: 'custom', message: `License source is not pinned to sourceCommit: ${font.id}.`, path: ['fonts', index, 'license', 'sourceUrl'] })
    }
  }
})

const rendererSchema = z.object({
  schemaVersion: z.literal(1),
  fixtureId: z.literal('source-text-renderer'),
  fixtureVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  fixtureHash: fixtureHashSchema,
  canvas: z.object({
    width: z.literal(1024),
    height: z.literal(1024),
    colorSpace: z.literal('srgb'),
    padding: z.number().int().nonnegative(),
    fill: z.literal('#ffffffff'),
  }).strict(),
  layout: z.object({
    direction: z.literal('ltr'),
    kerning: z.literal(true),
    ligatures: z.literal(false),
    hinting: z.literal(false),
    letterSpacing: z.object({
      mode: z.literal('discrete-em'),
      unit: z.literal('em'),
      default: z.number(),
      values: z.array(z.number()).min(1),
    }).strict(),
  }).strict(),
  outline: z.object({
    coordinateDecimals: z.literal(4),
    fit: z.literal('visible-bounds-contain'),
    verticalAlignment: z.literal('visible-bounds-center'),
  }).strict(),
}).strict()

type Registry = z.infer<typeof registrySchema>
type RegisteredFont = Registry['fonts'][number]

export type SourceTextFontSummary = Readonly<{
  id: string
  family: string
  style: 'Regular' | 'Bold'
  version: string
  fingerprint: string
  byteLength: number
  copyright: string
  license: 'OFL-1.1'
}>

export type LoadedSourceTextFont = Readonly<{
  summary: SourceTextFontSummary
  font: Font
  bytes: Uint8Array
}>

export type SourceTextCatalogDependencies = Readonly<{
  loadFontBytes?: (url: string, summary: SourceTextFontSummary) => Promise<Uint8Array>
  textResources?: Readonly<Record<string, string>>
}>

export type SourceTextIntegrityResult = Readonly<{
  fixtureId: string
  expectedHash: string
  actualHash: string
  valid: boolean
  issues: readonly string[]
}>

const fontUrls = deepFreeze<Readonly<Record<string, string>>>({
  'fonts/abeezee-regular.ttf': abeezeeUrl,
  'fonts/anton-regular.ttf': antonUrl,
  'fonts/bungee-regular.ttf': bungeeUrl,
  'fonts/crimson-text-regular.ttf': crimsonTextUrl,
  'fonts/dm-serif-display-regular.ttf': dmSerifDisplayUrl,
  'fonts/pacifico-regular.ttf': pacificoUrl,
  'fonts/press-start-2p-regular.ttf': pressStart2pUrl,
  'fonts/space-mono-regular.ttf': spaceMonoUrl,
  'fonts/unifrakturcook-bold.ttf': unifrakturcookUrl,
  'fonts/righteous-regular.ttf': righteousUrl,
  'fonts/saira-stencil-one-regular.ttf': sairaStencilOneUrl,
  'fonts/rubik-mono-one-regular.ttf': rubikMonoOneUrl,
  'fonts/noto-sans-sc-regular.ttf': notoSansScUrl,
  'fonts/noto-sans-sc-bold.ttf': notoSansScBoldUrl,
  'fonts/noto-sans-kr-regular.ttf': notoSansKrUrl,
  'fonts/zcool-kuaile-regular.ttf': zcoolKuaileUrl,
  'fonts/dotgothic16-regular.ttf': dotgothic16Url,
})

const bundledTextResources = deepFreeze<Readonly<Record<string, string>>>({
  'NOTICE.md': noticeMarkdown,
  'licenses/abeezee-OFL.txt': abeezeeLicense,
  'licenses/anton-OFL.txt': antonLicense,
  'licenses/bungee-OFL.txt': bungeeLicense,
  'licenses/crimson-text-OFL.txt': crimsonTextLicense,
  'licenses/dm-serif-display-OFL.txt': dmSerifDisplayLicense,
  'licenses/pacifico-OFL.txt': pacificoLicense,
  'licenses/press-start-2p-OFL.txt': pressStart2pLicense,
  'licenses/space-mono-OFL.txt': spaceMonoLicense,
  'licenses/unifrakturcook-OFL.txt': unifrakturcookLicense,
  'licenses/righteous-OFL.txt': righteousLicense,
  'licenses/saira-stencil-one-OFL.txt': sairaStencilOneLicense,
  'licenses/rubik-mono-one-OFL.txt': rubikMonoOneLicense,
  'licenses/noto-sans-sc-OFL.txt': notoSansScLicense,
  'licenses/noto-sans-sc-bold-OFL.txt': notoSansScBoldLicense,
  'licenses/noto-sans-kr-OFL.txt': notoSansKrLicense,
  'licenses/zcool-kuaile-OFL.txt': zcoolKuaileLicense,
  'licenses/dotgothic16-OFL.txt': dotgothic16License,
})

const registry = deepFreeze(registrySchema.parse(registryData))
export const sourceTextRenderer = deepFreeze(rendererSchema.parse(rendererData))

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`
  const record = value as Readonly<Record<string, unknown>>
  const keys = Object.keys(record).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`).join(',')}}`
}

async function canonicalFixtureHash(value: Readonly<Record<string, unknown>>): Promise<string> {
  const content = Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'fixtureHash'))
  return `sha256-${await sha256Hex(new TextEncoder().encode(canonicalize(content)))}`
}

function englishName(font: Font, field: 'fontFamily' | 'fontSubfamily' | 'postScriptName' | 'version'): string | undefined {
  for (const platform of [font.names.windows, font.names.unicode, font.names.macintosh]) {
    const names = platform?.[field]
    if (names?.en) return names.en
    const first = names && Object.values(names)[0]
    if (first) return first
  }
  return undefined
}

function fontSummary(font: RegisteredFont): SourceTextFontSummary {
  return deepFreeze({
    id: font.id,
    family: font.family,
    style: font.style,
    version: font.version,
    fingerprint: font.sha256,
    byteLength: font.byteLength,
    copyright: font.copyright,
    license: font.license.spdx,
  })
}

const summaries = deepFreeze(registry.fonts.map(fontSummary))

async function defaultLoadFontBytes(url: string): Promise<Uint8Array> {
  const response = await fetch(url)
  if (!response.ok) throw new IconError('source-text.font-fetch', `Font request failed with HTTP ${response.status}.`)
  return new Uint8Array(await response.arrayBuffer())
}

async function fixtureIssues(candidate: Registry, textResources: Readonly<Record<string, string>>): Promise<{ actualHash: string; issues: string[] }> {
  const actualHash = await canonicalFixtureHash(candidate)
  const issues: string[] = []
  if (actualHash !== candidate.fixtureHash) issues.push('Font registry content does not match fixtureHash.')

  const rendererHash = await canonicalFixtureHash(sourceTextRenderer)
  if (sourceTextRenderer.fixtureId !== candidate.rendererFixture.id || sourceTextRenderer.fixtureVersion !== candidate.rendererFixture.version || sourceTextRenderer.fixtureHash !== rendererHash || rendererHash !== candidate.rendererFixture.hash) {
    issues.push('Renderer fixture identity or hash does not match the registry.')
  }

  const expectedFontPaths = candidate.fonts.map((font) => font.assetPath).sort()
  if (JSON.stringify(expectedFontPaths) !== JSON.stringify(Object.keys(fontUrls).sort())) {
    issues.push('Registered fonts do not match the bundled font asset set.')
  }
  const expectedTextPaths = [candidate.notice.path, ...candidate.fonts.map((font) => font.license.licensePath)].sort()
  if (JSON.stringify(expectedTextPaths) !== JSON.stringify(Object.keys(textResources).sort())) {
    issues.push('Registered licenses do not match the bundled text resource set.')
  }
  return { actualHash, issues }
}

async function checkTextResource(path: string, byteLength: number, sha256: string, resources: Readonly<Record<string, string>>, issues: string[]): Promise<void> {
  const text = resources[path]
  if (text === undefined) {
    issues.push(`${path}: resource is missing.`)
    return
  }
  const bytes = new TextEncoder().encode(text)
  if (bytes.byteLength !== byteLength) issues.push(`${path}: byteLength does not match.`)
  if (await sha256Hex(bytes) !== sha256) issues.push(`${path}: hash does not match.`)
}

function parseVerifiedFont(entry: RegisteredFont, bytes: Uint8Array, issues: string[]): Font | undefined {
  if (bytes.byteLength !== entry.byteLength) issues.push(`${entry.id}: font byteLength does not match.`)
  let font: Font
  try {
    const copy = Uint8Array.from(bytes)
    font = parse(copy.buffer)
  } catch (caught) {
    issues.push(`${entry.id}: font parse failed: ${caught instanceof Error ? caught.message : 'unknown error'}`)
    return undefined
  }
  if (font.unitsPerEm !== entry.unitsPerEm) issues.push(`${entry.id}: unitsPerEm does not match.`)
  if (englishName(font, 'fontFamily') !== entry.family) issues.push(`${entry.id}: family metadata does not match.`)
  if (englishName(font, 'fontSubfamily') !== entry.style) issues.push(`${entry.id}: style metadata does not match.`)
  if (englishName(font, 'postScriptName') !== entry.postScriptName) issues.push(`${entry.id}: PostScript metadata does not match.`)
  if (englishName(font, 'version') !== entry.versionString) issues.push(`${entry.id}: version metadata does not match.`)
  const missingCodePoint = firstMissingRequiredCodePoint(font, entry.coverage.ranges)
  if (missingCodePoint !== undefined) {
    issues.push(`${entry.id}: cmap is missing advertised U+${missingCodePoint.toString(16).toUpperCase().padStart(4, '0')}.`)
  }
  for (const claim of entry.coverage.claims) {
    const present = countPresentCodePoints(font, claim.range)
    if (present !== claim.codePoints) {
      issues.push(`${entry.id}: ${claim.script} coverage claim does not match the font (expected ${claim.codePoints}, found ${present}).`)
    }
  }
  return font
}

function firstMissingRequiredCodePoint(
  font: Pick<Font, 'charToGlyphIndex'>,
  ranges: readonly Readonly<{ start: number; end: number }>[],
): number | undefined {
  for (const range of ranges) {
    for (let codePoint = range.start; codePoint <= range.end; codePoint += 1) {
      if (font.charToGlyphIndex(String.fromCodePoint(codePoint)) === 0) return codePoint
    }
  }
  return undefined
}

function countPresentCodePoints(
  font: Pick<Font, 'charToGlyphIndex'>,
  range: Readonly<{ start: number; end: number }>,
): number {
  let present = 0
  for (let codePoint = range.start; codePoint <= range.end; codePoint += 1) {
    if (font.charToGlyphIndex(String.fromCodePoint(codePoint)) !== 0) present += 1
  }
  return present
}

async function verifyFont(entry: RegisteredFont, bytes: Uint8Array, issues: string[]): Promise<Font | undefined> {
  const actualHash = await sha256Hex(bytes)
  if (actualHash !== entry.sha256) {
    issues.push(`${entry.id}: font hash does not match.`)
    return undefined
  }
  return parseVerifiedFont(entry, bytes, issues)
}

async function verifyIntegrity(value: unknown = registry, dependencies: SourceTextCatalogDependencies = {}): Promise<SourceTextIntegrityResult> {
  const candidate = registrySchema.parse(value)
  const resources = dependencies.textResources ?? bundledTextResources
  const { actualHash, issues } = await fixtureIssues(candidate, resources)
  await checkTextResource(candidate.notice.path, candidate.notice.byteLength, candidate.notice.sha256, resources, issues)
  const loader = dependencies.loadFontBytes ?? defaultLoadFontBytes
  await Promise.all(candidate.fonts.map(async (entry) => {
    await checkTextResource(entry.license.licensePath, entry.license.byteLength, entry.license.sha256, resources, issues)
    const url = fontUrls[entry.assetPath]
    if (!url) return
    try {
      await verifyFont(entry, await loader(url, fontSummary(entry)), issues)
    } catch (caught) {
      issues.push(`${entry.id}: font load failed: ${caught instanceof Error ? caught.message : 'unknown error'}`)
    }
  }))
  return deepFreeze({
    fixtureId: candidate.fixtureId,
    expectedHash: candidate.fixtureHash,
    actualHash,
    valid: issues.length === 0,
    issues,
  })
}

function registeredFont(id: string): RegisteredFont {
  const entry = registry.fonts.find((candidate) => candidate.id === id)
  if (!entry) throw new IconError('source-text.unknown-font', `Unknown built-in font: ${id}.`)
  return entry
}

function assetUrl(id: string): string {
  return fontUrls[registeredFont(id).assetPath]
}

async function load(id: string, dependencies: SourceTextCatalogDependencies = {}): Promise<LoadedSourceTextFont> {
  const entry = registeredFont(id)
  const resources = dependencies.textResources ?? bundledTextResources
  const { issues } = await fixtureIssues(registry, resources)
  await checkTextResource(registry.notice.path, registry.notice.byteLength, registry.notice.sha256, resources, issues)
  await checkTextResource(entry.license.licensePath, entry.license.byteLength, entry.license.sha256, resources, issues)
  const url = fontUrls[entry.assetPath]
  const loader = dependencies.loadFontBytes ?? defaultLoadFontBytes
  let bytes: Uint8Array
  try {
    bytes = await loader(url, fontSummary(entry))
  } catch (caught) {
    throw new IconError('source-text.font-fetch', `Failed to load built-in font: ${id}.`, {
      cause: caught instanceof Error ? caught.message : 'unknown error',
    })
  }
  const font = await verifyFont(entry, bytes, issues)
  if (!font || issues.length > 0) {
    throw new IconError('source-text.integrity', `Built-in font integrity verification failed: ${id}.`, { issues })
  }
  if (dependencies.loadFontBytes === undefined) await cacheVerifiedFontAsset(url, bytes)
  return Object.freeze({ summary: fontSummary(entry), font, bytes: Uint8Array.from(bytes) })
}

export const sourceTextCatalog = deepFreeze({
  fixture: {
    fixtureId: registry.fixtureId,
    fixtureVersion: registry.fixtureVersion,
    fixtureHash: registry.fixtureHash,
    checkedAt: registry.checkedAt,
  },
  list: (): readonly SourceTextFontSummary[] => summaries,
  assetUrl,
  load,
  verifyIntegrity,
})

export type { Registry as SourceTextRegistry }
