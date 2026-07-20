// @vitest-environment node

import { describe, expect, it, vi } from 'vitest'
import { IconError } from '../core/IconError'
import type { DoctorIssue } from '../diagnostics/issues'
import type { ProjectDocument, Target } from '../model/types'
import type { ArtifactNode, PlatformAdapter } from './artifact'
import { sha256Hex } from './artifact'
import { createExportService } from './export-project'
import { packageZip, unpackZip } from './zip'
import type { TargetDeliveryPlan } from '../platforms/delivery-plan'

function project(): ProjectDocument {
  return {
    schemaVersion: 8,
    name: 'Atomic sample',
    enabledTargets: ['android', 'ios', 'web'],
    source: {
      kind: 'path-only-svg',
      name: 'Atomic sample',
      byteLength: 1,
      viewBox: { minX: 0, minY: 0, width: 1, height: 1 },
      paths: [{ d: 'M0 0h1v1z', fill: { red: 255, green: 255, blue: 255, alpha: 255 }, fillRule: 'nonzero', opacity: 1 }],
      filledBounds: { minX: 0, minY: 0, width: 1, height: 1 },
      normalizedSource: '<svg/>',
      sha256: 'a'.repeat(64),
    },
    sourceOrigin: { kind: 'upload' },
    recipe: {
      background: { kind: 'solid', color: { red: 0, green: 0, blue: 0, alpha: 255 } },
      foreground: { scale: 1, positionX: 0, positionY: 0, padding: 0, trim: false, effect: 'none' },
    },
    overrides: {},
  }
}

function textProject(): ProjectDocument {
  const base = project()
  const canonicalAsset = {
    kind: 'raster' as const,
    name: 'A',
    byteLength: 1,
    originalMediaType: 'image/png' as const,
    width: 1,
    height: 1,
    rgba: new Uint8ClampedArray([0, 0, 0, 255]),
    alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
    normalizedPng: new Uint8Array([1]),
    sha256: 'c'.repeat(64),
  }
  return {
    ...base,
    name: 'A',
    source: {
      kind: 'text',
      name: 'A',
      intent: {
        text: 'A',
        font: { id: 'abeezee-regular', version: '1.003', fingerprint: `sha256-${'a'.repeat(64)}` },
      },
      compilation: {
        registryId: 'builtin-fonts',
        registryVersion: '1.0.0',
        registryHash: `sha256-${'b'.repeat(64)}`,
        rendererId: 'text-renderer',
        rendererVersion: '1.0.0',
        rendererHash: `sha256-${'d'.repeat(64)}`,
      },
      canonicalAsset,
      sha256: canonicalAsset.sha256,
    },
    sourceOrigin: { kind: 'text' },
  }
}

function warningProject(): ProjectDocument {
  const base = project()
  return {
    ...base,
    recipe: {
      ...base.recipe,
      foreground: { ...base.recipe.foreground, effect: 'drop-shadow' },
    },
  }
}

async function node(target: Target): Promise<ArtifactNode> {
  const bytes = new TextEncoder().encode(target)
  return {
    artifactId: `${target}-fake`,
    target,
    relativePath: 'artifact.txt',
    mediaType: 'text/plain',
    bytes,
    byteLength: bytes.byteLength,
    sha256: await sha256Hex(bytes),
    sourceRuleIds: [`${target}.fake`],
    fixture: {
      specId: `${target}-spec`,
      specVersion: '1.0.0',
      specHash: `sha256-${'a'.repeat(64)}`,
      contractId: `${target}-contract`,
      contractVersion: '1.0.0',
      contractHash: `sha256-${'b'.repeat(64)}`,
      profile: 'slice1',
    },
  }
}

function adapter(target: Target, render?: PlatformAdapter['render']): PlatformAdapter {
  return { target, render: render ?? (async () => [await node(target)]) }
}

