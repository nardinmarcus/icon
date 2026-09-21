import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createArtifactPreview, type ArtifactPreviewPorts, type ArtifactPreviewInput } from './artifact-preview'
import { artifactGalleryQualificationGlobalNames, readArtifactGalleryQualificationSnapshot, resetArtifactGalleryQualificationState, performanceMetricNames, armArtifactGalleryPreviewPaintHandshake, readArtifactGalleryPreviewPaintHandshake, resetArtifactGalleryPreviewPaintHandshake } from '../performance/metrics'
import type { DeliveryArtifactReader, DeliveryObservation } from './delivery-lifecycle'

function fixture() {
  const publications: Array<() => void> = []
  const frames = new Map<number, () => void>()
  let sequence = 0
  const ports: ArtifactPreviewPorts = {
    available: () => true,
    createBlob: (bytes, type) => new Blob([bytes], { type }),
    createUrl: vi.fn(() => `blob:test-${++sequence}`),
    revokeUrl: vi.fn(),
    defer: (callback) => { publications.push(callback) },
    requestFrame: (callback) => { const id = ++sequence; frames.set(id, callback); return id },
    cancelFrame: vi.fn((id) => { frames.delete(id) }),
  }
  const reader = { attemptId: 'attempt-1', projectIdentity: 'project-1', generation: 1,
    readArtifactBytes: () => new Uint8Array([1, 2, 3, 4]), readDiagnostics: vi.fn(),
  } satisfies DeliveryArtifactReader
  const input: ArtifactPreviewInput = { reader, target: 'android', artifactIdentity: 'artifact-1', mediaType: 'image/png', byteLength: 4 }
  const delivery = { observe: (): DeliveryObservation => ({ project: {} as DeliveryObservation['project'], target: 'android', state: 'prepared', attempt: reader }), consumePreviewVisible: () => false }
  const preview = createArtifactPreview(delivery, ports)
  const flush = () => { while (publications.length) publications.shift()!() }
  return { preview, ports, input, flush, publications, frames, delivery }
}

describe('Artifact preview resources', () => {
  it('publishes asynchronously, reuses primitive identity and revokes the URL once', () => {
    const { preview, ports, input, flush } = fixture()
    const listener = vi.fn()
    preview.subscribe(listener)
    preview.update(input)
    preview.sync()
    expect(preview.getSnapshot()).toBeUndefined()
    expect(listener).not.toHaveBeenCalled()
    flush()
    const view = preview.getSnapshot()!
    expect(view).toMatchObject({ url: 'blob:test-1', artifactIdentity: 'artifact-1', target: 'android' })
    expect(Object.isFrozen(view)).toBe(true)
    preview.update({ ...input, reader: { ...input.reader } })
    preview.sync()
    flush()
    expect(preview.getSnapshot()).toBe(view)
    expect(ports.createUrl).toHaveBeenCalledTimes(1)
    preview.dispose()
    preview.dispose()
    expect(ports.revokeUrl).toHaveBeenCalledExactlyOnceWith('blob:test-1')
  })
})

it('confirms normal-user image paint only after two valid frames and cancels duplicate/stale loads', () => {
  const { preview, input, flush, frames, ports } = fixture()
  vi.stubGlobal(artifactGalleryQualificationGlobalNames.config, undefined)
  resetArtifactGalleryPreviewPaintHandshake()
  armArtifactGalleryPreviewPaintHandshake()
  preview.update(input)
  preview.sync()
  flush()
  const view = preview.getSnapshot()!
  const facts = () => ({ connected: true, complete: true, naturalWidth: 32 })
  preview.imageLoaded(view, facts)
  const obsolete = [...frames.values()][0]
  preview.imageLoaded(view, facts)
  expect(ports.cancelFrame).toHaveBeenCalledTimes(1)
  obsolete()
  expect(frames.size).toBe(1)
  const tick = () => { const [id, callback] = [...frames][0]; frames.delete(id); callback() }
  tick()
  expect(readArtifactGalleryPreviewPaintHandshake()).toBe('pending')
  tick()
  expect(readArtifactGalleryPreviewPaintHandshake()).toBe('consumed')
  resetArtifactGalleryPreviewPaintHandshake()
  armArtifactGalleryPreviewPaintHandshake()
  preview.imageLoaded(view, facts)
  const stale = [...frames.values()][0]
  preview.update({ ...input, artifactIdentity: 'artifact-2' })
  expect(frames.size).toBe(0)
  stale()
  preview.imageLoaded(view, facts)
  expect(frames.size).toBe(0)
  expect(readArtifactGalleryPreviewPaintHandshake()).toBe('pending')
  preview.dispose()
  resetArtifactGalleryPreviewPaintHandshake()
})

beforeEach(() => {
  vi.stubGlobal(artifactGalleryQualificationGlobalNames.config, { schemaVersion: 1, cohort: 'treatment', sampleIndex: 1 })
  resetArtifactGalleryQualificationState()
})
afterEach(() => { resetArtifactGalleryQualificationState(); vi.unstubAllGlobals() })

