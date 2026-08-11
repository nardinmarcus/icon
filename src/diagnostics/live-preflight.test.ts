import { describe, expect, it } from 'vitest'
import { evaluateDoctorIssues } from './issues'
import { createDeliveryProjectIdentity } from '../export/delivery-manifest'
import { createDefaultProject, isolateProject, snapshotProject } from '../model/project'
import type { DoctorIssue } from './issues'
import type { ImportedRaster } from '../model/types'
import { resolveTargetDeliveryPlan } from '../platforms/delivery-plan'
import { supportedTargets } from '../platforms/supported-targets'

function source(): ImportedRaster {
  return {
    kind: 'raster',
    name: 'Live Preflight source',
    byteLength: 4,
    originalMediaType: 'image/png',
    width: 1,
    height: 1,
    rgba: Uint8ClampedArray.from([255, 255, 255, 255]),
    alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
    normalizedPng: Uint8Array.from([1, 2, 3, 4]),
    sha256: 'a'.repeat(64),
  }
}

function withoutConfirmation(issue: DoctorIssue): Omit<DoctorIssue, 'confirmation'> {
  return Object.fromEntries(
    Object.entries(issue).filter(([key]) => key !== 'confirmation'),
  ) as Omit<DoctorIssue, 'confirmation'>
}

describe('Live Preflight domain snapshot', () => {
  it('resolves canonical plans only for the snapshot Enabled Targets, leaving default-off macOS dormant', async () => {
    const modulePath = ['./live', 'preflight'].join('-')
    const {
      createLivePreflightSnapshot,
      livePreflightRuleIds,
    } = await import(/* @vite-ignore */ modulePath) as typeof import('./live-preflight')
    const base = createDefaultProject(source())
    const project = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        foreground: {
          ...base.recipe.foreground,
          scale: 1.5,
          effect: 'drop-shadow',
        },
      },
    })
    const canonicalProject = isolateProject(project)
    const canonicalPlans = supportedTargets.filter(({ id }) => canonicalProject.enabledTargets.includes(id)).map(({ id }) => (
      resolveTargetDeliveryPlan(canonicalProject, id)
    ))
    const canonicalIssues = (await evaluateDoctorIssues(canonicalProject, [], canonicalPlans))
      .filter((issue) => livePreflightRuleIds.includes(
        issue.ruleId as (typeof livePreflightRuleIds)[number],
      ))
      .map(withoutConfirmation)

    const snapshot = await createLivePreflightSnapshot(project)

    expect(livePreflightRuleIds).toEqual([
      'android.launcher.adaptive.safe-zone',
      'android.play.icon.no-outer-shadow',
    ])
    expect(canonicalProject.enabledTargets).not.toContain('macos')
    expect(canonicalPlans.map(({ target }) => target)).toEqual(canonicalProject.enabledTargets)
    expect(snapshot).toMatchObject({
      scope: 'partial',
      projectIdentity: await createDeliveryProjectIdentity(canonicalProject),
    })
    expect(snapshot.issues).toEqual(canonicalIssues)
    expect(snapshot.issues.map((issue) => issue.ruleId)).toEqual(livePreflightRuleIds)
    expect(snapshot.issues.every((issue) => !('confirmation' in issue))).toBe(true)

    const editedProject = snapshotProject({
      ...project,
      recipe: {
        ...project.recipe,
        foreground: { ...project.recipe.foreground, positionX: 0.1 },
      },
    })
    const editedSnapshot = await createLivePreflightSnapshot(editedProject)

    expect(editedSnapshot.projectIdentity).not.toBe(snapshot.projectIdentity)
  })
})
