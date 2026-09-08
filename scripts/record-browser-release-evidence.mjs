import { createHash, randomUUID } from 'node:crypto'
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  rmdir,
  unlink,
  writeFile,
} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync, zipSync } from 'fflate'
import { XMLParser } from 'fast-xml-parser'
import { createServer as createViteServer } from 'vite'
import { z } from 'zod'
import { summarizePlaywrightReport } from './real-browser-report.mjs'
import {
  readRegularFileNoFollow,
  withMvpEvidenceManifestTransaction,
} from './mvp-evidence-lock.mjs'
import {
  assertBrowserReleaseRunBinding,
  verifyBrowserReleasePlanFreshness,
} from './browser-release-plan.mjs'
import { verifyReleaseCandidate } from './release-candidate.mjs'
import {
  MVP_EVIDENCE_RELATIVE_PATH,
  readStoredMvpEvidence,
  verifyMvpEvidence,
} from './verify-mvp-evidence.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const candidatePattern = /^sha256-([0-9a-f]{64})$/
const hashPattern = /^sha256-[0-9a-f]{64}$/
const artifactHashPattern = /^[0-9a-f]{64}$/
const versionPattern = /^\d+(?:\.\d+){1,3}$/
const runtimePrefix = '.tmp/browser-matrix/'
const persistentPrefix = 'tasks/release-evidence/records/browser/'
const recordCommand = 'npm run release:evidence:browser'
const chromiumFamilies = new Set(['chrome', 'edge'])
const webdriverFamilies = new Set(['firefox', 'safari'])
const physicalIosFamily = 'ios-safari'
const physicalIosRuntimeKind = 'physical-ios-safari'
const canonicalProductionOrigin = 'https://icon.namooca.com'
const physicalIosSourceFixturePath = 'tests/e2e/fixtures/path-only.svg'
const physicalIosImportFilename = 'icon-validation.svg'
const physicalIosImportName = 'icon-validation'
const maxZipBytes = 512 * 1024 * 1024
const maxZipEntries = 64
const maxZipEntryBytes = 256 * 1024 * 1024
const maxZipInflatedBytes = 512 * 1024 * 1024
const defaultProductArtifactPaths = [
  'android/README.md',
  'android/play_store_512.png',
  'android/res/drawable/ic_launcher_background.xml',
  'android/res/drawable/ic_launcher_foreground.xml',
  'android/res/drawable/ic_launcher_monochrome.xml',
  'android/res/mipmap-anydpi-v26/ic_launcher.xml',
  'android/res/mipmap-anydpi-v26/ic_launcher_round.xml',
  'android/res/mipmap-hdpi/ic_launcher.png',
  'android/res/mipmap-hdpi/ic_launcher_round.png',
  'android/res/mipmap-mdpi/ic_launcher.png',
  'android/res/mipmap-mdpi/ic_launcher_round.png',
  'android/res/mipmap-xhdpi/ic_launcher.png',
  'android/res/mipmap-xhdpi/ic_launcher_round.png',
  'android/res/mipmap-xxhdpi/ic_launcher.png',
  'android/res/mipmap-xxhdpi/ic_launcher_round.png',
  'android/res/mipmap-xxxhdpi/ic_launcher.png',
  'android/res/mipmap-xxxhdpi/ic_launcher_round.png',
  'ios/Assets.xcassets/AppIcon.appiconset/AppIcon-Any-1024.png',
  'ios/Assets.xcassets/AppIcon.appiconset/Contents.json',
  'ios/README.md',
  'web/README.md',
  'web/apple-touch-icon.png',
  'web/favicon.ico',
  'web/icon-192-maskable.png',
  'web/icon-192.png',
  'web/icon-512-maskable.png',
  'web/icon-512.png',
  'web/manifest-icons.fragment.json',
].sort()
const iphoneRetailModelPattern = /^iPhone (?:SE \([1-9](?:st|nd|rd|th) generation\)|(?:[1-9]|[1-9][0-9])(?:e| (?:mini|Plus|Pro|Pro Max|Air))?)$/
const ipadRetailModelPattern = /^iPad(?: (?:mini|Air|Pro))?(?: (?:11|12\.9|13)-inch)? (?:\([1-9][0-9]?(?:st|nd|rd|th) generation\)|\((?:A|M)[0-9]{1,2}(?: Pro)?\))$/

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function normalizedColor(value, label) {
  if (typeof value !== 'string' || !/^#[0-9a-f]{3}(?:[0-9a-f]{3})?(?:[0-9a-f]{2})?$/i.test(value)) {
    throw new Error(`${label} uses a non-canonical path fill.`)
  }
  const digits = value.slice(1).toLowerCase()
  const expanded = digits.length === 3 ? [...digits].map((digit) => `${digit}${digit}`).join('') : digits
  return `#${expanded.length === 6 ? `${expanded}ff` : expanded}`
}

function pathTokens(value, label) {
  if (typeof value !== 'string') throw new Error(`${label} has no path data.`)
  const tokenPattern = /[AaCcHhLlMmQqSsTtVvZz]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g
  const tokens = value.match(tokenPattern) ?? []
  if (!tokens.length || value.replace(tokenPattern, '').replace(/[\s,]/g, '') !== '') {
    throw new Error(`${label} has invalid path data.`)
  }
  return tokens.map((token) => /^[A-Za-z]$/.test(token) ? token : Number(token))
}

