import { describe, expect, it } from 'vitest'
import { sha256Hex, type ArtifactNode } from '../export/artifact'
import {
  createDeliveryManifestRevision,
  createDeliveryProjectIdentity,
} from '../export/delivery-manifest'
import { importPathOnlySvg } from '../import/svg'
import { createDefaultProject, snapshotProject } from '../model/project'
import type { ProjectDocument } from '../model/types'
import { resolveTargetDeliveryPlan, type TargetDeliveryPlan } from '../platforms/delivery-plan'
import { acknowledgeDoctorWarnings, evaluateDoctorIssues } from './issues'
import { createDoctorReport } from './report'
import { APP_VERSION } from '../version'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>'

async function finalManifest(
  project: ProjectDocument,
  plans: readonly TargetDeliveryPlan[],
  identityProject: ProjectDocument = project,
) {
  const nodes = await Promise.all(plans
    .filter((plan) => project.enabledTargets.includes(plan.target))
    .map(async (plan): Promise<ArtifactNode> => {
      const bytes = new TextEncoder().encode(`${plan.target}-doctor-report`)
      return {
        artifactId: `${plan.target}-doctor-report`,
        target: plan.target,
        relativePath: 'doctor-report.txt',
        mediaType: 'text/plain',
        bytes,
        byteLength: bytes.byteLength,
        sha256: await sha256Hex(bytes),
        sourceRuleIds: [`${plan.target}.doctor-report`],
        fixture: {
          specId: plan.fixtures.spec.fixtureId,
          specVersion: plan.fixtures.spec.fixtureVersion,
          specHash: plan.fixtures.spec.fixtureHash,
          contractId: plan.fixtures.artifacts.fixtureId,
          contractVersion: plan.fixtures.artifacts.fixtureVersion,
          contractHash: plan.fixtures.artifacts.fixtureHash,
          profile: plan.profile,
        },
      }
    }))
  return createDeliveryManifestRevision({
    attemptId: 'doctor-report-test-attempt',
    revision: 1,
    projectIdentity: await createDeliveryProjectIdentity(identityProject),
    dependencyIdentity: `sha256-${'b'.repeat(64)}`,
    project,
    isFinal: true,
    targets: nodes.map(({ target }) => ({ target, status: 'ready' as const })),
    nodes,
  })
}

