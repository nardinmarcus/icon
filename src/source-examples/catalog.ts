import { z } from 'zod'
import orbitSvg from '../../fixtures/source-examples/assets/orbit.svg?raw'
import sparkSvg from '../../fixtures/source-examples/assets/spark.svg?raw'
import bracketsSvg from '../../fixtures/source-examples/assets/brackets.svg?raw'
import licenseNoticeMarkdown from '../../fixtures/source-examples/NOTICE.md?raw'
import fixtureData from '../../fixtures/source-examples/source-examples.v1.json'
import { IconError } from '../core/IconError'
import { deepFreeze } from '../core/freeze'
import { importPathOnlySvg } from '../import/svg'
import type { ImportedSvg, SourceOrigin } from '../model/types'

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/)
const fixtureHashSchema = z.string().regex(/^sha256-[a-f0-9]{64}$/)
const assetPathSchema = z.string().regex(/^assets\/[a-z][a-z0-9-]*\.svg$/)

const sampleSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  name: z.string().min(1).max(80),
  description: z.string().min(1).max(160),
  source: z.literal('Original artwork created for the Icon project.'),
  assetPath: assetPathSchema,
  byteLength: z.number().int().positive().max(20 * 1024 * 1024),
  sha256: sha256Schema,
  normalizedSha256: sha256Schema,
  copyright: z.literal('Icon project contributors'),
  license: z.object({
    spdx: z.literal('CC0-1.0'),
    attributionRequired: z.literal(false),
  }).strict(),
  notice: z.literal('NOTICE.md'),
}).strict()

const fixtureSchema = z.object({
  schemaVersion: z.literal(1),
  fixtureId: z.literal('source-examples'),
  fixtureVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  fixtureHash: fixtureHashSchema,
  checkedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  licenseNotice: z.object({
    path: z.literal('NOTICE.md'),
    byteLength: z.number().int().positive().max(1024 * 1024),
    sha256: sha256Schema,
  }).strict(),
  samples: z.array(sampleSchema).min(1).max(8),
}).strict().superRefine((fixture, context) => {
  const ids = new Set<string>()
  const paths = new Set<string>()
  for (const [index, sample] of fixture.samples.entries()) {
    if (ids.has(sample.id)) {
      context.addIssue({ code: 'custom', message: `Duplicate source example id: ${sample.id}.`, path: ['samples', index, 'id'] })
    }
    if (paths.has(sample.assetPath)) {
      context.addIssue({ code: 'custom', message: `Duplicate source example asset: ${sample.assetPath}.`, path: ['samples', index, 'assetPath'] })
    }
    ids.add(sample.id)
    paths.add(sample.assetPath)
  }
})

type SourceExampleFixture = z.infer<typeof fixtureSchema>

export type SourceExampleOrigin = Extract<SourceOrigin, { kind: 'sample' }>

export type SourceExampleSelection = Readonly<{
  source: ImportedSvg
  origin: SourceExampleOrigin
}>

export type SourceExampleSummary = Readonly<{
  id: string
  name: string
  description: string
  previewSvg: string
  svg: string
  rawSha256: string
  assetSha256: string
  normalizedSha256: string
  copyright: string
  license: 'CC0-1.0'
  attributionRequired: false
  notice: 'NOTICE.md'
}>

export type SourceExampleIntegrityResult = Readonly<{
  fixtureId: string
  expectedHash: string
  actualHash: string
  valid: boolean
  issues: readonly string[]
}>

const bundledResources = deepFreeze<Record<string, string>>({
  'assets/orbit.svg': orbitSvg,
  'assets/spark.svg': sparkSvg,
  'assets/brackets.svg': bracketsSvg,
  'NOTICE.md': licenseNoticeMarkdown,
})

