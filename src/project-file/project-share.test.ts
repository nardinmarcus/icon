import { describe, expect, it, vi } from 'vitest'
import { importPathOnlySvg } from '../import/svg'
import { createDefaultProject } from '../model/project'
import { saveIconProject, type ProjectSaveResult } from './icon-project'
import {
  ICON_PROJECT_MEDIA_TYPE,
  shareIconProject,
  type ProjectShareAdapter,
} from './project-share'

vi.mock('./icon-project', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./icon-project')>()
  return { ...actual, saveIconProject: vi.fn(actual.saveIconProject) }
})

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8z"/></svg>'

async function project() {
  const source = await importPathOnlySvg({ name: 'Share.svg', text: svg, byteLength: svg.length })
  return createDefaultProject(source)
}

function savedProject(): ProjectSaveResult {
  return Object.freeze({
    filename: 'Share.icon-project',
    bytes: new Uint8Array([9, 4, 1, 1, 4]),
  })
}

function mockCanonicalSave(saved: ProjectSaveResult) {
  const save = vi.mocked(saveIconProject)
  save.mockReset()
  save.mockResolvedValue(saved)
  return save
}

describe('Project Share', () => {
  it('always uses canonical Save and shares that exact bytes object', async () => {
    const input = await project()
    const saved = savedProject()
    const canonicalSave = mockCanonicalSave(saved)
    const rogueSave = vi.fn(async () => savedProject())
    const adapter: ProjectShareAdapter = {
      canShare: vi.fn(() => true),
      share: vi.fn(async () => 'shared' as const),
    }
    const dependencies = { adapter, save: rogueSave }

    await expect(shareIconProject(input, dependencies)).resolves.toEqual({ kind: 'shared' })

    expect(canonicalSave).toHaveBeenCalledOnce()
    expect(canonicalSave).toHaveBeenCalledWith(input)
    expect(rogueSave).not.toHaveBeenCalled()
    const payload = vi.mocked(adapter.share).mock.calls[0][0]
    expect(payload.bytes).toBe(saved.bytes)
    expect(payload.bytes).toEqual(saved.bytes)
  })

  it('shares the exact filename, media type, and bytes from one canonical Save', async () => {
    const input = await project()
    const before = structuredClone(input)
    const saved = savedProject()
    const save = mockCanonicalSave(saved)
    const adapter: ProjectShareAdapter = {
      canShare: vi.fn(() => true),
      share: vi.fn(async () => 'shared' as const),
    }

    await expect(shareIconProject(input, { adapter })).resolves.toEqual({ kind: 'shared' })

    expect(save).toHaveBeenCalledOnce()
    expect(save).toHaveBeenCalledWith(input)
    expect(adapter.canShare).toHaveBeenCalledWith({
      filename: saved.filename,
      mediaType: ICON_PROJECT_MEDIA_TYPE,
      bytes: saved.bytes,
    })
    expect(adapter.share).toHaveBeenCalledOnce()
    const payload = vi.mocked(adapter.share).mock.calls[0][0]
    expect(payload.filename).toBe(saved.filename)
    expect(payload.mediaType).toBe('application/vnd.icon-project+zip')
    expect(payload.bytes).toBe(saved.bytes)
    expect(payload.bytes).toEqual(saved.bytes)
    expect(input).toEqual(before)
  })

  it('returns the original Save result when system sharing is unavailable', async () => {
    const input = await project()
    const saved = savedProject()
    const save = mockCanonicalSave(saved)

    const result = await shareIconProject(input)

    expect(result).toEqual({ kind: 'unavailable', fallback: saved })
    if (result.kind === 'shared') throw new Error('Expected the Save fallback.')
    expect(result.fallback).toBe(saved)
    expect(result.fallback.bytes).toBe(saved.bytes)
    expect(save).toHaveBeenCalledOnce()
  })

  it('does not invoke sharing when the adapter rejects the payload capability', async () => {
    const input = await project()
    const saved = savedProject()
    const save = mockCanonicalSave(saved)
    const adapter: ProjectShareAdapter = {
      canShare: vi.fn(() => false),
      share: vi.fn(async () => 'shared' as const),
    }

    const result = await shareIconProject(input, { adapter })

    expect(result).toEqual({ kind: 'unavailable', fallback: saved })
    expect(adapter.share).not.toHaveBeenCalled()
    expect(save).toHaveBeenCalledOnce()
  })

  it.each(['rejected', 'cancelled'] as const)(
    'discriminates a %s share outcome and preserves the original Save fallback',
    async (kind) => {
      const input = await project()
      const before = structuredClone(input)
      const saved = savedProject()
      const save = mockCanonicalSave(saved)
      const adapter: ProjectShareAdapter = {
        canShare: vi.fn(() => true),
        share: vi.fn(async () => kind),
      }

      const result = await shareIconProject(input, { adapter })

      expect(result).toEqual({ kind, fallback: saved })
      if (result.kind === 'shared') throw new Error('Expected the Save fallback.')
      expect(result.fallback).toBe(saved)
      expect(result.fallback.bytes).toBe(saved.bytes)
      expect(save).toHaveBeenCalledOnce()
      expect(input).toEqual(before)
    },
  )

  it('returns a failed outcome with the original Save fallback when the adapter throws', async () => {
    const input = await project()
    const before = structuredClone(input)
    const saved = savedProject()
    const save = mockCanonicalSave(saved)
    const error = new Error('System share failed.')
    const adapter: ProjectShareAdapter = {
      canShare: vi.fn(() => true),
      share: vi.fn(async () => {
        throw error
      }),
    }

    const result = await shareIconProject(input, { adapter })

    expect(result).toEqual({ kind: 'failed', fallback: saved, error })
    if (result.kind === 'shared') throw new Error('Expected the Save fallback.')
    expect(result.fallback).toBe(saved)
    expect(result.fallback.bytes).toBe(saved.bytes)
    expect(save).toHaveBeenCalledOnce()
    expect(input).toEqual(before)
  })
})
