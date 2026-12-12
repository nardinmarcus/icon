import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { DoctorIssue } from '../../diagnostics/issues'
import type { PendingDoctorFix } from './pending-state'
import type { Target } from '../../model/types'
import type { TargetScope } from '../target-recipe-editor'
import type { WorkbenchActivity } from './workbench-types'
import type { useDeliveryLifecycle } from '../../presentation/use-delivery-lifecycle'
import { doctorFixDestination } from './doctor-fix'

type UseDoctorFixDeps = Readonly<{
  activeTarget: Target
  activity: WorkbenchActivity | undefined
  customizeOpen: boolean
  delivery: ReturnType<typeof useDeliveryLifecycle>[0]
  doctorResult: ReturnType<typeof useDeliveryLifecycle>[1]['doctor']
  pendingDoctorFixRef: RefObject<PendingDoctorFix | undefined>
  setDoctorFixRevision: Dispatch<SetStateAction<number>>
  targetScopes: Readonly<Record<Target, TargetScope>>
}>

export function useDoctorFix({
  activeTarget,
  activity,
  customizeOpen,
  delivery,
  doctorResult,
  pendingDoctorFixRef,
  setDoctorFixRevision,
  targetScopes,
}: UseDoctorFixDeps) {
  function handleDoctorFix(issue: DoctorIssue) {
    const destination = doctorFixDestination(issue)
    if (!destination || !doctorResult || (activity !== undefined && activity !== 'export')) return
    pendingDoctorFixRef.current = {
      phase: 'navigate',
      destination,
      project: doctorResult.project,
      issueId: issue.issueId,
      previousTarget: activeTarget,
      previousScopes: targetScopes,
      previousCustomizeOpen: customizeOpen,
    }
    setDoctorFixRevision((current) => current + 1)
    delivery.cancel('doctor-fix')
  }

  return {
    handleDoctorFix,
  }
}
