import type { ProjectDocument, Target } from '../../model/types'
import type { TargetScope } from '../target-recipe-editor'
import type { DoctorFixDestination } from './doctor-fix'

export type PendingDoctorFix = Readonly<{
  phase: 'focus' | 'navigate' | 'refocus' | 'restore'
  destination: DoctorFixDestination
  project: ProjectDocument
  issueId: string
  previousTarget: Target
  previousScopes: Readonly<Record<Target, TargetScope>>
  previousCustomizeOpen: boolean
}>
export type PendingArtifactGallerySelection = Readonly<{
  startedAt: number
  operation: 'target' | 'artifact'
  projectIdentity: string
  attemptId: string
  generation: number
  target: Target
  artifactIdentity?: string
}>
