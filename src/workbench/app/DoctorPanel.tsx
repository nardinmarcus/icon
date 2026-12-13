import type { RefObject } from 'react'
import sharedStyles from '../../App.module.css'
import styles from './DoctorPanel.module.css'
import type { DoctorIssue } from '../../diagnostics/issues'
import type { CatalogLicense, ForegroundEffect, ProjectDocument } from '../../model/types'
import type { DoctorState, WarningReviewState } from '../../presentation/delivery-lifecycle'
import { translateDoctorIssue, translateLocalizedMessage, type DisplayLocale } from '../../presentation/display-locale'
import { translateStoredWorkbenchMessage } from '../../presentation/workbench-messages'
import type { WorkbenchCommand } from '../command-registry'
import { doctorFixDestination } from './doctor-fix'
import { foregroundEffectDefinition, sourceFontName } from './recipe-catalog'
import type { Translator, WorkbenchTranslator } from './translators'
import type { WorkbenchActivity, WorkbenchCopy, WorkbenchError, WorkbenchStatus } from './workbench-types'

type DoctorPanelProps = Readonly<{
  activeWarningReview: WarningReviewState | undefined
  activity: WorkbenchActivity | undefined
  dispatchWorkbenchCommand: (command: WorkbenchCommand, invocation: 'visible' | 'shortcut', eventTarget: EventTarget | null, startedAt?: number) => boolean
  displayCatalogLicenseLabel: (license: CatalogLicense) => string
  displayLocale: DisplayLocale
  displayWorkbenchCopy: (copy: WorkbenchCopy) => string
  doctorDetailsCollapsible: boolean
  doctorDetailsVisible: boolean
  doctorHeadingRef: RefObject<HTMLHeadingElement | null>
  doctorIssueCounts: Readonly<{ error: number; warning: number; info: number }>
  doctorIssueGroups: readonly Readonly<{ target: DoctorIssue['target']; label: string; issues: readonly DoctorIssue[] }>[]
  doctorIssueRefs: RefObject<Record<string, HTMLLIElement | null>>
  doctorIssues: readonly DoctorIssue[]
  doctorPresentation: Readonly<{ indicator: string; label: string }>
  doctorState: DoctorState
  error: WorkbenchError | undefined
  handleContinueWarningReview: () => void
  handleCopyDiagnostics: () => Promise<void>
  handleCollapseDoctorDetails: () => void
  handleDoctorFix: (issue: DoctorIssue) => void
  handleReviewWarning: (confirmationKey: string) => void
  project: ProjectDocument | undefined
  sharedForegroundEffect: ForegroundEffect
  singleColumnLayout: boolean
  status: WorkbenchStatus
  renderStatus?: boolean
  t: Translator
  textDraftDirty: boolean
  warningReviewReady: boolean
  wt: WorkbenchTranslator
}>

