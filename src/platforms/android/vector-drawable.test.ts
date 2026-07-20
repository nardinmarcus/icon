import { describe, expect, it } from 'vitest'
import { createDefaultProject, snapshotProject } from '../../model/project'
import type { ImportedSvg, ProjectDocument } from '../../model/types'
import { createRenderPlan, createRenderProject, type RenderPlanLayer } from '../../render/plan'
import { serializeBackgroundVector, serializeForegroundVector } from './vector-drawable'

function project() {
  const source: ImportedSvg = {
    kind: 'path-only-svg',
    name: 'Vector plan',
    byteLength: 1,
    viewBox: { minX: -10, minY: 5, width: 40, height: 20 },
    paths: [{
      d: 'M-10 5h40v20h-40z',
      fill: { red: 255, green: 128, blue: 0, alpha: 200 },
      fillRule: 'evenodd',
      opacity: 0.5,
    }],
    filledBounds: { minX: -10, minY: 5, width: 40, height: 20 },
    normalizedSource: '<svg/>',
    sha256: 'a'.repeat(64),
  }
  const base = createDefaultProject(source)
  return snapshotProject({
    ...base,
    recipe: {
      background: { kind: 'solid', color: { red: 11, green: 107, blue: 211, alpha: 255 } },
      foreground: { scale: 0.75, positionX: 0, positionY: 0, padding: 0, trim: false, effect: 'none' },
    },
  })
}

function renderProject(document: ProjectDocument) {
  return createRenderProject(document.source, document.recipe)
}

