// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest'
import { IconError } from '../core/IconError'
import type { DoctorIssue } from '../diagnostics/issues'
import type { ProjectDocument, Target } from '../model/types'
import type { ArtifactNode, PlatformAdapter } from './artifact'
import { sha256Hex } from './artifact'
import { createExportService } from './export-project'
import { packageZip, unpackZip } from './zip'
import type { TargetDeliveryPlan } from '../platforms/delivery-plan'
import { sourceLicenseBinding } from '../source-icons/license-corpus-manifest'

function project(): ProjectDocument {
  return {
    schemaVersion: 10,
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

function catalogProject(): ProjectDocument {
  const base = project()
  if (base.source.kind !== 'path-only-svg') throw new Error('Expected a path-only source fixture.')
  return {
    ...base,
    name: 'Catalog home',
    enabledTargets: ['web'],
    source: {
      kind: 'catalog',
      name: 'Home',
      intent: {
        provider: 'material-symbols',
        collectionId: 'material-symbols',
        iconId: 'home',
        variant: 'filled',
        colorMode: 'monochrome',
        color: { red: 18, green: 52, blue: 86, alpha: 255 },
      },
      provenance: {
        collectionName: 'Material Symbols',
        nativeVariants: ['filled', 'outline', 'round'],
        registryId: 'material-symbols-400',
        registryVersion: '0.45.9',
        registryHash: `sha256-${'1'.repeat(64)}`,
        resolverId: 'icon-catalog-safe-svg-v1',
        resolverVersion: '1.0.0',
        resolverHash: `sha256-${'2'.repeat(64)}`,
        rawAssetSha256: '3'.repeat(64),
        normalizedAssetSha256: base.source.sha256,
        author: 'Google',
        license: {
          status: 'known',
          spdxId: 'Apache-2.0',
          name: 'Apache License 2.0',
          url: 'https://www.apache.org/licenses/LICENSE-2.0',
          text: sourceLicenseBinding('apache-2.0'),
        },
        sourceUrl: 'https://fonts.google.com/icons',
        brand: false,
      },
      canonicalAsset: base.source,
      sha256: base.source.sha256,
    },
    sourceOrigin: { kind: 'catalog' },
  }
}

afterEach(() => vi.useRealTimers())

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
  return {
    target,
    renderer: {
      id: `${target}-test-renderer`,
      version: '1.0.0',
      contract: `${target}-test-renderer-contract`,
    },
    encoders: [{
      id: `${target}-test-encoder`,
      version: '1.0.0',
      contract: `${target}-test-encoder-contract`,
    }],
    render: render ?? (async () => [await node(target)]),
  }
}

describe('atomic export service', () => {
  it('exposes one canonical attempt for explicit prepare and finalize orchestration', async () => {
    const render = vi.fn(async () => [await node('web')])
    const service = createExportService({
      adapters: [adapter('web', render)],
      validate: async () => {},
      verifyFixtures: async () => [],
    })

    const attempt = await service.createAttempt({ ...project(), enabledTargets: ['web'] })
    const prepared = await attempt.prepare()
    const result = await attempt.finalize()

    expect(attempt.attemptId).toBe(prepared.manifest.attemptId)
    expect(render).toHaveBeenCalledOnce()
    expect(result.report.deliveryManifest?.identity).toBe(prepared.manifest.identity)
  })

  it('keeps exportProject as a one-attempt prepare and finalize compatibility adapter', async () => {
    const render = vi.fn(async () => [await node('web')])
    const validate = vi.fn(async () => {})
    const diagnose = vi.fn(async () => [])
    const packageMock = vi.fn(packageZip)
    const service = createExportService({
      adapters: [adapter('web', render)],
      validate,
      diagnose,
      package: packageMock,
      verifyFixtures: async () => [],
    })

    const result = await service.exportProject({ ...project(), enabledTargets: ['web'] })

    expect(render).toHaveBeenCalledOnce()
    expect(validate).toHaveBeenCalledOnce()
    expect(diagnose).toHaveBeenCalledOnce()
    expect(packageMock).toHaveBeenCalledOnce()
    expect(result.report.deliveryManifest?.isFinal).toBe(true)
  })

  it('closes Catalog provenance and required license text inside the same fixed-clock graph and ZIP', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-07-28T00:00:00.000Z'))
    const validate = vi.fn(async () => {})
    const service = createExportService({
      adapters: [adapter('web')],
      validate,
      verifyFixtures: async () => [],
    })

    const first = await service.exportProject(catalogProject())
    const second = await service.exportProject(catalogProject())
    const entries = unpackZip(first.bytes)

    expect(first.bytes).toEqual(second.bytes)
    expect(Object.keys(entries).sort()).toEqual([
      'LICENSES/Apache-2.0.txt',
      'SOURCE-LICENSES.txt',
      'icon-doctor.json',
      'web/artifact.txt',
    ])
    expect(new TextDecoder().decode(entries['SOURCE-LICENSES.txt'])).toContain([
      'Provider: material-symbols',
      'Collection: Material Symbols (material-symbols)',
      'Icon: Home (home)',
      'Variant: filled',
      'License: Apache-2.0 — Apache License 2.0',
      'License text: LICENSES/Apache-2.0.txt (sha256:8c6db340475136df3c1201d458fa5755698eace76e510471ecc9d857d6083dac)',
      'Brand: No',
    ].join('\n'))
    expect(new TextDecoder().decode(entries['LICENSES/Apache-2.0.txt']))
      .toContain('Apache License\n                           Version 2.0, January 2004')
    expect(validate).toHaveBeenCalledWith(
      expect.objectContaining({ sourceOrigin: { kind: 'catalog' } }),
      expect.objectContaining({
        isFinal: true,
        entries: expect.arrayContaining([
          expect.objectContaining({ target: 'export', path: 'SOURCE-LICENSES.txt' }),
          expect.objectContaining({ target: 'export', path: 'LICENSES/Apache-2.0.txt' }),
        ]),
      }),
      expect.any(Function),
      expect.any(Array),
    )
    expect(first.report.artifacts).toEqual(expect.arrayContaining([
      expect.objectContaining({ target: 'export', path: 'SOURCE-LICENSES.txt' }),
      expect.objectContaining({ target: 'export', path: 'LICENSES/Apache-2.0.txt' }),
    ]))
  })

  it('keeps exportedAt outside Manifest identity and Artifact reproducibility', async () => {
    vi.useFakeTimers()
    const service = createExportService({
      adapters: [adapter('web')],
      validate: async () => {},
      verifyFixtures: async () => [],
    })
    vi.setSystemTime(new Date('2026-07-28T00:00:00.000Z'))
    const first = await service.exportProject(catalogProject())
    vi.setSystemTime(new Date('2026-07-28T00:00:01.000Z'))
    const second = await service.exportProject(catalogProject())

    expect(first.report.exportedAt).not.toBe(second.report.exportedAt)
    expect(first.report.deliveryManifest?.identity).toBe(second.report.deliveryManifest?.identity)
    expect(first.report.deliveryManifest?.projectIdentity).toBe(second.report.deliveryManifest?.projectIdentity)
    expect(first.report.artifacts).toEqual(second.report.artifacts)
    expect(first.report.deliveryManifest?.entries.some(({ path }) => path === 'icon-doctor.json')).toBe(false)

    const firstEntries = unpackZip(first.bytes)
    const secondEntries = unpackZip(second.bytes)
    const artifactPaths = Object.keys(firstEntries).filter((path) => path !== 'icon-doctor.json').sort()
    expect(Object.keys(secondEntries).filter((path) => path !== 'icon-doctor.json').sort()).toEqual(artifactPaths)
    for (const path of artifactPaths) expect(firstEntries[path]).toEqual(secondEntries[path])
  })

  it('records unavailable Catalog license metadata without blocking or inventing a license text', async () => {
    const input = catalogProject()
    if (input.source.kind !== 'catalog') throw new Error('Expected a Catalog Source.')
    const source = {
      ...input.source,
      provenance: {
        ...input.source.provenance,
        license: { status: 'unavailable' as const, text: { status: 'unavailable' as const } },
      },
    }
    const result = await createExportService({
      adapters: [adapter('web')],
      validate: async () => {},
      verifyFixtures: async () => [],
    }).exportProject({ ...input, source })
    const entries = unpackZip(result.bytes)

    expect(Object.keys(entries).sort()).toEqual([
      'SOURCE-LICENSES.txt',
      'icon-doctor.json',
      'web/artifact.txt',
    ])
    expect(new TextDecoder().decode(entries['SOURCE-LICENSES.txt'])).toContain([
      'License: unavailable',
      'License text: unavailable',
    ].join('\n'))
  })

  it('stops the whole Catalog export before ZIP handoff when its frozen corpus binding drifts', async () => {
    const input = catalogProject()
    if (
      input.source.kind !== 'catalog'
      || input.source.provenance.license.status !== 'known'
      || input.source.provenance.license.text.status !== 'included'
    ) {
      throw new Error('Expected an included Catalog license text.')
    }
    const license = input.source.provenance.license
    const packageMock = vi.fn(packageZip)
    const source = {
      ...input.source,
      provenance: {
        ...input.source.provenance,
        license: {
          ...license,
          text: { ...license.text, textSha256: '0'.repeat(64) },
        },
      },
    }

    await expect(createExportService({
      adapters: [adapter('web')],
      package: packageMock,
      verifyFixtures: async () => [],
    }).exportProject({ ...input, source })).rejects.toThrow('does not match the versioned corpus')
    expect(packageMock).not.toHaveBeenCalled()
  })

  it('stops Catalog export when the license label and included text disagree', async () => {
    const input = catalogProject()
    if (
      input.source.kind !== 'catalog'
      || input.source.provenance.license.status !== 'known'
      || input.source.provenance.license.text.status !== 'included'
    ) {
      throw new Error('Expected an included Catalog license text.')
    }
    const packageMock = vi.fn(packageZip)
    const license = input.source.provenance.license
    const source = {
      ...input.source,
      provenance: {
        ...input.source.provenance,
        license: {
          ...license,
          text: { ...license.text, textId: 'cc-by-4.0', archivePath: 'LICENSES/CC-BY-4.0.txt' },
        },
      },
    }

    await expect(createExportService({
      adapters: [adapter('web')],
      package: packageMock,
      verifyFixtures: async () => [],
    }).exportProject({ ...input, source })).rejects.toThrow('Catalog license metadata must match its included license text')
    expect(packageMock).not.toHaveBeenCalled()
  })

  it('packages only an immutable snapshot and reopens the final ZIP before returning', async () => {
    const plans: TargetDeliveryPlan[] = []
    const adapters = (['android', 'ios', 'web'] as const).map((target) =>
      adapter(target, async (plan) => {
        plans.push(plan)
        return [await node(target)]
      }),
    )
    const input = { ...project(), enabledTargets: ['web', 'android', 'ios'] as const }
    const result = await createExportService({ adapters, validate: async () => {} }).exportProject(input)

    expect(result.filename).toBe('Atomic-sample.zip')
    expect(plans).toHaveLength(3)
    expect(plans.map((plan) => plan.target)).toEqual(['android', 'ios', 'web'])
    const defaultPlans = plans.filter((plan): plan is Exclude<TargetDeliveryPlan, { target: 'macos' }> => plan.target !== 'macos')
    expect(defaultPlans.every((plan) => Object.isFrozen(plan) && Object.isFrozen(plan.renderProjects))).toBe(true)
    expect(defaultPlans.every((plan) => Object.values(plan.renderProjects).every((renderProject) => (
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

  it.each(['windows-win32'] as const)(
    'fails closed before validation when governed target %s has no supported delivery',
    async (target) => {
      const verifyFixtures = vi.fn(async () => [])
      const packageMock = vi.fn(packageZip)
      const service = createExportService({ verifyFixtures, package: packageMock })

      await expect(service.exportProject({
        ...project(),
        enabledTargets: ['web', target],
      })).rejects.toMatchObject({
        code: 'export.target-unsupported',
        details: { target, status: 'reserved' },
      })
      expect(verifyFixtures).not.toHaveBeenCalled()
      expect(packageMock).not.toHaveBeenCalled()
    },
  )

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
