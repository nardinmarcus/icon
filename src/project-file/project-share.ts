import type { ProjectDocument } from '../model/types'
import {
  saveIconProject,
  type ProjectSaveResult,
} from './icon-project'

export const ICON_PROJECT_MEDIA_TYPE = 'application/vnd.icon-project+zip'

export type ProjectSharePayload = Readonly<{
  filename: string
  mediaType: typeof ICON_PROJECT_MEDIA_TYPE
  bytes: Uint8Array
}>

export type ProjectShareAdapter = Readonly<{
  canShare(payload: ProjectSharePayload): boolean
  share(payload: ProjectSharePayload): Promise<'shared' | 'rejected' | 'cancelled'>
}>

export type ProjectShareResult = Readonly<
  | { kind: 'shared' }
  | { kind: 'unavailable'; fallback: ProjectSaveResult }
  | { kind: 'rejected'; fallback: ProjectSaveResult }
  | { kind: 'cancelled'; fallback: ProjectSaveResult }
  | { kind: 'failed'; fallback: ProjectSaveResult; error: unknown }
>

export type ProjectShareDependencies = Readonly<{
  save?: typeof saveIconProject
  adapter?: ProjectShareAdapter
}>

export async function shareIconProject(
  project: ProjectDocument,
  dependencies: ProjectShareDependencies = {},
): Promise<ProjectShareResult> {
  const fallback = await (dependencies.save ?? saveIconProject)(project)
  const payload: ProjectSharePayload = Object.freeze({
    filename: fallback.filename,
    mediaType: ICON_PROJECT_MEDIA_TYPE,
    bytes: fallback.bytes.slice(),
  })
  const adapter = dependencies.adapter
  if (!adapter) return Object.freeze({ kind: 'unavailable', fallback })

  try {
    if (!adapter.canShare(payload)) return Object.freeze({ kind: 'unavailable', fallback })
    const outcome = await adapter.share(payload)
    return outcome === 'shared'
      ? Object.freeze({ kind: 'shared' })
      : Object.freeze({ kind: outcome, fallback })
  } catch (error) {
    return Object.freeze({ kind: 'failed', fallback, error })
  }
}