function canonicalPathOnlySvgBytes(bytes, label) {
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch (error) {
    throw new Error(`${label} is not UTF-8: ${error.message}`)
  }
  if (/<!DOCTYPE|<!ENTITY|<\?/i.test(text)) throw new Error(`${label} contains unsupported XML declarations.`)
  let document
  try {
    document = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '',
      parseAttributeValue: false,
      processEntities: false,
      trimValues: true,
    }).parse(text)
  } catch (error) {
    throw new Error(`${label} is not valid path-only SVG: ${error.message}`)
  }
  assertExactKeys(document, ['svg'], label)
  const svg = document.svg
  assertExactKeys(svg, ['xmlns', 'viewBox', 'path'], `${label} root`)
  if (svg.xmlns !== 'http://www.w3.org/2000/svg') throw new Error(`${label} has the wrong SVG namespace.`)
  const viewBox = typeof svg.viewBox === 'string' ? svg.viewBox.trim().split(/[\s,]+/).map(Number) : []
  if (viewBox.length !== 4 || viewBox.some((value) => !Number.isFinite(value))) {
    throw new Error(`${label} has an invalid viewBox.`)
  }
  const paths = Array.isArray(svg.path) ? svg.path : [svg.path]
  const normalizedPaths = paths.map((entry, index) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        throw new Error(`${label} path ${index} is invalid.`)
      }
      const allowed = new Set(['d', 'fill', 'fill-rule', 'opacity'])
      if (Object.keys(entry).some((key) => !allowed.has(key))) {
        throw new Error(`${label} path ${index} has unsupported fields.`)
      }
      const opacity = entry.opacity === undefined ? 1 : Number(entry.opacity)
      if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) {
        throw new Error(`${label} path ${index} has invalid opacity.`)
      }
      const fillRule = entry['fill-rule'] ?? 'nonzero'
      if (!['nonzero', 'evenodd'].includes(fillRule)) throw new Error(`${label} path ${index} has invalid fill rule.`)
      return {
        d: pathTokens(entry.d, `${label} path ${index}`).join(' '),
        fill: normalizedColor(entry.fill ?? '#000000', `${label} path ${index}`),
        fillRule,
        opacity,
      }
  })
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox.join(' ')}">${normalizedPaths
    .map((entry) => `<path d="${entry.d}" fill="${entry.fill}" fill-rule="${entry.fillRule}" opacity="${entry.opacity}"/>`)
    .join('')}</svg>`)
}

function inspectZipEntryNames(bytes, label) {
  if (bytes.byteLength > maxZipBytes) throw new Error(`${label} exceeds the supported ZIP size.`)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = -1
  for (let offset = bytes.byteLength - 22; offset >= Math.max(0, bytes.byteLength - 65_557); offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      end = offset
      break
    }
  }
  if (end < 0) throw new Error(`${label} has no ZIP end-of-central-directory record.`)
  const archiveCommentLength = view.getUint16(end + 20, true)
  if (archiveCommentLength !== 0 || end + 22 !== bytes.byteLength) {
    throw new Error(`${label} contains a ZIP comment or trailing bytes.`)
  }
  if (
    view.getUint16(end + 4, true) !== 0
    || view.getUint16(end + 6, true) !== 0
    || view.getUint16(end + 8, true) !== view.getUint16(end + 10, true)
  ) {
    throw new Error(`${label} must be a single-disk ZIP.`)
  }
  const count = view.getUint16(end + 10, true)
  if (count > maxZipEntries) throw new Error(`${label} contains too many ZIP entries.`)
  const centralSize = view.getUint32(end + 12, true)
  const centralOffset = view.getUint32(end + 16, true)
  if (centralOffset + centralSize !== end) throw new Error(`${label} has bytes outside its declared ZIP directory.`)
  let offset = centralOffset
  let inflatedBytes = 0
  const names = []
  const localRanges = []
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) {
      throw new Error(`${label} has a malformed ZIP central directory.`)
    }
    const entryBytes = view.getUint32(offset + 24, true)
    inflatedBytes += entryBytes
    if (entryBytes > maxZipEntryBytes || inflatedBytes > maxZipInflatedBytes) {
      throw new Error(`${label} expands beyond the supported memory boundary.`)
    }
    const nameLength = view.getUint16(offset + 28, true)
    const extraLength = view.getUint16(offset + 30, true)
    const commentLength = view.getUint16(offset + 32, true)
    if (extraLength !== 0 || commentLength !== 0) {
      throw new Error(`${label} contains ZIP entry metadata outside the retained file payloads.`)
    }
    const nextOffset = offset + 46 + nameLength + extraLength + commentLength
    if (nextOffset > end) throw new Error(`${label} has a truncated ZIP central directory.`)
    const name = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(offset + 46, offset + 46 + nameLength))
    const localOffset = view.getUint32(offset + 42, true)
    if (localOffset + 30 > centralOffset || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error(`${label} has an invalid ZIP local header.`)
    }
    const localFlags = view.getUint16(localOffset + 6, true)
    const localMethod = view.getUint16(localOffset + 8, true)
    const localNameLength = view.getUint16(localOffset + 26, true)
    const localExtraLength = view.getUint16(localOffset + 28, true)
    const compressedBytes = view.getUint32(offset + 20, true)
    if (
      localExtraLength !== 0
      || localFlags !== view.getUint16(offset + 8, true)
      || localMethod !== view.getUint16(offset + 10, true)
      || (localFlags & 0x08) !== 0
      || view.getUint32(localOffset + 14, true) !== view.getUint32(offset + 16, true)
      || view.getUint32(localOffset + 18, true) !== compressedBytes
      || view.getUint32(localOffset + 22, true) !== entryBytes
      || localNameLength !== nameLength
      || new TextDecoder('utf-8', { fatal: true }).decode(
        bytes.subarray(localOffset + 30, localOffset + 30 + localNameLength),
      ) !== name
    ) {
      throw new Error(`${label} local and central ZIP headers differ or contain unsupported metadata.`)
    }
    const localEnd = localOffset + 30 + localNameLength + compressedBytes
    if (localEnd > centralOffset) throw new Error(`${label} has a truncated ZIP entry payload.`)
    localRanges.push([localOffset, localEnd])
    names.push(name)
    offset = nextOffset
  }
  if (offset !== end) throw new Error(`${label} has undeclared bytes in its ZIP directory.`)
  localRanges.sort(([left], [right]) => left - right)
  let expectedLocalOffset = 0
  for (const [localOffset, localEnd] of localRanges) {
    if (localOffset !== expectedLocalOffset) throw new Error(`${label} has bytes outside its declared ZIP entries.`)
    expectedLocalOffset = localEnd
  }
  if (expectedLocalOffset !== centralOffset) throw new Error(`${label} has bytes before its ZIP directory.`)
  const normalized = new Set()
  for (const name of names) {
    const key = name.toLowerCase()
    if (
      normalized.has(key)
      || name.startsWith('/')
      || name.includes('\\')
      || name.split('/').some((segment) => !segment || segment === '.' || segment === '..')
    ) {
      throw new Error(`${label} contains a duplicate or unsafe ZIP entry: ${name}.`)
    }
    normalized.add(key)
  }
  return names
}

function unpackVerifiedZip(bytes, label) {
  const names = inspectZipEntryNames(bytes, label)
  let entries
  try {
    entries = unzipSync(bytes)
  } catch (error) {
    throw new Error(`${label} is not a valid ZIP: ${error.message}`)
  }
  if (JSON.stringify(Object.keys(entries).sort()) !== JSON.stringify([...names].sort())) {
    throw new Error(`${label} ZIP directory differs from its decoded entries.`)
  }
  const canonicalBytes = zipSync(entries, { level: 6, mtime: new Date(2000, 0, 1, 0, 0, 0) })
  if (!Buffer.from(bytes).equals(canonicalBytes)) {
    throw new Error(`${label} is not the canonical repository ZIP wire format.`)
  }
  return entries
}

function assertExactKeys(value, expectedKeys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`)
  }
  const actualKeys = Object.keys(value)
  const expected = new Set(expectedKeys)
  const missing = expectedKeys.filter((key) => !Object.hasOwn(value, key))
  const extra = actualKeys.filter((key) => !expected.has(key))
  if (missing.length || extra.length) {
    throw new Error(`${label} fields are not closed (missing: ${missing.join(', ') || 'none'}; extra: ${extra.join(', ') || 'none'}).`)
  }
}

function assertUtcTimestamp(value, label) {
  if (
    typeof value !== 'string'
    || !value.endsWith('Z')
    || Number.isNaN(Date.parse(value))
    || new Date(value).toISOString() !== value
  ) {
    throw new Error(`${label} must be an exact UTC timestamp.`)
  }
}

