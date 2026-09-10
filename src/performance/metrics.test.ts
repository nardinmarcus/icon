import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  acquireArtifactGalleryOwner,
  artifactGalleryQualificationGlobalNames,
  createDeliveryAttemptDiagnostics,
  nextArtifactGalleryLeaseId,
  performanceMetricNames,
  readArtifactGalleryQualificationSnapshot,
  recordArtifactGalleryMeasure,
  recordArtifactGalleryObjectUrl,
  registerArtifactGalleryQualificationUnmount,
  releaseArtifactGalleryOwner,
  resetArtifactGalleryPreviewPaintHandshake,
  resetArtifactGalleryQualificationState,
  armArtifactGalleryPreviewPaintHandshake,
  notifyArtifactGalleryPreviewPaintConsumed,
  readArtifactGalleryPreviewPaintHandshake,
  waitForArtifactGalleryPreviewPaintHandshake,
} from './metrics'

const qualificationGlobal = globalThis as typeof globalThis & Record<string, unknown>

describe('Issue #109 performance observations', () => {
  beforeEach(() => {
    qualificationGlobal[artifactGalleryQualificationGlobalNames.config] = {
      schemaVersion: 1,
      cohort: 'treatment',
      sampleIndex: 7,
    }
    performance.clearMeasures()
    performance.clearMarks()
    resetArtifactGalleryQualificationState()
  })

  afterEach(() => {
    delete qualificationGlobal[artifactGalleryQualificationGlobalNames.config]
    delete qualificationGlobal[artifactGalleryQualificationGlobalNames.bridge]
    performance.clearMeasures()
    performance.clearMarks()
    resetArtifactGalleryQualificationState()
  })

  it('records explicit correlated measures without hiding duplicates', () => {
    const detail = {
      projectIdentity: `project-${'a'.repeat(64)}`,
      attemptId: `delivery-attempt-${'b'.repeat(64)}`,
      generation: 3,
      target: 'android' as const,
    }

    expect(recordArtifactGalleryMeasure(
      performanceMetricNames.artifactGalleryActiveTargetPrepare,
      10,
      25,
      detail,
    )).toBe(true)
    expect(recordArtifactGalleryMeasure(
      performanceMetricNames.artifactGalleryActiveTargetPrepare,
      30,
      50,
      detail,
    )).toBe(true)

    const entries = performance.getEntriesByName(
      performanceMetricNames.artifactGalleryActiveTargetPrepare,
      'measure',
    ) as PerformanceMeasure[]
    expect(entries).toHaveLength(2)
    expect(entries[0].duration).toBe(15)
    expect(entries[0].detail).toEqual({
      schemaVersion: 1,
      cohort: 'treatment',
      sampleIndex: 7,
      ...detail,
    })
  })

  it('omits invalid or uncorrelated timing instead of inventing a timestamp fallback', () => {
    const detail = {
      projectIdentity: `project-${'a'.repeat(64)}`,
      attemptId: `delivery-attempt-${'b'.repeat(64)}`,
      generation: 3,
    }
    expect(recordArtifactGalleryMeasure(
      performanceMetricNames.artifactGalleryAllTargetsPrepare,
      30,
      20,
      detail,
    )).toBe(false)
    expect(recordArtifactGalleryMeasure(
      performanceMetricNames.artifactGalleryAllTargetsPrepare,
      Number.NaN,
      20,
      detail,
    )).toBe(false)
    expect(recordArtifactGalleryMeasure(
      performanceMetricNames.artifactGalleryAllTargetsPrepare,
      10,
      20,
      { ...detail, attemptId: '' },
    )).toBe(false)
    expect(performance.getEntriesByName(
      performanceMetricNames.artifactGalleryAllTargetsPrepare,
      'measure',
    )).toHaveLength(0)
  })

  it('accounts Gallery leases synchronously without exposing retained payload objects', () => {
    const leaseId = nextArtifactGalleryLeaseId()
    const owner = {
      generation: 4,
      attemptId: `delivery-attempt-${'b'.repeat(64)}`,
      artifactIdentity: `artifact-${'c'.repeat(64)}`,
      leaseId,
    }

    acquireArtifactGalleryOwner({ ...owner, role: 'read-copy', byteLength: 128, payload: new Uint8Array(128) })
    acquireArtifactGalleryOwner({ ...owner, role: 'staging-copy', byteLength: 128, payload: new Uint8Array(128) })
    acquireArtifactGalleryOwner({ ...owner, role: 'blob', byteLength: 128, payload: new Blob([new Uint8Array(128)]) })
    recordArtifactGalleryObjectUrl(owner, 'publish')
    releaseArtifactGalleryOwner({ ...owner, role: 'read-copy' })
    releaseArtifactGalleryOwner({ ...owner, role: 'staging-copy' })

    const steady = readArtifactGalleryQualificationSnapshot().gallery
    expect(steady.ownedBytes).toBe(128)
    expect(steady.maxOwnedBytes).toBe(384)
    expect(steady.liveObjectUrls).toBe(1)
    expect(steady.maxLiveObjectUrls).toBe(1)
    expect(steady.owners).toEqual([
      expect.objectContaining({
        heapIdentity: expect.stringContaining('IconArtifactGalleryOwner/v1'),
        role: 'blob',
        byteLength: 128,
      }),
    ])
    expect(steady.owners[0]).not.toHaveProperty('bytes')
    expect(steady.owners[0]).not.toHaveProperty('blob')
    expect(steady.owners[0]).not.toHaveProperty('payload')
    expect(steady.events.every((event) => !('payload' in event))).toBe(true)

    recordArtifactGalleryObjectUrl(owner, 'revoke')
    releaseArtifactGalleryOwner({ ...owner, role: 'blob' })
    const cleared = readArtifactGalleryQualificationSnapshot().gallery
    expect(cleared.ownedBytes).toBe(0)
    expect(cleared.liveObjectUrls).toBe(0)
    expect(cleared.events.map(({ action }) => action)).toEqual([
      'acquire',
      'acquire',
      'acquire',
      'url-publish',
      'release',
      'release',
      'url-revoke',
      'release',
    ])
  })

  it('reconciles attempt ownership and records target and raster concurrency', () => {
    const diagnostics = createDeliveryAttemptDiagnostics({
      generation: 5,
      attemptId: `delivery-attempt-${'d'.repeat(64)}`,
      projectIdentity: `project-${'f'.repeat(64)}`,
    })
    const artifact = {
      artifactIdentity: `artifact-${'e'.repeat(64)}`,
      target: 'android' as const,
      byteLength: 256,
    }

    diagnostics.acquireAdapterTransient(artifact)
    diagnostics.transitionToCanonical(artifact)
    const settleTarget = diagnostics.beginTargetCompilation('android')
    const raster = diagnostics.raster({
      target: 'android',
      artifactId: 'android-play-store-icon',
    })
    const settleRaster = raster.begin(512, 512)

    expect(diagnostics.snapshot()).toEqual(expect.objectContaining({
      ownership: expect.objectContaining({
        adapterTransientBytes: 0,
        canonicalBytes: 256,
      }),
      targetCompilations: expect.objectContaining({
        started: 1,
        inFlight: 1,
        maxInFlight: 1,
      }),
      rasters: expect.objectContaining({
        started: 1,
        inFlight: 1,
        maxInFlight: 1,
      }),
    }))

    settleRaster()
    settleTarget()
    expect(diagnostics.snapshot()).toEqual(expect.objectContaining({
      targetCompilations: expect.objectContaining({ settled: 1, inFlight: 0 }),
      rasters: expect.objectContaining({ completed: 1, inFlight: 0 }),
    }))
    diagnostics.releaseAll()
    expect(diagnostics.snapshot().ownership.canonicalBytes).toBe(0)
  })

  it('degrades delivery diagnostics to a stable no-op without qualification authority', () => {
    delete qualificationGlobal[artifactGalleryQualificationGlobalNames.config]
    resetArtifactGalleryQualificationState()
    const diagnostics = createDeliveryAttemptDiagnostics({
      generation: 6,
      attemptId: `delivery-attempt-${'1'.repeat(64)}`,
      projectIdentity: `project-${'2'.repeat(64)}`,
    })
    const initial = diagnostics.snapshot()

    diagnostics.acquireAdapterTransient({
      artifactIdentity: `artifact-${'3'.repeat(64)}`,
      target: 'android',
      byteLength: 512,
    })
    diagnostics.beginTargetCompilation('android')()
    diagnostics.raster({ target: 'android', artifactId: 'play-store' }).begin(512, 512)()
    diagnostics.releaseAll()

    expect(diagnostics.snapshot()).toBe(initial)
    expect(initial).toMatchObject({
      ownership: { adapterTransientBytes: 0, canonicalBytes: 0, owners: [] },
      targetCompilations: { started: 0, settled: 0, inFlight: 0, maxInFlight: 0 },
      rasters: { started: 0, completed: 0, inFlight: 0, maxInFlight: 0, invocations: [] },
    })
    expect(readArtifactGalleryQualificationSnapshot().attempts).toEqual([])
  })

  it('exposes the registered production unmount exactly once through the qualification bridge', () => {
    const unmount = vi.fn()
    registerArtifactGalleryQualificationUnmount(unmount)
    const bridge = qualificationGlobal[artifactGalleryQualificationGlobalNames.bridge] as Readonly<{
      unmountApp(): boolean
    }>

    expect(bridge.unmountApp()).toBe(true)
    expect(unmount).toHaveBeenCalledOnce()
    expect(bridge.unmountApp()).toBe(false)
  })
})

