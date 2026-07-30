import type {
  DeliveryManifestEntry,
  DeliveryManifestRevision,
  DeliveryManifestTargetState,
} from '../export/delivery-manifest'
import { deliveryManifestArchivePath } from '../export/delivery-manifest'

export type DownloadReviewEntry = Readonly<{
  entry: DeliveryManifestEntry
  archivePath: string
}>

export type DownloadReviewGroup = Readonly<{
  target: DeliveryManifestEntry['target']
  status?: DeliveryManifestTargetState['status']
  failure?: DeliveryManifestTargetState['failure']
  entries: readonly DownloadReviewEntry[]
}>

export type DownloadReviewProjection = Readonly<{
  manifest: DeliveryManifestRevision
  groups: readonly DownloadReviewGroup[]
  totalEntryCount: number
  isComplete: boolean
  selected?: DownloadReviewEntry
}>

export function projectDownloadReview(
  manifest: DeliveryManifestRevision,
  selectedArtifactIdentity?: string,
): DownloadReviewProjection {
  const entriesByTarget = new Map<DeliveryManifestEntry['target'], DownloadReviewEntry[]>()
  for (const entry of manifest.entries) {
    const entries = entriesByTarget.get(entry.target) ?? []
    entries.push(Object.freeze({ entry, archivePath: deliveryManifestArchivePath(entry) }))
    entriesByTarget.set(entry.target, entries)
  }

  const groups: DownloadReviewGroup[] = manifest.targets.map((state) => Object.freeze({
    target: state.target,
    status: state.status,
    ...(state.failure ? { failure: state.failure } : {}),
    entries: Object.freeze(entriesByTarget.get(state.target) ?? []),
  }))
  const declaredTargets = new Set<DeliveryManifestEntry['target']>(
    manifest.targets.map(({ target }) => target),
  )
  for (const [target, entries] of entriesByTarget) {
    if (declaredTargets.has(target)) continue
    groups.push(Object.freeze({ target, entries: Object.freeze(entries) }))
  }

  const allEntries = groups.flatMap(({ entries }) => entries)
  return Object.freeze({
    manifest,
    groups: Object.freeze(groups),
    totalEntryCount: manifest.entries.length,
    isComplete: manifest.isFinal && manifest.targets.every(({ status }) => status === 'ready'),
    selected: allEntries.find(({ entry }) => entry.artifactIdentity === selectedArtifactIdentity)
      ?? allEntries[0],
  })
}
