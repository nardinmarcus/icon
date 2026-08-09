import type { DeliveryCompilationAttempt } from '../export/delivery-compiler'
import type { DeliveryManifestRevision } from '../export/delivery-manifest'
import type { Target } from '../model/types'

export type ArtifactGalleryCoordinatorAttempt = Readonly<{
  prepareTarget: NonNullable<DeliveryCompilationAttempt['prepareTarget']>
  prioritizeTarget: NonNullable<DeliveryCompilationAttempt['prioritizeTarget']>
}>

export type ArtifactGalleryTargetRequest =
  | Readonly<{
      kind: 'enabled'
      target: Target
      preparation: Promise<DeliveryManifestRevision>
    }>
  | Readonly<{
      kind: 'out-of-scope'
      target: Target
    }>

export type ArtifactGalleryCoordinator = Readonly<{
  enabledTargets: readonly Target[]
  request(target: Target): ArtifactGalleryTargetRequest
}>

export function createArtifactGalleryCoordinator(
  attempt: ArtifactGalleryCoordinatorAttempt,
  enabledTargets: readonly Target[],
): ArtifactGalleryCoordinator {
  const snapshot = Object.freeze([...enabledTargets])
  const enabledTargetSet = new Set(snapshot)
  const preparationByTarget = new Map<Target, Promise<DeliveryManifestRevision>>()
  return Object.freeze({
    enabledTargets: snapshot,
    request(target: Target): ArtifactGalleryTargetRequest {
      if (!enabledTargetSet.has(target)) return Object.freeze({ kind: 'out-of-scope', target })
      attempt.prioritizeTarget(target)
      let preparation = preparationByTarget.get(target)
      if (!preparation) {
        preparation = attempt.prepareTarget(target)
        preparationByTarget.set(target, preparation)
      }
      return Object.freeze({ kind: 'enabled', target, preparation })
    },
  })
}
