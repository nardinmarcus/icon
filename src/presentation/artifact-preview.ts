import type { Target } from '../model/types'
import type { DeliveryArtifactReader, DeliveryObservation } from './delivery-lifecycle'
import {
  acquireArtifactGalleryOwner, nextArtifactGalleryLeaseId, recordArtifactGalleryObjectUrl,
  releaseArtifactGalleryOwner, type ArtifactGalleryLeaseIdentity,
  notifyArtifactGalleryPreviewPaintConsumed, recordArtifactGalleryMeasure, performanceMetricNames,
} from '../performance/metrics'

export type ArtifactPreviewInput = Readonly<{
  reader: DeliveryArtifactReader
  target: Target
  artifactIdentity: string
  mediaType: string
  byteLength: number
  visibleStartedAt?: number
}>
export type ArtifactPreviewView = ArtifactGalleryLeaseIdentity & Readonly<{
  projectIdentity: string
  target: Target
  visibleStartedAt?: number
  url: string
}>
export type ArtifactPreviewDelivery = Readonly<{
  observe(): DeliveryObservation | undefined
  consumePreviewVisible(reader: DeliveryArtifactReader): boolean
}>
export type ArtifactPreviewPorts = Readonly<{
  available(): boolean
  createBlob(bytes: Uint8Array<ArrayBuffer>, mediaType: string): Blob
  createUrl(blob: Blob): string
  revokeUrl(url: string): void
  defer(callback: () => void): void
  requestFrame(callback: () => void): number
  cancelFrame(id: number): void
}>
export const browserArtifactPreviewPorts: ArtifactPreviewPorts = Object.freeze({
  available: () => typeof URL.createObjectURL === 'function' && typeof URL.revokeObjectURL === 'function',
  createBlob: (bytes, type) => new Blob([bytes.buffer], { type }),
  createUrl: (blob) => URL.createObjectURL(blob),
  revokeUrl: (url) => URL.revokeObjectURL(url),
  defer: (callback) => { void Promise.resolve().then(callback) },
  requestFrame: (callback) => window.requestAnimationFrame(callback),
  cancelFrame: (id) => window.cancelAnimationFrame(id),
})

function sameInput(a: ArtifactPreviewInput | undefined, b: ArtifactPreviewInput | undefined): boolean {
  return a === b || Boolean(a && b
    && a.reader.attemptId === b.reader.attemptId && a.reader.generation === b.reader.generation
    && a.reader.projectIdentity === b.reader.projectIdentity && a.target === b.target
    && a.artifactIdentity === b.artifactIdentity && a.mediaType === b.mediaType
    && a.byteLength === b.byteLength && a.visibleStartedAt === b.visibleStartedAt)
}

export type ArtifactPreviewImageFacts = Readonly<{ connected: boolean; complete: boolean; naturalWidth: number }>

