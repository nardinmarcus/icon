import { describe, expect, it } from 'vitest'
import {
  blockedReasonForWorkbenchCommand,
  normalizeWorkbenchShortcut,
  resolveWorkbenchShortcut,
  workbenchCommandIds,
  workbenchCommandRegistry,
  type WorkbenchCommand,
  type WorkbenchCommandGuardContext,
} from './command-registry'

type ShortcutEvent = Parameters<typeof normalizeWorkbenchShortcut>[0]

function shortcutEvent(
  key: string,
  modifiers: Partial<Omit<ShortcutEvent, 'key'>> = {},
): ShortcutEvent {
  return {
    key,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...modifiers,
  }
}

const clearGuardContext: WorkbenchCommandGuardContext = {
  invocation: 'shortcut',
  textEntry: false,
  dialogOpen: false,
  busy: false,
  disabled: false,
}

function guardContext(
  overrides: Partial<WorkbenchCommandGuardContext> = {},
): WorkbenchCommandGuardContext {
  return { ...clearGuardContext, ...overrides }
}

describe('Workbench command registry', () => {
  it('owns the exact command IDs and payload-bearing command shapes', () => {
    expect(workbenchCommandIds).toEqual([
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
    ])

    const payloadCommands = [
      { id: 'preview.target.select', payload: { targetId: 'web' } },
      { id: 'preview.scenario.select', payload: { scenarioId: 'ios-dark' } },
    ] satisfies readonly WorkbenchCommand[]

    expect(payloadCommands).toEqual([
      { id: 'preview.target.select', payload: { targetId: 'web' } },
      { id: 'preview.scenario.select', payload: { scenarioId: 'ios-dark' } },
    ])
  })

  it('assigns exactly the five initial shortcuts', () => {
    expect(Object.fromEntries(workbenchCommandIds.map((id) => [
      id,
      workbenchCommandRegistry[id].shortcut ?? null,
    ]))).toEqual({
      'project.save': 'Primary+S',
      'project.open': 'Primary+O',
      'history.undo': 'Primary+Z',
      'history.redo': 'Primary+Shift+Z',
      'comparison.start': null,
      'comparison.update-baseline': null,
      'comparison.exit': null,
      'preview.target.select': null,
      'preview.scenario.select': null,
      'doctor.open': null,
      'download-review.open': null,
      'help.open': '?',
    })
  })

  it('normalizes logical keys with the platform Primary modifier and resolves the five shortcuts', () => {
    expect(normalizeWorkbenchShortcut(shortcutEvent('s', { metaKey: true }), 'macos')).toBe('Primary+S')
    expect(normalizeWorkbenchShortcut(shortcutEvent('o', { ctrlKey: true }), 'other')).toBe('Primary+O')
    expect(normalizeWorkbenchShortcut(shortcutEvent('s', { ctrlKey: true }), 'macos')).toBeNull()

    expect([
      resolveWorkbenchShortcut(shortcutEvent('s', { metaKey: true }), 'macos'),
      resolveWorkbenchShortcut(shortcutEvent('o', { ctrlKey: true }), 'other'),
      resolveWorkbenchShortcut(shortcutEvent('z', { metaKey: true }), 'macos'),
      resolveWorkbenchShortcut(shortcutEvent('z', { ctrlKey: true, shiftKey: true }), 'other'),
      resolveWorkbenchShortcut(shortcutEvent('?', { shiftKey: true }), 'other'),
    ]).toEqual([
      { id: 'project.save' },
      { id: 'project.open' },
      { id: 'history.undo' },
      { id: 'history.redo' },
      { id: 'help.open' },
    ])

    const codeOnlyMatch = {
      ...shortcutEvent('x', { metaKey: true }),
      code: 'KeyS',
    }
    expect(resolveWorkbenchShortcut(codeOnlyMatch, 'macos')).toBeNull()
  })

  it('accepts only exact ASCII shortcut keys before canonicalization', () => {
    expect([
      's',
      'S',
      'o',
      'O',
      'z',
      'Z',
      '\u017F',
      '\uFF53',
      '\uFF4F',
      '\uFF5A',
    ].map((key) => resolveWorkbenchShortcut(
      shortcutEvent(key, { metaKey: true }),
      'macos',
    ))).toEqual([
      { id: 'project.save' },
      { id: 'project.save' },
      { id: 'project.open' },
      { id: 'project.open' },
      { id: 'history.undo' },
      { id: 'history.undo' },
      null,
      null,
      null,
      null,
    ])
  })

  it('returns the stable blocked reason in the frozen precedence order', () => {
    const command = { id: 'doctor.open' } as const

    expect(blockedReasonForWorkbenchCommand(command, guardContext({
      textEntry: true,
      dialogOpen: true,
      busy: true,
      disabled: true,
    }))).toBe('text-entry')
    expect(blockedReasonForWorkbenchCommand(command, guardContext({
      dialogOpen: true,
      busy: true,
      disabled: true,
    }))).toBe('dialog-open')
    expect(blockedReasonForWorkbenchCommand(command, guardContext({
      busy: true,
      disabled: true,
    }))).toBe('busy')
    expect(blockedReasonForWorkbenchCommand(command, guardContext({
      disabled: true,
    }))).toBe('disabled')
    expect(blockedReasonForWorkbenchCommand(command, clearGuardContext)).toBe('shortcut-unassigned')
  })

  it('shares guards across visible and shortcut invocations while only shortcuts require an assignment', () => {
    const save = { id: 'project.save' } as const
    const doctor = { id: 'doctor.open' } as const

    expect(blockedReasonForWorkbenchCommand(save, guardContext({
      invocation: 'visible',
      busy: true,
    }))).toBe('busy')
    expect(blockedReasonForWorkbenchCommand(save, guardContext({ busy: true }))).toBe('busy')
    expect(blockedReasonForWorkbenchCommand(save, clearGuardContext)).toBeUndefined()
    expect(blockedReasonForWorkbenchCommand(doctor, guardContext({
      invocation: 'visible',
    }))).toBeUndefined()
    expect(blockedReasonForWorkbenchCommand(doctor, clearGuardContext)).toBe('shortcut-unassigned')
  })

  it('keeps Doctor and Download Review commands reveal-only and excludes prohibited side effects', () => {
    expect(workbenchCommandRegistry['doctor.open'].riskPolicy).toEqual({
      effect: 'reveal-doctor',
      idempotent: true,
      forbiddenEffects: ['validate', 'fix', 'acknowledge-warning'],
    })
    expect(workbenchCommandRegistry['download-review.open'].riskPolicy).toEqual({
      effect: 'open-existing-download-review',
      requiresExistingReview: true,
      forbiddenEffects: ['prepare', 'finalize', 'download'],
    })
    expect(workbenchCommandIds).not.toContain('download.start')
    expect(workbenchCommandIds).not.toContain('doctor.warning.acknowledge')
  })
})
