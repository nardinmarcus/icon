import { describe, expect, it } from 'vitest'
import { createDefaultProject, replaceProjectSource, snapshotProject } from '../model/project'
import { importPathOnlySvg } from '../import/svg'
import {
  beginProjectGesture,
  commitProject,
  createProjectHistory,
  endProjectGesture,
  redoProject,
  undoProject,
  updateProjectGesture,
} from './project-history'
import type { ImportedRaster, ImportedSource, SourceOrigin } from '../model/types'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><path d="M0 0h4v4z"/></svg>'

async function project() {
  return createDefaultProject(await importPathOnlySvg({ name: 'History.svg', text: svg, byteLength: svg.length }))
}

function withScale(input: Awaited<ReturnType<typeof project>>, foregroundScale: number) {
  return snapshotProject({
    ...input,
    recipe: { ...input.recipe, foreground: { ...input.recipe.foreground, scale: foregroundScale } },
  })
}

function sampleOrigin(source: ImportedSource): SourceOrigin {
  return {
    kind: 'sample',
    sampleId: 'history-sample',
    sampleName: 'History Sample',
    registryId: 'source-examples',
    registryVersion: '1.0.0',
    registryHash: `sha256-${'f'.repeat(64)}`,
    assetSha256: source.sha256,
    license: 'Icon project original sample',
  }
}

describe('project history', () => {
  it('undoes and redoes discrete project edits', async () => {
    const initial = await project()
    const edited = commitProject(createProjectHistory(initial), withScale(initial, 0.8))
    expect(edited.past).toHaveLength(1)
    expect(undoProject(edited).present.recipe.foreground.scale).toBe(initial.recipe.foreground.scale)
    expect(redoProject(undoProject(edited)).present.recipe.foreground.scale).toBe(0.8)
  })

  it('coalesces every update between pointer down and pointer up into one history item', async () => {
    const initial = await project()
    let history = beginProjectGesture(createProjectHistory(initial))
    history = updateProjectGesture(history, withScale(initial, 0.7))
    history = updateProjectGesture(history, withScale(initial, 0.8))
    history = updateProjectGesture(history, withScale(initial, 0.9))
    history = endProjectGesture(history)
    expect(history.past).toHaveLength(1)
    expect(history.present.recipe.foreground.scale).toBe(0.9)
    expect(undoProject(history).present.recipe.foreground.scale).toBe(initial.recipe.foreground.scale)
  })

  it('does not create history for a gesture that returns to its starting value', async () => {
    const initial = await project()
    let history = beginProjectGesture(createProjectHistory(initial))
    history = updateProjectGesture(history, withScale(initial, 0.9))
    history = updateProjectGesture(history, initial)
    expect(endProjectGesture(history).past).toHaveLength(0)
  })

  it('shares immutable image payloads while coalescing background position edits', async () => {
    const base = await project()
    const image: ImportedRaster = {
      kind: 'raster',
      name: 'History background',
      byteLength: 1,
      originalMediaType: 'image/png',
      width: 1,
      height: 1,
      rgba: new Uint8ClampedArray([1, 2, 3, 255]),
      alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
      normalizedPng: new Uint8Array([1]),
      sha256: 'd'.repeat(64),
    }
    const initial = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        background: { kind: 'image', image, fit: 'cover', positionX: 0, positionY: 0 },
      },
    })
    let history = beginProjectGesture(createProjectHistory(initial))
    if (history.present.recipe.background.kind !== 'image') throw new Error('Expected an image background.')
    const sharedImage = history.present.recipe.background.image
    for (const positionX of [0.2, 0.4, 0.6]) {
      const background = history.present.recipe.background
      if (background.kind !== 'image') throw new Error('Expected an image background.')
      history = updateProjectGesture(history, {
        ...history.present,
        recipe: { ...history.present.recipe, background: { ...background, positionX } },
      })
      if (history.present.recipe.background.kind !== 'image') throw new Error('Expected an image background.')
      expect(history.present.recipe.background.image).toBe(sharedImage)
    }
    history = endProjectGesture(history)
    expect(history.past).toHaveLength(1)
    expect(undoProject(history).present.recipe.background).toMatchObject({ kind: 'image', positionX: 0 })
  })

  it('replaces one source and its origin as an undoable edit without resetting recipe or targets', async () => {
    const base = await project()
    const initial = snapshotProject({
      ...base,
      enabledTargets: ['web'],
      recipe: {
        ...base.recipe,
        foreground: { ...base.recipe.foreground, scale: 0.9, effect: 'score' },
      },
    })
    const replacement = await importPathOnlySvg({
      name: 'Replacement.svg',
      text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 6 6"><path d="M1 1h4v4z"/></svg>',
      byteLength: 93,
    })
    const next = replaceProjectSource(initial, replacement, sampleOrigin(replacement))
    const history = commitProject(createProjectHistory(initial), next)

    expect(next.name).toBe('Replacement')
    expect(next.source).toBe(replacement)
    expect(next.sourceOrigin).toMatchObject({ kind: 'sample', sampleId: 'history-sample' })
    expect(next.enabledTargets).toEqual(['web'])
    expect(next.recipe).toEqual(initial.recipe)
    expect(history.past).toHaveLength(1)
    expect(undoProject(history).present).toEqual(initial)
    expect(redoProject(undoProject(history)).present).toEqual(next)
  })

  it('rejects sample identity for a non-path source at the model seam', () => {
    const raster: ImportedRaster = {
      kind: 'raster',
      name: 'Raster sample',
      byteLength: 1,
      originalMediaType: 'image/png',
      width: 1,
      height: 1,
      rgba: new Uint8ClampedArray([1, 2, 3, 255]),
      alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
      normalizedPng: new Uint8Array([1]),
      sha256: 'd'.repeat(64),
    }

    expect(() => createDefaultProject(raster, sampleOrigin(raster))).toThrow('path-only SVG')
  })
})