const doctorString = z.string().trim().min(1)
const doctorHash = z.string().regex(hashPattern)
const doctorArtifactHash = z.string().regex(artifactHashPattern)
const doctorTarget = z.enum(['android', 'ios', 'web'])
const doctorEffect = z.enum(['none', 'drop-shadow', 'cast-shadow', 'score'])
const doctorColor = z.strictObject({
  red: z.number().int().min(0).max(255),
  green: z.number().int().min(0).max(255),
  blue: z.number().int().min(0).max(255),
  alpha: z.number().int().min(0).max(255),
})
const doctorBackground = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('solid'), color: doctorColor }),
  z.strictObject({
    kind: z.literal('linear-gradient'),
    startColor: doctorColor,
    endColor: doctorColor,
    angleDegrees: z.number().finite(),
  }),
  z.strictObject({
    kind: z.literal('image'),
    assetSha256: doctorArtifactHash,
    fit: z.enum(['cover', 'contain']),
    positionX: z.number().finite(),
    positionY: z.number().finite(),
  }),
])
const doctorForeground = z.strictObject({
  scale: z.number().finite(),
  positionX: z.number().finite(),
  positionY: z.number().finite(),
  padding: z.number().finite(),
  trim: z.boolean(),
  effect: doctorEffect,
})
const doctorFixtureIdentity = z.strictObject({
  id: doctorString,
  version: doctorString,
  hash: doctorHash,
})
const doctorIssue = z.strictObject({
  schemaVersion: z.literal(1),
  issueId: doctorString,
  severity: z.literal('info'),
  target: doctorTarget,
  ruleId: doctorString,
  classification: z.enum(['deterministic', 'heuristic']),
  enforcement: z.literal('integration-doc'),
  title: doctorString,
  summary: doctorString,
  appliesTo: z.array(doctorString),
  affectedArtifacts: z.array(z.strictObject({ artifactId: doctorString, path: doctorString })),
  sourceDetails: z.array(z.strictObject({
    sourceId: doctorString,
    title: doctorString,
    sourceUrl: doctorString,
    locator: doctorString,
    documentVersion: doctorString,
    checkedAt: doctorString,
  })),
  nextAction: doctorString,
  fixture: doctorFixtureIdentity,
}).refine((issue) => issue.issueId === `${issue.target}:${issue.ruleId}`, 'Issue ID is not canonical.')
const doctorReportSchema = z.strictObject({
  schemaVersion: z.literal(7),
  exportedAt: doctorString,
  appVersion: z.string().regex(versionPattern),
  rendererVersion: z.literal('mvp-raster-vector-v5'),
  project: z.strictObject({
    name: doctorString,
    schemaVersion: z.number().int().positive(),
    sourceSha256: doctorArtifactHash,
    sourceOrigin: z.strictObject({ kind: z.literal('upload') }),
  }),
  status: z.literal('passed'),
  issues: z.array(doctorIssue),
  vectorEligibility: z.strictObject({
    foreground: z.enum(['eligible', 'ineligible:raster-source', 'ineligible:text-source', 'ineligible:foreground-effect']),
    background: z.enum(['eligible', 'ineligible:background-image']),
    monochrome: z.enum(['eligible', 'ineligible:raster-source', 'ineligible:text-source']),
  }),
  effectRendering: z.strictObject({
    foreground: doctorEffect,
    androidForeground: doctorEffect,
    monochrome: z.literal('none'),
    monochromePolicy: z.literal('shared-effects-excluded'),
  }),
  resolvedScopes: z.array(z.strictObject({
    target: doctorTarget,
    scope: z.enum(['adaptive', 'monochrome', 'legacy', 'play-store', 'any', 'dark', 'tinted', 'regular', 'maskable']),
    delivery: z.enum(['slice1', 'mvp', 'preview-only']),
    enabled: z.boolean().optional(),
    shape: z.enum(['square', 'squircle', 'circle']).optional(),
    overrideFields: z.array(doctorString),
    recipe: z.strictObject({ background: doctorBackground, foreground: doctorForeground }),
  })),
  renderingFixtures: z.array(doctorFixtureIdentity),
  fixtures: z.array(z.strictObject({
    target: doctorTarget,
    profile: z.enum(['slice1', 'mvp']),
    spec: doctorFixtureIdentity.extend({ checkedAt: doctorString, sources: z.array(doctorString) }),
    contract: doctorFixtureIdentity.extend({ checkedAt: doctorString }),
  })),
  artifacts: z.array(z.strictObject({
    target: doctorTarget,
    path: doctorString,
    mediaType: doctorString,
    byteLength: z.number().int().positive(),
    sha256: doctorArtifactHash,
    sourceRuleIds: z.array(doctorString),
  })),
})

function assertClosedDoctorReport(report, label) {
  const result = doctorReportSchema.safeParse(report)
  if (!result.success) {
    throw new Error(`${label} Doctor report does not match the closed production shape: ${z.prettifyError(result.error)}`)
  }
  assertUtcTimestamp(report.exportedAt, `${label} Doctor exportedAt`)
}

let projectFileV9SchemaPromise

async function loadProjectFileV9Schema() {
  projectFileV9SchemaPromise ??= (async () => {
    const server = await createViteServer({
      root,
      appType: 'custom',
      logLevel: 'silent',
      server: { middlewareMode: true },
    })
    try {
      const { projectFileV9Schema } = await server.ssrLoadModule('/src/project-file/schema.ts')
      return projectFileV9Schema
    } finally {
      await server.close()
    }
  })()
  return projectFileV9SchemaPromise
}

function assertSafeRuntimePath(relativePath, label) {
  if (
    typeof relativePath !== 'string'
    || !relativePath.startsWith(runtimePrefix)
    || path.posix.isAbsolute(relativePath)
    || relativePath.includes('\\')
    || relativePath.split('/').some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new Error(`${label} must be a safe file below ${runtimePrefix}.`)
  }
}

async function readRuntimeFile(repositoryRoot, relativePath, label) {
  assertSafeRuntimePath(relativePath, label)
  const resolvedRoot = await realpath(repositoryRoot)
  const absolutePath = path.join(resolvedRoot, ...relativePath.split('/'))
  const stats = await lstat(absolutePath)
  if (!stats.isFile() || stats.isSymbolicLink()) throw new Error(`${label} must be a regular file.`)
  const resolvedPath = await realpath(absolutePath)
  if (!resolvedPath.startsWith(`${path.join(resolvedRoot, '.tmp', 'browser-matrix')}${path.sep}`)) {
    throw new Error(`${label} resolves outside the browser matrix runtime directory.`)
  }
  return { bytes: await readFile(resolvedPath), relativePath }
}

async function readPhysicalIosSourceFixture(repositoryRoot) {
  const resolvedRoot = await realpath(repositoryRoot)
  const absolutePath = path.join(resolvedRoot, ...physicalIosSourceFixturePath.split('/'))
  const stats = await lstat(absolutePath)
  if (!stats.isFile() || stats.isSymbolicLink()) {
    throw new Error('The physical iOS Safari source fixture must be a committed regular file.')
  }
  const resolvedPath = await realpath(absolutePath)
  if (resolvedPath !== absolutePath) {
    throw new Error('The physical iOS Safari source fixture must not resolve through a link.')
  }
  return readFile(resolvedPath)
}

function assertRuntimeArtifactReference(reference, expectedKeys, label) {
  assertExactKeys(reference, expectedKeys, label)
  assertSafeRuntimePath(reference.path, `${label}.path`)
  if (
    !Number.isSafeInteger(reference.bytes)
    || reference.bytes <= 0
    || !hashPattern.test(reference.sha256)
  ) {
    throw new Error(`${label} bytes or SHA-256 is invalid.`)
  }
}

async function readVerifiedRuntimeArtifact(repositoryRoot, reference, expectedKeys, label) {
  assertRuntimeArtifactReference(reference, expectedKeys, label)
  const source = await readRuntimeFile(repositoryRoot, reference.path, label)
  if (source.bytes.byteLength !== reference.bytes || sha256(source.bytes) !== reference.sha256) {
    throw new Error(`${label} bytes or SHA-256 differs from the physical-device run.`)
  }
  return source
}

