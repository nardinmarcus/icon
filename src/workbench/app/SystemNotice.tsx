import styles from './SystemNotice.module.css'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { PwaRuntime } from '../../pwa/runtime'
import type { WorkbenchActivity, WorkbenchCopy } from './workbench-types'
import type { WorkbenchTranslator } from './translators'
import type { useProjectFileActions } from './use-project-file-actions'

type SystemNoticeProps = Readonly<{
  activity: WorkbenchActivity | undefined
  busy: boolean
  criticalUpdateNoticeRef: RefObject<HTMLElement | null>
  displayWorkbenchCopy: (copy: WorkbenchCopy) => string
  handleApplyUpdate: ReturnType<typeof useProjectFileActions>['handleApplyUpdate']
  pwa: PwaRuntime
  setUpdateError: Dispatch<SetStateAction<WorkbenchCopy | undefined>>
  updateBlocker: string | undefined
  updateError: WorkbenchCopy | undefined
  updateNoticeVisible: boolean
  wt: WorkbenchTranslator
}>

export function SystemNotice({
  activity,
  busy,
  criticalUpdateNoticeRef,
  displayWorkbenchCopy,
  handleApplyUpdate,
  pwa,
  setUpdateError,
  updateBlocker,
  updateError,
  updateNoticeVisible,
  wt,
}: SystemNoticeProps) {
  return pwa.updatePolicy.state === 'blocked' ? (
    <section
      ref={criticalUpdateNoticeRef}
      className={styles.systemNotice}
      data-tone="error"
      aria-label={wt('pwa.critical.label')}
      role="alert"
      tabIndex={-1}
    >
      <div className={styles.systemNoticeCopy}>
        <strong>{pwa.updatePolicy.reason === 'critical' ? wt('pwa.critical.label') : wt('pwa.exportSafetyUnavailable')}</strong>
        <span id="export-policy-message">
          {pwa.updatePolicy.reason === 'critical'
            ? wt('pwa.critical.required', { version: pwa.updatePolicy.record.targetVersion })
            : wt('pwa.critical.unverified')}
        </span>
        <small>{wt('pwa.custodyAvailable')}</small>
        {updateNoticeVisible && updateBlocker ? <small>{updateBlocker}</small> : null}
        {updateError ? <p>{displayWorkbenchCopy(updateError)}</p> : null}
      </div>
      {updateNoticeVisible ? (
        <div className={styles.systemNoticeActions}>
          <button
            type="button"
            disabled={busy || Boolean(updateBlocker)}
            onClick={() => { void handleApplyUpdate() }}
          >
            {activity === 'update'
              ? wt('pwa.verifyingRecovery')
              : pwa.reloadRequired ? wt('pwa.secureReload') : wt('pwa.secureUpdate')}
          </button>
        </div>
      ) : null}
    </section>
  ) : pwa.updatePolicy.state === 'hydrating' ? (
    <section className={styles.systemNotice} data-tone="update" aria-label={wt('pwa.exportSafetyLabel')} aria-live="polite">
      <div className={styles.systemNoticeCopy}>
        <strong>{wt('pwa.exportSafetyChecking')}</strong>
        <span id="export-policy-message">{wt('pwa.exportSafetyHelp')}</span>
      </div>
    </section>
  ) : updateNoticeVisible ? (
    <section
      className={styles.systemNotice}
      data-tone={updateError ? 'error' : 'update'}
      aria-label={wt('pwa.updateLabel')}
      aria-live="polite"
    >
      <div className={styles.systemNoticeCopy}>
        <strong>{pwa.reloadRequired ? wt('pwa.updateReload') : wt('pwa.updateAvailable')}</strong>
        <span>
          {pwa.reloadRequired
            ? wt('pwa.updateAnotherTab')
            : wt('pwa.updateCheckpoint')}
        </span>
        {updateBlocker ? <small>{updateBlocker}</small> : null}
        {updateError ? <p role="alert">{displayWorkbenchCopy(updateError)}</p> : null}
      </div>
      <div className={styles.systemNoticeActions}>
        <button
          type="button"
          disabled={busy || Boolean(updateBlocker)}
          onClick={() => { void handleApplyUpdate() }}
        >
          {activity === 'update'
            ? wt('pwa.verifyingRecovery')
            : pwa.reloadRequired ? wt('pwa.secureReload') : wt('pwa.secureUpdate')}
        </button>
        {!pwa.reloadRequired ? (
          <button
            type="button"
            disabled={activity === 'update'}
            onClick={() => {
              setUpdateError(undefined)
              pwa.dismissUpdate()
            }}
          >
            {wt('pwa.later')}
          </button>
        ) : null}
      </div>
    </section>
  ) : pwa.offline ? (
    <section className={styles.systemNotice} data-tone="offline" aria-label={wt('pwa.networkLabel')} aria-live="polite">
      <div className={styles.systemNoticeCopy}>
        <strong>{wt('pwa.offline')}</strong>
        <span>{wt('pwa.offlineHelp')}</span>
      </div>
    </section>
  ) : pwa.registrationFailed ? (
    <section className={styles.systemNotice} data-tone="error" aria-label={wt('pwa.offlineSetupLabel')} aria-live="polite">
      <div className={styles.systemNoticeCopy}>
        <strong>{wt('pwa.offlineSetup')}</strong>
        <span>{wt('pwa.offlineSetupHelp')}</span>
      </div>
    </section>
  ) : null
}
