import { describe, expect, it } from 'vitest'
import { createDefaultProject, snapshotProject } from '../model/project'
import { resolveTargetDeliveryPlan } from '../platforms/delivery-plan'
import { importPathOnlySvg } from '../import/svg'
import { acknowledgeDoctorWarnings, evaluateDoctorIssues } from './issues'
import {
  doctorConfirmationKey,
  doctorRecipeHashFromScopes,
  validateClosedDoctorReport,
} from './confirmation'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M1 1H9V9H1Z"/></svg>'

describe('Doctor confirmation binding', () => {
  it('hashes only the canonical target scope projection and exact binding fields', async () => {
    const source = await importPathOnlySvg({ name: 'Scope.svg', text: svg, byteLength: svg.length })
    const base = createDefaultProject(source)
    const project = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        foreground: { ...base.recipe.foreground, scale: 1.2 },
      },
    })
    const plan = resolveTargetDeliveryPlan(project, 'android')
    const first = await doctorRecipeHashFromScopes(plan.scopes)
    const second = await doctorRecipeHashFromScopes(plan.scopes)
    expect(first).toMatch(/^sha256-[0-9a-f]{64}$/)
    expect(second).toBe(first)
    await expect(doctorConfirmationKey({
      recipeHash: first,
      target: 'android',
      fixtureHash: plan.fixtures.spec.fixtureHash,
      ruleId: 'android.launcher.adaptive.safe-zone',
    })).resolves.toMatch(/^sha256-[0-9a-f]{64}$/)
  })

  it('rejects a forged key or recipe hash even when every binding field is self-consistent', async () => {
    const source = await importPathOnlySvg({ name: 'Warning.svg', text: svg, byteLength: svg.length })
    const base = createDefaultProject(source)
    const project = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        foreground: { ...base.recipe.foreground, scale: 1.2 },
      },
    })
    const plans = (['android', 'ios', 'web'] as const).map((target) => resolveTargetDeliveryPlan(project, target))
    const evaluated = await evaluateDoctorIssues(project, [], plans)
    const warnings = evaluated.filter((issue) => issue.severity === 'warning')
    const issues = acknowledgeDoctorWarnings(
      evaluated,
      warnings.flatMap((issue) => issue.confirmation ? [issue.confirmation.key] : []),
    )
    const report = {
      schemaVersion: 7,
      status: warnings.length > 0 ? 'passed-with-warnings' : 'passed',
      resolvedScopes: plans.flatMap((plan) => plan.scopes.map((scope) => ({ target: plan.target, ...scope }))),
      fixtures: plans.map((plan) => ({
        target: plan.target,
        spec: {
          id: plan.fixtures.spec.fixtureId,
          version: plan.fixtures.spec.fixtureVersion,
          hash: plan.fixtures.spec.fixtureHash,
        },
      })),
      issues,
    } as const
    await expect(validateClosedDoctorReport(report)).resolves.toBeUndefined()
    if (warnings.length === 0) throw new Error('Expected the square fixture to trigger at least one warning.')
    const forged = {
      ...report,
      issues: report.issues.map((issue) => issue.severity === 'warning' && issue.confirmation
        ? {
            ...issue,
            confirmation: {
              ...issue.confirmation,
              key: `sha256-${'d'.repeat(64)}`,
              recipeHash: `sha256-${'e'.repeat(64)}`,
            },
          }
        : issue),
    }
    await expect(validateClosedDoctorReport(forged)).rejects.toThrow('stale or forged')

    const warning = report.issues.find((issue) => issue.severity === 'warning')
    if (!warning) throw new Error('Expected a warning for duplicate identity validation.')
    const duplicateLogicalWarning = {
      ...report,
      issues: [
        ...report.issues,
        { ...warning, issueId: `${warning.issueId}:forged-duplicate` },
      ],
    }
    await expect(validateClosedDoctorReport(duplicateLogicalWarning)).rejects.toThrow('canonical identity')
  })
})
