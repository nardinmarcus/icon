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
    ? { indicator: styles.doctorIdle, label: t('doctor.waiting'), dockLabel: t('doctor.waiting') }
    : doctorState === 'validating'
      ? { indicator: styles.doctorIdle, label: t('doctor.validating'), dockLabel: t('doctor.dock.checking') }
      : doctorState === 'reviewing'
        ? { indicator: styles.doctorWarning, label: t('doctor.reviewing'), dockLabel: t('doctor.reviewing') }
        : doctorState === 'passed'
          ? { indicator: styles.doctorReady, label: t('doctor.passed'), dockLabel: t('doctor.passed') }
          : doctorState === 'passed-with-warnings'
            ? { indicator: styles.doctorWarning, label: t('doctor.passedWarnings'), dockLabel: t('doctor.dock.passedWarnings') }
            : doctorState === 'failed'
              ? {
                  indicator: styles.doctorError,
                  label: t('doctor.failed', { phase: activeDoctorResult?.phase ?? 'validate' }),
                  dockLabel: t('doctor.dock.failed'),
                }
              : doctorState === 'prepared'
                ? doctorIssueCounts.warning > 0
                  ? {
                      indicator: styles.doctorIdle,
                      label: t('doctor.precheckedWarnings', { count: doctorIssueCounts.warning }),
                      dockLabel: t('doctor.dock.precheckedWarnings', { count: doctorIssueCounts.warning }),
                    }
                  : { indicator: styles.doctorIdle, label: t('doctor.prechecked'), dockLabel: t('doctor.dock.prechecked') }
                : { indicator: styles.doctorIdle, label: t('doctor.ready'), dockLabel: t('doctor.dock.ready') }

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
