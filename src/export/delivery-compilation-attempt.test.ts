// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProjectDocument, Target } from '../model/types'
import {
  createSupportedTargetRegistryDeclaration,
  supportedTargetRegistry,
} from '../platforms/supported-targets'
import type {
  ArtifactNode,
  CompilerDependencyDeclaration,
  PlatformAdapter,
} from './artifact'
import { sha256Hex } from './artifact'
import { packageZip } from './zip'
import {
  createDeliveryCompiler,
  type DeliveryManifestRevision,
} from './delivery-compiler'
import { createDeliveryDependencySnapshot } from './delivery-manifest'
import {
  armArtifactGalleryPreviewPaintHandshake,
  artifactGalleryQualificationGlobalNames,
  notifyArtifactGalleryPreviewPaintConsumed,
  readArtifactGalleryQualificationSnapshot,
  resetArtifactGalleryQualificationState,
  type DeliveryRenderObservation,
} from '../performance/metrics'

const qualificationRoot = globalThis as typeof globalThis & Record<string, unknown>

function enableQualificationDiagnostics(cohort: string): void {
  qualificationRoot[artifactGalleryQualificationGlobalNames.config] = {
    schemaVersion: 1,
    cohort,
    sampleIndex: 0,
  }
  resetArtifactGalleryQualificationState()
}

afterEach(() => {
  delete qualificationRoot[artifactGalleryQualificationGlobalNames.config]
  delete qualificationRoot[artifactGalleryQualificationGlobalNames.bridge]
  resetArtifactGalleryQualificationState()
})

type Deferred<T> = Readonly<{
  promise: Promise<T>
  resolve(value: T): void
  reject(reason: unknown): void
}>

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {}
  let reject: (reason: unknown) => void = () => {}
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

function dependency(id: string, version = '1.0.0'): CompilerDependencyDeclaration {
  return { id, version, contract: `${id}-contract-${version}` }
}