async function inspectDefaultZip(bytes, label, expectedProject) {
  const entries = unpackVerifiedZip(bytes, label)
  const reportBytes = entries['icon-doctor.json']
  if (!reportBytes) throw new Error(`${label} is missing icon-doctor.json.`)
  let report
  try {
    report = JSON.parse(new TextDecoder().decode(reportBytes))
  } catch (error) {
    throw new Error(`${label} has invalid icon-doctor.json: ${error.message}`)
  }
  assertClosedDoctorReport(report, label)
  assertExactKeys(
    report.project,
    ['name', 'schemaVersion', 'sourceSha256', 'sourceOrigin'],
    `${label} Doctor project`,
  )
  assertExactKeys(report.project.sourceOrigin, ['kind'], `${label} Doctor source origin`)
  if (
    report.project.name !== physicalIosImportName
    || report.project.schemaVersion !== 9
    || report.project.sourceSha256 !== expectedProject.sourceSha256
    || report.project.sourceOrigin.kind !== 'upload'
  ) {
    throw new Error(`${label} Doctor project does not bind the generic clean-room import.`)
  }
  const targets = [...new Set(report.resolvedScopes?.map(({ target }) => target))]
  const reportArtifacts = report.artifacts
  if (
    report.status !== 'passed'
    || reportArtifacts?.length !== 28
    || Object.keys(entries).length !== 29
    || JSON.stringify(targets) !== JSON.stringify(['android', 'ios', 'web'])
  ) {
    throw new Error(`${label} does not match the closed default three-target ZIP contract.`)
  }
  const artifactPaths = []
  for (const [index, artifact] of reportArtifacts.entries()) {
    if (
      !artifact
      || typeof artifact !== 'object'
      || !['android', 'ios', 'web'].includes(artifact.target)
      || typeof artifact.path !== 'string'
      || path.posix.isAbsolute(artifact.path)
      || artifact.path.includes('\\')
      || artifact.path.split('/').some((segment) => !segment || segment === '.' || segment === '..')
      || !Number.isSafeInteger(artifact.byteLength)
      || artifact.byteLength <= 0
      || !artifactHashPattern.test(artifact.sha256)
    ) {
      throw new Error(`${label} report artifact ${index} is invalid.`)
    }
    const artifactPath = `${artifact.target}/${artifact.path}`
    if (artifactPaths.includes(artifactPath)) throw new Error(`${label} report contains duplicate artifact paths.`)
    artifactPaths.push(artifactPath)
    const artifactBytes = entries[artifactPath]
    if (
      !artifactBytes
      || artifactBytes.byteLength !== artifact.byteLength
      || sha256Hex(artifactBytes) !== artifact.sha256
    ) {
      throw new Error(`${label} artifact bytes differ from icon-doctor.json.`)
    }
  }
  const expectedPaths = [...artifactPaths, 'icon-doctor.json'].sort()
  const actualPaths = Object.keys(entries).sort()
  if (
    JSON.stringify(artifactPaths.sort()) !== JSON.stringify(defaultProductArtifactPaths)
    || JSON.stringify(actualPaths) !== JSON.stringify([...defaultProductArtifactPaths, 'icon-doctor.json'].sort())
    || JSON.stringify(actualPaths) !== JSON.stringify(expectedPaths)
  ) {
    throw new Error(`${label} differs from the canonical default Doctor artifact set.`)
  }
  return {
    entries: actualPaths.length,
    artifactCount: reportArtifacts.length,
    doctorSha256: sha256(reportBytes),
    artifactManifest: reportArtifacts.map((artifact) => ({
      path: `${artifact.target}/${artifact.path}`,
      bytes: artifact.byteLength,
      sha256: `sha256-${artifact.sha256}`,
    })).sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0),
  }
}

async function inspectSavedProject(bytes, label, sourceFixtureBytes) {
  const entries = unpackVerifiedZip(bytes, label)
  if (JSON.stringify(Object.keys(entries).sort()) !== JSON.stringify(['assets/source.svg', 'project.json'])) {
    throw new Error(`${label} contains files outside the closed project payload.`)
  }
  if (!entries['project.json'] || !entries['assets/source.svg']) {
    throw new Error(`${label} is missing its closed project payload.`)
  }
  let project
  try {
    project = JSON.parse(new TextDecoder().decode(entries['project.json']))
  } catch (error) {
    throw new Error(`${label} has invalid project.json: ${error.message}`)
  }
  const schemaResult = (await loadProjectFileV9Schema()).safeParse(project)
  if (!schemaResult.success) {
    throw new Error(`${label} does not match the closed production v9 project schema: ${z.prettifyError(schemaResult.error)}`)
  }
  project = schemaResult.data
  assertExactKeys(project.source, ['kind', 'name', 'originalByteLength', 'asset'], `${label} source`)
  assertExactKeys(project.source.asset, ['path', 'mediaType', 'byteLength', 'sha256'], `${label} source asset`)
  assertExactKeys(project.sourceOrigin, ['kind'], `${label} source origin`)
  const sourceBytes = entries['assets/source.svg']
  const canonicalSourceBytes = canonicalPathOnlySvgBytes(
    sourceFixtureBytes,
    'Committed physical iOS Safari source fixture',
  )
  const sourceSha256 = sha256Hex(sourceBytes)
  const foregroundScale = project.recipe?.foreground?.scale
  if (
    project.schemaVersion !== 9
    || project.name !== physicalIosImportName
    || project.source?.kind !== 'path-only-svg'
    || project.source.name !== physicalIosImportName
    || project.source.originalByteLength !== sourceFixtureBytes.byteLength
    || project.source.asset.path !== 'assets/source.svg'
    || project.source.asset.mediaType !== 'image/svg+xml'
    || project.source.asset.byteLength !== sourceBytes.byteLength
    || project.source.asset.sha256 !== sourceSha256
    || project.sourceOrigin.kind !== 'upload'
    || !Buffer.from(sourceBytes).equals(canonicalSourceBytes)
    || typeof foregroundScale !== 'number'
    || !Number.isFinite(foregroundScale)
  ) {
    throw new Error(`${label} does not preserve the aliased committed clean-room path-only project.`)
  }
  return { schemaVersion: project.schemaVersion, foregroundScale, sourceSha256 }
}

async function assertExternalFileHash(filePath, expectedHash, label) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath) || !hashPattern.test(expectedHash ?? '')) {
    throw new Error(`${label} path or hash is invalid.`)
  }
  const stats = await lstat(filePath)
  if (!stats.isFile() || stats.isSymbolicLink()) throw new Error(`${label} must be a regular file.`)
  if (sha256(await readFile(filePath)) !== expectedHash) throw new Error(`${label} hash changed after the browser run.`)
}

function assertCommonRun(run, candidate, releasePlan, label) {
  if (
    !run
    || typeof run !== 'object'
    || Array.isArray(run)
    || run.schemaVersion !== 1
    || run.status !== 'passed'
    || run.candidateId !== candidate.candidateId
    || typeof run.checkedAt !== 'string'
    || Number.isNaN(Date.parse(run.checkedAt))
    || !run.browser
    || typeof run.browser !== 'object'
  ) {
    throw new Error(`${label} is not a passed current-candidate browser run.`)
  }
  const family = run.browser.family
  const version = run.browser.versionNumber ?? run.browser.version
  if (
    (!chromiumFamilies.has(family) && !webdriverFamilies.has(family))
    || typeof version !== 'string'
    || !versionPattern.test(version)
  ) {
    throw new Error(`${label} has an unsupported browser family or version.`)
  }
  const row = assertBrowserReleaseRunBinding(run.releasePlan, releasePlan, family, version)
  return { family, version, rank: row.rank }
}