describe('VectorDrawable RenderPlan backend', () => {
  it('serializes the exact foreground transform already resolved by RenderPlan', () => {
    const plan = createRenderPlan(renderProject(project()), { size: 108, safeZoneRatio: 66 / 108, composition: 'foreground' })
    const layer = plan.layers.find((candidate): candidate is Extract<RenderPlanLayer, { kind: 'source' }> => candidate.kind === 'source')
    if (!layer) throw new Error('Expected a source layer.')

    const document = new DOMParser().parseFromString(serializeForegroundVector(plan), 'application/xml')
    const group = document.querySelector('group')
    expect(Number(group?.getAttribute('android:scaleX'))).toBe(layer.transform.scale)
    expect(Number(group?.getAttribute('android:scaleY'))).toBe(layer.transform.scale)
    expect(Number(group?.getAttribute('android:translateX'))).toBe(layer.transform.translateX)
    expect(Number(group?.getAttribute('android:translateY'))).toBe(layer.transform.translateY)
    expect(group?.querySelector('clip-path')?.getAttribute('android:pathData')).toBe('M-10,5H30V25H-10Z')
  })

  it('preserves a non-zero microscopic source viewport in Android path data', () => {
    const input = project()
    if (input.source.kind !== 'path-only-svg') throw new Error('Expected a path-only source.')
    const microscopic = snapshotProject({
      ...input,
      source: {
        ...input.source,
        viewBox: { minX: 0, minY: 0, width: 1e-10, height: 1e-10 },
        paths: [{
          ...input.source.paths[0],
          d: 'M 0 0 H 1e-10 V 1e-10 H 0 Z',
        }],
        filledBounds: { minX: 0, minY: 0, width: 1e-10, height: 1e-10 },
      },
    })
    const plan = createRenderPlan(
      renderProject(microscopic),
      { size: 108, safeZoneRatio: 66 / 108, composition: 'foreground' },
    )
    const document = new DOMParser().parseFromString(serializeForegroundVector(plan), 'application/xml')

    expect(document.querySelector('clip-path')?.getAttribute('android:pathData'))
      .toBe('M0,0H1.00000001e-10V1.00000001e-10H0Z')
  })

  it('uses PathKit float32 operation order for a large fractional viewport origin', () => {
    const input = project()
    if (input.source.kind !== 'path-only-svg') throw new Error('Expected a path-only source.')
    const narrow = snapshotProject({
      ...input,
      source: {
        ...input.source,
        viewBox: {
          minX: 316_693_013.0978876,
          minY: 0,
          width: 26.122701628651797,
          height: 10,
        },
        paths: [{ ...input.source.paths[0], d: 'M316693024 0H316693056V10H316693024Z' }],
        filledBounds: { minX: 316_693_024, minY: 0, width: 32, height: 10 },
      },
    })
    const plan = createRenderPlan(
      renderProject(narrow),
      { size: 108, safeZoneRatio: 66 / 108, composition: 'foreground' },
    )
    const document = new DOMParser().parseFromString(serializeForegroundVector(plan), 'application/xml')

    expect(document.querySelector('clip-path')?.getAttribute('android:pathData'))
      .toBe('M316693024,0H316693056V10H316693024Z')
  })

  it('rejects a color effect plan instead of silently dropping it', () => {
    const base = project()
    const effected = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        foreground: { ...base.recipe.foreground, effect: 'score' },
      },
    })
    const color = createRenderPlan(renderProject(effected), { size: 108, safeZoneRatio: 66 / 108, composition: 'foreground' })
    const monochrome = createRenderPlan(renderProject(effected), {
      size: 108,
      safeZoneRatio: 66 / 108,
      composition: 'foreground',
      monochrome: true,
    })

    expect(() => serializeForegroundVector(color)).toThrow('does not support foreground effects')
    expect(() => serializeForegroundVector(monochrome)).not.toThrow()
  })

  it('serializes background and monochrome values from ordered plan layers', () => {
    const input = project()
    const backgroundPlan = createRenderPlan(renderProject(input), { size: 108, safeZoneRatio: 1, composition: 'background' })
    const monochromePlan = createRenderPlan(renderProject(input), {
      size: 108,
      safeZoneRatio: 66 / 108,
      composition: 'foreground',
      monochrome: true,
    })

    expect(serializeBackgroundVector(backgroundPlan)).toContain('android:fillColor="#FF0B6BD3"')
    expect(serializeForegroundVector(monochromePlan)).toContain('android:fillColor="#64000000"')
  })

  it('uses canonical 8-bit alpha quantization for vector paint', () => {
    const input = project()
    if (input.source.kind !== 'path-only-svg') throw new Error('Expected a path-only source.')
    const pathSource = input.source
    const withOpacity = (opacity: number) => snapshotProject({
      ...input,
      source: {
        ...pathSource,
        paths: [{ ...pathSource.paths[0], fill: { ...pathSource.paths[0].fill, alpha: 1 }, opacity }],
      },
    })
    const serialize = (opacity: number) => serializeForegroundVector(createRenderPlan(
      renderProject(withOpacity(opacity)),
      { size: 108, safeZoneRatio: 66 / 108, composition: 'foreground' },
    ))

    expect(serialize(0.49)).toContain('android:fillColor="#00FF8000"')
    expect(serialize(0.5)).toContain('android:fillColor="#01FF8000"')
  })

  it('serializes RenderPlan gradient endpoints without reinterpreting an angle', () => {
    const input = project()
    const gradient = snapshotProject({
      ...input,
      recipe: {
        ...input.recipe,
        background: {
          kind: 'linear-gradient',
          startColor: { red: 255, green: 0, blue: 0, alpha: 128 },
          endColor: { red: 0, green: 0, blue: 255, alpha: 255 },
          angleDegrees: 45,
        },
      },
    })
    const plan = createRenderPlan(renderProject(gradient), { size: 108, safeZoneRatio: 1, composition: 'background' })
    const xml = serializeBackgroundVector(plan)

    expect(xml).toContain('xmlns:aapt="http://schemas.android.com/aapt"')
    expect(xml).toContain('<aapt:attr name="android:fillColor">')
    expect(xml).toContain('android:type="linear"')
    expect(xml).toContain('android:tileMode="clamp"')
    expect(xml).toContain('android:startX="0"')
    expect(xml).toContain('android:startY="0"')
    expect(xml).toContain('android:endX="108"')
    expect(xml).toContain('android:endY="108"')
    expect(xml).toContain('android:startColor="#80FF0000"')
    expect(xml).toContain('android:endColor="#FF0000FF"')
  })
})