it.each(['read', 'blob', 'url', 'publication'] as const)('abandons resources when %s synchronously replaces the preview', (stage) => {
  const { preview, input, ports, flush } = fixture()
  const replace = () => preview.update({ ...input, artifactIdentity: 'replacement' })
  if (stage === 'read') vi.spyOn(input.reader, 'readArtifactBytes').mockImplementationOnce(() => { replace(); return new Uint8Array([1, 2, 3, 4]) })
  if (stage === 'blob') vi.spyOn(ports, 'createBlob').mockImplementationOnce((bytes, type) => { replace(); return new Blob([bytes], { type }) })
  if (stage === 'url') vi.spyOn(ports, 'createUrl').mockImplementationOnce(() => { replace(); return 'blob:obsolete' })
  if (stage === 'publication') preview.subscribe(replace)
  preview.update(input)
  preview.sync()
  flush()
  expect(readArtifactGalleryQualificationSnapshot().gallery.ownedBytes).toBe(0)
  expect(readArtifactGalleryQualificationSnapshot().gallery.liveObjectUrls).toBe(0)
  expect(ports.revokeUrl).toHaveBeenCalledTimes(stage === 'url' || stage === 'publication' ? 1 : 0)
  preview.dispose()
})

it.each(['bytes', 'blob-size', 'blob-throw', 'url-throw'] as const)('releases partial ownership on %s failure', (stage) => {
  const { preview, input, ports, flush } = fixture()
  if (stage === 'bytes') vi.spyOn(input.reader, 'readArtifactBytes').mockReturnValue(new Uint8Array([1]))
  if (stage === 'blob-size') vi.spyOn(ports, 'createBlob').mockReturnValue(new Blob(['x']))
  if (stage === 'blob-throw') vi.spyOn(ports, 'createBlob').mockImplementation(() => { throw new Error('blob failure') })
  if (stage === 'url-throw') vi.spyOn(ports, 'createUrl').mockImplementation(() => { throw new Error('url failure') })
  preview.update(input)
  if (stage.endsWith('throw')) expect(() => preview.sync()).toThrow('failure')
  else preview.sync()
  flush()
  preview.dispose()
  expect(preview.getSnapshot()).toBeUndefined()
  const gallery = readArtifactGalleryQualificationSnapshot().gallery
  expect(gallery.ownedBytes).toBe(0)
  expect(gallery.liveObjectUrls).toBe(0)
  expect(gallery.events.filter((event) => event.action === 'acquire')).toHaveLength(gallery.events.filter((event) => event.action === 'release').length)
})

it('hides a replaced view immediately and rejects queued publication after reset', () => {
  const { preview, input, flush, ports } = fixture()
  preview.update(input)
  preview.sync()
  flush()
  preview.update({ ...input, artifactIdentity: 'artifact-2' })
  expect(preview.getSnapshot()).toBeUndefined()
  preview.sync()
  preview.update(undefined)
  flush()
  expect(preview.getSnapshot()).toBeUndefined()
  expect(ports.revokeUrl).toHaveBeenCalledTimes(2)
})

it('cancels a frame returned after synchronous duplicate-load reentry', () => {
  const { preview, input, flush, ports, frames } = fixture()
  preview.update(input)
  preview.sync()
  flush()
  const view = preview.getSnapshot()!
  const facts = () => ({ connected: true, complete: true, naturalWidth: 32 })
  vi.spyOn(ports, 'requestFrame').mockImplementationOnce((callback) => {
    preview.imageLoaded(view, facts)
    frames.set(99, callback)
    return 99
  })
  preview.imageLoaded(view, facts)
  expect(frames.has(99)).toBe(false)
  preview.dispose()
  expect(frames.size).toBe(0)
})

it('stops duplicate-load scheduling when cancelling its previous frame disposes the owner', () => {
  const { preview, input, flush, ports, frames } = fixture()
  preview.update(input)
  preview.sync()
  flush()
  const view = preview.getSnapshot()!
  const facts = () => ({ connected: true, complete: true, naturalWidth: 32 })
  preview.imageLoaded(view, facts)
  vi.spyOn(ports, 'cancelFrame').mockImplementationOnce((id) => { frames.delete(id); preview.dispose() })
  preview.imageLoaded(view, facts)
  expect(frames.size).toBe(0)
  expect(preview.getSnapshot()).toBeUndefined()
})