describe('Doctor target override provenance', () => {
  it('rejects a final Manifest from another project snapshot or Enabled Target closure', async () => {
    const source = await importPathOnlySvg({ name: 'Authority.svg', text: svg, byteLength: svg.length })
    const project = snapshotProject(createDefaultProject(source))
    const plans = (['android', 'ios', 'web'] as const)
      .map((target) => resolveTargetDeliveryPlan(project, target))
    const issues = acknowledgeDoctorWarnings(
      await evaluateDoctorIssues(project, [], plans),
      [],
    )

    const manifest = await finalManifest(project, plans)
    const renamedProject = snapshotProject({ ...project, name: 'Different project snapshot' })
    await expect(createDoctorReport(renamedProject, manifest, plans, issues)).rejects.toMatchObject({
      code: 'doctor.manifest-project-identity',
    })

    const iosOnlyProject = snapshotProject({ ...project, enabledTargets: ['ios'] })
    const wrongTargetClosure = await finalManifest(project, plans, iosOnlyProject)
    await expect(createDoctorReport(iosOnlyProject, wrongTargetClosure, plans, issues)).rejects.toMatchObject({
      code: 'doctor.manifest-target-closure',
    })
  })

  it('records resolved delivered and preview-only scopes without treating shared intent as target output', async () => {
    const source = await importPathOnlySvg({ name: 'Report.svg', text: svg, byteLength: svg.length })
    const base = createDefaultProject(source)
    const project = snapshotProject({
      ...base,
      overrides: {
        android: {
          recipe: { foreground: { effect: 'drop-shadow' } },
          subconfigs: {
            monochrome: { recipe: { foreground: { positionX: 0.2 } } },
            legacy: { shape: 'circle', recipe: { foreground: { scale: 0.7 } } },
          },
        },
        ios: {
          appearances: {
            dark: { enabled: false, recipe: { foreground: { positionY: 0.3 } } },
          },
        },
        web: {
          subconfigs: {
            maskable: {
              recipe: {
                background: { kind: 'solid', color: { red: 4, green: 5, blue: 6, alpha: 255 } },
              },
            },
          },
        },
      },
    })

    const plans = (['android', 'ios', 'web'] as const)
      .map((target) => resolveTargetDeliveryPlan(project, target))
    const evaluated = await evaluateDoctorIssues(project, [], plans)
    const keys = evaluated.flatMap((issue) => issue.confirmation ? [issue.confirmation.key] : [])
    const manifest = await finalManifest(project, plans)
    const report = await createDoctorReport(project, manifest, plans, acknowledgeDoctorWarnings(evaluated, keys))

    expect(report.schemaVersion).toBe(7)
    expect(report.appVersion).toBe(APP_VERSION)
    expect(report.deliveryManifest.identity).toBe(manifest.identity)
    expect(report.status).toBe('passed-with-warnings')
    expect(report.issues.map((issue) => issue.ruleId)).toEqual([
      'android.play.icon.no-outer-shadow',
      'ios.appicon.clear-system-derived',
      'web.integration.partial-manifest',
    ])
    expect(report.vectorEligibility.foreground).toBe('ineligible:foreground-effect')
    expect(report.effectRendering).toMatchObject({ foreground: 'none', androidForeground: 'drop-shadow' })
    expect(report.resolvedScopes.map(({ target, scope, delivery }) => ({ target, scope, delivery }))).toEqual([
      { target: 'android', scope: 'adaptive', delivery: 'mvp' },
      { target: 'android', scope: 'monochrome', delivery: 'mvp' },
      { target: 'android', scope: 'legacy', delivery: 'mvp' },
      { target: 'android', scope: 'play-store', delivery: 'mvp' },
      { target: 'ios', scope: 'any', delivery: 'mvp' },
      { target: 'ios', scope: 'dark', delivery: 'preview-only' },
      { target: 'web', scope: 'regular', delivery: 'mvp' },
      { target: 'web', scope: 'maskable', delivery: 'mvp' },
    ])
    expect(report.fixtures.map(({ target, profile }) => ({ target, profile }))).toEqual([
      { target: 'android', profile: 'mvp' },
      { target: 'ios', profile: 'mvp' },
      { target: 'web', profile: 'mvp' },
    ])
    expect(report.resolvedScopes.find(({ scope }) => scope === 'monochrome')?.overrideFields).toEqual([
      'android.recipe.foreground.effect',
      'android.subconfigs.monochrome.recipe.foreground.positionX',
    ])
    expect(report.resolvedScopes.find(({ scope }) => scope === 'legacy')).toMatchObject({
      shape: 'circle',
      overrideFields: [
        'android.recipe.foreground.effect',
        'android.subconfigs.legacy.shape',
        'android.subconfigs.legacy.recipe.foreground.scale',
      ],
    })
    expect(report.resolvedScopes.find(({ scope }) => scope === 'dark')).toMatchObject({
      enabled: false,
      overrideFields: [
        'ios.appearances.dark.enabled',
        'ios.appearances.dark.recipe.foreground.positionY',
      ],
    })
  })

  it('rejects unconfirmed warnings and records only exact same-attempt confirmations', async () => {
    const source = await importPathOnlySvg({ name: 'Warning.svg', text: svg, byteLength: svg.length })
    const base = createDefaultProject(source)
    const project = snapshotProject({
      ...base,
      recipe: {
        ...base.recipe,
        foreground: { ...base.recipe.foreground, effect: 'drop-shadow' },
      },
    })
    const plans = (['android', 'ios', 'web'] as const)
      .map((target) => resolveTargetDeliveryPlan(project, target))
    const issues = await evaluateDoctorIssues(project, [], plans)
    const manifest = await finalManifest(project, plans)
    await expect(createDoctorReport(project, manifest, plans, issues)).rejects.toThrow('not acknowledged')
    const keys = issues.flatMap((issue) => issue.confirmation ? [issue.confirmation.key] : [])
    const acknowledged = acknowledgeDoctorWarnings(issues, keys)
    const report = await createDoctorReport(project, manifest, plans, acknowledged)

    expect(report.status).toBe('passed-with-warnings')
    expect(report.issues.find((issue) => issue.severity === 'warning')?.confirmation?.acknowledged).toBe(true)
    expect(report.issues.filter((issue) => issue.severity === 'info')).toHaveLength(2)

    const forged = acknowledged.map((issue) => issue.severity === 'warning' && issue.confirmation
      ? {
          ...issue,
          confirmation: { ...issue.confirmation, key: `sha256-${'d'.repeat(64)}` },
        }
      : issue)
    await expect(createDoctorReport(project, manifest, plans, forged)).rejects.toThrow('stale or forged')
  })
})
