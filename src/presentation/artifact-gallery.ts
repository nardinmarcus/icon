import type {
  DeliveryManifestEntry,
  DeliveryManifestRevision,
  DeliveryManifestTargetState,
} from '../export/delivery-manifest'
import { deliveryManifestArchivePath } from '../export/delivery-manifest'
import type { Target } from '../model/types'

export type ArtifactGalleryEntry = Readonly<{
  entry: DeliveryManifestEntry
  archivePath: string
  appearance: 'Any' | 'Dark' | 'Tinted' | 'Default' | 'N/A'
}>

export type ArtifactGalleryProjection = Readonly<{
  manifest: DeliveryManifestRevision
  target: Target
  targetState?: DeliveryManifestTargetState
  entries: readonly ArtifactGalleryEntry[]
  selected?: ArtifactGalleryEntry
}>

const browserDisplayableMediaTypes = new Set([
  'image/avif',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/svg+xml',
  'image/webp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
])

export function isBrowserDisplayableArtifact(entry: DeliveryManifestEntry): boolean {
  return browserDisplayableMediaTypes.has(entry.mediaType.toLowerCase())
}

function artifactAppearance(entry: DeliveryManifestEntry): ArtifactGalleryEntry['appearance'] {
  if (entry.artifactId === 'ios-appicon-any') return 'Any'
  if (entry.artifactId === 'ios-appicon-dark') return 'Dark'
  if (entry.artifactId === 'ios-appicon-tinted') return 'Tinted'
  return isBrowserDisplayableArtifact(entry) ? 'Default' : 'N/A'
}

export function projectArtifactGallery(
  manifest: DeliveryManifestRevision,
  target: Target,
  selectedArtifactIdentity?: string,
): ArtifactGalleryProjection {
  const entries = manifest.entries
    .filter((entry) => entry.target === target)
    .map((entry) => Object.freeze({
      entry,
      archivePath: deliveryManifestArchivePath(entry),
      appearance: artifactAppearance(entry),
    }))
  return Object.freeze({
    manifest,
    target,
    targetState: manifest.targets.find((state) => state.target === target),
    entries: Object.freeze(entries),
    selected: entries.find(({ entry }) => entry.artifactIdentity === selectedArtifactIdentity)
      ?? entries[0],
  })
}
