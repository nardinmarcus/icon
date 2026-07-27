import { IconError } from '../core/IconError'
import { deepFreeze } from '../core/freeze'
import { snapshotProject } from '../model/project'
import type { ProjectDocument } from '../model/types'

export type ProjectHistory = Readonly<{
  past: readonly ProjectDocument[]
  present: ProjectDocument
  future: readonly ProjectDocument[]
  gestureStart?: ProjectDocument
}>

export function sameProjectDocument(left: ProjectDocument, right: ProjectDocument): boolean {
  const omitAssetPayload = (key: string, value: unknown) =>
    ['rgba', 'normalizedPng', 'normalizedSource', 'paths'].includes(key) ? undefined : value
  return JSON.stringify(left, omitAssetPayload) === JSON.stringify(right, omitAssetPayload)
}

function state(input: ProjectHistory): ProjectHistory {
  return deepFreeze(input)
}

export function createProjectHistory(project: ProjectDocument): ProjectHistory {
  return state({ past: [], present: snapshotProject(project), future: [] })
}

export function commitProject(history: ProjectHistory, project: ProjectDocument): ProjectHistory {
  if (history.gestureStart) throw new IconError('history.gesture-active', 'Finish the active gesture before committing another edit.')
  const next = snapshotProject(project)
  if (sameProjectDocument(history.present, next)) return history
  return state({ past: [...history.past, history.present], present: next, future: [] })
}

export function beginProjectGesture(history: ProjectHistory): ProjectHistory {
  if (history.gestureStart) throw new IconError('history.gesture-active', 'A project gesture is already active.')
  return state({ ...history, gestureStart: history.present })
}

export function updateProjectGesture(history: ProjectHistory, project: ProjectDocument): ProjectHistory {
  if (!history.gestureStart) throw new IconError('history.gesture-missing', 'Begin a project gesture before updating it.')
  return state({ ...history, present: snapshotProject(project) })
}

export function endProjectGesture(history: ProjectHistory): ProjectHistory {
  if (!history.gestureStart) throw new IconError('history.gesture-missing', 'There is no active project gesture to finish.')
  if (sameProjectDocument(history.gestureStart, history.present)) {
    return state({ past: history.past, present: history.present, future: history.future })
  }
  return state({ past: [...history.past, history.gestureStart], present: history.present, future: [] })
}

export function cancelProjectGesture(history: ProjectHistory): ProjectHistory {
  if (!history.gestureStart) throw new IconError('history.gesture-missing', 'There is no active project gesture to cancel.')
  return state({ past: history.past, present: history.gestureStart, future: history.future })
}

export function undoProject(history: ProjectHistory): ProjectHistory {
  if (history.gestureStart) throw new IconError('history.gesture-active', 'Finish the active gesture before undoing.')
  const previous = history.past.at(-1)
  if (!previous) return history
  return state({ past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future] })
}

export function redoProject(history: ProjectHistory): ProjectHistory {
  if (history.gestureStart) throw new IconError('history.gesture-active', 'Finish the active gesture before redoing.')
  const next = history.future[0]
  if (!next) return history
  return state({ past: [...history.past, history.present], present: next, future: history.future.slice(1) })
}
