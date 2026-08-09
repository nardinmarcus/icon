import { describe, expect, it } from 'vitest'
import { createProjectHistory, redoProject, undoProject, type ProjectHistory } from '../history/project-history'
import { importPathOnlySvg } from '../import/svg'
import { createDefaultProject, snapshotProject } from '../model/project'
import type { ProjectDocument } from '../model/types'
import { recipePresetCatalog, type RecipePreset } from './catalog'
import * as recipePresetOperations from './recipe-presets'
import { applyRecipePreset, diffRecipePreset } from './recipe-presets'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><path d="M0 0h4v4z"/></svg>'

async function project(): Promise<ProjectDocument> {
  const base = createDefaultProject(await importPathOnlySvg({
    name: 'Preset.svg',
    text: svg,
    byteLength: svg.length,
  }))
  return snapshotProject({
    ...base,
    enabledTargets: ['ios', 'web'],
    overrides: {
      ios: {
        recipe: { foreground: { scale: 0.84 } },
        appearances: { dark: { enabled: true, recipe: { foreground: { padding: 0.12 } } } },
      },
      web: { subconfigs: { maskable: { recipe: { foreground: { positionY: 0.08 } } } } },
    },
    appliedRecipePreset: {
      presetId: 'historical-preset',
      presetVersion: '0.9.0',
      presetFingerprint: 'f'.repeat(64),
    },
  })
}

function withStaleScale(preset: RecipePreset): RecipePreset {
  return {
    ...preset,
    recipe: {
      ...preset.recipe,
      foreground: { ...preset.recipe.foreground, scale: 0.91 },
    },
  }
}