describe('atomic export service', () => {
  it('packages only an immutable snapshot and reopens the final ZIP before returning', async () => {
    const plans: TargetDeliveryPlan[] = []
    const adapters = (['android', 'ios', 'web'] as const).map((target) =>
      adapter(target, async (plan) => {
        plans.push(plan)
        return [await node(target)]
      }),
    )
    const input = project()
    const result = await createExportService({ adapters, validate: async () => {} }).exportProject(input)

    expect(result.filename).toBe('Atomic-sample.zip')
    expect(plans).toHaveLength(3)
    expect(plans.every((plan) => Object.isFrozen(plan) && Object.isFrozen(plan.renderProjects))).toBe(true)
    expect(plans.every((plan) => Object.values(plan.renderProjects).every((renderProject) => (
      renderProject.recipe !== input.recipe && Object.isFrozen(renderProject.recipe)
    )))).toBe(true)
    expect(result.report.artifacts).toHaveLength(3)
    expect(result.report).toHaveProperty('exportedAt')
    expect(result.report.schemaVersion).toBe(7)
    expect(result.report.status).toBe('passed')
    expect(result.report.issues.map((issue) => issue.ruleId)).toEqual([
      'ios.appicon.clear-system-derived',
      'web.integration.partial-manifest',
    ])
    expect(result.report.project.sourceOrigin).toEqual({ kind: 'upload' })
    expect(result.report.project.text).toBeUndefined()
    expect(result.report.effectRendering).toEqual({
      foreground: 'none',
      androidForeground: 'none',
      monochrome: 'none',
      monochromePolicy: 'shared-effects-excluded',
    })
    expect(result.report.resolvedScopes.map(({ target, scope, delivery }) => ({ target, scope, delivery }))).toEqual([
      { target: 'android', scope: 'adaptive', delivery: 'mvp' },
      { target: 'android', scope: 'monochrome', delivery: 'mvp' },
      { target: 'android', scope: 'legacy', delivery: 'mvp' },
      { target: 'android', scope: 'play-store', delivery: 'mvp' },
      { target: 'ios', scope: 'any', delivery: 'mvp' },
      { target: 'web', scope: 'regular', delivery: 'mvp' },
      { target: 'web', scope: 'maskable', delivery: 'mvp' },
    ])
    expect(result.report.renderingFixtures).toEqual([expect.objectContaining({ id: 'foreground-effects', version: '1.0.0' })])
    expect(Object.keys(unpackZip(result.bytes)).sort()).toEqual([
      'android/artifact.txt',
      'icon-doctor.json',
      'ios/artifact.txt',
      'web/artifact.txt',
    ])
  })

  it('owns binary source buffers before entering asynchronous export stages', async () => {
    let releaseVerification: () => void = () => {}
    const verificationGate = new Promise<void>((resolve) => { releaseVerification = resolve })
    let renderedSource: ProjectDocument['source'] | undefined
    const input = { ...textProject(), enabledTargets: ['web'] as const }
    if (input.source.kind !== 'text') throw new Error('Expected a Text source.')
    const expectedRgba = Array.from(input.source.canonicalAsset.rgba)
    const expectedPng = Array.from(input.source.canonicalAsset.normalizedPng)
    const service = createExportService({
      adapters: [adapter('web', async (plan) => {
        if (plan.target !== 'web') throw new Error('Expected Web delivery plan.')
        renderedSource = plan.renderProjects.regular.source
        return [await node('web')]
      })],
      validate: async () => {},
      verifyFixtures: async () => {
        await verificationGate
        return []
      },
    })

    const exporting = service.exportProject(input)
    input.source.canonicalAsset.rgba.fill(0)
    input.source.canonicalAsset.normalizedPng.fill(0)
    releaseVerification()
    await exporting

    if (renderedSource?.kind !== 'text') throw new Error('Expected a rendered Text snapshot.')
    expect(renderedSource.canonicalAsset.rgba).not.toBe(input.source.canonicalAsset.rgba)
    expect(renderedSource.canonicalAsset.normalizedPng).not.toBe(input.source.canonicalAsset.normalizedPng)
    expect(Array.from(renderedSource.canonicalAsset.rgba)).toEqual(expectedRgba)
    expect(Array.from(renderedSource.canonicalAsset.normalizedPng)).toEqual(expectedPng)
  })

  it('does not package earlier targets when a later adapter fails', async () => {
    const packageMock = vi.fn(packageZip)
    const service = createExportService({
      adapters: [
        adapter('android'),
        adapter('ios', async () => {
          throw new Error('iOS failed')
        }),
        adapter('web'),
      ],
      validate: async () => {},
      package: packageMock,
    })
    const failure = service.exportProject(project())
    await expect(failure).rejects.toThrow('iOS failed')
    await expect(failure).rejects.toMatchObject({
      details: {
        target: 'ios',
        stage: 'render',
        ruleId: 'export.render-failed',
        nextAction: expect.any(String),
      },
    })
    expect(packageMock).not.toHaveBeenCalled()
  })

  it('records text intent, compiler provenance, and canonical asset identity in Doctor v7', async () => {
    const input = { ...textProject(), enabledTargets: ['web'] as const }
    const result = await createExportService({
      adapters: [adapter('web')],
      validate: async () => {},
      verifyFixtures: async () => [],
    }).exportProject(input)

    expect(result.report.project.text).toEqual({
      intent: input.source.kind === 'text' ? input.source.intent : undefined,
      compilation: input.source.kind === 'text' ? input.source.compilation : undefined,
      canonicalAssetSha256: input.source.sha256,
    })
  })

  it('recalculates fixture integrity before rendering any target', async () => {
    const render = vi.fn(async () => [await node('android')])
    const verifyFixtures = vi.fn(async () => [{ fixtureId: 'changed', expectedHash: 'old', actualHash: 'new', valid: false }])
    const service = createExportService({ adapters: [adapter('android', render)], verifyFixtures } as never)
    await expect(service.exportProject({ ...project(), enabledTargets: ['android'] })).rejects.toMatchObject({
      code: 'fixture.integrity',
      details: { stage: 'validate', ruleId: 'fixture.integrity' },
    })
    expect(verifyFixtures).toHaveBeenCalledOnce()
    expect(verifyFixtures).toHaveBeenCalledWith(expect.objectContaining({ sourceOrigin: { kind: 'upload' } }))
    expect(render).not.toHaveBeenCalled()
  })

  it('does not package when global validation fails', async () => {
    const packageMock = vi.fn(packageZip)
    const service = createExportService({
      adapters: [adapter('android'), adapter('ios'), adapter('web')],
      validate: async () => {
        throw new Error('invalid graph')
      },
      package: packageMock,
    })
    await expect(service.exportProject(project())).rejects.toThrow('invalid graph')
    expect(packageMock).not.toHaveBeenCalled()
  })

  it('embeds the current fixture rule when validation reports a structured artifact failure', async () => {
    const packageMock = vi.fn(packageZip)
    const service = createExportService({
      adapters: [adapter('web')],
      validate: async () => {
        throw new IconError('artifact.validation', 'Maskable icon dimensions changed.', {
          target: 'web',
          ruleId: 'web.pwa.maskable.sizes',
          artifactId: 'web-icon-192-maskable',
          path: 'icon-192-maskable.png',
        })
      },
      package: packageMock,
      verifyFixtures: async () => [],
    })

    const caught = await service.exportProject({ ...project(), enabledTargets: ['web'] }).catch((error: unknown) => error)
    expect(caught).toBeInstanceOf(IconError)
    expect(caught).toMatchObject({
      code: 'artifact.validation',
      details: {
        stage: 'validate',
        ruleId: 'web.pwa.maskable.sizes',
        doctorIssue: {
          severity: 'error',
          target: 'web',
          ruleId: 'web.pwa.maskable.sizes',
          enforcement: 'validator',
          affectedArtifacts: [{
            artifactId: 'web-icon-192-maskable',
            path: 'icon-192-maskable.png',
          }],
          sourceDetails: expect.arrayContaining([expect.objectContaining({ sourceUrl: expect.any(String) })]),
          appliesTo: expect.any(Array),
          fixture: expect.objectContaining({ id: 'web-pwa-icons-spec' }),
        },
      },
    })
    expect(packageMock).not.toHaveBeenCalled()
  })

  it('rejects a corrupt package instead of returning a partial result', async () => {
    const service = createExportService({
      adapters: [adapter('android'), adapter('ios'), adapter('web')],
      validate: async () => {},
      package: () => new Uint8Array([1, 2, 3]),
    })
    await expect(service.exportProject(project())).rejects.toThrow()
  })

  it('honors cancellation between render stages without packaging', async () => {
    const controller = new AbortController()
    const packageMock = vi.fn(packageZip)
    const service = createExportService({
      adapters: [adapter('android'), adapter('ios'), adapter('web')],
      validate: async () => {},
      package: packageMock,
    })
    const promise = service.exportProject(project(), {
      signal: controller.signal,
      onProgress: (phase, target) => {
        if (phase === 'render' && target === 'android') controller.abort()
      },
    })
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
    expect(packageMock).not.toHaveBeenCalled()
  })

  it('pauses the same immutable attempt for exact warning confirmation before packaging', async () => {
    const packageMock = vi.fn(packageZip)
    let resolveReview: ((decision: { kind: 'confirm'; confirmationKeys: readonly string[] }) => void) | undefined
    let warningKeys: readonly string[] = []
    const reviewWarnings = vi.fn((warnings: readonly DoctorIssue[]) => {
      warningKeys = warnings.flatMap((warning) => warning.confirmation ? [warning.confirmation.key] : [])
      return new Promise<{ kind: 'confirm'; confirmationKeys: readonly string[] }>((resolve) => {
        resolveReview = resolve
      })
    })
    const service = createExportService({
      adapters: [adapter('android'), adapter('ios'), adapter('web')],
      validate: async () => {},
      package: packageMock,
    })

    const exporting = service.exportProject(warningProject(), { reviewWarnings })
    await vi.waitFor(() => expect(reviewWarnings).toHaveBeenCalledOnce())
    expect(packageMock).not.toHaveBeenCalled()
    expect(warningKeys).toHaveLength(1)
    resolveReview?.({ kind: 'confirm', confirmationKeys: warningKeys })
    const result = await exporting

    expect(packageMock).toHaveBeenCalledOnce()
    expect(result.report.status).toBe('passed-with-warnings')
    expect(result.report.issues.find((issue) => issue.severity === 'warning')?.confirmation)
      .toMatchObject({ key: warningKeys[0], acknowledged: true })
  })

  it('rejects missing, stale, duplicate, or cancelled warning decisions without packaging', async () => {
    const attempts = [
      undefined,
      async () => ({ kind: 'confirm' as const, confirmationKeys: ['stale'] }),
      async (warnings: readonly DoctorIssue[]) => {
        const key = warnings[0]?.confirmation?.key ?? ''
        return { kind: 'confirm' as const, confirmationKeys: [key, key] }
      },
      async () => ({ kind: 'cancel' as const }),
    ]
    for (const reviewWarnings of attempts) {
      const packageMock = vi.fn(packageZip)
      const service = createExportService({
        adapters: [adapter('android'), adapter('ios'), adapter('web')],
        validate: async () => {},
        package: packageMock,
      })
      await expect(service.exportProject(warningProject(), {
        ...(reviewWarnings ? { reviewWarnings } : {}),
      })).rejects.toBeInstanceOf(Error)
      expect(packageMock).not.toHaveBeenCalled()
    }
  })

  it('aborts a pending warning review without waiting for its unresolved UI promise', async () => {
    const controller = new AbortController()
    const packageMock = vi.fn(packageZip)
    const reviewWarnings = vi.fn(async () => new Promise<never>(() => {}))
    const service = createExportService({
      adapters: [adapter('android'), adapter('ios'), adapter('web')],
      validate: async () => {},
      package: packageMock,
    })
    const exporting = service.exportProject(warningProject(), {
      signal: controller.signal,
      reviewWarnings,
    })
    await vi.waitFor(() => expect(reviewWarnings).toHaveBeenCalledOnce())
    controller.abort()

    await expect(exporting).rejects.toMatchObject({ name: 'AbortError' })
    expect(packageMock).not.toHaveBeenCalled()
  })
})
