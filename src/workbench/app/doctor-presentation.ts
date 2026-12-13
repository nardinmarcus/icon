import styles from '../../App.module.css'
import type { DoctorResult, DoctorState } from '../../presentation/delivery-lifecycle'
import type { DoctorIssue } from '../../diagnostics/issues'
import type { ProjectDocument } from '../../model/types'
import type { Translator, WorkbenchTranslator } from './translators'
import type { WorkbenchError } from './workbench-types'
import { targets } from './app-defaults'

type DeriveDoctorPresentationDeps = Readonly<{
  activeDoctorResult: DoctorResult | undefined
  doctorExpanded: boolean
  doctorIssues: readonly DoctorIssue[]
  doctorState: DoctorState
  error: WorkbenchError | undefined
  project: ProjectDocument | undefined
  singleColumnLayout: boolean
  t: Translator
  wt: WorkbenchTranslator
}>

export function deriveDoctorPresentation({
  activeDoctorResult,
  doctorExpanded,
  doctorIssues,
  doctorState,
  error,
  project,
  singleColumnLayout,
  t,
  wt,
}: DeriveDoctorPresentationDeps) {
  const doctorIssueCounts = {
    error: doctorIssues.filter((issue) => issue.severity === 'error').length,
    warning: doctorIssues.filter((issue) => issue.severity === 'warning').length,
    info: doctorIssues.filter((issue) => issue.severity === 'info').length,
  }
  const doctorPresentation = !project
    ? { indicator: styles.doctorIdle, label: t('doctor.waiting') }
    : doctorState === 'validating'
      ? { indicator: styles.doctorIdle, label: t('doctor.validating') }
      : doctorState === 'reviewing'
        ? { indicator: styles.doctorWarning, label: t('doctor.reviewing') }
        : doctorState === 'passed'
          ? { indicator: styles.doctorReady, label: t('doctor.passed') }
          : doctorState === 'passed-with-warnings'
            ? { indicator: styles.doctorWarning, label: t('doctor.passedWarnings') }
            : doctorState === 'failed'
              ? {
                  indicator: styles.doctorError,
                  label: t('doctor.failed', { phase: activeDoctorResult?.phase ?? 'validate' }),
                }
              : doctorState === 'prepared'
                ? {
                    indicator: styles.doctorIdle,
                    label: doctorIssueCounts.warning > 0
                      ? t('doctor.precheckedWarnings', { count: doctorIssueCounts.warning })
                      : t('doctor.prechecked'),
                  }
                : { indicator: styles.doctorIdle, label: t('doctor.ready') }

  const doctorIssueTargets: readonly Readonly<{ id: DoctorIssue['target']; label: string }>[] = [
    ...targets.map((target) => ({ id: target.id, label: target.name })),
    { id: 'export', label: wt('doctor.exportGroup') },
  ]
  const doctorIssueGroups = doctorIssueTargets.flatMap(({ id, label }) => {
    const issues = doctorIssues.filter((issue) => issue.target === id)
    if (issues.length === 0) return []
    return [{ target: id, label, issues }]
  })
  const doctorRequiresDetails = error?.surface === 'doctor'
    || doctorState === 'reviewing'
    || doctorState === 'passed-with-warnings'
    || doctorState === 'failed'
  const doctorDetailsVisible = singleColumnLayout || doctorExpanded || doctorRequiresDetails

  return {
    doctorDetailsCollapsible: doctorDetailsVisible && !singleColumnLayout && !doctorRequiresDetails,
    doctorDetailsVisible,
    doctorIssueCounts,
    doctorIssueGroups,
    doctorPresentation,
  }
}