describe('Recipe Preset domain operations', () => {
  it('produces a deterministic scalar field diff before application', async () => {
    const input = await project()
    const preset = await recipePresetCatalog.select('soft-depth')
    const first = diffRecipePreset(input.recipe, preset)
    const second = diffRecipePreset(input.recipe, preset)

    expect(first).toEqual(second)
    expect(first).toEqual([
      { field: 'background.kind', before: 'solid', after: 'linear-gradient' },
      { field: 'background.color.red', before: 11, after: null },
      { field: 'background.color.green', before: 107, after: null },
      { field: 'background.color.blue', before: 211, after: null },
      { field: 'background.color.alpha', before: 255, after: null },
      { field: 'background.startColor.red', before: null, after: 45 },
      { field: 'background.startColor.green', before: null, after: 52 },
      { field: 'background.startColor.blue', before: null, after: 90 },
      { field: 'background.startColor.alpha', before: null, after: 255 },
      { field: 'background.endColor.red', before: null, after: 99 },
      { field: 'background.endColor.green', before: null, after: 102 },
      { field: 'background.endColor.blue', before: null, after: 241 },
      { field: 'background.endColor.alpha', before: null, after: 255 },
      { field: 'background.angleDegrees', before: null, after: 135 },
      { field: 'foreground.scale', before: 48 / 66, after: 0.78 },
      { field: 'foreground.positionX', before: 0, after: 0.04 },
      { field: 'foreground.positionY', before: 0, after: -0.03 },
      { field: 'foreground.padding', before: 0, after: 0.06 },
      { field: 'foreground.trim', before: false, after: true },
      { field: 'foreground.effect', before: 'none', after: 'drop-shadow' },
    ])
    expect(Object.isFrozen(first)).toBe(true)
    expect(first.every(Object.isFrozen)).toBe(true)
  })

  it('applies by value while preserving every protected project field and override', async () => {
    const input = await project()
    const preset = await recipePresetCatalog.select('calm-blue')
    const applied = applyRecipePreset(input, preset)

    expect(applied.recipe).toEqual(preset.recipe)
    expect(applied.recipe).not.toBe(preset.recipe)
    expect(applied.appliedRecipePreset).toEqual({
      presetId: preset.id,
      presetVersion: preset.version,
      presetFingerprint: preset.fingerprint,
    })
    expect(applied.schemaVersion).toBe(input.schemaVersion)
    expect(applied.name).toBe(input.name)
    expect(applied.source).toBe(input.source)
    expect(applied.sourceOrigin).toBe(input.sourceOrigin)
    expect(applied.enabledTargets).toBe(input.enabledTargets)
    expect(applied.overrides).toBe(input.overrides)
    expect(applied.overrides).toEqual(input.overrides)
    expect(Object.isFrozen(applied)).toBe(true)
  })

  it('applies one preset as exactly one undoable project edit', async () => {
    const input = await project()
    const preset = await recipePresetCatalog.select('soft-depth')
    const history = createProjectHistory(input)
    const applyRecipePresetToHistory = Reflect.get(
      recipePresetOperations,
      'applyRecipePresetToHistory',
    ) as ((current: ProjectHistory, selected: RecipePreset) => ProjectHistory) | undefined

    expect(applyRecipePresetToHistory).toBeTypeOf('function')
    const applied = applyRecipePresetToHistory!(history, preset)

    expect(applied.past).toHaveLength(1)
    expect(applied.future).toHaveLength(0)
    expect(applied.present.recipe).toEqual(preset.recipe)
    expect(applied.present.appliedRecipePreset).toEqual({
      presetId: preset.id,
      presetVersion: preset.version,
      presetFingerprint: preset.fingerprint,
    })
    expect(applied.present.source).toEqual(history.present.source)
    expect(applied.present.enabledTargets).toEqual(history.present.enabledTargets)
    expect(applied.present.overrides).toEqual(history.present.overrides)

    const undone = undoProject(applied)
    expect(undone.present).toEqual(history.present)
    expect(redoProject(undone).present).toEqual(applied.present)
  })

  it('replaces historical provenance without creating a live registry link', async () => {
    const input = await project()
    const selected = structuredClone(await recipePresetCatalog.select('soft-depth'))
    const applied = applyRecipePreset(input, selected)
    const mutable = selected as unknown as { recipe: { foreground: { scale: number } } }
    mutable.recipe.foreground.scale = 3

    expect(applied.recipe.foreground.scale).toBe(0.78)
    expect(applied.appliedRecipePreset).toEqual({
      presetId: 'soft-depth',
      presetVersion: '1.0.0',
      presetFingerprint: selected.fingerprint,
    })
    expect(applied.appliedRecipePreset).not.toBe(input.appliedRecipePreset)

    const manuallyEdited = snapshotProject({
      ...applied,
      recipe: {
        ...applied.recipe,
        foreground: { ...applied.recipe.foreground, scale: 0.66 },
      },
    })
    expect(manuallyEdited.appliedRecipePreset).toEqual(applied.appliedRecipePreset)
  })

  it('rejects a stale fingerprint after a supported field changes before diff', async () => {
    const input = await project()
    const stale = withStaleScale(await recipePresetCatalog.select('calm-blue'))

    expect(() => diffRecipePreset(input.recipe, stale)).toThrow(/governed catalog entry/)
  })

  it('rejects a stale fingerprint after a supported field changes before apply', async () => {
    const input = await project()
    const stale = withStaleScale(await recipePresetCatalog.select('calm-blue'))

    expect(() => applyRecipePreset(input, stale)).toThrow(/governed catalog entry/)
  })

  it('rejects forged presets with image backgrounds or unknown fields at both seams', async () => {
    const input = await project()
    const selected = structuredClone(await recipePresetCatalog.select('calm-blue'))
    const image = selected as unknown as { recipe: { background: unknown } }
    image.recipe.background = { kind: 'image', asset: 'forbidden.png' }
    expect(() => diffRecipePreset(input.recipe, selected as RecipePreset)).toThrow()
    expect(() => applyRecipePreset(input, selected as RecipePreset)).toThrow()

    const unknown = structuredClone(await recipePresetCatalog.select('calm-blue')) as unknown as {
      recipe: { foreground: Record<string, unknown> }
    }
    unknown.recipe.foreground.shuffle = true
    expect(() => applyRecipePreset(input, unknown as unknown as RecipePreset)).toThrow()
  })
})
