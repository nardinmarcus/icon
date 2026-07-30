import type { TargetId } from '../model/types'
import type { ScenarioGalleryId } from '../presentation/scenario-gallery'

export const workbenchCommandIds = Object.freeze([
  'project.save',
  'project.open',
  'history.undo',
  'history.redo',
  'comparison.start',
  'comparison.update-baseline',
  'comparison.exit',
  'preview.target.select',
  'preview.scenario.select',
  'doctor.open',
  'download-review.open',
  'help.open',
] as const)

export type WorkbenchCommandId = (typeof workbenchCommandIds)[number]
type PayloadCommandId = 'preview.target.select' | 'preview.scenario.select'
type StaticCommandId = Exclude<WorkbenchCommandId, PayloadCommandId>

export type WorkbenchCommand =
  | Readonly<{ id: StaticCommandId }>
  | Readonly<{
      id: 'preview.target.select'
      payload: Readonly<{ targetId: TargetId }>
    }>
  | Readonly<{
      id: 'preview.scenario.select'
      payload: Readonly<{ scenarioId: ScenarioGalleryId }>
    }>

export type WorkbenchShortcut =
  | 'Primary+S'
  | 'Primary+O'
  | 'Primary+Z'
  | 'Primary+Shift+Z'
  | '?'

type WorkbenchCommandRiskPolicy = Readonly<
  | {
      effect: 'reveal-doctor'
      idempotent: true
      forbiddenEffects: readonly ['validate', 'fix', 'acknowledge-warning']
    }
  | {
      effect: 'open-existing-download-review'
      requiresExistingReview: true
      forbiddenEffects: readonly ['prepare', 'finalize', 'download']
    }
>

type WorkbenchCommandDefinition = Readonly<{
  id: WorkbenchCommandId
  shortcut?: WorkbenchShortcut
  riskPolicy?: WorkbenchCommandRiskPolicy
}>

function commandDefinition(definition: WorkbenchCommandDefinition): WorkbenchCommandDefinition {
  return Object.freeze(definition)
}

const doctorRiskPolicy = Object.freeze({
  effect: 'reveal-doctor' as const,
  idempotent: true as const,
  forbiddenEffects: Object.freeze(['validate', 'fix', 'acknowledge-warning'] as const),
})

const downloadReviewRiskPolicy = Object.freeze({
  effect: 'open-existing-download-review' as const,
  requiresExistingReview: true as const,
  forbiddenEffects: Object.freeze(['prepare', 'finalize', 'download'] as const),
})

export const workbenchCommandRegistry: Readonly<
  Record<WorkbenchCommandId, WorkbenchCommandDefinition>
> = Object.freeze({
  'project.save': commandDefinition({ id: 'project.save', shortcut: 'Primary+S' }),
  'project.open': commandDefinition({ id: 'project.open', shortcut: 'Primary+O' }),
  'history.undo': commandDefinition({ id: 'history.undo', shortcut: 'Primary+Z' }),
  'history.redo': commandDefinition({ id: 'history.redo', shortcut: 'Primary+Shift+Z' }),
  'comparison.start': commandDefinition({ id: 'comparison.start' }),
  'comparison.update-baseline': commandDefinition({ id: 'comparison.update-baseline' }),
  'comparison.exit': commandDefinition({ id: 'comparison.exit' }),
  'preview.target.select': commandDefinition({ id: 'preview.target.select' }),
  'preview.scenario.select': commandDefinition({ id: 'preview.scenario.select' }),
  'doctor.open': commandDefinition({ id: 'doctor.open', riskPolicy: doctorRiskPolicy }),
  'download-review.open': commandDefinition({
    id: 'download-review.open',
    riskPolicy: downloadReviewRiskPolicy,
  }),
  'help.open': commandDefinition({ id: 'help.open', shortcut: '?' }),
})

export type WorkbenchShortcutEvent = Readonly<{
  key: string
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
}>

export type WorkbenchPlatform = 'macos' | 'other'

export function normalizeWorkbenchShortcut(
  event: WorkbenchShortcutEvent,
  platform: WorkbenchPlatform,
): string | null {
  if (event.key === '?') {
    return event.metaKey || event.ctrlKey || event.altKey ? null : '?'
  }

  const primaryPressed = platform === 'macos' ? event.metaKey : event.ctrlKey
  const nonPrimaryPressed = platform === 'macos' ? event.ctrlKey : event.metaKey
  if (!primaryPressed || nonPrimaryPressed || event.altKey) return null

  if (!['s', 'S', 'o', 'O', 'z', 'Z'].includes(event.key)) return null
  const key = event.key.toUpperCase()
  if (key !== 'S' && key !== 'O' && key !== 'Z') return null
  return `Primary+${event.shiftKey ? 'Shift+' : ''}${key}`
}

const shortcutCommandIds = Object.freeze([
  'project.save',
  'project.open',
  'history.undo',
  'history.redo',
  'help.open',
] as const)

export function resolveWorkbenchShortcut(
  event: WorkbenchShortcutEvent,
  platform: WorkbenchPlatform,
): WorkbenchCommand | null {
  const shortcut = normalizeWorkbenchShortcut(event, platform)
  if (!shortcut) return null
  const commandId = shortcutCommandIds.find(
    (candidate) => workbenchCommandRegistry[candidate].shortcut === shortcut,
  )
  return commandId ? Object.freeze({ id: commandId }) : null
}

export type WorkbenchCommandGuardContext = Readonly<{
  invocation: 'visible' | 'shortcut'
  textEntry: boolean
  dialogOpen: boolean
  busy: boolean
  disabled: boolean
}>

export type WorkbenchCommandBlockedReason =
  | 'text-entry'
  | 'dialog-open'
  | 'busy'
  | 'disabled'
  | 'shortcut-unassigned'

export function blockedReasonForWorkbenchCommand(
  command: WorkbenchCommand,
  context: WorkbenchCommandGuardContext,
): WorkbenchCommandBlockedReason | undefined {
  if (context.textEntry) return 'text-entry'
  if (context.dialogOpen) return 'dialog-open'
  if (context.busy) return 'busy'
  if (context.disabled) return 'disabled'
  if (context.invocation === 'shortcut' && !workbenchCommandRegistry[command.id].shortcut) {
    return 'shortcut-unassigned'
  }
  return undefined
}