describe('Issue #204 preview-paint handshake', () => {
  beforeEach(() => {
    resetArtifactGalleryQualificationState()
  })

  afterEach(() => {
    resetArtifactGalleryQualificationState()
  })

  it('starts idle, so the scheduler never waits without a pending preview', async () => {
    expect(readArtifactGalleryPreviewPaintHandshake()).toBe('idle')
    await expect(waitForArtifactGalleryPreviewPaintHandshake(0)).resolves.toBe(false)
  })

  it('holds a pending waiter until the preview consumes a painted frame', async () => {
    armArtifactGalleryPreviewPaintHandshake()
    expect(readArtifactGalleryPreviewPaintHandshake()).toBe('pending')
    const waiting = waitForArtifactGalleryPreviewPaintHandshake(250)
    let settled = false
    void waiting.then((consumed) => {
      settled = consumed
    })
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    expect(settled).toBe(false)
    notifyArtifactGalleryPreviewPaintConsumed()
    await expect(waiting).resolves.toBe(true)
    expect(readArtifactGalleryPreviewPaintHandshake()).toBe('consumed')
  })

  it('releases a pending waiter after the bounded timeout without a consume', async () => {
    vi.useFakeTimers()
    try {
      armArtifactGalleryPreviewPaintHandshake()
      const waiting = waitForArtifactGalleryPreviewPaintHandshake(250)
      const result: Array<boolean | 'pending'> = ['pending']
      void waiting.then((consumed) => result.push(consumed))
      await vi.advanceTimersByTimeAsync(249)
      expect(result).toEqual(['pending'])
      await vi.advanceTimersByTimeAsync(1)
      expect(result).toEqual(['pending', false])
    } finally {
      vi.useRealTimers()
    }
  })

  it('resets an in-flight handshake for a fresh attempt', async () => {
    armArtifactGalleryPreviewPaintHandshake()
    const waiting = waitForArtifactGalleryPreviewPaintHandshake(250)
    resetArtifactGalleryPreviewPaintHandshake()
    await expect(waiting).resolves.toBe(false)
    expect(readArtifactGalleryPreviewPaintHandshake()).toBe('idle')
  })

  it('keeps a consumed handshake latched until the next attempt resets it', () => {
    armArtifactGalleryPreviewPaintHandshake()
    notifyArtifactGalleryPreviewPaintConsumed()
    armArtifactGalleryPreviewPaintHandshake()
    expect(readArtifactGalleryPreviewPaintHandshake()).toBe('consumed')
  })
})
