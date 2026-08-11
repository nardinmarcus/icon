import { createDeliveryProjectIdentity } from '../export/delivery-manifest'
import { isolateProject } from '../model/project'
import type { ProjectDocument } from '../model/types'
import { resolveTargetDeliveryPlan } from '../platforms/delivery-plan'
import { supportedTargets } from '../platforms/supported-targets'
import { evaluateDoctorIssues, type DoctorIssue } from './issues'

export const livePreflightRuleIds = Object.freeze([
  'android.launcher.adaptive.safe-zone',
  'android.play.icon.no-outer-shadow',
] as const)

export type LivePreflightIssue = Readonly<Omit<DoctorIssue, 'confirmation'>>

export type LivePreflightSnapshot = Readonly<{
  scope: 'partial'
  projectIdentity: string
  issues: readonly LivePreflightIssue[]
}>

function withoutConfirmation(issue: DoctorIssue): LivePreflightIssue {
  const advisoryIssue = Object.fromEntries(
    Object.entries(issue).filter(([key]) => key !== 'confirmation'),
  ) as LivePreflightIssue
  return Object.freeze(advisoryIssue)
}

export async function createLivePreflightSnapshot(
  project: ProjectDocument,
): Promise<LivePreflightSnapshot> {
  const snapshot = isolateProject(project)
  const plans = supportedTargets
    .filter(({ id }) => snapshot.enabledTargets.includes(id))
    .map(({ id }) => resolveTargetDeliveryPlan(snapshot, id))
  const [projectIdentity, doctorIssues] = await Promise.all([
    createDeliveryProjectIdentity(snapshot),
    evaluateDoctorIssues(snapshot, [], plans),
  ])
  const issues = livePreflightRuleIds.flatMap((ruleId) => {
    const issue = doctorIssues.find((candidate) => candidate.ruleId === ruleId)
    return issue ? [withoutConfirmation(issue)] : []
  })

  return Object.freeze({
    scope: 'partial',
    projectIdentity,
    issues: Object.freeze(issues),
  })
}
