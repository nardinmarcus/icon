import type { DoctorFixControl } from './doctor-fix'
import type { PendingDoctorFix } from './pending-state'
import type { ProjectDocument, Target } from '../../model/types'
import type { TargetScope } from '../target-recipe-editor'
import type { WorkbenchActivity, WorkbenchStatus } from './workbench-types'
import type { useDeliveryLifecycle } from '../../presentation/use-delivery-lifecycle'
import { revealInClosedDetails, type useSingleColumnLayout } from './responsive-layout'
import { targetRecipeEditor } from './platform-fixtures'
import { targets } from './app-defaults'
import { type Dispatch, type RefObject, type SetStateAction, useLayoutEffect } from 'react'
import { workbenchMessage } from '../../presentation/workbench-messages'

type UseDoctorFixProgressDeps = Readonly<{
  activeScope: TargetScope
  activeTarget: Target
  activity: WorkbenchActivity | undefined
  authoritativeControlRefs: RefObject<Record<DoctorFixControl, HTMLElement | null>>
  compactEditing: ReturnType<typeof useSingleColumnLayout>['compactEditing']
  customizeOpen: boolean
  delivery: ReturnType<typeof useDeliveryLifecycle>[0]
  doctorFixRevision: number
  doctorHeadingRef: RefObject<HTMLHeadingElement | null>
  doctorIssueRefs: RefObject<Record<string, HTMLLIElement | null>>
  pendingDoctorFixRef: RefObject<PendingDoctorFix | undefined>
  previewContextRef: RefObject<HTMLSpanElement | null>
  project: ProjectDocument | undefined
  setActiveTarget: Dispatch<SetStateAction<Target>>
  setCustomizeOpen: Dispatch<SetStateAction<boolean>>
  setDoctorFixRevision: Dispatch<SetStateAction<number>>
  setTargetScopes: Dispatch<SetStateAction<Readonly<Record<Target, TargetScope>>>>
  targetScopes: Readonly<Record<Target, TargetScope>>
  updateStatus: (value: WorkbenchStatus) => void
}>

export function useDoctorFixProgress({
  activeScope,
  activeTarget,
  activity,
  authoritativeControlRefs,
  compactEditing,
  customizeOpen,
  delivery,
  doctorFixRevision,
  doctorHeadingRef,
  doctorIssueRefs,
  pendingDoctorFixRef,
  previewContextRef,
  project,
  setActiveTarget,
  setCustomizeOpen,
  setDoctorFixRevision,
  setTargetScopes,
  targetScopes,
  updateStatus,
}: UseDoctorFixProgressDeps) {
  useLayoutEffect(() => {
    const pending = pendingDoctorFixRef.current
    if (!pending || activity !== undefined) return
    const advance = (phase: PendingDoctorFix['phase']) => {
      pendingDoctorFixRef.current = { ...pending, phase }
      setDoctorFixRevision((current) => current + 1)
    }

    if (project !== pending.project) {
      pendingDoctorFixRef.current = undefined
      const issueItem = doctorIssueRefs.current[pending.issueId]
      const fallback = issueItem?.isConnected ? issueItem : doctorHeadingRef.current
      fallback?.focus({ preventScroll: true })
      updateStatus(workbenchMessage('status.fixUnavailable'))
      return
    }
    const restore = () => {
      setActiveTarget(pending.previousTarget)
      setTargetScopes(pending.previousScopes)
      setCustomizeOpen(pending.previousCustomizeOpen)
      advance('refocus')
    }

    if (pending.phase === 'navigate') {
      const destinationAvailable = Boolean(
        project?.enabledTargets.includes(pending.destination.target)
        && targetRecipeEditor.scopeCatalogFor(pending.destination.target).scopes.includes(pending.destination.scope),
      )
      if (!destinationAvailable) {
        advance('restore')
        return
      }
      pendingDoctorFixRef.current = { ...pending, phase: 'focus' }
      setActiveTarget(pending.destination.target)
      setTargetScopes((current) => ({
        ...current,
        [pending.destination.target]: pending.destination.scope,
      }))
      setCustomizeOpen(!compactEditing)
      setDoctorFixRevision((current) => current + 1)
      return
    }

    if (pending.phase === 'restore') {
      restore()
      return
    }

    if (pending.phase === 'refocus') {
      const issueItem = doctorIssueRefs.current[pending.issueId]
      if (!issueItem?.isConnected) return
      pendingDoctorFixRef.current = undefined
      issueItem.focus({ preventScroll: true })
      updateStatus(workbenchMessage('status.fixUnavailable'))
      return
    }

    const destinationContextReady = activeTarget === pending.destination.target
      && activeScope === pending.destination.scope
      && customizeOpen === !compactEditing
    if (!destinationContextReady) {
      advance('restore')
      return
    }
    const control = compactEditing
      ? previewContextRef.current
      : authoritativeControlRefs.current[pending.destination.control]
    if (!control?.isConnected) {
      advance('restore')
      return
    }
    revealInClosedDetails(control)
    control.focus()
    if (document.activeElement !== control) {
      advance('restore')
      return
    }
    control.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    pendingDoctorFixRef.current = undefined
    updateStatus(workbenchMessage(compactEditing ? 'status.fixWideRequired' : 'status.fix', {
      target: targets.find((target) => target.id === pending.destination.target)?.name ?? pending.destination.target,
      scope: pending.destination.scope,
      property: pending.destination.property,
      alternative: pending.destination.alternative,
    }))
  }, [delivery, activity, activeScope, activeTarget, compactEditing, customizeOpen, doctorFixRevision, project, targetScopes, updateStatus, authoritativeControlRefs, doctorHeadingRef, doctorIssueRefs, pendingDoctorFixRef, previewContextRef, setActiveTarget, setCustomizeOpen, setDoctorFixRevision, setTargetScopes])
}