async function loadChromiumRun(repositoryRoot, source, run, identity) {
  const { browser, suite } = run
  if (
    suite?.workers !== 1
    || suite?.retries !== 0
    || !hashPattern.test(suite?.sha256 ?? '')
    || !hashPattern.test(browser.executableSha256 ?? '')
    || typeof browser.version !== 'string'
    || !browser.version.includes(identity.version)
  ) {
    throw new Error(`${identity.family} ${identity.version} run lacks closed zero-retry suite identity.`)
  }
  await assertExternalFileHash(browser.executable, browser.executableSha256, `${identity.family} executable`)
  const report = await readRuntimeFile(repositoryRoot, suite.report, `${identity.family} Playwright report`)
  if (sha256(report.bytes) !== suite.sha256) throw new Error(`${identity.family} Playwright report hash differs from the run.`)
  const summary = summarizePlaywrightReport(report.bytes)
  for (const [key, value] of Object.entries(summary)) {
    if (suite[key] !== value) throw new Error(`${identity.family} Playwright summary differs from the report.`)
  }
  return [
    { filename: `${identity.family}-${identity.version}-run.json`, bytes: source.bytes },
    { filename: `${identity.family}-${identity.version}-playwright-report.json`, bytes: report.bytes },
  ]
}

async function loadWebDriverRun(repositoryRoot, source, run, identity) {
  const { browser, assertions, screenshot } = run
  if (
    !hashPattern.test(browser.executableSha256 ?? '')
    || !hashPattern.test(browser.driverSha256 ?? '')
    || typeof browser.versionOutput !== 'string'
    || !browser.versionOutput.includes(identity.version)
    || assertions?.sourceImported !== true
    || assertions?.projectSaveOpen?.schemaVersion !== 10
    || assertions?.cancelledExportCreatedNoFile !== true
    || assertions?.serviceWorkerControlled !== true
    || assertions?.closedOriginNetworkProbeFailed !== true
    || assertions?.onlineZip?.entries !== 29
    || assertions?.onlineZip?.artifacts !== 28
    || assertions?.offlineZip?.entries !== 29
    || assertions?.offlineZip?.artifacts !== 28
    || !hashPattern.test(screenshot?.sha256 ?? '')
  ) {
    throw new Error(`${identity.family} ${identity.version} run lacks the closed WebDriver artifact contract.`)
  }
  await assertExternalFileHash(browser.executable, browser.executableSha256, `${identity.family} executable`)
  await assertExternalFileHash(browser.driverExecutable, browser.driverSha256, `${identity.family} driver`)
  const screenshotSource = await readRuntimeFile(repositoryRoot, screenshot.path, `${identity.family} screenshot`)
  if (sha256(screenshotSource.bytes) !== screenshot.sha256) {
    throw new Error(`${identity.family} screenshot hash differs from the run.`)
  }
  const extension = path.posix.extname(screenshot.path)
  return [
    { filename: `${identity.family}-${identity.version}-run.json`, bytes: source.bytes },
    { filename: `${identity.family}-${identity.version}-offline${extension}`, bytes: screenshotSource.bytes },
  ]
}