/** Owns one selected Artifact's resources; the compiler reader remains read-only. */
export function createArtifactPreview(delivery: ArtifactPreviewDelivery, ports = browserArtifactPreviewPorts) {
  type Frame = { id?: number }
  type Resource = { input: ArtifactPreviewInput; lease: ArtifactGalleryLeaseIdentity; url?: string; frames: Set<Frame>; load?: object }
  let input: ArtifactPreviewInput | undefined
  let active: Resource | undefined
  let snapshot: ArtifactPreviewView | undefined
  const listeners = new Set<() => void>()
  function cancelFrames(resource: Resource) {
    resource.load = undefined
    const frames = [...resource.frames]
    resource.frames.clear()
    for (const frame of frames) if (frame.id !== undefined) ports.cancelFrame(frame.id)
  }
  function schedule(resource: Resource, callback: () => void) {
    const frame: Frame = {}
    resource.frames.add(frame)
    let invoked = false
    frame.id = ports.requestFrame(() => {
      invoked = true
      if (!resource.frames.delete(frame) || active !== resource) return
      callback()
    })
    if (!invoked && !resource.frames.has(frame)) ports.cancelFrame(frame.id)
  }
  function release(resource: Resource) {
    cancelFrames(resource)
    if (resource.url !== undefined) {
      const url = resource.url
      resource.url = undefined
      ports.revokeUrl(url)
      recordArtifactGalleryObjectUrl(resource.lease, 'revoke')
    }
    for (const role of ['read-copy', 'staging-copy', 'blob'] as const) {
      releaseArtifactGalleryOwner({ ...resource.lease, role })
    }
  }
  function invalidate() {
    const previous = active
    active = undefined
    if (previous) release(previous)
  }
  return Object.freeze({
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    // Layout invalidation is silent: the caller is already committing this input.
    update(next: ArtifactPreviewInput | undefined) {
      if (sameInput(input, next)) return
      input = next
      snapshot = undefined
      invalidate()
    },
    // Acquisition stays passive; only the deferred resource publication notifies React.
    sync() {
      if (!input || active) return
      const resource: Resource = { input, frames: new Set(), lease: {
        attemptId: input.reader.attemptId, generation: input.reader.generation,
        artifactIdentity: input.artifactIdentity, leaseId: nextArtifactGalleryLeaseId(),
      } }
      active = resource
      const selected = resource.input
      try {
        if (!ports.available() || active !== resource) return
        const bytes = selected.reader.readArtifactBytes(selected.artifactIdentity)
        if (active !== resource) return
        if (!bytes || bytes.byteLength !== selected.byteLength) { release(resource); return }
        acquireArtifactGalleryOwner({ ...resource.lease, role: 'read-copy', byteLength: bytes.byteLength, payload: bytes })
        const copy = Uint8Array.from(bytes)
        acquireArtifactGalleryOwner({ ...resource.lease, role: 'staging-copy', byteLength: copy.byteLength, payload: copy })
        const blob = ports.createBlob(copy, selected.mediaType)
        if (active !== resource) return
        if (blob.size !== selected.byteLength) { release(resource); return }
        acquireArtifactGalleryOwner({ ...resource.lease, role: 'blob', byteLength: blob.size, payload: blob })
        resource.url = ports.createUrl(blob)
        recordArtifactGalleryObjectUrl(resource.lease, 'publish')
        if (active !== resource) { release(resource); return }
        releaseArtifactGalleryOwner({ ...resource.lease, role: 'read-copy' })
        releaseArtifactGalleryOwner({ ...resource.lease, role: 'staging-copy' })
        ports.defer(() => {
          if (active !== resource || resource.url === undefined) return
          snapshot = Object.freeze({ ...resource.lease, projectIdentity: resource.input.reader.projectIdentity,
            target: resource.input.target, visibleStartedAt: resource.input.visibleStartedAt, url: resource.url })
          for (const listener of [...listeners]) {
            if (active !== resource) break
            listener()
          }
        })
      } catch (error) {
        release(resource)
        throw error
      }
    },
    imageLoaded(view: ArtifactPreviewView, readFacts: () => ArtifactPreviewImageFacts) {
      const resource = active
      if (!resource || snapshot !== view || resource.url !== view.url) return
      const matchesRun = (run: DeliveryObservation | undefined) => run
        && run.state !== 'cancelled' && run.state !== 'failed'
        && run.attempt?.attemptId === view.attemptId && run.attempt.generation === view.generation
        && run.attempt.projectIdentity === view.projectIdentity && run.target === view.target
      const valid = () => {
        if (active !== resource || snapshot !== view) return false
        const facts = readFacts()
        const run = delivery.observe()
        return active === resource && snapshot === view && facts.connected && facts.complete && facts.naturalWidth > 0
          && Boolean(matchesRun(run))
      }
      if (!valid()) return
      cancelFrames(resource)
      if (!valid()) return
      const load = {}
      resource.load = load
      schedule(resource, () => {
        if (resource.load !== load || !valid()) return
        schedule(resource, () => {
          if (resource.load !== load || !valid()) return
          // The delivery handshake also serves ordinary users; measurement has its own gates.
          notifyArtifactGalleryPreviewPaintConsumed()
          if (!valid()) return
          const run = delivery.observe()
          if (active !== resource || !matchesRun(run) || !run?.attempt || view.visibleStartedAt === undefined
            || !run.qualificationTiming || run.qualificationTiming.previewVisibleConsumed) return
          if (!delivery.consumePreviewVisible(run.attempt) || !valid()) return
          recordArtifactGalleryMeasure(performanceMetricNames.artifactGalleryCompletedPreviewVisible,
            view.visibleStartedAt, performance.now(), {
              projectIdentity: view.projectIdentity, attemptId: view.attemptId, generation: view.generation,
              target: view.target, artifactIdentity: view.artifactIdentity, leaseId: view.leaseId,
            })
        })
      })
    },
    dispose() { input = undefined; snapshot = undefined; invalidate() },
  })
}
