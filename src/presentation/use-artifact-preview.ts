import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import {
  browserArtifactPreviewPorts, createArtifactPreview,
  type ArtifactPreviewDelivery, type ArtifactPreviewInput, type ArtifactPreviewPorts, type ArtifactPreviewView,
} from './artifact-preview'

/** Commit currentness in layout; acquire and publish in the passive lifecycle. */
export function useArtifactPreview(
  input: ArtifactPreviewInput | undefined,
  delivery: ArtifactPreviewDelivery,
  ports: ArtifactPreviewPorts = browserArtifactPreviewPorts,
) {
  const owner = useMemo(() => createArtifactPreview(delivery, ports), [delivery, ports])
  const [publication, setPublication] = useState(() => ({ owner, snapshot: owner.getSnapshot() }))
  useLayoutEffect(() => owner.subscribe(() => setPublication({ owner, snapshot: owner.getSnapshot() })), [owner])
  useLayoutEffect(() => { owner.update(input) })
  useLayoutEffect(() => () => owner.dispose(), [owner])
  useEffect(() => { owner.sync() })
  const snapshot = publication.owner === owner ? publication.snapshot : undefined
  const preview = input && snapshot
    && snapshot.attemptId === input.reader.attemptId
    && snapshot.projectIdentity === input.reader.projectIdentity
    && snapshot.generation === input.reader.generation
    && snapshot.target === input.target && snapshot.artifactIdentity === input.artifactIdentity
    && snapshot.visibleStartedAt === input.visibleStartedAt ? snapshot : undefined
  return {
    preview,
    imageLoaded(view: ArtifactPreviewView, image: HTMLImageElement) {
      owner.imageLoaded(view, () => ({ connected: image.isConnected, complete: image.complete, naturalWidth: image.naturalWidth }))
    },
  }
}
