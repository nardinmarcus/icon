import type { ArtifactGalleryState } from '../../presentation/delivery-lifecycle'
import type { ArtifactGalleryProjection } from '../../presentation/artifact-gallery'
import type { PendingArtifactGallerySelection } from './pending-state'
import type { Target } from '../../model/types'
import type { useDeliveryLifecycle } from '../../presentation/use-delivery-lifecycle'
import { performanceMetricNames, recordArtifactGalleryMeasure } from '../../performance/metrics'
import { type RefObject, useEffect } from 'react'

type UseArtifactGallerySelectionTimingDeps = Readonly<{
  activeArtifactGallery: ArtifactGalleryState | undefined
  activeTarget: Target
  artifactGallerySelectionFramesRef: RefObject<Readonly<{
    first: number
    second?: number
  }> | undefined>
  delivery: ReturnType<typeof useDeliveryLifecycle>[0]
  pendingArtifactGallerySelectionRef: RefObject<PendingArtifactGallerySelection | undefined>
  selectedArtifact: ArtifactGalleryProjection['selected'] | undefined
}>

export function useArtifactGallerySelectionTiming({
  activeArtifactGallery,
  activeTarget,
  artifactGallerySelectionFramesRef,
  delivery,
  pendingArtifactGallerySelectionRef,
  selectedArtifact,
}: UseArtifactGallerySelectionTimingDeps) {
  useEffect(() => {
    const pending = pendingArtifactGallerySelectionRef.current
    if (
      !pending
      || activeArtifactGallery?.attempt?.attemptId !== pending.attemptId
      || activeArtifactGallery.phase !== 'prepared'
      || activeTarget !== pending.target
      || (pending.operation === 'artifact'
        && selectedArtifact?.entry.artifactIdentity !== pending.artifactIdentity)
    ) return
    pendingArtifactGallerySelectionRef.current = undefined
    const first = window.requestAnimationFrame(() => {
      const second = window.requestAnimationFrame(() => {
        artifactGallerySelectionFramesRef.current = undefined
        const run = delivery.observe()
        if (
          run?.attempt?.attemptId !== pending.attemptId
          || run.attempt.generation !== pending.generation
          || run.target !== pending.target
        ) return
        recordArtifactGalleryMeasure(
          performanceMetricNames.artifactGallerySelectionPaint,
          pending.startedAt,
          performance.now(),
          {
            projectIdentity: pending.projectIdentity,
            attemptId: pending.attemptId,
            generation: pending.generation,
            target: pending.target,
            operation: pending.operation,
            ...(pending.artifactIdentity ? { artifactIdentity: pending.artifactIdentity } : {}),
          },
        )
      })
      artifactGallerySelectionFramesRef.current = { first, second }
    })
    artifactGallerySelectionFramesRef.current = { first }
    return () => {
      const frames = artifactGallerySelectionFramesRef.current
      if (!frames) return
      window.cancelAnimationFrame(frames.first)
      if (frames.second !== undefined) window.cancelAnimationFrame(frames.second)
      artifactGallerySelectionFramesRef.current = undefined
    }
  }, [
    delivery,
    activeArtifactGallery?.attempt?.attemptId,
    activeArtifactGallery?.phase,
    activeTarget,
    selectedArtifact?.entry.artifactIdentity,
    artifactGallerySelectionFramesRef,
    pendingArtifactGallerySelectionRef,
  ])
}