export function DoctorPanel({
  activeWarningReview,
  activity,
  dispatchWorkbenchCommand,
  displayCatalogLicenseLabel,
  displayLocale,
  displayWorkbenchCopy,
  doctorDetailsCollapsible,
  doctorDetailsVisible,
  doctorHeadingRef,
  doctorIssueCounts,
  doctorIssueGroups,
  doctorIssueRefs,
  doctorIssues,
  doctorPresentation,
  doctorState,
  error,
  handleContinueWarningReview,
  handleCopyDiagnostics,
  handleCollapseDoctorDetails,
  handleDoctorFix,
  handleReviewWarning,
  project,
  sharedForegroundEffect,
  singleColumnLayout,
  status,
  renderStatus = true,
  t,
  textDraftDirty,
  warningReviewReady,
  wt,
}: DoctorPanelProps) {
  return (
    <section className={sharedStyles.doctorPanel} data-workbench-section="doctor" aria-labelledby="icon-doctor-title">
      <div className={sharedStyles.doctorSummary}>
        <span className={doctorPresentation.indicator} aria-hidden="true" />
        <div className={sharedStyles.doctorSummaryCopy}>
          <h2 ref={doctorHeadingRef} id="icon-doctor-title" tabIndex={-1}>{t('doctor.heading')}</h2>
          <span>{doctorPresentation.label}</span>
        </div>
        {!singleColumnLayout ? (
          <button
            className={sharedStyles.doctorDisclosure}
            type="button"
            aria-expanded={doctorDetailsVisible}
            aria-controls="doctor-details"
            disabled={doctorDetailsVisible && !doctorDetailsCollapsible}
            onClick={(event) => {
              if (doctorDetailsCollapsible) handleCollapseDoctorDetails()
              else dispatchWorkbenchCommand({ id: 'doctor.open' }, 'visible', event.currentTarget)
            }}
          >
            {doctorDetailsCollapsible
              ? t('doctor.details.hide')
              : doctorDetailsVisible
                ? t('doctor.details.open')
                : t('doctor.details.show')}
          </button>
        ) : null}
      </div>
      {doctorDetailsVisible ? (
        <div id="doctor-details" className={sharedStyles.doctorDetails}>
          {error?.surface === 'doctor' ? <p id="doctor-error" className={sharedStyles.error} role="alert">{displayWorkbenchCopy(error.message)}</p> : null}
          <p className={sharedStyles.atomicNote}>{t('doctor.atomicNote')}</p>
          {project ? (
            <div className={sharedStyles.doctorIntents}>
              <p className={sharedStyles.doctorIntent}>
                {t('doctor.intent.effect', {
                  effect: foregroundEffectDefinition(sharedForegroundEffect).label,
                  monochrome: sharedForegroundEffect === 'none' ? 'none' : 'excluded',
                })}
              </p>
              <p className={sharedStyles.doctorIntent}>
                {project.source.kind === 'text'
                  ? wt('doctor.sourceText', { text: project.source.intent.text, font: sourceFontName(project.source.intent.font.id), version: project.source.intent.font.version, spacing: project.source.intent.letterSpacing })
                  : project.source.kind === 'catalog'
                    ? wt('doctor.sourceCatalog', {
                        provider: project.source.intent.provider,
                        collection: project.source.provenance.collectionName,
                        icon: project.source.intent.iconId,
                        license: displayCatalogLicenseLabel(project.source.provenance.license),
                        brand: project.source.provenance.brand,
                      })
                  : project.sourceOrigin.kind === 'sample'
                    ? t('doctor.intent.sample', {
                        sampleName: project.sourceOrigin.sampleName,
                        license: project.sourceOrigin.license,
                      })
                    : wt('doctor.sourceUpload')}
              </p>
              {textDraftDirty ? <p className={sharedStyles.doctorIntent}>{wt('doctor.textDraft')}</p> : null}
            </div>
          ) : null}
          {doctorState !== 'unvalidated' ? (
            <div className={styles.doctorResults}>
          <div className={styles.doctorCounts} aria-label={t('doctor.counts')}>
            <span data-severity="error">{t('doctor.count.error')} <strong>{doctorIssueCounts.error}</strong></span>
            <span data-severity="warning">{t('doctor.count.warning')} <strong>{doctorIssueCounts.warning}</strong></span>
            <span data-severity="info">{t('doctor.count.info')} <strong>{doctorIssueCounts.info}</strong></span>
          </div>
          {doctorIssues.length > 0 ? (
            <div className={styles.doctorIssueGroups} aria-label={t('doctor.issue.groups')}>
              {doctorIssueGroups.map((group) => (
                <section
                  className={styles.doctorIssueGroup}
                  aria-label={t('doctor.issue.group', { target: group.label })}
                  key={group.target}
                >
                  <h3>{group.label}</h3>
                  <ul className={sharedStyles.doctorIssues}>
                    {group.issues.map((issue) => {
                      const confirmationKey = issue.confirmation?.key
                      const reviewed = Boolean(
                        issue.confirmation?.acknowledged
                        || (confirmationKey && activeWarningReview?.reviewedConfirmationKeys.includes(confirmationKey)),
                      )
                      const canReview = issue.severity === 'warning'
                        && Boolean(activeWarningReview)
                        && Boolean(confirmationKey)
                      const fixDestination = doctorFixDestination(issue)
                      const issuePresentation = translateDoctorIssue(displayLocale, issue)
                      const issueTitle = displayLocale === 'en' ? issue.title : issuePresentation.title
                      return (
                        <li
                          ref={(node) => { doctorIssueRefs.current[issue.issueId] = node }}
                          className={sharedStyles.doctorIssue}
                          data-doctor-issue={issue.issueId}
                          data-severity={issue.severity}
                          key={issue.issueId}
                          tabIndex={-1}
                        >
                          <div className={sharedStyles.doctorIssueHeader}>
                            <span>{issue.severity}</span>
                          </div>
                          <strong className={sharedStyles.doctorIssueTitle}>{issueTitle}</strong>
                          <p>{issuePresentation.summary}</p>
                          <p><b>{t('doctor.issue.nextAction')}</b> · {issuePresentation.nextAction}</p>
                          <details className={styles.doctorIssueTechnical}>
                            <summary>{t('doctor.issue.technical')}</summary>
                            <p className={styles.doctorIssueMeta}><code>{issue.target} · {issue.ruleId}</code></p>
                            {issue.appliesTo.length > 0 ? (
                              <p className={styles.doctorIssueMeta}><b>{t('doctor.issue.appliesTo')}</b> · {issue.appliesTo.join(', ')}</p>
                            ) : null}
                            {issue.affectedArtifacts.length > 0 ? (
                              <p className={styles.doctorIssueMeta}>
                                <b>{t('doctor.issue.affectedArtifacts')}</b> · {issue.affectedArtifacts
                                  .map((artifact) => `${artifact.artifactId} (${artifact.path})`)
                                  .join(', ')}
                              </p>
                            ) : null}
                            {issue.sourceDetails.length > 0 ? (
                              <p className={styles.doctorIssueMeta}>
                                <b>{t('doctor.issue.sources')}</b> · {issue.sourceDetails
                                  .map((source) => `${source.title} · ${source.locator} · ${source.documentVersion}`)
                                  .join(', ')}
                              </p>
                            ) : null}
                          </details>
                          {canReview ? (
                            <button
                              className={sharedStyles.reviewWarning}
                              type="button"
                              aria-label={wt('doctor.reviewedLabel', {
                                state: reviewed ? wt('doctor.reviewedWarning') : wt('doctor.reviewWarning'),
                                title: issueTitle,
                              })}
                              disabled={reviewed}
                              onClick={(event) => {
                                if (!confirmationKey) return
                                const panel = event.currentTarget.closest<HTMLElement>('[data-workbench-section="doctor"]')
                                handleReviewWarning(confirmationKey)
                                // The reviewed button disables itself; hand focus to the next review step.
                                window.setTimeout(() => advanceWarningReviewFocus(panel), 0)
                              }}
                            >
                              {reviewed ? wt('doctor.reviewed') : wt('doctor.reviewWarning')}
                            </button>
                          ) : null}
                          {fixDestination ? (
                            <button
                              className={sharedStyles.doctorFix}
                              type="button"
                              aria-label={wt('doctor.fixLabel', {
                                title: issueTitle,
                              })}
                              disabled={activity !== undefined && activity !== 'export'}
                              onClick={() => handleDoctorFix(issue)}
                            >
                              {wt('doctor.fix')}
                            </button>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))}
            </div>
          ) : null}
          {activeWarningReview ? (
            <div className={sharedStyles.warningReviewActions} role="group" aria-label={wt('doctor.reviewActions')}>
              <span>
                {wt('doctor.reviewCount', { reviewed: activeWarningReview.reviewedConfirmationKeys.length, total: activeWarningReview.warnings.length })}
              </span>
              <button type="button" disabled={!warningReviewReady} onClick={handleContinueWarningReview}>
                {wt('doctor.continue')}
              </button>
            </div>
          ) : null}
          {doctorIssues.length > 0 ? (
            <button className={sharedStyles.copyDiagnostics} type="button" onClick={() => void handleCopyDiagnostics()}>
              {t('doctor.copy')}
            </button>
          ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
      {renderStatus ? <WorkbenchStatusLine displayLocale={displayLocale} status={status} /> : null}
    </section>
  )
}

function advanceWarningReviewFocus(panel: HTMLElement | null) {
  if (!panel) return
  const next = panel.querySelector<HTMLButtonElement>(`.${sharedStyles.reviewWarning}:not(:disabled)`)
    ?? panel.querySelector<HTMLButtonElement>(`.${sharedStyles.warningReviewActions} button:not(:disabled)`)
  if (!next) return
  next.scrollIntoView({ block: 'center' })
  next.focus({ preventScroll: true })
}

export function WorkbenchStatusLine({
  className,
  displayLocale,
  status,
}: Readonly<{ className?: string; displayLocale: DisplayLocale; status: WorkbenchStatus }>) {
  return (
    <p
      className={className ?? sharedStyles.status}
      role="status"
      aria-live="polite"
      data-tone={typeof status !== 'string' && 'id' in status && status.id === 'status.downloaded' ? 'success' : undefined}
    >
      {typeof status === 'string'
        ? status
        : 'kind' in status
          ? translateStoredWorkbenchMessage(displayLocale, status)
          : translateLocalizedMessage(displayLocale, status)}
    </p>
  )
}
