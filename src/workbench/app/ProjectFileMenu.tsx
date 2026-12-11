import type { ChangeEvent, RefObject } from 'react'
import styles from '../../App.module.css'
import type { ProjectDocument } from '../../model/types'
import type { ReadOnlyProjectOpenResult } from '../../project-file/icon-project'
import type { WorkbenchCommand } from '../command-registry'
import type { Translator, WorkbenchTranslator } from './translators'
import type { WorkbenchActivity, WorkbenchCopy, WorkbenchError } from './workbench-types'

type ProjectFileMenuProps = Readonly<{
  activeTextUnready: boolean
  activity: WorkbenchActivity | undefined
  busy: boolean
  dispatchWorkbenchCommand: (command: WorkbenchCommand, invocation: 'visible' | 'shortcut', eventTarget: EventTarget | null, startedAt?: number) => boolean
  displayWorkbenchCopy: (copy: WorkbenchCopy) => string
  downloadDisabled: boolean
  error: WorkbenchError | undefined
  handleClearProject: () => Promise<void>
  handleOpenProject: (event: ChangeEvent<HTMLInputElement>) => Promise<void>
  handleReviewDownload: () => void
  handleShareProject: () => Promise<void>
  project: ProjectDocument | undefined
  projectOpenInputRef: RefObject<HTMLInputElement | null>
  readOnlyProject: ReadOnlyProjectOpenResult | undefined
  saveButtonRef: RefObject<HTMLButtonElement | null>
  t: Translator
  textDraftDirty: boolean
  wt: WorkbenchTranslator
}>

export function ProjectFileMenu({
  activeTextUnready,
  activity,
  busy,
  dispatchWorkbenchCommand,
  displayWorkbenchCopy,
  downloadDisabled,
  error,
  handleClearProject,
  handleOpenProject,
  handleReviewDownload,
  handleShareProject,
  project,
  projectOpenInputRef,
  readOnlyProject,
  saveButtonRef,
  t,
  textDraftDirty,
  wt,
}: ProjectFileMenuProps) {
  return (
    <details className={styles.fileMenu}>
      <summary>{t('project.menu')}</summary>
      <div className={styles.fileMenuPanel} aria-label={t('project.actions')}>
        <button
          ref={saveButtonRef}
          type="button"
          onClick={(event) => dispatchWorkbenchCommand({ id: 'project.save' }, 'visible', event.currentTarget)}
          disabled={!project || busy || textDraftDirty || activeTextUnready}
          aria-describedby={error?.surface === 'project' && error.projectControl === 'save' ? 'project-action-error' : undefined}
        >
          {activity === 'save' ? t('project.saving') : t('project.save')}
        </button>
        <button
          type="button"
          onClick={() => { void handleShareProject() }}
          disabled={!project || busy || textDraftDirty || activeTextUnready}
          aria-describedby={error?.surface === 'project' && error.projectControl === 'share' ? 'project-action-error' : undefined}
        >
          {activity === 'share' ? t('project.sharing') : t('project.share')}
        </button>
        <div className={styles.projectOpen}>
          <input
            ref={projectOpenInputRef}
            type="file"
            hidden
            aria-label="Open Project"
            accept=".icon-project,application/vnd.icon-project+zip"
            disabled={busy}
            onChange={handleOpenProject}
          />
          <button
            type="button"
            disabled={busy}
            aria-invalid={error?.surface === 'project' && error.projectControl === 'open'}
            aria-describedby={error?.surface === 'project' && error.projectControl === 'open' ? 'project-action-error' : undefined}
            onClick={(event) => dispatchWorkbenchCommand({ id: 'project.open' }, 'visible', event.currentTarget)}
          >
            {t('project.open')}
          </button>
        </div>
        <button
          type="button"
          onClick={() => { void handleClearProject() }}
          disabled={(!project && !readOnlyProject && !textDraftDirty) || busy}
          aria-describedby={error?.surface === 'project' && error.projectControl === 'clear' ? 'project-action-error' : undefined}
        >
          {activity === 'clear' ? t('project.clearing') : t('project.clear')}
        </button>
        <button
          type="button"
          onClick={(event) => {
            event.currentTarget.closest('details')?.removeAttribute('open')
            handleReviewDownload()
          }}
          disabled={downloadDisabled || activity === 'export'}
        >
          {wt('downloadReview.reviewFirst')}
        </button>
        {error?.surface === 'project' ? (
          <p id="project-action-error" className={styles.error} role="alert">{displayWorkbenchCopy(error.message)}</p>
        ) : null}
      </div>
    </details>
  )
}