async function loadPhysicalIosRun(repositoryRoot, source, run, candidateId) {
  assertExactKeys(run, [
    'schemaVersion',
    'status',
    'candidateId',
    'startedAt',
    'checkedAt',
    'runtime',
    'browser',
    'device',
    'origin',
    'workflow',
    'artifacts',
    'privacy',
  ], 'Physical iOS Safari run')
  if (run.schemaVersion !== 1 || run.status !== 'passed' || run.candidateId !== candidateId) {
    throw new Error('Physical iOS Safari run is not a passed current-candidate record.')
  }
  assertUtcTimestamp(run.startedAt, 'Physical iOS Safari startedAt')
  assertUtcTimestamp(run.checkedAt, 'Physical iOS Safari checkedAt')
  if (Date.parse(run.startedAt) > Date.parse(run.checkedAt)) {
    throw new Error('Physical iOS Safari timestamps are out of order.')
  }

  assertExactKeys(run.runtime, ['kind', 'captureMethod', 'desktopWebDriver'], 'Physical iOS Safari runtime')
  if (
    run.runtime.kind !== physicalIosRuntimeKind
    || run.runtime.captureMethod !== 'manual-on-device'
    || run.runtime.desktopWebDriver !== false
  ) {
    throw new Error('iOS Safari evidence must come from a manual physical-device runtime, never desktop WebDriver.')
  }
  assertExactKeys(run.browser, ['family', 'name', 'version'], 'Physical iOS Safari browser')
  if (
    run.browser.family !== physicalIosFamily
    || run.browser.name !== 'Safari'
    || !versionPattern.test(run.browser.version)
  ) {
    throw new Error('Physical iOS Safari browser identity is invalid.')
  }
  const expectedRuntimePrefix = `${runtimePrefix}${physicalIosFamily}-${run.browser.version}/`
  if (source.relativePath !== `${expectedRuntimePrefix}run.json`) {
    throw new Error(`Physical iOS Safari run must use ${expectedRuntimePrefix}run.json.`)
  }

  assertExactKeys(run.device, ['class', 'model', 'os'], 'Physical iOS Safari device')
  assertExactKeys(run.device.os, ['name', 'version', 'build'], 'Physical iOS Safari operating system')
  const expectedOsName = run.device.class === 'iphone' ? 'iOS' : run.device.class === 'ipad' ? 'iPadOS' : null
  const retailModelPattern = run.device.class === 'iphone'
    ? iphoneRetailModelPattern
    : run.device.class === 'ipad'
      ? ipadRetailModelPattern
      : null
  if (
    !retailModelPattern
    || typeof run.device.model !== 'string'
    || !retailModelPattern.test(run.device.model)
    || run.device.os.name !== expectedOsName
    || !versionPattern.test(run.device.os.version)
    || !/^\d{2,3}[A-Z][0-9A-Za-z]{1,12}$/.test(run.device.os.build)
  ) {
    throw new Error('Physical iOS Safari device identity must be a sanitized iPhone/iPad model and OS build.')
  }
  if (run.origin !== canonicalProductionOrigin) {
    throw new Error(`Physical iOS Safari must use the canonical production origin ${canonicalProductionOrigin}.`)
  }

  assertExactKeys(run.workflow, [
    'sourceImported',
    'serviceWorker',
    'projectSaveOpen',
    'onlineExport',
    'offline',
    'offlineExport',
    'cancellation',
  ], 'Physical iOS Safari workflow')
  assertExactKeys(run.workflow.serviceWorker, [
    'controlledOnline',
    'controlledAfterOfflineReload',
  ], 'Physical iOS Safari Service Worker workflow')
  assertExactKeys(run.workflow.projectSaveOpen, [
    'saved',
    'opened',
    'restored',
    'schemaVersion',
    'foregroundScale',
    'restoredForegroundScale',
  ], 'Physical iOS Safari Save/Open workflow')
  assertExactKeys(run.workflow.onlineExport, ['completed'], 'Physical iOS Safari online export')
  assertExactKeys(run.workflow.offline, [
    'originDisconnected',
    'networkProbeFailed',
    'reloaded',
    'recoveredProject',
    'edited',
  ], 'Physical iOS Safari offline workflow')
  assertExactKeys(run.workflow.offlineExport, ['completed'], 'Physical iOS Safari offline export')
  assertExactKeys(run.workflow.cancellation, [
    'attempted',
    'beforeFileCount',
    'afterFileCount',
    'byteDelta',
    'noPartialFile',
  ], 'Physical iOS Safari cancellation workflow')
  const requiredTruths = [
    run.workflow.sourceImported,
    run.workflow.serviceWorker.controlledOnline,
    run.workflow.serviceWorker.controlledAfterOfflineReload,
    run.workflow.projectSaveOpen.saved,
    run.workflow.projectSaveOpen.opened,
    run.workflow.projectSaveOpen.restored,
    run.workflow.onlineExport.completed,
    run.workflow.offline.originDisconnected,
    run.workflow.offline.networkProbeFailed,
    run.workflow.offline.reloaded,
    run.workflow.offline.recoveredProject,
    run.workflow.offline.edited,
    run.workflow.offlineExport.completed,
    run.workflow.cancellation.attempted,
    run.workflow.cancellation.noPartialFile,
  ]
  if (requiredTruths.some((value) => value !== true)) {
    throw new Error('Physical iOS Safari workflow is incomplete.')
  }
  const cancellation = run.workflow.cancellation
  if (
    !Number.isSafeInteger(cancellation.beforeFileCount)
    || cancellation.beforeFileCount < 0
    || cancellation.afterFileCount !== cancellation.beforeFileCount
    || cancellation.byteDelta !== 0
  ) {
    throw new Error('Physical iOS Safari cancellation did not prove zero residual files and bytes.')
  }

  assertExactKeys(run.privacy, [
    'deviceIdentifiersRetained',
    'accountDataRetained',
    'personalDataRetained',
    'sourceAssetRetained',
    'sourceFilenameRetained',
  ], 'Physical iOS Safari privacy boundary')
  if (Object.values(run.privacy).some((value) => value !== false)) {
    throw new Error('Physical iOS Safari evidence must not retain personal identifiers, account data, or source material.')
  }

  assertExactKeys(run.artifacts, ['source', 'project', 'onlineZip', 'offlineZip'], 'Physical iOS Safari artifacts')
  const expectedArtifactPaths = {
    source: `${expectedRuntimePrefix}${physicalIosImportFilename}`,
    project: `${expectedRuntimePrefix}saved.icon-project`,
    onlineZip: `${expectedRuntimePrefix}online.zip`,
    offlineZip: `${expectedRuntimePrefix}offline.zip`,
  }
  for (const [role, expectedPath] of Object.entries(expectedArtifactPaths)) {
    if (run.artifacts[role]?.path !== expectedPath) {
      throw new Error(`Physical iOS Safari ${role} must use the generic privacy-safe runtime path ${expectedPath}.`)
    }
  }
  const references = Object.values(run.artifacts)
  if (new Set(references.map(({ path: artifactPath }) => artifactPath)).size !== references.length) {
    throw new Error('Physical iOS Safari artifact paths must be unique.')
  }
  const sourceFixtureBytes = await readPhysicalIosSourceFixture(repositoryRoot)
  const sourceInput = await readVerifiedRuntimeArtifact(
    repositoryRoot,
    run.artifacts.source,
    ['path', 'bytes', 'sha256'],
    'Physical iOS Safari aliased source',
  )
  if (!sourceInput.bytes.equals(sourceFixtureBytes)) {
    throw new Error('Physical iOS Safari aliased source differs from the committed clean-room fixture bytes.')
  }
  const projectSource = await readVerifiedRuntimeArtifact(
    repositoryRoot,
    run.artifacts.project,
    ['path', 'bytes', 'sha256'],
    'Physical iOS Safari transient project',
  )
  const project = await inspectSavedProject(
    projectSource.bytes,
    'Physical iOS Safari transient project',
    sourceFixtureBytes,
  )
  const projectWorkflow = run.workflow.projectSaveOpen
  if (
    projectWorkflow.schemaVersion !== project.schemaVersion
    || projectWorkflow.foregroundScale !== project.foregroundScale
    || projectWorkflow.restoredForegroundScale !== project.foregroundScale
  ) {
    throw new Error('Physical iOS Safari Save/Open restoration differs from the verified project bytes.')
  }

  const zipKeys = ['path', 'bytes', 'sha256', 'entries', 'artifactCount']
  const onlineSource = await readVerifiedRuntimeArtifact(
    repositoryRoot,
    run.artifacts.onlineZip,
    zipKeys,
    'Physical iOS Safari online ZIP',
  )
  const offlineSource = await readVerifiedRuntimeArtifact(
    repositoryRoot,
    run.artifacts.offlineZip,
    zipKeys,
    'Physical iOS Safari offline ZIP',
  )
  const zipInspections = {}
  for (const [label, reference, artifact] of [
    ['online', run.artifacts.onlineZip, onlineSource],
    ['offline', run.artifacts.offlineZip, offlineSource],
  ]) {
    const inspected = await inspectDefaultZip(
      artifact.bytes,
      `Physical iOS Safari ${label} ZIP`,
      project,
    )
    if (reference.entries !== inspected.entries || reference.artifactCount !== inspected.artifactCount) {
      throw new Error(`Physical iOS Safari ${label} ZIP counts differ from the retained bytes.`)
    }
    zipInspections[label] = inspected
  }
  if (run.artifacts.onlineZip.sha256 === run.artifacts.offlineZip.sha256) {
    throw new Error('Physical iOS Safari offline edit must produce a distinct verified ZIP.')
  }

  const version = run.browser.version
  const persistentRunBytes = Buffer.from(`${JSON.stringify({
    schemaVersion: 1,
    evidenceKind: physicalIosRuntimeKind,
    candidateId: run.candidateId,
    startedAt: run.startedAt,
    checkedAt: run.checkedAt,
    runtime: run.runtime,
    browser: run.browser,
    device: run.device,
    origin: run.origin,
    workflow: run.workflow,
    artifacts: {
      source: {
        retained: false,
        bytes: run.artifacts.source.bytes,
        sha256: run.artifacts.source.sha256,
      },
      project: {
        retained: false,
        bytes: run.artifacts.project.bytes,
        sha256: run.artifacts.project.sha256,
      },
      onlineZip: {
        retained: false,
        bytes: run.artifacts.onlineZip.bytes,
        sha256: run.artifacts.onlineZip.sha256,
        entries: run.artifacts.onlineZip.entries,
        artifactCount: run.artifacts.onlineZip.artifactCount,
        doctorSha256: zipInspections.online.doctorSha256,
        artifacts: zipInspections.online.artifactManifest,
      },
      offlineZip: {
        retained: false,
        bytes: run.artifacts.offlineZip.bytes,
        sha256: run.artifacts.offlineZip.sha256,
        entries: run.artifacts.offlineZip.entries,
        artifactCount: run.artifacts.offlineZip.artifactCount,
        doctorSha256: zipInspections.offline.doctorSha256,
        artifacts: zipInspections.offline.artifactManifest,
      },
    },
    privacy: run.privacy,
  }, null, 2)}\n`)
  return {
    family: physicalIosFamily,
    version,
    artifacts: [
      { filename: `${physicalIosFamily}-${version}-run.json`, bytes: persistentRunBytes },
    ],
  }
}

async function loadBrowserRun(repositoryRoot, candidate, releasePlan, runPath) {
  const source = await readRuntimeFile(repositoryRoot, runPath, 'Browser run')
  let run
  try {
    run = JSON.parse(source.bytes.toString('utf8'))
  } catch (error) {
    throw new Error(`Browser run is not valid JSON: ${error.message}`)
  }
  if (run?.browser?.family === physicalIosFamily) {
    const physical = await loadPhysicalIosRun(repositoryRoot, source, run, candidate.candidateId)
    return { ...physical, checkedAt: run.checkedAt, run }
  }
  const identity = assertCommonRun(run, candidate, releasePlan, runPath)
  const artifacts = chromiumFamilies.has(identity.family)
    ? await loadChromiumRun(repositoryRoot, source, run, identity)
    : await loadWebDriverRun(repositoryRoot, source, run, identity)
  return { ...identity, checkedAt: run.checkedAt, run, artifacts }
}

