import { describe, expect, it, vi } from 'vitest'
import fixtureData from '../../fixtures/recipe-presets/recipe-presets.v1.json'
import { createArtifactNode, textBytes, type PlatformAdapter } from '../export/artifact'
import { createExportService } from '../export/export-project'
import { unpackZip } from '../export/zip'
import { createProjectHistory } from '../history/project-history'
import { importPathOnlySvg } from '../import/svg'
import { createDefaultProject, snapshotProject } from '../model/project'
import type { ProjectDocument } from '../model/types'
import { webAdapter } from '../platforms/web/adapter'
import { webIntegrationReadme } from '../platforms/web/integration-readme'
import { openIconProject, saveIconProject } from '../project-file/icon-project'
import { createMemoryRecoveryBackend, createRecoveryService } from '../recovery/recovery'
import {
  createRecipePresetCatalogSnapshot,
  recipePresetCatalog,
  type RecipePresetCatalogFixture,
} from './catalog'
import { applyRecipePresetToHistory } from './recipe-presets'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><path d="M0 0h4v4z"/></svg>'

const deterministicWebAdapter: PlatformAdapter<'web'> = Object.freeze({
  ...webAdapter,
  async render(plan, signal) {
    signal?.throwIfAborted()
    const definition = plan.definitions.find(({ artifactId }) => artifactId === 'web-integration-readme')
    if (!definition) throw new Error('Expected the governed Web integration README definition.')
    return [await createArtifactNode({
      target: 'web',
      definition,
      bytes: textBytes(webIntegrationReadme),
      fixtures: plan.fixtures,
      profile: plan.profile,
    })]
  },
})

function laterCatalogValue(): RecipePresetCatalogFixture {
  const value = structuredClone(fixtureData) as RecipePresetCatalogFixture
  value.registryVersion = '2.0.0'
  value.registryFingerprint = '795052e35d8b0c3f031f155bd01df01edddec61bdfceaacfb7ed35d823eabe0e'
  value.presets[0].fingerprint = 'f6dbd0d5f699d3a9d96b0712859255f2be1107799ca3d4c4a4ee5f458515ffca'
  value.presets[1].version = '2.0.0'
  value.presets[1].fingerprint = '4cab303887ea43e7e0a6f05ddf98755d637f3635fae15e617b477f8b5a5f525e'
  value.presets[1].recipe.foreground.scale = 0.91
  return value
}

async function download(project: ProjectDocument) {
  return createExportService({
    adapters: [deterministicWebAdapter],
    validate: async () => {},
  }).exportProject(project)
}

describe('Recipe Preset lifecycle', () => {
  it('persists a real applied Recipe Preset by value through schema 10 Save/Open and Recovery across a later catalog revision with identical Doctor and Download output', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-08-10T00:00:00.000Z'))
    try {
      const source = await importPathOnlySvg({
        name: 'Recipe Preset lifecycle.svg',
        text: svg,
        byteLength: new TextEncoder().encode(svg).byteLength,
      })
      const selected = await recipePresetCatalog.select('soft-depth')
      const initialProject = snapshotProject({
        ...createDefaultProject(source),
        enabledTargets: ['web'],
      })
      const initialHistory = createProjectHistory(initialProject)
      const appliedHistory = applyRecipePresetToHistory(initialHistory, selected)
      const appliedProject = appliedHistory.present

      expect(appliedHistory.past).toHaveLength(1)
      expect(appliedProject.recipe).toEqual(selected.recipe)
      expect(appliedProject.recipe).not.toBe(selected.recipe)

      const saved = await saveIconProject(appliedProject)
      const savedDocument = JSON.parse(
        new TextDecoder().decode(unpackZip(saved.bytes)['project.json']),
      ) as { schemaVersion: number; appliedRecipePreset?: unknown }
      expect(savedDocument).toMatchObject({
        schemaVersion: 11,
        appliedRecipePreset: appliedProject.appliedRecipePreset,
      })

      const opened = await openIconProject(saved.bytes)
      if (opened.mode !== 'editable') throw new Error('Expected an editable schema 10 project.')
      expect(opened.project).toEqual(appliedProject)
      expect(opened.project.appliedRecipePreset).not.toBe(appliedProject.appliedRecipePreset)

      const recovery = createRecoveryService(createMemoryRecoveryBackend())
      await expect(recovery.save(opened.project)).resolves.toEqual({ mode: 'indexeddb' })
      const loaded = await recovery.load()
      if (loaded.project?.mode !== 'editable') throw new Error('Expected an editable recovered project.')
      const recoveredProject = loaded.project.project
      expect(recoveredProject).toEqual(opened.project)
      expect(recoveredProject.appliedRecipePreset).not.toBe(opened.project.appliedRecipePreset)

      const beforeRevision = await download(recoveredProject)
      const laterValue = laterCatalogValue()
      const laterCatalog = createRecipePresetCatalogSnapshot(laterValue)
      await expect(laterCatalog.verifyIntegrity()).resolves.toMatchObject({
        registryVersion: '2.0.0',
        expectedFingerprint: laterCatalog.identity.registryFingerprint,
        actualFingerprint: laterCatalog.identity.registryFingerprint,
        valid: true,
        issues: [],
      })
      const laterSelected = await laterCatalog.select('soft-depth')
      expect(Object.isFrozen(laterCatalog)).toBe(true)
      expect(Object.isFrozen(laterSelected.recipe.foreground)).toBe(true)
      expect(laterSelected).toMatchObject({
        id: 'soft-depth',
        version: '2.0.0',
        recipe: { foreground: { scale: 0.91 } },
      })
      expect(laterSelected.id).toBe(selected.id)
      expect(laterSelected.recipe).not.toEqual(recoveredProject.recipe)
      laterValue.presets[1].recipe.foreground.scale = 3

      expect(laterSelected.recipe.foreground.scale).toBe(0.91)
      expect(recoveredProject).toEqual(appliedProject)
      expect(recoveredProject.recipe.foreground.scale).toBe(0.78)
      expect(recoveredProject.appliedRecipePreset).toEqual({
        presetId: 'soft-depth',
        presetVersion: '1.0.0',
        presetFingerprint: fixtureData.presets[1].fingerprint,
      })

      const afterRevision = await download(recoveredProject)
      const beforeEntries = unpackZip(beforeRevision.bytes)
      const afterEntries = unpackZip(afterRevision.bytes)
      expect(afterRevision.report).toEqual(beforeRevision.report)
      expect(afterRevision.report.deliveryManifest).toEqual(beforeRevision.report.deliveryManifest)
      expect(afterEntries['icon-doctor.json']).toEqual(beforeEntries['icon-doctor.json'])
      expect(afterRevision.bytes).toEqual(beforeRevision.bytes)
    } finally {
      vi.useRealTimers()
    }
  })
})
