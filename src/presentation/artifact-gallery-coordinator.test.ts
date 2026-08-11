import { describe, expect, it, vi } from 'vitest'
import type { DeliveryManifestRevision } from '../export/delivery-manifest'
import type { Target } from '../model/types'
import { createArtifactGalleryCoordinator } from './artifact-gallery-coordinator'

const identity = `sha256-${'a'.repeat(64)}`

function manifest(target: Target, revision: number): DeliveryManifestRevision {
  return Object.freeze({
    schemaVersion: 1,
    attemptId: 'attempt-gallery-coordinator-test',
    revision,
    identity,
    projectIdentity: identity,
    dependencyIdentity: identity,
    isFinal: false,
    targets: Object.freeze([{ target, status: 'ready' as const }]),
    entries: Object.freeze([]),
  })
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

function attemptDouble(preparations: Readonly<Partial<Record<Target, Promise<DeliveryManifestRevision>>>>) {
  const trace: string[] = []
  const prioritizeTarget = vi.fn((target: Target) => {
    trace.push(`prioritize:${target}`)
  })
  const prepareTarget = vi.fn((target: Target) => {
    trace.push(`prepare:${target}`)
    const preparation = preparations[target]
    if (!preparation) throw new Error(`Missing preparation for ${target}.`)
    return preparation
  })
  const cancel = vi.fn()
  const finalize = vi.fn()
  const readArtifactBytes = vi.fn()
  return {
    attempt: { prioritizeTarget, prepareTarget, cancel, finalize, readArtifactBytes },
    trace,
    prioritizeTarget,
    prepareTarget,
    cancel,
    finalize,
    readArtifactBytes,
  }
}

describe('Artifact Gallery Enabled Target coordinator', () => {
  it('reprioritizes every request while preparing each Enabled Target at most once', () => {
    const android = deferred<DeliveryManifestRevision>()
    const web = deferred<DeliveryManifestRevision>()
    const observed = attemptDouble({
      android: android.promise,
      ios: Promise.resolve(manifest('ios', 2)),
      web: web.promise,
    })
    const coordinator = createArtifactGalleryCoordinator(observed.attempt, ['android', 'web'])

    const firstAndroid = coordinator.request('android')
    const firstWeb = coordinator.request('web')
    const cachedAndroid = coordinator.request('android')

    expect(firstAndroid.kind).toBe('enabled')
    expect(firstWeb.kind).toBe('enabled')
    expect(cachedAndroid.kind).toBe('enabled')
    if (
      firstAndroid.kind !== 'enabled'
      || firstWeb.kind !== 'enabled'
      || cachedAndroid.kind !== 'enabled'
    ) throw new Error('Expected Enabled Target preparations.')
    expect(cachedAndroid.preparation).toBe(firstAndroid.preparation)
    expect(firstWeb.preparation).toBe(web.promise)
    expect(observed.trace).toEqual([
      'prioritize:android',
      'prepare:android',
      'prioritize:web',
      'prepare:web',
      'prioritize:android',
    ])
    expect(observed.prioritizeTarget).toHaveBeenCalledTimes(3)
    expect(observed.prepareTarget).toHaveBeenCalledTimes(2)
  })

  it('reuses the settled Promise and preserves the resolved Manifest reference without lifecycle effects', async () => {
    const source = manifest('android', 3)
    const preparation = Promise.resolve(source)
    const observed = attemptDouble({
      android: preparation,
      ios: Promise.resolve(manifest('ios', 3)),
      web: Promise.resolve(manifest('web', 3)),
    })
    const coordinator = createArtifactGalleryCoordinator(observed.attempt, ['android'])

    const first = coordinator.request('android')
    expect(first.kind).toBe('enabled')
    if (first.kind !== 'enabled') throw new Error('Expected an Enabled Target preparation.')
    expect(await first.preparation).toBe(source)

    const settled = coordinator.request('android')
    expect(settled.kind).toBe('enabled')
    if (settled.kind !== 'enabled') throw new Error('Expected an Enabled Target preparation.')
    expect(settled.preparation).toBe(first.preparation)
    expect(await settled.preparation).toBe(source)
    expect(observed.prepareTarget).toHaveBeenCalledOnce()
    expect(observed.cancel).not.toHaveBeenCalled()
    expect(observed.finalize).not.toHaveBeenCalled()
    expect(observed.readArtifactBytes).not.toHaveBeenCalled()
  })

  it('returns an explicit out-of-scope result without touching the attempt', () => {
    const observed = attemptDouble({
      android: Promise.resolve(manifest('android', 1)),
      ios: Promise.resolve(manifest('ios', 1)),
      web: Promise.resolve(manifest('web', 1)),
    })
    const enabledTargets: Target[] = ['android']
    const coordinator = createArtifactGalleryCoordinator(observed.attempt, enabledTargets)

    enabledTargets[0] = 'web'

    expect(coordinator.request('web')).toEqual({ kind: 'out-of-scope', target: 'web' })
    expect(coordinator.enabledTargets).toEqual(['android'])
    expect(observed.prioritizeTarget).not.toHaveBeenCalled()
    expect(observed.prepareTarget).not.toHaveBeenCalled()
    expect(observed.cancel).not.toHaveBeenCalled()
    expect(observed.finalize).not.toHaveBeenCalled()
    expect(observed.readArtifactBytes).not.toHaveBeenCalled()
  })
})
