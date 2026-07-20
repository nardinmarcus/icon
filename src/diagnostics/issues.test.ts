import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { encodeRgbaPng } from '../export/png'
import type { ArtifactNode } from '../export/artifact'
import { createDefaultProject, snapshotProject } from '../model/project'
import type { ImportedRaster, ProjectDocument, Target } from '../model/types'
import { resolveTargetDeliveryPlan } from '../platforms/delivery-plan'
import {
  acknowledgeDoctorWarnings,
  doctorIssueFromError,
  evaluateDoctorIssues,
  serializeDoctorDiagnostics,
} from './issues'
import { IconError } from '../core/IconError'

const canvasPixels = new WeakMap<HTMLCanvasElement, Uint8ClampedArray>()

function pixelsFor(canvas: HTMLCanvasElement): Uint8ClampedArray {
  const expectedLength = canvas.width * canvas.height * 4
  const current = canvasPixels.get(canvas)
  if (current?.byteLength === expectedLength) return current
  const pixels = new Uint8ClampedArray(expectedLength)
  canvasPixels.set(canvas, pixels)
  return pixels
}

function rasterSource(shape: 'circle' | 'square'): ImportedRaster {
  const size = 32
  const rgba = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const deltaX = x + 0.5 - size / 2
      const deltaY = y + 0.5 - size / 2
      const visible = shape === 'square' || deltaX * deltaX + deltaY * deltaY <= (size * 0.3) ** 2
      if (!visible) continue
      rgba.set([255, 255, 255, 255], (y * size + x) * 4)
    }
  }
  const normalizedPng = encodeRgbaPng(size, size, rgba)
  return {
    kind: 'raster',
    name: `${shape} source`,
    byteLength: normalizedPng.byteLength,
    originalMediaType: 'image/png',
    width: size,
    height: size,
    rgba,
    alphaBounds: shape === 'square'
      ? { minX: 0, minY: 0, width: size, height: size }
      : { minX: 6, minY: 6, width: 20, height: 20 },
    normalizedPng,
    sha256: (shape === 'square' ? 'a' : 'b').repeat(64),
  }
}