async function ensureDirectory(repositoryRoot, relativePath) {
  const resolvedRoot = await realpath(repositoryRoot)
  let current = resolvedRoot
  for (const segment of relativePath.split('/')) {
    if (!/^[a-zA-Z0-9._-]+$/.test(segment) || segment === '.' || segment === '..') {
      throw new Error(`Unsafe browser evidence directory segment: ${segment}.`)
    }
    current = path.join(current, segment)
    try {
      const stats = await lstat(current)
      if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error(`${segment} must be a real directory.`)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
      try {
        await mkdir(current)
      } catch (mkdirError) {
        if (mkdirError?.code !== 'EEXIST') throw mkdirError
      }
      const stats = await lstat(current)
      if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error(`${segment} must be a real directory.`)
    }
  }
  return current
}

async function writeAtomically(directory, filename, bytes) {
  if (!/^[a-zA-Z0-9._-]+$/.test(filename) || filename.startsWith('.')) {
    throw new Error(`Unsafe browser evidence filename: ${filename}.`)
  }
  const temporary = path.join(directory, `.${filename}.${process.pid}-${randomUUID()}.tmp`)
  const destination = path.join(directory, filename)
  try {
    await writeFile(temporary, bytes, { flag: 'wx' })
    await rename(temporary, destination)
  } finally {
    await unlink(temporary).catch((error) => {
      if (error?.code !== 'ENOENT') throw error
    })
  }
}

async function assertExactArtifactDirectory(directory, sources) {
  const before = await lstat(directory)
  if (!before.isDirectory() || before.isSymbolicLink()) throw new Error('Browser evidence run path must be a real directory.')
  const expected = sources.map(({ filename }) => filename).sort()
  const actual = (await readdir(directory)).sort()
  if (new Set(expected).size !== expected.length || JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error('Existing browser evidence run has an unexpected artifact set.')
  }
  for (const source of sources) {
    const bytes = await readRegularFileNoFollow(
      path.join(directory, source.filename),
      `Browser evidence artifact ${source.filename}`,
    )
    if (!bytes.equals(source.bytes)) {
      throw new Error(`Existing browser evidence artifact differs: ${source.filename}.`)
    }
  }
  const after = await lstat(directory)
  if (
    !after.isDirectory()
    || after.isSymbolicLink()
    || before.dev !== after.dev
    || before.ino !== after.ino
  ) throw new Error('Browser evidence run path changed during validation.')
}

async function removeExactArtifactDirectory(directory, sources) {
  await assertExactArtifactDirectory(directory, sources)
  for (const source of sources) {
    const filePath = path.join(directory, source.filename)
    const stats = await lstat(filePath)
    if (!stats.isFile() || stats.isSymbolicLink()) {
      throw new Error(`Browser evidence artifact ${source.filename} must remain a regular non-symlink file.`)
    }
    await unlink(filePath)
  }
  if ((await readdir(directory)).length !== 0) {
    throw new Error('Browser evidence run path was not empty after exact cleanup.')
  }
  await rmdir(directory)
}

function manifestReferencesPrefix(bytes, relativePrefix) {
  let manifest
  try {
    manifest = JSON.parse(bytes.toString('utf8'))
  } catch {
    return true
  }
  return manifest?.requirements?.some((requirement) => requirement?.evidence?.some(
    (reference) => typeof reference?.path === 'string' && reference.path.startsWith(relativePrefix),
  )) ?? true
}

function artifactReference(relativePrefix, source) {
  return {
    path: `${relativePrefix}${source.filename}`,
    bytes: source.bytes.byteLength,
    sha256: sha256(source.bytes),
  }
}

