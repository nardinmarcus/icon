import type { createExportService, DeliveryAttemptOptions, DeliveryCompilationAttempt } from '../export/export-project'
import type { ProjectDocument } from '../model/types'
import { isSupportedTarget } from '../platforms/supported-targets'
import {
  createArtifactGalleryCoordinator,
  type ArtifactGalleryCoordinatorAttempt,
  type ArtifactGalleryCoordinator,
} from './artifact-gallery-coordinator'

type ArtifactGalleryAttemptExporter = Pick<ReturnType<typeof createExportService>, 'createAttempt'>

export type ArtifactGalleryAttemptBinding = Readonly<{
  attempt: DeliveryCompilationAttempt
  coordinator: ArtifactGalleryCoordinator
}>

function hasArtifactGalleryCoordinatorCapabilities(
  attempt: DeliveryCompilationAttempt,
): attempt is DeliveryCompilationAttempt & ArtifactGalleryCoordinatorAttempt {
  return typeof attempt.prepareTarget === 'function' && typeof attempt.prioritizeTarget === 'function'
}

export async function createArtifactGalleryAttemptBinding(
  exporter: ArtifactGalleryAttemptExporter,
  project: ProjectDocument,
  options: DeliveryAttemptOptions = {},
): Promise<ArtifactGalleryAttemptBinding> {
  const enabledTargets = Object.freeze(project.enabledTargets.filter(isSupportedTarget))
  const attempt = await exporter.createAttempt(project, options)
  if (!hasArtifactGalleryCoordinatorCapabilities(attempt)) {
    throw new TypeError('Delivery Compilation Attempt does not support Artifact Gallery coordination.')
  }
  const coordinator = createArtifactGalleryCoordinator(attempt, enabledTargets)
  return Object.freeze({ attempt, coordinator })
}