beforeEach(() => {
  vi.stubGlobal('ImageData', class {
    readonly data: Uint8ClampedArray

    constructor(data: Uint8ClampedArray) {
      this.data = data
    }
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return {
      canvas: this,
      clearRect: () => {
        pixelsFor(this).fill(0)
      },
      drawImage: (source: CanvasImageSource, ...args: number[]) => {
        if (!(source instanceof HTMLCanvasElement)) throw new Error('Expected a canvas source.')
        const sourcePixels = pixelsFor(source)
        const [drawX, drawY, drawWidth = source.width, drawHeight = source.height] = args
        const destination = pixelsFor(this)
        for (let y = 0; y < this.height; y += 1) {
          const centerY = y + 0.5
          if (centerY < drawY || centerY >= drawY + drawHeight) continue
          const sourceY = Math.min(source.height - 1, Math.max(0, Math.floor((centerY - drawY) / drawHeight * source.height)))
          for (let x = 0; x < this.width; x += 1) {
            const centerX = x + 0.5
            if (centerX < drawX || centerX >= drawX + drawWidth) continue
            const sourceX = Math.min(source.width - 1, Math.max(0, Math.floor((centerX - drawX) / drawWidth * source.width)))
            const sourceOffset = (sourceY * source.width + sourceX) * 4
            if (sourcePixels[sourceOffset + 3] === 0) continue
            destination.set(sourcePixels.subarray(sourceOffset, sourceOffset + 4), (y * this.width + x) * 4)
          }
        }
      },
      getImageData: () => {
        return { data: Uint8ClampedArray.from(pixelsFor(this)) }
      },
      putImageData: (image: ImageData) => {
        pixelsFor(this).set(image.data)
      },
      save() {},
      restore() {},
      translate() {},
      scale() {},
      fill() {},
    } as unknown as CanvasRenderingContext2D
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function baseProject(): Promise<ProjectDocument> {
  return createDefaultProject(rasterSource('circle'))
}

function plans(project: ProjectDocument) {
  return (['android', 'ios', 'web'] as const).map((target) => resolveTargetDeliveryPlan(project, target))
}

function pngNode(
  target: Target,
  artifactId: string,
  rgba: readonly number[],
  ruleId: string,
): ArtifactNode {
  const bytes = encodeRgbaPng(2, 2, Uint8Array.from(rgba))
  return {
    artifactId,
    target,
    relativePath: `${artifactId}.png`,
    mediaType: 'image/png',
    bytes,
    byteLength: bytes.byteLength,
    sha256: 'a'.repeat(64),
    sourceRuleIds: [ruleId],
    fixture: {
      specId: `${target}-spec`,
      specVersion: '1.0.0',
      specHash: `sha256-${'b'.repeat(64)}`,
      contractId: `${target}-contract`,
      contractVersion: '1.0.0',
      contractHash: `sha256-${'c'.repeat(64)}`,
      profile: 'mvp',
    },
  }
}

describe('fixture-driven Doctor issues', () => {
  it('emits only enabled-target integration Info for a warning-free default project', async () => {
    const project = await baseProject()
    const issues = await evaluateDoctorIssues(project, [], plans(project))

    expect(issues.map(({ severity, target, ruleId }) => ({ severity, target, ruleId }))).toEqual([
      { severity: 'info', target: 'ios', ruleId: 'ios.appicon.clear-system-derived' },
      { severity: 'info', target: 'web', ruleId: 'web.integration.partial-manifest' },
    ])
    expect(issues.every((issue) => issue.confirmation === undefined)).toBe(true)
  })

  it('derives stable warning keys from the current target recipe, fixture, and rule', async () => {
    const base = await baseProject()
    const dropShadow = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        foreground: { ...base.recipe.foreground, effect: 'drop-shadow' },
      },
    })
    const first = await evaluateDoctorIssues(dropShadow, [], plans(dropShadow))
    const second = await evaluateDoctorIssues(dropShadow, [], plans(dropShadow))
    const warning = first.find((issue) => issue.ruleId === 'android.play.icon.no-outer-shadow')

    expect(warning).toMatchObject({
      severity: 'warning',
      target: 'android',
      confirmation: {
        target: 'android',
        fixtureHash: resolveTargetDeliveryPlan(dropShadow, 'android').fixtures.spec.fixtureHash,
        ruleId: 'android.play.icon.no-outer-shadow',
        acknowledged: false,
      },
    })
    expect(warning?.confirmation?.key).toBe(
      second.find((issue) => issue.ruleId === warning?.ruleId)?.confirmation?.key,
    )

    const castShadow = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        foreground: { ...base.recipe.foreground, effect: 'cast-shadow' },
      },
    })
    const changed = await evaluateDoctorIssues(castShadow, [], plans(castShadow))
    expect(changed.find((issue) => issue.ruleId === warning?.ruleId)?.confirmation?.key)
      .not.toBe(warning?.confirmation?.key)
  })

  it('uses rendered foreground alpha against the fixture circle instead of axis-aligned framing', async () => {
    const opaque = [
      255, 255, 255, 255, 255, 255, 255, 255,
      255, 255, 255, 255, 255, 255, 255, 255,
    ]
    const maskableNode = pngNode('web', 'web-icon-192-maskable', opaque, 'web.maskable.safe-zone')
    const squareBase = createDefaultProject(rasterSource('square'))
    const squareAtScaleOne = snapshotProject({
      ...squareBase,
      recipe: {
        ...squareBase.recipe,
        foreground: { ...squareBase.recipe.foreground, scale: 1 },
      },
    })
    const squareIssues = await evaluateDoctorIssues(squareAtScaleOne, [maskableNode], plans(squareAtScaleOne))
    expect(squareIssues.some((issue) => issue.ruleId === 'web.maskable.safe-zone')).toBe(true)

    const circleBase = await baseProject()
    const circleAtScaleOne = snapshotProject({
      ...circleBase,
      recipe: {
        ...circleBase.recipe,
        foreground: { ...circleBase.recipe.foreground, scale: 1 },
      },
    })
    const circleIssues = await evaluateDoctorIssues(circleAtScaleOne, [maskableNode], plans(circleAtScaleOne))
    expect(circleIssues.some((issue) => issue.ruleId === 'web.maskable.safe-zone')).toBe(false)
  })

  it('evaluates framing and staged PNG heuristics without scanning disabled targets', async () => {
    const base = await baseProject()
    const project = snapshotProject({
      ...base,
      overrides: {
        web: {
          subconfigs: {
            maskable: { recipe: { foreground: { scale: 2 } } },
          },
        },
      },
    })
    const transparent = [
      0, 0, 0, 0, 0, 0, 0, 255,
      0, 0, 0, 255, 0, 0, 0, 255,
    ]
    const nodes = [
      pngNode('android', 'android-play-store-icon', transparent, 'android.play.icon.no-pre-mask'),
      pngNode('web', 'web-icon-192-maskable', transparent, 'web.maskable.transparency'),
    ]
    const issues = await evaluateDoctorIssues(project, nodes, plans(project))
    expect(issues.map((issue) => issue.ruleId)).toEqual([
      'android.play.icon.no-pre-mask',
      'ios.appicon.clear-system-derived',
      'web.maskable.safe-zone',
      'web.maskable.transparency',
      'web.integration.partial-manifest',
    ])
    expect(issues.find((issue) => issue.ruleId === 'web.maskable.transparency')?.affectedArtifacts)
      .toEqual([{ artifactId: 'web-icon-192-maskable', path: 'web-icon-192-maskable.png' }])

    const iosOnly = snapshotProject({ ...project, enabledTargets: ['ios'] })
    const disabledIssues = await evaluateDoctorIssues(iosOnly, nodes, plans(iosOnly))
    expect(disabledIssues.map((issue) => issue.ruleId)).toEqual(['ios.appicon.clear-system-derived'])
  })

  it('accepts only the exact current warning key set and marks every warning acknowledged', async () => {
    const base = await baseProject()
    const project = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        foreground: { ...base.recipe.foreground, effect: 'drop-shadow' },
      },
    })
    const issues = await evaluateDoctorIssues(project, [], plans(project))
    const key = issues.find((issue) => issue.severity === 'warning')?.confirmation?.key
    if (!key) throw new Error('Expected a warning confirmation key.')

    expect(() => acknowledgeDoctorWarnings(issues, [])).toThrow('current immutable ExportAttempt')
    expect(() => acknowledgeDoctorWarnings(issues, [key, 'stale'])).toThrow('current immutable ExportAttempt')
    expect(() => acknowledgeDoctorWarnings(issues, [key, key])).toThrow('current immutable ExportAttempt')
    const acknowledged = acknowledgeDoctorWarnings(issues, [key])
    expect(acknowledged.find((issue) => issue.severity === 'warning')?.confirmation?.acknowledged).toBe(true)
  })

  it('creates fixture-backed validator Errors and reuses an embedded structured issue', async () => {
    const project = await baseProject()
    const currentPlans = plans(project)
    const issue = doctorIssueFromError(new IconError('web.pwa.maskable.sizes', '[web · validate] Bad icon.', {
      target: 'web',
      stage: 'validate',
      ruleId: 'web.pwa.maskable.sizes',
      artifactId: 'web-icon-192-maskable',
      path: 'icon-192-maskable.png',
    }), { stage: 'validate', target: 'web', plans: currentPlans })
    const fixtureRule = currentPlans.find((plan) => plan.target === 'web')?.fixtures.spec.rules
      .find((rule) => rule.ruleId === 'web.pwa.maskable.sizes')
    expect(issue).toMatchObject({
      severity: 'error',
      target: 'web',
      ruleId: 'web.pwa.maskable.sizes',
      enforcement: 'validator',
      appliesTo: fixtureRule?.appliesTo,
      summary: fixtureRule?.summary,
      affectedArtifacts: [{ artifactId: 'web-icon-192-maskable', path: 'icon-192-maskable.png' }],
      fixture: {
        id: 'web-pwa-icons-spec',
        version: currentPlans.find((plan) => plan.target === 'web')?.fixtures.spec.fixtureVersion,
      },
    })
    expect(issue.sourceDetails.length).toBeGreaterThan(0)
    expect(issue.nextAction).toContain('web.pwa.maskable.sizes')
    expect(JSON.parse(serializeDoctorDiagnostics('failed', [issue])).issues[0]).toMatchObject({
      summary: fixtureRule?.summary,
      affectedArtifacts: [{ artifactId: 'web-icon-192-maskable', path: 'icon-192-maskable.png' }],
    })

    const wrapped = new IconError('export.wrapped', 'Wrapped Doctor issue.', { doctorIssue: issue })
    expect(doctorIssueFromError(wrapped)).toBe(issue)
  })

  it('redacts generic exception messages, paths, and recipe-bound warning secrets from copied diagnostics', async () => {
    const privatePath = '/Users/dapeng/private/client-icon.svg'
    const generic = doctorIssueFromError(new IconError('export.render-failed', `Could not read ${privatePath}.`, {
      stage: 'render',
      path: privatePath,
      nextAction: `Open ${privatePath}.`,
    }))
    const project = await baseProject()
    const shadow = snapshotProject({
      ...project,
      recipe: {
        ...project.recipe,
        foreground: { ...project.recipe.foreground, effect: 'drop-shadow' },
      },
    })
    const issues = await evaluateDoctorIssues(shadow, [], plans(shadow))
    const keys = issues.flatMap((issue) => issue.confirmation ? [issue.confirmation.key] : [])
    const acknowledged = acknowledgeDoctorWarnings(issues, keys)
    const copied = serializeDoctorDiagnostics('failed', [generic, ...acknowledged])
    const parsed = JSON.parse(copied) as {
      state: string
      counts: { error: number; warning: number; info: number }
      issues: Array<{ ruleId: string; confirmation?: Record<string, unknown> }>
    }

    expect(parsed).toMatchObject({
      state: 'failed',
      counts: {
        error: 1,
        warning: keys.length,
        info: issues.filter((issue) => issue.severity === 'info').length,
      },
    })
    expect(copied).not.toContain(privatePath)
    expect(copied).not.toContain('Could not read')
    expect(copied).not.toContain('recipeHash')
    for (const key of keys) expect(copied).not.toContain(key)
    expect(parsed.issues.find((candidate) => candidate.ruleId === 'android.play.icon.no-outer-shadow')?.confirmation)
      .toEqual(expect.objectContaining({ acknowledged: true, target: 'android' }))
    expect(copied).not.toContain('sourceSha256')
  })
})
