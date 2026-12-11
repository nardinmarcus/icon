import type { Dispatch, SetStateAction } from 'react'
import styles from '../../App.module.css'
import { translateDoctorIssue, type DisplayLocale } from '../../presentation/display-locale'
import type { LivePreflightState } from './live-preflight-state'
import type { Translator, WorkbenchTranslator } from './translators'

type LivePreflightPanelProps = Readonly<{
  currentLivePreflight: LivePreflightState | undefined
  displayLocale: DisplayLocale
  preflightDetailsVisible: boolean
  setPreflightDetailsVisible: Dispatch<SetStateAction<boolean>>
  t: Translator
  wt: WorkbenchTranslator
}>

export function LivePreflightPanel({
  currentLivePreflight,
  displayLocale,
  preflightDetailsVisible,
  setPreflightDetailsVisible,
  t,
  wt,
}: LivePreflightPanelProps) {
  return (
    <section
      className={`${styles.doctorPanel} ${styles.livePreflightPanel}`}
      role="region"
      aria-labelledby="live-preflight-title"
    >
      <div className={styles.doctorSummary}>
        <span
          className={currentLivePreflight?.state === 'rejected'
            ? styles.doctorError
            : currentLivePreflight?.state === 'ready' && currentLivePreflight.snapshot.issues.length > 0
              ? styles.doctorWarning
              : styles.doctorIdle}
          aria-hidden="true"
        />
        <div className={styles.doctorSummaryCopy}>
          <h2 id="live-preflight-title">{wt('livePreflight.heading')}</h2>
          <span>{wt('livePreflight.boundary')}</span>
        </div>
        <button
          className={styles.doctorDisclosure}
          type="button"
          aria-expanded={preflightDetailsVisible}
          aria-controls="live-preflight-details"
          onClick={() => setPreflightDetailsVisible((visible) => !visible)}
        >
          {preflightDetailsVisible ? t('doctor.details.open') : t('doctor.details.show')}
        </button>
      </div>
      {currentLivePreflight?.state === 'ready' ? (
        currentLivePreflight.snapshot.issues.length > 0 ? (
          <ul className={styles.doctorIssues} aria-live="polite">
            {currentLivePreflight.snapshot.issues.map((issue) => {
              const issuePresentation = translateDoctorIssue(displayLocale, issue)
              return (
                <li
                  className={styles.doctorIssue}
                  data-severity={issue.severity}
                  key={issue.issueId}
                >
                  <div className={styles.doctorIssueHeader}>
                    <span>{issue.severity}</span>
                    <code>{issue.target} · {issue.ruleId}</code>
                  </div>
                  <strong className={styles.doctorIssueTitle}>{issuePresentation.title}</strong>
                  <p>{issuePresentation.summary}</p>
                  <p><b>{t('doctor.issue.nextAction')}</b> · {issuePresentation.nextAction}</p>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className={styles.doctorIntent} aria-live="polite">{wt('livePreflight.noIssues')}</p>
        )
      ) : currentLivePreflight?.state === 'rejected' ? (
        <p className={styles.error} role="alert">{wt('livePreflight.rejected')}</p>
      ) : (
        <p className={styles.doctorIntent} aria-live="polite">
          {wt('livePreflight.pending')}
        </p>
      )}
      <div id="live-preflight-details" className={styles.doctorDetails} hidden={!preflightDetailsVisible}>
        {currentLivePreflight?.state === 'ready' ? (
          <p className={styles.doctorIntent} aria-live="polite">
            {wt('livePreflight.ready')}
          </p>
        ) : null}
      </div>
    </section>
  )
}