it('preserves byte roles and measures the late prepared preview exactly once with its lease identity', () => {
  const { preview, input, flush, frames, ports, delivery } = fixture()
  performance.clearMeasures()
  const timing = { startedAt: 0, target: 'android' as const, activeTargetConsumed: true,
    activeTargetPreparedAt: 1, allTargetsConsumed: false, previewVisibleConsumed: false }
  vi.spyOn(delivery, 'observe').mockImplementation(() => ({ project: {} as never, target: 'android',
    state: 'prepared', attempt: input.reader, qualificationTiming: timing }))
  vi.spyOn(delivery, 'consumePreviewVisible').mockImplementation(() => {
    if (timing.previewVisibleConsumed) return false
    timing.previewVisibleConsumed = true
    return true
  })
  const paint = () => {
    preview.imageLoaded(preview.getSnapshot()!, () => ({ connected: true, complete: true, naturalWidth: 32 }))
    while (frames.size) { const [id, callback] = [...frames][0]; frames.delete(id); callback() }
  }
  preview.update(input)
  preview.sync()
  flush()
  const earlyUrl = preview.getSnapshot()!.url
  paint()
  expect(performance.getEntriesByName(performanceMetricNames.artifactGalleryCompletedPreviewVisible)).toHaveLength(0)
  preview.update({ ...input, visibleStartedAt: 1 })
  preview.sync()
  flush()
  const view = preview.getSnapshot()!
  expect(view.url).not.toBe(earlyUrl)
  expect(ports.createUrl).toHaveBeenCalledTimes(2)
  paint()
  paint()
  const measures = performance.getEntriesByName(performanceMetricNames.artifactGalleryCompletedPreviewVisible) as PerformanceMeasure[]
  expect(measures).toHaveLength(1)
  expect(measures[0].startTime).toBe(1)
  expect(measures[0].detail).toMatchObject({ projectIdentity: 'project-1', attemptId: 'attempt-1',
    generation: 1, target: 'android', artifactIdentity: 'artifact-1', leaseId: view.leaseId })
  let gallery = readArtifactGalleryQualificationSnapshot().gallery
  expect(gallery.ownedBytes).toBe(4)
  expect(gallery.maxOwnedBytes).toBe(12)
  expect(gallery.owners).toEqual([expect.objectContaining({ role: 'blob', byteLength: 4, leaseId: view.leaseId })])
  preview.dispose()
  gallery = readArtifactGalleryQualificationSnapshot().gallery
  expect(gallery.events.filter((event) => event.action === 'acquire').map(({ role, byteLength }) => [role, byteLength]))
    .toEqual([['read-copy', 4], ['staging-copy', 4], ['blob', 4], ['read-copy', 4], ['staging-copy', 4], ['blob', 4]])
  expect(gallery.events.filter((event) => event.action === 'release')).toHaveLength(6)
  expect(gallery.ownedBytes).toBe(0)
  expect(gallery.liveObjectUrls).toBe(0)
  performance.clearMeasures()
})

it.each(['disconnected', 'incomplete', 'empty', 'attempt', 'target', 'cancelled', 'failed', 'disposed'] as const)('rejects the second paint frame after %s invalidation', (change) => {
  const { preview, input, flush, frames, delivery } = fixture()
  preview.update(input)
  preview.sync()
  flush()
  armArtifactGalleryPreviewPaintHandshake()
  const facts = { connected: true, complete: true, naturalWidth: 32 }
  preview.imageLoaded(preview.getSnapshot()!, () => facts)
  const [firstId, first] = [...frames][0]
  frames.delete(firstId)
  first()
  const [secondId, second] = [...frames][0]
  if (change === 'disconnected') facts.connected = false
  if (change === 'incomplete') facts.complete = false
  if (change === 'empty') facts.naturalWidth = 0
  if (change === 'attempt') vi.spyOn(delivery, 'observe').mockReturnValue({ ...delivery.observe(), attempt: { ...input.reader, generation: 2 } })
  if (change === 'target') vi.spyOn(delivery, 'observe').mockReturnValue({ ...delivery.observe(), target: 'web' })
  if (change === 'cancelled' || change === 'failed') vi.spyOn(delivery, 'observe').mockReturnValue({ ...delivery.observe(), state: change })
  if (change === 'disposed') preview.dispose()
  frames.delete(secondId)
  second()
  expect(readArtifactGalleryPreviewPaintHandshake()).toBe('pending')
  preview.dispose()
  expect(frames.size).toBe(0)
})

it('notifies a resubscribing listener only once per publication', () => {
  const { preview, input, flush } = fixture()
  let notifications = 0
  let unsubscribe: () => void
  const listener = () => {
    notifications += 1
    unsubscribe()
    // Bound the broken implementation so this regression fails instead of hanging.
    if (notifications < 3) unsubscribe = preview.subscribe(listener)
  }
  unsubscribe = preview.subscribe(listener)
  preview.update(input)
  preview.sync()
  flush()
  expect(notifications).toBe(1)
  unsubscribe()
  preview.dispose()
})

it('does not continue notifying an obsolete publication after a subscriber synchronously replaces it', () => {
  const { preview, input, flush } = fixture()
  const obsoleteListener = vi.fn()
  preview.subscribe(() => { preview.update(undefined) })
  preview.subscribe(obsoleteListener)
  preview.update(input)
  preview.sync()
  flush()
  expect(obsoleteListener).not.toHaveBeenCalled()
  expect(preview.getSnapshot()).toBeUndefined()
  expect(readArtifactGalleryQualificationSnapshot().gallery.ownedBytes).toBe(0)
})
