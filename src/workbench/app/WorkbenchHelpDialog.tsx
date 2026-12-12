import type { RefObject } from 'react'
import styles from './WorkbenchHelpDialog.module.css'
import type { WorkbenchMessageId } from '../../presentation/workbench-messages'
import {
  workbenchCommandIds,
  workbenchCommandRegistry,
  type WorkbenchCommandId,
  type WorkbenchPlatform,
  type WorkbenchShortcut,
} from '../command-registry'
import type { WorkbenchTranslator } from './translators'

const workbenchCommandMessageIds: Readonly<Record<WorkbenchCommandId, WorkbenchMessageId>> = Object.freeze({
  'project.save': 'commands.project.save',
  'project.open': 'commands.project.open',
  'history.undo': 'commands.history.undo',
  'history.redo': 'commands.history.redo',
  'comparison.start': 'commands.comparison.start',
  'comparison.update-baseline': 'commands.comparison.updateBaseline',
  'comparison.exit': 'commands.comparison.exit',
  'preview.target.select': 'commands.preview.targetSelect',
  'preview.scenario.select': 'commands.preview.scenarioSelect',
  'doctor.open': 'commands.doctor.open',
  'download-review.open': 'commands.downloadReview.open',
  'help.open': 'commands.help.open',
})

function workbenchShortcutLabel(shortcut: WorkbenchShortcut, platform: WorkbenchPlatform): string {
  if (shortcut === '?') return shortcut
  const primary = platform === 'macos' ? '⌘' : 'Ctrl+'
  if (shortcut === 'Primary+Shift+Z') return platform === 'macos' ? '⇧⌘Z' : 'Ctrl+Shift+Z'
  return `${primary}${shortcut.at(-1)}`
}

type WorkbenchHelpDialogProps = Readonly<{
  closeWorkbenchHelp: () => void
  helpCloseButtonRef: RefObject<HTMLButtonElement | null>
  workbenchPlatform: WorkbenchPlatform
  wt: WorkbenchTranslator
}>

export function WorkbenchHelpDialog({
  closeWorkbenchHelp,
  helpCloseButtonRef,
  workbenchPlatform,
  wt,
}: WorkbenchHelpDialogProps) {
  return (
    <div
      className={styles.commandHelpBackdrop}
      onClick={(event) => {
        if (event.target === event.currentTarget) closeWorkbenchHelp()
      }}
    >
      <section
        className={styles.commandHelp}
        role="dialog"
        aria-modal="true"
        aria-labelledby="command-help-title"
        aria-describedby="command-help-description"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            closeWorkbenchHelp()
          }
          if (event.key === 'Tab') {
            event.preventDefault()
            helpCloseButtonRef.current?.focus({ preventScroll: true })
          }
        }}
      >
        <header className={styles.commandHelpHeader}>
          <div>
            <h2 id="command-help-title">{wt('commands.help.title')}</h2>
            <p id="command-help-description">{wt('commands.help.description')}</p>
          </div>
          <button
            ref={helpCloseButtonRef}
            type="button"
            aria-label={wt('commands.help.close')}
            onClick={closeWorkbenchHelp}
          >
            ×
          </button>
        </header>
        <ul className={styles.commandHelpList}>
          {workbenchCommandIds.map((commandId) => {
            const shortcut = workbenchCommandRegistry[commandId].shortcut
            return (
              <li key={commandId}>
                <span>{wt(workbenchCommandMessageIds[commandId])}</span>
                <kbd>{shortcut
                  ? workbenchShortcutLabel(shortcut, workbenchPlatform)
                  : wt('commands.shortcut.unassigned')}</kbd>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
