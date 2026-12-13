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
  commandBar: ReactElement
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
  commandBar,
  dispatchWorkbenchCommand,
  displayLocale,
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
      <div className={styles.brandChip}>
        <span className={styles.brand}>
          <svg className={styles.brandMark} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M11 11H2a9 9 0 0 1 9-9z" fill="var(--platform-android)" />
            <path d="M13 2a9 9 0 0 1 9 9h-9z" fill="var(--platform-ios)" />
            <path d="M22 13a9 9 0 0 1-9 9v-9z" fill="var(--platform-web)" />
            <path d="M11 22a9 9 0 0 1-9-9h9z" fill="var(--color-ink)" />
          </svg>
          <span className={styles.brandText}>Icon</span>
        </span>
        <h1 id="workbench-title" className={sharedStyles.visuallyHidden}>{t('workbench.title')}</h1>
        <span className={sharedStyles.phase} aria-live="polite">
          {pwa.offline
            ? wt('workbench.offline')
            : pwa.offlineReady && !pwa.registrationFailed
              ? wt('workbench.offlineReady')
              : t('workbench.online')}
        </span>
      </div>
      {singleColumnLayout ? null : <div className={styles.commandSlot}>{commandBar}</div>}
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
        {singleColumnLayout ? (
          <details className={styles.displayMenu}>
            <summary>{wt('display.menu')}</summary>
            <div className={styles.displayMenuPanel}>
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
            </div>
          </details>
        ) : (
          <>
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
          </>
        )}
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
