import sharedStyles from '../../App.module.css'
import styles from './WorkbenchHeader.module.css'
import type { Dispatch, ReactElement, RefObject, SetStateAction } from 'react'
import type { DownloadReviewState } from '../../presentation/delivery-lifecycle'
import type { ProjectHistory } from '../../history/project-history'
import type { PwaRuntime } from '../../pwa/runtime'
import type { Translator, WorkbenchTranslator } from './translators'
import type { useDisplayPreferences } from './use-display-preferences'
import type { useWorkbenchCommands } from './use-workbench-commands'
import { displayLocaleOptions } from '../../presentation/display-locale'
import { type ResolvedWorkbenchAppearance, readSystemAppearance } from '../../presentation/appearance-preference'

type WorkbenchHeaderProps = Readonly<{
  activeDownloadReview: DownloadReviewState | undefined
  appearancePreference: ReturnType<typeof useDisplayPreferences>['appearancePreference']
  busy: boolean
  dispatchWorkbenchCommand: ReturnType<typeof useWorkbenchCommands>['dispatchWorkbenchCommand']
  displayLocale: ReturnType<typeof useDisplayPreferences>['displayLocale']
  downloadButton: ReactElement
  helpButtonRef: RefObject<HTMLButtonElement | null>
  helpOpen: boolean
  history: ProjectHistory | undefined
  projectActions: ReactElement
  pwa: PwaRuntime
  setAppearancePreference: ReturnType<typeof useDisplayPreferences>['setAppearancePreference']
  setDisplayLocale: ReturnType<typeof useDisplayPreferences>['setDisplayLocale']
  setSystemAppearance: Dispatch<SetStateAction<ResolvedWorkbenchAppearance>>
  singleColumnLayout: boolean
  t: Translator
  wt: WorkbenchTranslator
}>

export function WorkbenchHeader({
  activeDownloadReview,
  appearancePreference,
  busy,
  dispatchWorkbenchCommand,
  displayLocale,
  downloadButton,
  helpButtonRef,
  helpOpen,
  history,
  projectActions,
  pwa,
  setAppearancePreference,
  setDisplayLocale,
  setSystemAppearance,
  singleColumnLayout,
  t,
  wt,
}: WorkbenchHeaderProps) {
  return (
    <header className={sharedStyles.appBar}>
      <span className={styles.brand}>Icon</span>
      <h1 id="workbench-title" className={sharedStyles.visuallyHidden}>{t('workbench.title')}</h1>
      <span className={sharedStyles.phase} aria-live="polite">
        {pwa.offline
          ? wt('workbench.offline')
          : pwa.offlineReady && !pwa.registrationFailed
            ? wt('workbench.offlineReady')
            : t('workbench.online')}
      </span>
        <div className={styles.appActions} aria-label={t('workbench.actions')}>
        {projectActions}
        {activeDownloadReview ? (
          <button
            className={sharedStyles.toolbarButton}
            type="button"
            onClick={(event) => dispatchWorkbenchCommand(
              { id: 'download-review.open' },
              'visible',
              event.currentTarget,
            )}
          >
            {wt('commands.downloadReview.open')}
          </button>
        ) : null}
        <button
          className={sharedStyles.toolbarButton}
          type="button"
          onClick={(event) => dispatchWorkbenchCommand({ id: 'history.undo' }, 'visible', event.currentTarget)}
          disabled={busy || Boolean(history?.gestureStart) || !history?.past.length}
        >
          {t('history.undo')}
        </button>
        <button
          className={sharedStyles.toolbarButton}
          type="button"
          onClick={(event) => dispatchWorkbenchCommand({ id: 'history.redo' }, 'visible', event.currentTarget)}
          disabled={busy || Boolean(history?.gestureStart) || !history?.future.length}
        >
          {t('history.redo')}
        </button>
        <div className={styles.commandSeg} role="group" aria-label={wt('appearance.control.label')}>
          {(['system', 'light', 'dark'] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={appearancePreference === option}
              onClick={() => {
                if (option === 'system') {
                  setSystemAppearance(readSystemAppearance())
                }
                setAppearancePreference(option)
              }}
            >
              {wt(option === 'system' ? 'appearance.system' : option === 'light' ? 'appearance.light' : 'appearance.dark')}
            </button>
          ))}
        </div>
        <div className={styles.commandSeg} role="group" aria-label={t('locale.control.label')}>
          {displayLocaleOptions.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={displayLocale === option.id}
              onClick={() => setDisplayLocale(option.id)}
            >
              {option.id === 'en' ? 'EN' : '中文'}
            </button>
          ))}
        </div>
        {singleColumnLayout ? null : downloadButton}
        <button
          ref={helpButtonRef}
          className={sharedStyles.toolbarButton}
          type="button"
          aria-label={wt('commands.help.title')}
          disabled={helpOpen || Boolean(activeDownloadReview)}
          onClick={(event) => dispatchWorkbenchCommand({ id: 'help.open' }, 'visible', event.currentTarget)}
        >
          ?
        </button>
      </div>
    </header>
  )
}