const fixture = deepFreeze(fixtureSchema.parse(fixtureData))

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`
  const record = value as Readonly<Record<string, unknown>>
  const keys = Object.keys(record).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`).join(',')}}`
}

async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', Uint8Array.from(bytes).buffer)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function verifyIntegrity(
  value: unknown = fixture,
  resources: Readonly<Record<string, string>> = bundledResources,
): Promise<SourceExampleIntegrityResult> {
  const candidate = fixtureSchema.parse(value)
  const { fixtureHash, ...content } = candidate
  const actualHash = `sha256-${await sha256(canonicalize(content))}`
  const issues: string[] = []
  if (actualHash !== fixtureHash) issues.push('Registry content does not match fixtureHash.')

  const registeredPaths = candidate.samples.map((sample) => sample.assetPath).sort()
  const bundledPaths = Object.keys(resources).filter((path) => path.startsWith('assets/')).sort()
  if (JSON.stringify(registeredPaths) !== JSON.stringify(bundledPaths)) {
    issues.push('Registered source example assets do not match the bundled asset set.')
  }

  for (const sample of candidate.samples) {
    const text = resources[sample.assetPath]
    if (text === undefined) {
      issues.push(`${sample.id}: bundled SVG is missing.`)
      continue
    }
    const bytes = new TextEncoder().encode(text)
    if (bytes.byteLength !== sample.byteLength) issues.push(`${sample.id}: byteLength does not match.`)
    if (await sha256(text) !== sample.sha256) issues.push(`${sample.id}: raw SVG hash does not match.`)
    try {
      const imported = await importPathOnlySvg({ name: `${sample.name}.svg`, text, byteLength: bytes.byteLength })
      if (imported.sha256 !== sample.normalizedSha256) issues.push(`${sample.id}: normalized SVG hash does not match.`)
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'SVG import failed.'
      issues.push(`${sample.id}: ${message}`)
    }
  }

  const notice = resources[candidate.licenseNotice.path]
  if (notice === undefined) {
    issues.push('License notice is missing from the bundled resources.')
  } else {
    const noticeBytes = new TextEncoder().encode(notice)
    if (noticeBytes.byteLength !== candidate.licenseNotice.byteLength) {
      issues.push('License notice byteLength does not match.')
    }
    if (await sha256(notice) !== candidate.licenseNotice.sha256) {
      issues.push('License notice hash does not match.')
    }
  }

  return deepFreeze({
    fixtureId: candidate.fixtureId,
    expectedHash: fixtureHash,
    actualHash,
    valid: issues.length === 0,
    issues,
  })
}

const summaries = deepFreeze<readonly SourceExampleSummary[]>(fixture.samples.map((sample) => ({
  id: sample.id,
  name: sample.name,
  description: sample.description,
  previewSvg: bundledResources[sample.assetPath],
  svg: bundledResources[sample.assetPath],
  rawSha256: sample.sha256,
  assetSha256: sample.normalizedSha256,
  normalizedSha256: sample.normalizedSha256,
  copyright: sample.copyright,
  license: sample.license.spdx,
  attributionRequired: sample.license.attributionRequired,
  notice: sample.notice,
})))

async function select(id: string): Promise<SourceExampleSelection> {
  const integrity = await verifyIntegrity()
  if (!integrity.valid) {
    throw new IconError('source-example.integrity', 'Source example registry integrity verification failed.', {
      issues: integrity.issues,
    })
  }
  const sample = fixture.samples.find((candidate) => candidate.id === id)
  if (!sample) throw new IconError('source-example.unknown', `Unknown source example: ${id}.`)
  const text = bundledResources[sample.assetPath]
  const bytes = new TextEncoder().encode(text)
  if (bytes.byteLength !== sample.byteLength || await sha256(text) !== sample.sha256) {
    throw new IconError('source-example.asset-integrity', `Source example asset changed: ${id}.`)
  }
  const source = await importPathOnlySvg({ name: `${sample.name}.svg`, text, byteLength: bytes.byteLength })
  if (source.sha256 !== sample.normalizedSha256) {
    throw new IconError('source-example.normalization', `Source example normalized output changed: ${id}.`)
  }
  return deepFreeze({
    source,
    origin: {
      kind: 'sample' as const,
      sampleId: sample.id,
      sampleName: sample.name,
      registryId: fixture.fixtureId,
      registryVersion: fixture.fixtureVersion,
      registryHash: fixture.fixtureHash,
      assetSha256: sample.normalizedSha256,
      license: sample.license.spdx,
    },
  })
}

export const sourceExampleCatalog = deepFreeze({
  fixture: {
    fixtureId: fixture.fixtureId,
    fixtureVersion: fixture.fixtureVersion,
    fixtureHash: fixture.fixtureHash,
    checkedAt: fixture.checkedAt,
  },
  list: (): readonly SourceExampleSummary[] => summaries,
  select,
  verifyIntegrity,
})

export type { SourceExampleFixture }
