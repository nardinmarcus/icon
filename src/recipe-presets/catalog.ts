import { z } from 'zod'
import fixtureData from '../../fixtures/recipe-presets/recipe-presets.v1.json'
import { IconError } from '../core/IconError'
import { canonicalJson } from '../core/canonical-json'
import { deepFreeze } from '../core/freeze'

const fingerprintSchema = z.string().regex(/^[a-f0-9]{64}$/)
const versionSchema = z.string().regex(/^\d+\.\d+\.\d+$/)
const colorSchema = z.object({
  red: z.number().int().min(0).max(255),
  green: z.number().int().min(0).max(255),
  blue: z.number().int().min(0).max(255),
  alpha: z.number().int().min(0).max(255),
}).strict()
const backgroundSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('solid'),
    color: colorSchema,
  }).strict(),
  z.object({
    kind: z.literal('linear-gradient'),
    startColor: colorSchema,
    endColor: colorSchema,
    angleDegrees: z.number().min(0).lt(360),
  }).strict(),
])
const foregroundSchema = z.object({
  scale: z.number().positive().max(4),
  positionX: z.number().min(-1).max(1),
  positionY: z.number().min(-1).max(1),
  padding: z.number().min(0).max(0.45),
  trim: z.boolean(),
  effect: z.enum(['none', 'drop-shadow', 'cast-shadow', 'score']),
}).strict()
const presetSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  version: versionSchema,
  name: z.string().min(1).max(80).refine((value) => !/[\r\n]/.test(value)),
  fingerprint: fingerprintSchema,
  recipe: z.object({
    background: backgroundSchema,
    foreground: foregroundSchema,
  }).strict(),
}).strict()
const catalogSchema = z.object({
  schemaVersion: z.literal(1),
  registryId: z.literal('icon-recipe-presets'),
  registryVersion: versionSchema,
  registryFingerprint: fingerprintSchema,
  presets: z.array(presetSchema).min(1).max(20),
}).strict().superRefine((catalog, context) => {
  const ids = new Set<string>()
  for (const [index, preset] of catalog.presets.entries()) {
    if (ids.has(preset.id)) {
      context.addIssue({
        code: 'custom',
        path: ['presets', index, 'id'],
        message: `Duplicate Recipe Preset id: ${preset.id}.`,
      })
    }
    ids.add(preset.id)
  }
})

type RecipePresetCatalogFixture = z.infer<typeof catalogSchema>
type DeepReadonly<T> = T extends object
  ? { readonly [Key in keyof T]: DeepReadonly<T[Key]> }
  : T

type RecipePresetCatalogValue = DeepReadonly<RecipePresetCatalogFixture>
export type RecipePreset = DeepReadonly<z.infer<typeof presetSchema>>

export type RecipePresetCatalogIntegrityResult = Readonly<{
  registryId: string
  registryVersion: string
  expectedFingerprint: string
  actualFingerprint: string
  valid: boolean
  issues: readonly string[]
}>

export type RecipePresetSummary = Readonly<Pick<RecipePreset, 'id' | 'version' | 'name'>>

export type RecipePresetCatalog = Readonly<{
  identity: Readonly<{
    registryId: string
    registryVersion: string
    registryFingerprint: string
  }>
  list(): readonly RecipePresetSummary[]
  select(id: string): Promise<RecipePreset>
  verifyIntegrity(value?: unknown): Promise<RecipePresetCatalogIntegrityResult>
  resolve(value: unknown): RecipePreset
}>

async function sha256(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(value))
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function normalizedPresetEntry(registryVersion: string, preset: RecipePreset) {
  return {
    registryVersion,
    preset: {
      id: preset.id,
      version: preset.version,
      name: preset.name,
      recipe: preset.recipe,
    },
  }
}

export function createRecipePresetCatalogSnapshot(value: unknown): RecipePresetCatalog {
  const fixture: RecipePresetCatalogValue = deepFreeze(catalogSchema.parse(value))
  const summaries = deepFreeze(fixture.presets.map(({ id, version, name }) => ({ id, version, name })))

  async function verifyIntegrity(
    input: unknown = fixture,
  ): Promise<RecipePresetCatalogIntegrityResult> {
    const candidate = catalogSchema.parse(input)
    const issues: string[] = []
    for (const preset of candidate.presets) {
      const actualFingerprint = await sha256(normalizedPresetEntry(candidate.registryVersion, preset))
      if (actualFingerprint !== preset.fingerprint) {
        issues.push(`${preset.id}: normalized preset fingerprint does not match.`)
      }
    }
    const { registryFingerprint, ...registryContent } = candidate
    const actualFingerprint = await sha256(registryContent)
    if (actualFingerprint !== registryFingerprint) {
      issues.push('Recipe Preset registry content does not match registryFingerprint.')
    }
    return deepFreeze({
      registryId: candidate.registryId,
      registryVersion: candidate.registryVersion,
      expectedFingerprint: registryFingerprint,
      actualFingerprint,
      valid: issues.length === 0,
      issues,
    })
  }

  async function select(id: string): Promise<RecipePreset> {
    const integrity = await verifyIntegrity()
    if (!integrity.valid) {
      throw new IconError('recipe-preset.integrity', 'Recipe Preset catalog integrity verification failed.', {
        issues: integrity.issues,
      })
    }
    const preset = fixture.presets.find((candidate) => candidate.id === id)
    if (!preset) throw new IconError('recipe-preset.unknown', `Unknown Recipe Preset: ${id}.`)
    return preset
  }

  function resolve(input: unknown): RecipePreset {
    const candidate = presetSchema.parse(input)
    const governed = fixture.presets.find((preset) => (
      preset.id === candidate.id && preset.version === candidate.version
    ))
    if (!governed || canonicalJson(candidate) !== canonicalJson(governed)) {
      throw new IconError(
        'recipe-preset.integrity',
        'Recipe Preset does not match its governed catalog entry.',
        { presetId: candidate.id, presetVersion: candidate.version },
      )
    }
    return governed
  }

  return deepFreeze({
    identity: {
      registryId: fixture.registryId,
      registryVersion: fixture.registryVersion,
      registryFingerprint: fixture.registryFingerprint,
    },
    list: (): readonly RecipePresetSummary[] => summaries,
    select,
    verifyIntegrity,
    resolve,
  })
}

export const recipePresetCatalog = createRecipePresetCatalogSnapshot(fixtureData)

export function resolveGovernedRecipePreset(value: unknown): RecipePreset {
  return recipePresetCatalog.resolve(value)
}

export type { RecipePresetCatalogFixture }
