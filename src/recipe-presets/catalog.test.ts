import { describe, expect, it } from 'vitest'
import fixtureData from '../../fixtures/recipe-presets/recipe-presets.v1.json'
import { recipePresetCatalog, type RecipePreset } from './catalog'

function assertRecipePresetIsDeeplyReadonly(preset: RecipePreset): void {
  // @ts-expect-error Recipe Presets are deeply readonly after governed selection.
  preset.recipe.foreground.scale = 1
}

void assertRecipePresetIsDeeplyReadonly

describe('governed Recipe Preset catalog', () => {
  it('exposes deterministic immutable catalog identity and named presets', () => {
    expect(recipePresetCatalog.identity).toEqual({
      registryId: 'icon-recipe-presets',
      registryVersion: '1.0.0',
      registryFingerprint: fixtureData.registryFingerprint,
    })
    expect(recipePresetCatalog.list().map(({ id, name, version }) => ({ id, name, version }))).toEqual([
      { id: 'calm-blue', name: 'Calm Blue', version: '1.0.0' },
      { id: 'soft-depth', name: 'Soft Depth', version: '1.0.0' },
    ])
    expect(recipePresetCatalog.list().every((summary) => !('recipe' in summary))).toBe(true)
    expect(Object.isFrozen(recipePresetCatalog.identity)).toBe(true)
    expect(Object.isFrozen(recipePresetCatalog.list())).toBe(true)
    expect(recipePresetCatalog.list().every(Object.isFrozen)).toBe(true)
  })

  it('verifies the registry and every normalized complete preset entry fingerprint', async () => {
    await expect(recipePresetCatalog.verifyIntegrity()).resolves.toEqual({
      registryId: 'icon-recipe-presets',
      registryVersion: '1.0.0',
      expectedFingerprint: fixtureData.registryFingerprint,
      actualFingerprint: fixtureData.registryFingerprint,
      valid: true,
      issues: [],
    })
  })

  it('reports recipe and registry fingerprint drift without accepting changed values', async () => {
    const changed = structuredClone(fixtureData) as unknown as {
      presets: Array<{ recipe: { foreground: { scale: number } } }>
    }
    changed.presets[0].recipe.foreground.scale = 0.91

    const result = await recipePresetCatalog.verifyIntegrity(changed)
    expect(result.valid).toBe(false)
    expect(result.issues).toEqual([
      'calm-blue: normalized preset fingerprint does not match.',
      'Recipe Preset registry content does not match registryFingerprint.',
    ])
  })

  it('rejects duplicate ids, image backgrounds, and every unknown or deferred field', async () => {
    const duplicate = structuredClone(fixtureData) as unknown as { presets: Array<{ id: string }> }
    duplicate.presets[1].id = duplicate.presets[0].id
    await expect(recipePresetCatalog.verifyIntegrity(duplicate)).rejects.toThrow(/Duplicate Recipe Preset id/)

    const image = structuredClone(fixtureData) as unknown as {
      presets: Array<{ recipe: { background: unknown } }>
    }
    image.presets[0].recipe.background = { kind: 'image', asset: 'forbidden.png' }
    await expect(recipePresetCatalog.verifyIntegrity(image)).rejects.toThrow()

    const deferred = structuredClone(fixtureData) as unknown as {
      presets: Array<{ recipe: { foreground: Record<string, unknown> } }>
    }
    deferred.presets[0].recipe.foreground.glow = 0.5
    await expect(recipePresetCatalog.verifyIntegrity(deferred)).rejects.toThrow()

    const random = structuredClone(fixtureData) as unknown as Record<string, unknown>
    random.shuffle = true
    await expect(recipePresetCatalog.verifyIntegrity(random)).rejects.toThrow()
  })

  it('selects a verified by-value preset and rejects unknown ids', async () => {
    const preset = await recipePresetCatalog.select('soft-depth')
    expect(preset).toEqual(fixtureData.presets[1])
    expect(Object.isFrozen(preset)).toBe(true)
    expect(Object.isFrozen(preset.recipe)).toBe(true)
    await expect(recipePresetCatalog.select('missing')).rejects.toMatchObject({ code: 'recipe-preset.unknown' })
  })
})
