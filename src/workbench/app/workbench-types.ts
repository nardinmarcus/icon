import type { ExtrasBundle } from '../../export/extras-compiler'
import type { ProjectDocument } from '../../model/types'
import type { LocalizedMessage } from '../../presentation/display-locale'
import type { WorkbenchMessage } from '../../presentation/workbench-messages'

export type WorkbenchCopy = string | LocalizedMessage | WorkbenchMessage

export type WorkbenchError = Readonly<{
  surface: 'project' | 'source' | 'preview' | 'doctor'
  message: WorkbenchCopy
  sourceControl?: 'icons' | 'image' | 'text'
  projectControl?: 'save' | 'share' | 'open' | 'extract' | 'clear'
}>

export type ExtrasBundleState = Readonly<
  | { state: 'pending'; project: ProjectDocument }
  | { state: 'ready'; project: ProjectDocument; bundle: ExtrasBundle }
  | { state: 'error'; project: ProjectDocument; message: WorkbenchCopy }
>

export type ExtrasProgressFacts = Readonly<{ completedAssets: number; totalAssets: number }>

export type WorkbenchActivity = 'export' | 'save' | 'share' | 'open' | 'background' | 'update' | 'clear'

export type WorkbenchStatus = string | LocalizedMessage | WorkbenchMessage

export type TargetDiagnosticState =
  | 'not-checked'
  | 'excluded'
  | 'validating'
  | 'review'
  | 'checked'
  | 'passed'
  | 'confirmed-warning'
  | 'error'
  | 'stopped'
  | 'ready'

export type BackgroundColorField = 'solid' | 'start' | 'end'
export type BackgroundDraft = Readonly<{ field: BackgroundColorField; value: string }>
export type BackgroundFieldError = Readonly<{ field: BackgroundColorField; message: WorkbenchCopy }>