function project(
  enabledTargets: readonly Target[] = ['android', 'ios', 'web'],
  name = 'Attempt sample',
): ProjectDocument {
  return {
    schemaVersion: 11,
    name,
    enabledTargets,
    source: {
      kind: 'raster',
      name,
      byteLength: 4,
      originalMediaType: 'image/png',
      width: 1,
      height: 1,
      rgba: new Uint8ClampedArray([12, 34, 56, 255]),
      alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
      normalizedPng: new Uint8Array([1, 2, 3, 4]),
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

function catalogProject(): ProjectDocument {
  const base = project(['web'], 'Catalog sample')
  return {
    ...base,
    source: {
      kind: 'catalog',
      name: 'Catalog sample',
      intent: {
        provider: 'fixture-provider',
        collectionId: 'fixture-collection',
        iconId: 'fixture-icon',
        variant: 'default',
        colorMode: 'monochrome',
        color: { red: 12, green: 34, blue: 56, alpha: 255 },
      },
      provenance: {
        collectionName: 'Fixture Collection',
        nativeVariants: ['default'],
        registryId: 'fixture-registry',
        registryVersion: '2.0.0',
        registryHash: `sha256-${'b'.repeat(64)}`,
        resolverId: 'fixture-resolver',
        resolverVersion: '3.0.0',
        resolverHash: `sha256-${'c'.repeat(64)}`,
        rawAssetSha256: 'd'.repeat(64),
        normalizedAssetSha256: 'e'.repeat(64),
        author: 'Fixture Author',
        license: {
          status: 'unavailable',
          text: { status: 'unavailable' },
        },
        sourceUrl: 'https://example.test/icon',
        brand: false,
      },
      canonicalAsset: {
        kind: 'path-only-svg',
        name: 'Catalog sample',
        byteLength: 16,
        viewBox: { minX: 0, minY: 0, width: 1, height: 1 },
        paths: [{
          d: 'M0 0h1v1z',
          fill: { red: 12, green: 34, blue: 56, alpha: 255 },
          fillRule: 'nonzero',
          opacity: 1,
        }],
        filledBounds: { minX: 0, minY: 0, width: 1, height: 1 },
        normalizedSource: '<svg viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>',
        sha256: 'e'.repeat(64),
      },
      sha256: 'e'.repeat(64),
    },
    sourceOrigin: { kind: 'catalog' },
  }
}

async function node(
  target: Target,
  options: Readonly<{
    artifactId?: string
    variantId?: string
    relativePath?: string
    bytes?: Uint8Array
  }> = {},
): Promise<ArtifactNode> {
  const bytes = options.bytes?.slice() ?? new TextEncoder().encode(target)
  return {
    artifactId: options.artifactId ?? `${target}-fixture`,
    ...(options.variantId ? { variantId: options.variantId } : {}),
    target,
    relativePath: options.relativePath ?? 'artifact.txt',
    mediaType: 'text/plain',
    bytes,
    byteLength: bytes.byteLength,
    sha256: await sha256Hex(bytes),
    sourceRuleIds: [`${target}.fixture.rule`],
    fixture: {
      specId: `${target}-spec`,
      specVersion: '1.0.0',
      specHash: `sha256-${'1'.repeat(64)}`,
      contractId: `${target}-contract`,
      contractVersion: '2.0.0',
      contractHash: `sha256-${'2'.repeat(64)}`,
      profile: 'mvp',
    },
  }
}

function adapter(
  target: Target,
  render: PlatformAdapter['render'] = async () => [await node(target)],
  renderer = dependency(`${target}-renderer`),
): PlatformAdapter {
  return {
    target,
    renderer,
    encoders: [dependency(`${target}-encoder`)],
    render,
  }
}

function compiler(adapters: readonly PlatformAdapter[]) {
  return createDeliveryCompiler({
    adapters,
    validate: async () => {},
    verifyFixtures: async () => [],
    diagnose: async () => [],
    compiler: dependency('fixture-delivery-compiler'),
    packageEncoder: dependency('fixture-zip-encoder'),
  })
}

function targetStatus(revision: DeliveryManifestRevision, target: Target) {
  return revision.targets.find((candidate) => candidate.target === target)
}

describe('Delivery Compilation Attempt', () => {
  it('changes dependency identity when registry order, support status, or profile changes', async () => {
    const baseline = [...supportedTargetRegistry]
    const variants = [
      baseline,
      [...baseline].reverse(),
      baseline.map((target, index) => index === 0
        ? { ...target, status: 'reserved' as const, defaultEnabled: false }
        : target),
      baseline.map((target, index) => index === 0 && 'deliveryProfile' in target
        ? { ...target, deliveryProfile: `${target.deliveryProfile}-changed` }
        : target),
    ]

    const snapshots = await Promise.all(variants.map((registry) => (
      createDeliveryDependencySnapshot({
        project: project([]),
        plans: [],
        adapters: [],
        compiler: dependency('fixture-delivery-compiler'),
        packageEncoder: dependency('fixture-zip-encoder'),
        targetRegistry: createSupportedTargetRegistryDeclaration(registry),
      })
    )))
    const targetRegistryHashes = snapshots.map((snapshot) => (
      snapshot.registries.find(({ id }) => id === 'icon-supported-target-registry')?.hash
    ))

    expect(targetRegistryHashes.every(Boolean)).toBe(true)
    expect(new Set(targetRegistryHashes).size).toBe(4)
    expect(new Set(snapshots.map(({ identity }) => identity)).size).toBe(4)
  })

  it('snapshots the Icon Project and every output-affecting dependency identity once', async () => {
    const renderer = dependency('mutable-web-renderer', '7.0.0') as {
      id: string
      version: string
      contract: string
    }
    let renderedSource: ProjectDocument['source'] | undefined
    const input = project(['web'])
    const configuredAdapter = adapter('web', async (plan) => {
        if (plan.target !== 'web') throw new Error('Expected Web plan.')
        renderedSource = plan.renderProjects.regular.source
        return [await node('web')]
      }, renderer)
    const mutableAdapter = configuredAdapter as unknown as {
      renderer: typeof renderer
      render: PlatformAdapter['render']
    }
    const deliveryCompiler = compiler([configuredAdapter])

    const attempt = await deliveryCompiler.createAttempt(input)
    if (input.source.kind !== 'raster') throw new Error('Expected raster fixture.')
    input.source.rgba.fill(0)
    input.source.normalizedPng.fill(0)
    renderer.version = 'mutated-after-attempt'
    renderer.contract = 'mutated-after-attempt'
    mutableAdapter.render = async () => [await node('web', { relativePath: 'mutated.txt' })]

    const prepared = await attempt.prepare()

    if (renderedSource?.kind !== 'raster') throw new Error('Expected isolated raster source.')
    expect(Array.from(renderedSource.rgba)).toEqual([12, 34, 56, 255])
    expect(Array.from(renderedSource.normalizedPng)).toEqual([1, 2, 3, 4])
    expect(attempt.projectIdentity).toMatch(/^sha256-[a-f0-9]{64}$/)
    expect(attempt.dependencies).toMatchObject({
      identity: expect.stringMatching(/^sha256-[a-f0-9]{64}$/),
      compiler: { id: 'fixture-delivery-compiler', version: '1.0.0' },
      renderers: expect.arrayContaining([
        expect.objectContaining({ id: 'mutable-web-renderer', version: '7.0.0' }),
      ]),
      encoders: expect.arrayContaining([
        expect.objectContaining({ id: 'web-encoder', version: '1.0.0' }),
        expect.objectContaining({ id: 'fixture-zip-encoder', version: '1.0.0' }),
      ]),
      fixtures: expect.arrayContaining([
        expect.objectContaining({ id: 'web-pwa-icons-spec' }),
        expect.objectContaining({ id: 'web-mvp-artifacts' }),
        expect.objectContaining({ id: 'foreground-effects' }),
      ]),
      registries: expect.arrayContaining([
        expect.objectContaining({ id: 'icon-supported-target-registry', version: '1.0.0' }),
      ]),
    })
    expect(Object.isFrozen(attempt.dependencies)).toBe(true)
    expect(Object.isFrozen(attempt.dependencies.renderers)).toBe(true)
    expect(attempt.dependencies.renderers.find(({ id }) => id === 'mutable-web-renderer')?.version).toBe('7.0.0')
    expect(prepared.manifest.entries.map(({ path }) => path)).toEqual(['artifact.txt'])
  })

  it('fails a target without publishing Artifact facts that disagree with compiled bytes', async () => {
    const artifact = await node('web')
    const forged = { ...artifact, byteLength: artifact.byteLength + 1 }
    const attempt = await compiler([
      adapter('web', async () => [forged]),
    ]).createAttempt(project(['web']))

    await expect(attempt.prepare()).rejects.toThrow('compiled bytes')
    expect(targetStatus(attempt.manifest, 'web')?.status).toBe('failed')
    expect(attempt.manifest.entries).toEqual([])
  })

  it('publishes immutable truthful revisions and never predicts entries for a failed target', async () => {
    const androidGate = deferred<readonly ArtifactNode[]>()
    const iosGate = deferred<readonly ArtifactNode[]>()
    const webGate = deferred<readonly ArtifactNode[]>()
    const revisions: DeliveryManifestRevision[] = []
    const deliveryCompiler = compiler([
      adapter('android', () => androidGate.promise),
      adapter('ios', () => iosGate.promise),
      adapter('web', () => webGate.promise),
    ])
    const attempt = await deliveryCompiler.createAttempt(project(), {
      onManifest: (revision) => revisions.push(revision),
    })

    expect(revisions).toHaveLength(1)
    expect(revisions[0]).toMatchObject({ revision: 0, isFinal: false, entries: [] })
    expect(revisions[0].targets.map(({ target, status }) => ({ target, status }))).toEqual([
      { target: 'android', status: 'pending' },
      { target: 'ios', status: 'pending' },
      { target: 'web', status: 'pending' },
    ])
    const preparing = attempt.prepare()

    androidGate.resolve([await node('android', { relativePath: 'actual-android.txt' })])
    await vi.waitFor(() => expect(targetStatus(attempt.manifest, 'android')?.status).toBe('ready'))
    expect(attempt.manifest.entries.map(({ path }) => path)).toEqual(['actual-android.txt'])
    expect(targetStatus(attempt.manifest, 'ios')?.status).toBe('pending')
    expect(targetStatus(attempt.manifest, 'web')?.status).toBe('pending')

    iosGate.resolve([await node('ios', { relativePath: 'actual-ios.txt' })])
    await vi.waitFor(() => expect(targetStatus(attempt.manifest, 'ios')?.status).toBe('ready'))
    // The scheduler may be inside its interleave yield when the queued gate
    // rejects; guard the deferred so the rejection has a handler until the
    // scheduler's own await attaches.
    webGate.promise.catch(() => {})
    webGate.reject(new Error('Web compiler failed'))
    await expect(preparing).rejects.toThrow('Web compiler failed')

    expect(targetStatus(attempt.manifest, 'web')).toMatchObject({
      status: 'failed',
      failure: { phase: 'render' },
    })
    expect(attempt.manifest.entries.map(({ target, path }) => ({ target, path }))).toEqual([
      { target: 'android', path: 'actual-android.txt' },
      { target: 'ios', path: 'actual-ios.txt' },
    ])
    expect(attempt.manifest.entries.some(({ path }) => path.includes('web'))).toBe(false)
    expect(revisions.every((revision) => (
      Object.isFrozen(revision)
      && Object.isFrozen(revision.targets)
      && Object.isFrozen(revision.entries)
    ))).toBe(true)
    expect(revisions[0].entries).toEqual([])
  })

  it('projects canonical Artifact identity and provenance without exposing attempt-owned bytes', async () => {
    const first = await node('web', {
      artifactId: 'web-fixture',
      variantId: 'one',
      relativePath: 'one.txt',
      bytes: new Uint8Array([1, 2, 3]),
    })
    const second = await node('web', {
      artifactId: 'web-fixture',
      variantId: 'two',
      relativePath: 'two.txt',
      bytes: new Uint8Array([4, 5]),
    })
    const attempt = await compiler([
      adapter('web', async () => [first, second]),
    ]).createAttempt(catalogProject())

    const prepared = await attempt.prepare()
    const entries = prepared.manifest.entries.filter(({ target }) => target === 'web')

    expect(entries).toHaveLength(2)
    expect(entries.map(({ artifactIdentity }) => artifactIdentity)).toEqual([
      'web:web-fixture:one',
      'web:web-fixture:two',
    ])
    expect(entries[0]).toMatchObject({
      target: 'web',
      artifactId: 'web-fixture',
      variantId: 'one',
      path: 'one.txt',
      mediaType: 'text/plain',
      byteLength: 3,
      sha256: await sha256Hex(new Uint8Array([1, 2, 3])),
      provenanceRefs: expect.arrayContaining([
        expect.objectContaining({ kind: 'source', hash: `sha256-${'e'.repeat(64)}` }),
        expect.objectContaining({
          kind: 'registry',
          id: 'fixture-registry',
          version: '2.0.0',
          hash: `sha256-${'b'.repeat(64)}`,
        }),
        expect.objectContaining({
          kind: 'resolver',
          id: 'fixture-resolver',
          version: '3.0.0',
          hash: `sha256-${'c'.repeat(64)}`,
        }),
      ]),
      licenseRefs: [{ status: 'unavailable' }],
      fixtureRefs: [
        expect.objectContaining({ kind: 'platform-spec', id: 'web-spec', version: '1.0.0' }),
        expect.objectContaining({ kind: 'artifact-contract', id: 'web-contract', version: '2.0.0' }),
      ],
      ruleRefs: ['web.fixture.rule'],
    })
    expect(entries[0]).not.toHaveProperty('bytes')
    expect(attempt.readArtifactBytes(entries[0].artifactIdentity)).toEqual(new Uint8Array([1, 2, 3]))
    const bytes = attempt.readArtifactBytes(entries[0].artifactIdentity)
    bytes?.fill(0)
    expect(attempt.readArtifactBytes(entries[0].artifactIdentity)).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('reconciles every final Manifest entry to one attempt-canonical payload owner', async () => {
    enableQualificationDiagnostics('ownership-test')
    const first = await node('web', {
      artifactId: 'web-fixture',
      variantId: 'one',
      relativePath: 'one.txt',
      bytes: new Uint8Array([1, 2, 3]),
    })
    const second = await node('web', {
      artifactId: 'web-fixture',
      variantId: 'two',
      relativePath: 'two.txt',
      bytes: new Uint8Array([4, 5]),
    })
    const attempt = await compiler([
      adapter('web', async () => [first, second]),
    ]).createAttempt(project(['web']))

    const prepared = await attempt.prepare()
    const diagnostics = attempt.readDiagnostics()
    const canonical = diagnostics.ownership.owners.filter(({ role }) => role === 'attempt-canonical')

    expect(attempt.generation).toBe(1)
    expect(diagnostics.attemptId).toBe(attempt.attemptId)
    expect(diagnostics.projectIdentity).toBe(attempt.projectIdentity)
    expect(diagnostics.ownership.adapterTransientBytes).toBe(0)
    expect(canonical.map(({ artifactIdentity, byteLength }) => ({ artifactIdentity, byteLength })))
      .toEqual(prepared.manifest.entries.map(({ artifactIdentity, byteLength }) => ({
        artifactIdentity,
        byteLength,
      })))
    expect(diagnostics.ownership.canonicalBytes).toBe(
      prepared.manifest.entries.reduce((sum, entry) => sum + entry.byteLength, 0),
    )
    expect(diagnostics.manifest).toEqual({
      revision: prepared.manifest.revision,
      isFinal: true,
      entries: prepared.manifest.entries.map(({ artifactIdentity, target, byteLength }) => ({
        artifactIdentity,
        target,
        byteLength,
      })),
    })
    expect(diagnostics.targetCompilations).toEqual({
      started: 1,
      settled: 1,
      inFlight: 0,
      maxInFlight: 1,
    })
  })

  it('gives graph validation and Doctor only the final Delivery Manifest authority', async () => {
    const validate = vi.fn(async (...args: unknown[]) => {
      const manifest = args[1] as DeliveryManifestRevision
      const readArtifact = args[2] as (artifactIdentity: string) => ArtifactNode | undefined
      expect(manifest).toMatchObject({ isFinal: true })
      expect(manifest.entries).toHaveLength(1)
      expect(readArtifact(manifest.entries[0].artifactIdentity)).toMatchObject({
        artifactId: manifest.entries[0].artifactId,
        relativePath: manifest.entries[0].path,
      })
    })
    const diagnose = vi.fn(async (...args: unknown[]) => {
      const manifest = args[1] as DeliveryManifestRevision
      const readArtifact = args[2] as (artifactIdentity: string) => ArtifactNode | undefined
      expect(manifest.isFinal).toBe(true)
      expect(readArtifact(manifest.entries[0].artifactIdentity)?.sha256).toBe(manifest.entries[0].sha256)
      return []
    })
    const attempt = await createDeliveryCompiler({
      adapters: [adapter('web')],
      validate,
      verifyFixtures: async () => [],
      diagnose,
      compiler: dependency('fixture-delivery-compiler'),
      packageEncoder: dependency('fixture-zip-encoder'),
    }).createAttempt(project(['web']))

    const prepared = await attempt.prepare()

    expect(prepared.manifest.isFinal).toBe(true)
    expect(validate).toHaveBeenCalledOnce()
    expect(diagnose).toHaveBeenCalledOnce()
  })

  it('records a global validation failure without assigning it to an arbitrary target', async () => {
    const attempt = await createDeliveryCompiler({
      adapters: [adapter('android'), adapter('web')],
      validate: async () => { throw new Error('Global graph failure') },
      verifyFixtures: async () => [],
      diagnose: async () => [],
      compiler: dependency('fixture-delivery-compiler'),
      packageEncoder: dependency('fixture-zip-encoder'),
    }).createAttempt(project(['android', 'web']))

    await expect(attempt.prepare()).rejects.toThrow('Global graph failure')

    expect(attempt.manifest.isFinal).toBe(false)
    expect(attempt.manifest.targets).toEqual([
      expect.objectContaining({ target: 'android', status: 'failed' }),
      expect.objectContaining({ target: 'web', status: 'failed' }),
    ])
    expect(attempt.manifest.entries).toEqual([])
  })

  it('prioritizes the active Enabled Target while keeping every Enabled Target schedulable', async () => {
    const order: Target[] = []
    const render = (target: Target): PlatformAdapter['render'] => async () => {
      order.push(target)
      return [await node(target)]
    }
    const attempt = await compiler([
      adapter('android', render('android')),
      adapter('ios', render('ios')),
      adapter('web', render('web')),
    ]).createAttempt(project(), { activeTarget: 'web' })

    const prepared = await attempt.prepare()

    expect(order).toEqual(['web', 'android', 'ios'])
    expect(prepared.manifest.isFinal).toBe(true)
    expect(prepared.manifest.targets.map(({ target, status }) => ({ target, status }))).toEqual([
      { target: 'android', status: 'ready' },
      { target: 'ios', status: 'ready' },
      { target: 'web', status: 'ready' },
    ])
    expect(prepared.manifest.entries.map(({ target }) => target)).toEqual(['android', 'ios', 'web'])
  })

  it('shares target preparation promises and reprioritizes queued targets without duplicate compilation', async () => {
    const gates = new Map<Target, Deferred<readonly ArtifactNode[]>>([
      ['android', deferred<readonly ArtifactNode[]>()],
      ['ios', deferred<readonly ArtifactNode[]>()],
      ['web', deferred<readonly ArtifactNode[]>()],
    ])
    const order: Target[] = []
    const enabledTargets: readonly Target[] = ['android', 'ios', 'web']
    const deliveryCompiler = compiler(enabledTargets.map((target) => (
      adapter(target, () => {
        order.push(target)
        return gates.get(target)?.promise ?? Promise.reject(new Error(`Missing gate for ${target}.`))
      })
    )))
    const attempt = await deliveryCompiler.createAttempt(project(), { activeTarget: 'web' })
    const prepareTarget = attempt.prepareTarget
    const prioritizeTarget = attempt.prioritizeTarget
    if (!prepareTarget || !prioritizeTarget) throw new Error('Expected Phase A target scheduler API.')

    const webPreparation = prepareTarget('web')
    expect(prepareTarget('web')).toBe(webPreparation)
    await vi.waitFor(() => expect(order).toEqual(['web']))

    const finalization = attempt.finalize()
    prioritizeTarget('ios')
    gates.get('web')?.resolve([await node('web')])
    await vi.waitFor(() => expect(order).toEqual(['web', 'ios']))
    expect(order).not.toContain('android')

    gates.get('ios')?.resolve([await node('ios')])
    await vi.waitFor(() => expect(order).toEqual(['web', 'ios', 'android']))
    gates.get('android')?.resolve([await node('android')])

    await expect(webPreparation).resolves.toMatchObject({
      targets: expect.arrayContaining([expect.objectContaining({ target: 'web', status: 'ready' })]),
    })
    await expect(finalization).resolves.toMatchObject({
      report: expect.objectContaining({
        deliveryManifest: expect.objectContaining({ isFinal: true }),
      }),
    })
  })

  it('yields a frame between remaining-target compilations so preview paint can interleave', async () => {
    const gates = new Map<Target, Deferred<readonly ArtifactNode[]>>([
      ['android', deferred<readonly ArtifactNode[]>()],
      ['ios', deferred<readonly ArtifactNode[]>()],
      ['web', deferred<readonly ArtifactNode[]>()],
    ])
    const order: Target[] = []
    const enabledTargets: readonly Target[] = ['android', 'ios', 'web']
    const deliveryCompiler = compiler(enabledTargets.map((target) => (
      adapter(target, () => {
        order.push(target)
        return gates.get(target)?.promise ?? Promise.reject(new Error(`Missing gate for ${target}.`))
      })
    )))
    const frameCallbacks: Array<() => void> = []
    const requestFrame = vi.fn((callback: () => void) => {
      frameCallbacks.push(callback)
      return frameCallbacks.length
    })
    vi.stubGlobal('requestAnimationFrame', requestFrame)

    try {
      const attempt = await deliveryCompiler.createAttempt(project(), { activeTarget: 'web' })
      const prepareTarget = attempt.prepareTarget
      if (!prepareTarget) throw new Error('Expected Phase A target scheduler API.')
      const webPreparation = prepareTarget('web')
      await vi.waitFor(() => expect(order).toEqual(['web']))

      gates.get('web')?.resolve([await node('web')])
      // The settle must request a frame yield before the next queued
      // compilation starts: remaining-target work must not run synchronously
      // in the settle's task, starving the completed-preview paint.
      await vi.waitFor(() => expect(requestFrame).toHaveBeenCalled())
      expect(order).toEqual(['web'])

      frameCallbacks.shift()?.()
      await vi.waitFor(() => expect(order).toEqual(['web', 'android']))
      gates.get('android')?.resolve([await node('android')])
      await vi.waitFor(() => expect(requestFrame.mock.calls.length).toBeGreaterThanOrEqual(2))
      expect(order).toEqual(['web', 'android'])

      frameCallbacks.shift()?.()
      await vi.waitFor(() => expect(order).toEqual(['web', 'android', 'ios']))
      gates.get('ios')?.resolve([await node('ios')])
      await expect(webPreparation).resolves.toMatchObject({
        targets: expect.arrayContaining([expect.objectContaining({ target: 'web', status: 'ready' })]),
      })
      expect(requestFrame.mock.calls.length).toBeGreaterThanOrEqual(2)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('hands the remaining train a fresh task after the frame drain and arms non-eager renders with an inter-raster drain', async () => {
    const gates = new Map<Target, Deferred<readonly ArtifactNode[]>>([
      ['android', deferred<readonly ArtifactNode[]>()],
      ['ios', deferred<readonly ArtifactNode[]>()],
      ['web', deferred<readonly ArtifactNode[]>()],
    ])
    const order: string[] = []
    const observations: Array<DeliveryRenderObservation | undefined> = []
    const enabledTargets: readonly Target[] = ['android', 'ios', 'web']
    const deliveryCompiler = compiler(enabledTargets.map((target) => (
      adapter(target, (plan, signal, observation) => {
        order.push(target)
        observations.push(observation)
        void plan
        void signal
        return gates.get(target)?.promise ?? Promise.reject(new Error(`Missing gate for ${target}.`))
      })
    )))
    const frameCallbacks: Array<() => void> = []
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => {
      frameCallbacks.push(callback)
      return frameCallbacks.length
    })

    try {
      const attempt = await deliveryCompiler.createAttempt(project(), { activeTarget: 'web' })
      const prepareTarget = attempt.prepareTarget
      if (!prepareTarget) throw new Error('Expected Phase A target scheduler API.')
      const webPreparation = prepareTarget('web')
      await vi.waitFor(() => expect(order).toEqual(['web']))

      gates.get('web')?.resolve([await node('web')])
      await vi.waitFor(() => expect(frameCallbacks.length).toBeGreaterThan(0))

      // Attempt-8 fresh-task proof: a timer registered BEFORE the frame
      // callback fires must run BEFORE the next compilation starts. If the
      // scheduler resumed inside the rAF callback (Attempt-7 behavior), the
      // next target would render before any pending timer.
      setTimeout(() => order.push('fresh-task'), 0)
      frameCallbacks.shift()?.()
      await vi.waitFor(() => expect(order).toContain('android'))
      expect(order.indexOf('fresh-task')).toBeGreaterThanOrEqual(0)
      expect(order.indexOf('fresh-task')).toBeLessThan(order.indexOf('android'))

      // The eager target renders with the bare diagnostics observation; every
      // remaining target renders with the scheduler's inter-raster drain.
      expect(observations[0]?.drainBetweenRasters).toBeUndefined()
      expect(typeof observations[1]?.drainBetweenRasters).toBe('function')
      gates.get('android')?.resolve([await node('android')])
      await vi.waitFor(() => expect(order).toContain('ios'))
      expect(typeof observations[2]?.drainBetweenRasters).toBe('function')

      gates.get('ios')?.resolve([await node('ios')])
      await expect(webPreparation).resolves.toMatchObject({
        targets: expect.arrayContaining([expect.objectContaining({ target: 'web', status: 'ready' })]),
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('holds the remaining train until the completed preview consumes a painted frame, then releases', async () => {
    const gates = new Map<Target, Deferred<readonly ArtifactNode[]>>([
      ['android', deferred<readonly ArtifactNode[]>()],
      ['ios', deferred<readonly ArtifactNode[]>()],
      ['web', deferred<readonly ArtifactNode[]>()],
    ])
    const order: Target[] = []
    const enabledTargets: readonly Target[] = ['android', 'ios', 'web']
    const deliveryCompiler = compiler(enabledTargets.map((target) => (
      adapter(target, () => {
        order.push(target)
        return gates.get(target)?.promise ?? Promise.reject(new Error(`Missing gate for ${target}.`))
      })
    )))
    const frameCallbacks: Array<() => void> = []
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => {
      frameCallbacks.push(callback)
      return frameCallbacks.length
    })

    try {
      const attempt = await deliveryCompiler.createAttempt(project(), { activeTarget: 'web' })
      const prepareTarget = attempt.prepareTarget
      if (!prepareTarget) throw new Error('Expected Phase A target scheduler API.')
      const webPreparation = prepareTarget('web')
      await vi.waitFor(() => expect(order).toEqual(['web']))

      // The App arms the handshake when the qualifying prepare settles —
      // before the scheduler's post-frame handshake check.
      gates.get('web')?.resolve([await node('web')])
      armArtifactGalleryPreviewPaintHandshake()
      await vi.waitFor(() => expect(frameCallbacks.length).toBeGreaterThan(0))
      frameCallbacks.shift()?.()

      // The train must NOT resume while the preview has not yet painted.
      await new Promise<void>((resolve) => setTimeout(resolve, 30))
      expect(order).toEqual(['web'])

      notifyArtifactGalleryPreviewPaintConsumed()
      await vi.waitFor(() => expect(order).toEqual(['web', 'android']))
      gates.get('android')?.resolve([await node('android')])
      await vi.waitFor(() => expect(order).toEqual(['web', 'android', 'ios']))
      gates.get('ios')?.resolve([await node('ios')])
      await expect(webPreparation).resolves.toMatchObject({
        targets: expect.arrayContaining([expect.objectContaining({ target: 'web', status: 'ready' })]),
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('releases the held train after the bounded handshake timeout when no preview paint arrives', async () => {
    const gates = new Map<Target, Deferred<readonly ArtifactNode[]>>([
      ['android', deferred<readonly ArtifactNode[]>()],
      ['ios', deferred<readonly ArtifactNode[]>()],
      ['web', deferred<readonly ArtifactNode[]>()],
    ])
    const order: Target[] = []
    const enabledTargets: readonly Target[] = ['android', 'ios', 'web']
    const deliveryCompiler = compiler(enabledTargets.map((target) => (
      adapter(target, () => {
        order.push(target)
        return gates.get(target)?.promise ?? Promise.reject(new Error(`Missing gate for ${target}.`))
      })
    )))
    const frameCallbacks: Array<() => void> = []
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => {
      frameCallbacks.push(callback)
      return frameCallbacks.length
    })

    try {
      const attempt = await deliveryCompiler.createAttempt(project(), { activeTarget: 'web' })
      const prepareTarget = attempt.prepareTarget
      if (!prepareTarget) throw new Error('Expected Phase A target scheduler API.')
      const webPreparation = prepareTarget('web')
      await vi.waitFor(() => expect(order).toEqual(['web']))

      gates.get('web')?.resolve([await node('web')])
      armArtifactGalleryPreviewPaintHandshake()
      await vi.waitFor(() => expect(frameCallbacks.length).toBeGreaterThan(0))
      frameCallbacks.shift()?.()

      // No consume arrives: the bounded guard must release the train.
      const holdStartedAt = Date.now()
      await vi.waitFor(() => expect(order).toEqual(['web', 'android']), { timeout: 2_000 })
      expect(Date.now() - holdStartedAt).toBeGreaterThanOrEqual(200)
      gates.get('android')?.resolve([await node('android')])
      await expect(webPreparation).resolves.toMatchObject({
        targets: expect.arrayContaining([expect.objectContaining({ target: 'web', status: 'ready' })]),
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('isolates a failed target while continuing queued target compilation', async () => {
    const order: Target[] = []
    const attempt = await compiler([
      adapter('android', async () => {
        order.push('android')
        return [await node('android')]
      }),
      adapter('ios', async () => {
        order.push('ios')
        throw new Error('iOS compiler failed')
      }),
      adapter('web', async () => {
        order.push('web')
        return [await node('web')]
      }),
    ]).createAttempt(project())
    const prepareTarget = attempt.prepareTarget
    if (!prepareTarget) throw new Error('Expected Phase A target scheduler API.')

    const webPreparation = prepareTarget('web')
    await expect(attempt.prepare()).rejects.toThrow('iOS compiler failed')
    await expect(webPreparation).resolves.toMatchObject({
      targets: expect.arrayContaining([expect.objectContaining({ target: 'web', status: 'ready' })]),
    })
    expect(order).toEqual(['android', 'ios', 'web'])
    expect(attempt.manifest.targets).toEqual([
      expect.objectContaining({ target: 'android', status: 'ready' }),
      expect.objectContaining({
        target: 'ios',
        status: 'failed',
        failure: expect.objectContaining({ phase: 'render' }),
      }),
      expect.objectContaining({ target: 'web', status: 'ready' }),
    ])
    expect(attempt.manifest.entries.every(({ target }) => target !== 'ios')).toBe(true)
  })

  it('drops late progress, bytes, and terminal publication after cancellation', async () => {
    const controller = new AbortController()
    const gate = deferred<readonly ArtifactNode[]>()
    const revisions: DeliveryManifestRevision[] = []
    const packageMock = vi.fn(() => new Uint8Array())
    const deliveryCompiler = createDeliveryCompiler({
      adapters: [adapter('web', () => gate.promise)],
      validate: async () => {},
      verifyFixtures: async () => [],
      diagnose: async () => [],
      package: packageMock,
      compiler: dependency('fixture-delivery-compiler'),
      packageEncoder: dependency('fixture-zip-encoder'),
    })
    const attempt = await deliveryCompiler.createAttempt(project(['web']), {
      signal: controller.signal,
      onManifest: (revision) => revisions.push(revision),
    })
    const preparing = attempt.prepare()
    const cancelled = preparing.then(
      () => undefined,
      (error: unknown) => error,
    )
    controller.abort('project-cancelled')
    gate.resolve([await node('web', { relativePath: 'late.txt' })])

    expect(await cancelled).toMatchObject({ name: 'AbortError' })
    expect(revisions).toHaveLength(1)
    expect(attempt.manifest.entries).toEqual([])
    expect(attempt.readArtifactBytes('web:web-fixture')).toBeUndefined()
    expect(attempt.readDiagnostics().ownership).toMatchObject({
      adapterTransientBytes: 0,
      canonicalBytes: 0,
      owners: [],
    })
    expect(packageMock).not.toHaveBeenCalled()
  })

  it('does not reacquire canonical ownership when cancellation lands during Artifact hashing', async () => {
    enableQualificationDiagnostics('ownership-cancel-race')
    const artifactBytes = new Uint8Array([19, 23, 29, 31])
    const rendered = await node('web', { relativePath: 'hash-gated.txt', bytes: artifactBytes })
    const originalDigest = globalThis.crypto.subtle.digest.bind(globalThis.crypto.subtle)
    const completedDigest = await originalDigest('SHA-256', artifactBytes)
    const hashGate = deferred<ArrayBuffer>()
    let hashReached = false
    vi.spyOn(globalThis.crypto.subtle, 'digest').mockImplementation((algorithm, data) => {
      const bytes = data instanceof ArrayBuffer
        ? new Uint8Array(data)
        : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      if (bytes.length === artifactBytes.length && bytes.every((byte, index) => byte === artifactBytes[index])) {
        hashReached = true
        return hashGate.promise
      }
      return originalDigest(algorithm, data)
    })
    const attempt = await compiler([adapter('web', async () => [rendered])])
      .createAttempt(project(['web']))
    const preparing = attempt.prepare()
    const targetPreparing = attempt.prepareTarget?.('web')
    if (!targetPreparing) throw new Error('Expected a target preparation promise.')
    await vi.waitFor(() => expect(hashReached).toBe(true))
    expect(attempt.readDiagnostics().ownership).toMatchObject({
      adapterTransientBytes: artifactBytes.byteLength,
      canonicalBytes: 0,
    })
    expect(attempt.readDiagnostics().targetCompilations.inFlight).toBe(1)

    attempt.cancel('cancel-during-own-node')
    expect(attempt.readDiagnostics().ownership).toMatchObject({
      adapterTransientBytes: 0,
      canonicalBytes: 0,
    })
    expect(attempt.readDiagnostics().targetCompilations.inFlight).toBe(1)
    hashGate.resolve(completedDigest)

    await expect(preparing).rejects.toMatchObject({ name: 'AbortError' })
    await expect(targetPreparing).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(attempt.readDiagnostics().targetCompilations.inFlight).toBe(0))
    expect(attempt.readDiagnostics().ownership).toEqual({
      adapterTransientBytes: 0,
      canonicalBytes: 0,
      owners: [],
    })
  })

  it('holds one qualification target deterministically until the attempt is cancelled', async () => {
    const root = globalThis as typeof globalThis & Record<string, unknown>
    root[artifactGalleryQualificationGlobalNames.config] = {
      schemaVersion: 1,
      cohort: 'cancel',
      sampleIndex: 0,
    }
    resetArtifactGalleryQualificationState()
    try {
      const render = vi.fn(async () => [await node('web')])
      const attempt = await compiler([adapter('web', render)]).createAttempt(project(['web']))
      const bridge = root[artifactGalleryQualificationGlobalNames.bridge] as Readonly<{
        armTargetHold(target: Target): boolean
      }>
      expect(bridge.armTargetHold('web')).toBe(true)

      const preparing = attempt.prepare()
      await vi.waitFor(() => expect(readArtifactGalleryQualificationSnapshot().hold).toEqual({
        engagedTarget: 'web',
      }))
      expect(attempt.readDiagnostics().targetCompilations).toMatchObject({
        started: 1,
        inFlight: 1,
        maxInFlight: 1,
      })
      expect(render).not.toHaveBeenCalled()
      expect(attempt.readDiagnostics().rasters.started).toBe(0)

      attempt.cancel('qualification-clear')
      await expect(preparing).rejects.toMatchObject({ name: 'AbortError' })
      expect(attempt.readDiagnostics().targetCompilations).toMatchObject({
        settled: 1,
        inFlight: 0,
      })
      expect(attempt.readDiagnostics().ownership.canonicalBytes).toBe(0)
    } finally {
      delete root[artifactGalleryQualificationGlobalNames.config]
      delete root[artifactGalleryQualificationGlobalNames.bridge]
      resetArtifactGalleryQualificationState()
    }
  })

  it('supersedes an older attempt when a newer project attempt becomes authoritative', async () => {
    const firstGate = deferred<readonly ArtifactNode[]>()
    let calls = 0
    const revisions: string[] = []
    const deliveryCompiler = compiler([
      adapter('web', async () => {
        calls += 1
        return calls === 1 ? firstGate.promise : [await node('web', { relativePath: 'current.txt' })]
      }),
    ])
    const stale = await deliveryCompiler.createAttempt(project(['web'], 'Old project'), {
      onManifest: (revision) => revisions.push(`old:${revision.revision}`),
    })
    const stalePreparation = stale.prepare()
    const superseded = stalePreparation.then(
      () => undefined,
      (error: unknown) => error,
    )
    await vi.waitFor(() => expect(calls).toBe(1))
    const current = await deliveryCompiler.createAttempt(project(['web'], 'Current project'), {
      onManifest: (revision) => revisions.push(`current:${revision.revision}`),
    })
    const currentPreparation = current.prepare()
    firstGate.resolve([await node('web', { relativePath: 'stale.txt' })])

    expect(await superseded).toMatchObject({ name: 'AbortError' })
    const prepared = await currentPreparation
    expect(prepared.manifest.entries.map(({ path }) => path)).toEqual(['current.txt'])
    expect(revisions.filter((revision) => revision.startsWith('old:'))).toEqual(['old:0'])
    expect(stale.readArtifactBytes('web:web-fixture')).toBeUndefined()
    expect(stale.readDiagnostics().ownership).toMatchObject({
      adapterTransientBytes: 0,
      canonicalBytes: 0,
      owners: [],
    })
  })

  it('finalizes the prepared attempt without rendering a second time', async () => {
    const render = vi.fn(async () => [await node('web')])
    const attempt = await compiler([adapter('web', render)]).createAttempt(project(['web']))

    const prepared = await attempt.prepare()
    const result = await attempt.finalize()

    expect(render).toHaveBeenCalledOnce()
    expect(result).toEqual({
      filename: 'Attempt-sample.zip',
      bytes: expect.any(Uint8Array),
      report: expect.objectContaining({
        deliveryManifest: prepared.manifest,
      }),
    })
  })

  it('rejects a Doctor envelope whose bytes differ from the canonical report', async () => {
    const deliveryCompiler = createDeliveryCompiler({
      adapters: [adapter('web')],
      validate: async () => {},
      verifyFixtures: async () => [],
      diagnose: async () => [],
      package: (entries) => packageZip({
        ...entries,
        'icon-doctor.json': new Uint8Array([
          ...entries['icon-doctor.json'],
          ...new TextEncoder().encode('\n'),
        ]),
      }),
      compiler: dependency('fixture-delivery-compiler'),
      packageEncoder: dependency('fixture-zip-encoder'),
    })
    const attempt = await deliveryCompiler.createAttempt(project(['web']))

    await expect(attempt.finalize()).rejects.toThrow('Doctor envelope bytes changed')
  })
})