export async function recordBrowserReleaseEvidence(
  repositoryRoot,
  runPaths,
  {
    beforeManifestCommit = async () => {},
    resolveOfficialPlan,
  } = {},
) {
  if (!Array.isArray(runPaths) || runPaths.length === 0) throw new Error('At least one browser --run path is required.')
  const initialResult = await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
  const candidate = await verifyReleaseCandidate(repositoryRoot)
  const candidateHash = candidatePattern.exec(candidate.candidateId)?.[1]
  if (!candidateHash || initialResult.candidateId !== candidate.candidateId) {
    throw new Error('Browser evidence requires a synchronized verified release candidate.')
  }
  const preflight = await verifyBrowserReleasePlanFreshness(repositoryRoot, { resolveOfficialPlan })
  if (candidate.browserReleasePlan.planId !== preflight.plan.planId) {
    throw new Error('Browser evidence candidate is not bound to the current official browser release plan.')
  }
  const manifestPath = path.join(await realpath(repositoryRoot), ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))
  const manifest = await readStoredMvpEvidence(repositoryRoot)
  const initialManifestBytes = await readRegularFileNoFollow(manifestPath, 'MVP evidence manifest')
  let manifestSnapshot
  try {
    manifestSnapshot = JSON.parse(initialManifestBytes.toString('utf8'))
  } catch (error) {
    throw new Error(`MVP evidence manifest is not valid JSON: ${error.message}`)
  }
  if (JSON.stringify(manifestSnapshot) !== JSON.stringify(manifest)) {
    throw new Error('MVP evidence manifest changed while its initial snapshot was being read.')
  }
  const runs = []
  const identities = new Set()
  for (const runPath of runPaths) {
    const evidence = await loadBrowserRun(repositoryRoot, candidate, preflight.plan, runPath)
    const key = `${evidence.family}-${evidence.version}`
    if (identities.has(key)) throw new Error(`Duplicate browser evidence row: ${key}.`)
    identities.add(key)
    runs.push(evidence)
  }
  runs.sort((left, right) => `${left.family}-${left.version}`.localeCompare(`${right.family}-${right.version}`))

  const runHash = createHash('sha256')
  for (const evidence of runs) {
    for (const artifact of evidence.artifacts) {
      runHash.update(artifact.filename).update('\0').update(artifact.bytes).update('\0')
    }
  }
  const runId = runHash.digest('hex')
  const relativePrefix = `${persistentPrefix}${candidateHash}/${runId}/`
  const artifacts = []
  for (const evidence of runs) {
    for (const source of evidence.artifacts) {
      artifacts.push(artifactReference(relativePrefix, source))
    }
  }

  const gateRecord = {
    schemaVersion: 1,
    candidateId: candidate.candidateId,
    requirementId: 'offline-browser-matrix',
    status: 'passed',
    observedAt: new Date(Math.max(...runs.map((run) => Date.parse(run.checkedAt)))).toISOString(),
    method: 'Candidate-bound real-browser online, Save/Open, atomic export, and offline export matrix',
    environment: {
      os: `${os.platform()} ${os.release()}`,
      architecture: os.arch(),
      node: process.version,
      browserReleasePlanId: preflight.plan.planId,
      absentRows: preflight.plan.matrix
        .filter((row) => row.status === 'absent-not-installed')
        .map(({ family, rank, version }) => ({ family, rank, version, status: 'absent-not-installed' })),
      rows: runs.map(({ family, version, rank, run }) => ({
        family,
        version,
        ...(rank ? { rank } : {}),
        ...(family === physicalIosFamily ? {
          runtimeKind: run.runtime.kind,
          origin: run.origin,
          deviceClass: run.device.class,
          deviceModel: run.device.model,
          osName: run.device.os.name,
          osVersion: run.device.os.version,
          osBuild: run.device.os.build,
        } : {
          executableSha256: run.browser.executableSha256,
          driverSha256: run.browser.driverSha256 ?? null,
        }),
      })),
    },
    commands: [
      ...runPaths.map((runPath) => `Run the candidate-bound browser command that produced ${runPath}`),
      recordCommand,
    ],
    assertions: [
      ...runs.map(({ family, version }) => `${family} ${version} passed its complete candidate-bound real-browser row.`),
      ...preflight.plan.matrix
        .filter((row) => row.status === 'absent-not-installed')
        .map(({ family, rank, version }) => `${family} ${rank} ${version} was recorded absent-not-installed on this host and was not executed.`),
      'These rows are partial matrix evidence only; host-bound coverage claims cite only rows actually executed, and every absent-version row, the physical iOS Safari row, and the release-freshness authority remain explicit gaps until independently complete.',
    ],
    artifacts,
  }
  const recordBytes = Buffer.from(`${JSON.stringify(gateRecord, null, 2)}\n`)
  const recordFilename = 'gate-offline-browser-matrix-partial.json'
  const recordReference = {
    path: `${relativePrefix}${recordFilename}`,
    bytes: recordBytes.byteLength,
    sha256: sha256(recordBytes),
    candidateId: candidate.candidateId,
  }

  const requirement = manifest.requirements.find((entry) => entry.id === 'offline-browser-matrix')
  if (!requirement) throw new Error('MVP evidence manifest is missing offline-browser-matrix.')
  const rowSummary = runs.map(({ family, version }) => `${family} ${version}`).join(', ')
  const requirements = manifest.requirements.map((entry) => entry.id === requirement.id ? {
    ...entry,
    status: 'unsupported',
    commands: entry.commands.includes(recordCommand) ? entry.commands : [...entry.commands, recordCommand],
    evidence: [
      ...entry.evidence.filter((reference) => (
        reference.candidateId === candidate.candidateId && !reference.path.startsWith(persistentPrefix)
      )),
      recordReference,
    ],
    blockers: [
      'Browser matrix rows are host-bound: previous-version desktop rows are recorded absent-not-installed on this host (see the recorded plan), the physical iOS Safari authority remains separate, and coverage claims cite only rows actually executed.',
    ],
    note: `Candidate-bound partial real-browser rows recorded: ${rowSummary}.`,
  } : entry)
  const updatedManifest = {
    ...manifest,
    overallStatus: requirements.every((entry) => entry.status === 'passed') ? 'passed' : 'incomplete',
    requirements,
  }
  const updatedManifestBytes = Buffer.from(`${JSON.stringify(updatedManifest, null, 2)}\n`)
  const persistentSources = [
    ...runs.flatMap((evidence) => evidence.artifacts),
    { filename: recordFilename, bytes: recordBytes },
  ]

  await beforeManifestCommit()
  await verifyReleaseCandidate(repositoryRoot)
  const postflight = await verifyBrowserReleasePlanFreshness(repositoryRoot, { resolveOfficialPlan })
  if (postflight.plan.planId !== preflight.plan.planId) {
    throw new Error('Official browser release plan changed while browser evidence was being recorded.')
  }
  if (!(await readRegularFileNoFollow(manifestPath, 'MVP evidence manifest')).equals(initialManifestBytes)) {
    throw new Error('MVP evidence manifest changed while browser evidence was being recorded.')
  }
  const repositoryRealPath = await realpath(repositoryRoot)
  const finalDirectory = path.join(repositoryRealPath, `${persistentPrefix}${candidateHash}`, runId)
  let stagingDirectory
  let promotedByThisCall = false
  return withMvpEvidenceManifestTransaction(repositoryRoot, async ({ commit, readManifestBytes }) => {
    try {
      if (!(await readManifestBytes()).equals(initialManifestBytes)) {
        throw new Error('MVP evidence manifest changed before the browser evidence manifest lock was acquired.')
      }
      try {
        await assertExactArtifactDirectory(finalDirectory, persistentSources)
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error
        stagingDirectory = await ensureDirectory(
          repositoryRoot,
          `.tmp/browser-evidence-promotion/${candidateHash}/${runId}-${randomUUID()}`,
        )
        for (const source of persistentSources) {
          await writeAtomically(stagingDirectory, source.filename, source.bytes)
        }
        await assertExactArtifactDirectory(stagingDirectory, persistentSources)
        await verifyReleaseCandidate(repositoryRoot)
        const stagingPostflight = await verifyBrowserReleasePlanFreshness(repositoryRoot, { resolveOfficialPlan })
        if (stagingPostflight.plan.planId !== preflight.plan.planId) {
          throw new Error('Official browser release plan changed while browser artifacts were being staged.')
        }
        if (!(await readManifestBytes()).equals(initialManifestBytes)) {
          throw new Error('MVP evidence manifest changed while browser artifacts were being staged.')
        }
        try {
          await ensureDirectory(repositoryRoot, `${persistentPrefix}${candidateHash}`)
          await rename(stagingDirectory, finalDirectory)
          promotedByThisCall = true
          stagingDirectory = undefined
        } catch (error) {
          if (!['EEXIST', 'ENOTEMPTY'].includes(error?.code)) throw error
          await assertExactArtifactDirectory(finalDirectory, persistentSources)
        }
      }

      await verifyReleaseCandidate(repositoryRoot)
      const commitPostflight = await verifyBrowserReleasePlanFreshness(repositoryRoot, { resolveOfficialPlan })
      if (commitPostflight.plan.planId !== preflight.plan.planId) {
        throw new Error('Official browser release plan changed immediately before manifest commit.')
      }
      const result = await commit({
        expectedBytes: initialManifestBytes,
        updatedBytes: updatedManifestBytes,
        changedMessage: 'MVP evidence manifest changed immediately before browser evidence commit.',
        verificationMessage: 'MVP evidence manifest changed before the browser evidence commit was verified.',
        verify: () => verifyMvpEvidence(repositoryRoot, { requireComplete: false }),
      })
      return { ...result, browserRun: relativePrefix.slice(0, -1), rows: [...identities].sort() }
    } catch (error) {
      if (promotedByThisCall) {
        try {
          const liveManifestBytes = await readManifestBytes()
          if (!manifestReferencesPrefix(liveManifestBytes, relativePrefix)) {
            await removeExactArtifactDirectory(finalDirectory, persistentSources)
          }
        } catch {
          // Never let cleanup hide the primary recording failure.
        }
      }
      throw error
    } finally {
      if (stagingDirectory?.startsWith(path.join(repositoryRealPath, '.tmp', 'browser-evidence-promotion'))) {
        await removeExactArtifactDirectory(stagingDirectory, persistentSources).catch(() => {})
      }
    }
  })
}

function runArguments(arguments_) {
  if (arguments_.length === 0 || arguments_.length % 2 !== 0) {
    throw new Error('Usage: node scripts/record-browser-release-evidence.mjs --run <path> [--run <path> ...]')
  }
  const paths = []
  for (let index = 0; index < arguments_.length; index += 2) {
    if (arguments_[index] !== '--run' || !arguments_[index + 1]) {
      throw new Error('Usage: node scripts/record-browser-release-evidence.mjs --run <path> [--run <path> ...]')
    }
    paths.push(arguments_[index + 1])
  }
  return paths
}

async function main() {
  const paths = runArguments(process.argv.slice(2))
  console.log(JSON.stringify(await recordBrowserReleaseEvidence(root, paths), null, 2))
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
