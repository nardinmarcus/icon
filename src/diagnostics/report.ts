import { IconError } from '../core/IconError'
import {
  createDeliveryProjectIdentity,
  doctorArtifactProjectionFromManifest,
  verifyDeliveryManifestRevision,
  type DeliveryManifestRevision,
} from '../export/delivery-manifest'
import type {
  AndroidLegacyShape,
  BackgroundRecipe,
  ForegroundRecipe,
  ProjectDocument,
  SharedRecipe,
  Target,
} from '../model/types'
import type { DeliveryProfile } from '../platforms/delivery-profile'
import { resolveTargetDeliveryPlan, type TargetDeliveryPlan } from '../platforms/delivery-plan'
import { isSupportedTarget, orderSupportedTargets } from '../platforms/supported-targets'
import type { AndroidVectorEligibility } from '../platforms/android/eligibility'
import { foregroundEffectsFixture } from '../render/effects'
import { APP_VERSION } from '../version'
import type { DoctorIssue } from './issues'
import { validateClosedDoctorReport } from './confirmation'

type ReportBackground = Readonly<
  | Exclude<BackgroundRecipe, { kind: 'image' }>
  | {
      kind: 'image'
      assetSha256: string
      fit: 'cover' | 'contain'
      positionX: number
      positionY: number
    }
>

export type ResolvedScopeReport = Readonly<{
  target: Target
  scope: 'adaptive' | 'monochrome' | 'legacy' | 'play-store' | 'any' | 'dark' | 'tinted' | 'regular' | 'maskable' | 'appicon' | 'win32-application-icon'
  delivery: DeliveryProfile | 'preview-only'
  enabled?: boolean
  shape?: AndroidLegacyShape
  overrideFields: readonly string[]
  recipe: Readonly<{
    background: ReportBackground
    foreground: ForegroundRecipe
  }>
}>

export type DoctorReport = Readonly<{
  schemaVersion: 7
  exportedAt: string
  appVersion: string
  rendererVersion: string
  project: Readonly<{
    name: string
    schemaVersion: number
    sourceSha256: string
    sourceOrigin: ProjectDocument['sourceOrigin']
    text?: Readonly<{
      intent: Extract<ProjectDocument['source'], { kind: 'text' }>['intent']
      compilation: Extract<ProjectDocument['source'], { kind: 'text' }>['compilation']
      canonicalAssetSha256: string
    }>
    catalog?: Readonly<{
      intent: Extract<ProjectDocument['source'], { kind: 'catalog' }>['intent']
      provenance: Extract<ProjectDocument['source'], { kind: 'catalog' }>['provenance']
      canonicalAssetSha256: string
    }>
  }>
  status: 'passed' | 'passed-with-warnings'
  issues: readonly DoctorIssue[]
  vectorEligibility: AndroidVectorEligibility
  effectRendering: Readonly<{
    foreground: ProjectDocument['recipe']['foreground']['effect']
    androidForeground: ProjectDocument['recipe']['foreground']['effect']
    monochrome: 'none'
    monochromePolicy: 'shared-effects-excluded'
  }>
  resolvedScopes: readonly ResolvedScopeReport[]
  renderingFixtures: readonly Readonly<{
    id: string
    version: string
    hash: string
  }>[]
  fixtures: readonly Readonly<{
    target: string
    profile: DeliveryProfile
    spec: Readonly<{ id: string; version: string; hash: string; checkedAt: string; sources: readonly string[] }>
    contract: Readonly<{ id: string; version: string; hash: string; checkedAt: string }>
  }>[]
  artifacts: readonly Readonly<{
    target: string
    path: string
    mediaType: string
    byteLength: number
    sha256: string
    sourceRuleIds: readonly string[]
  }>[]
  deliveryManifest: DeliveryManifestRevision
}>

function reportBackground(background: BackgroundRecipe): ReportBackground {
  return background.kind === 'image'
    ? {
        kind: 'image',
        assetSha256: background.image.sha256,
        fit: background.fit,
        positionX: background.positionX,
        positionY: background.positionY,
      }
    : background
}

function reportRecipe(recipe: SharedRecipe): ResolvedScopeReport['recipe'] {
  return {
    background: reportBackground(recipe.background),
    foreground: recipe.foreground,
  }
}

function resolvedScopes(
  project: ProjectDocument,
  plans: readonly TargetDeliveryPlan[],
): readonly ResolvedScopeReport[] {
  return plans
    .filter((plan) => project.enabledTargets.includes(plan.target))
    .flatMap((plan) => plan.scopes.map((scope) => ({
      target: plan.target,
      scope: scope.scope,
      delivery: scope.delivery,
      ...('enabled' in scope ? { enabled: scope.enabled } : {}),
      ...('shape' in scope ? { shape: scope.shape } : {}),
      overrideFields: scope.overrideFields,
      recipe: reportRecipe(scope.recipe),
    })))
}

export async function createDoctorReport(
  project: ProjectDocument,
  deliveryManifest: DeliveryManifestRevision,
  plans: readonly TargetDeliveryPlan[],
  issues: readonly DoctorIssue[],
): Promise<DoctorReport> {
  const enabledAndroidPlan = plans.find((plan) => plan.target === 'android')
  const androidPlan = enabledAndroidPlan?.target === 'android'
    ? enabledAndroidPlan
    : resolveTargetDeliveryPlan(project, 'android')
  const androidRecipe = androidPlan.renderProjects.base.recipe
  const vectorEligibility = androidPlan.vectorEligibility
  const fixtures = plans
    .filter((plan) => project.enabledTargets.includes(plan.target))
    .map((plan) => {
      const bundle = plan.fixtures
      return {
        target: plan.target,
        profile: plan.profile,
        spec: {
          id: bundle.spec.fixtureId,
          version: bundle.spec.fixtureVersion,
          hash: bundle.spec.fixtureHash,
          checkedAt: bundle.spec.checkedAt,
          sources: bundle.spec.sources.map((source) => source.sourceUrl),
        },
        contract: {
          id: bundle.artifacts.fixtureId,
          version: bundle.artifacts.fixtureVersion,
          hash: bundle.artifacts.fixtureHash,
          checkedAt: bundle.artifacts.checkedAt,
        },
      }
    })

  await verifyDeliveryManifestRevision(deliveryManifest)
  if (!deliveryManifest.isFinal) {
    throw new IconError('doctor.manifest-final', 'Doctor can close only a final Delivery Manifest revision.')
  }
  if (deliveryManifest.projectIdentity !== await createDeliveryProjectIdentity(project)) {
    throw new IconError(
      'doctor.manifest-project-identity',
      'Doctor project snapshot disagrees with the final Delivery Manifest.',
    )
  }
  const projectTargets = orderSupportedTargets(project.enabledTargets.filter(isSupportedTarget))
  const manifestTargets = deliveryManifest.targets.map(({ target }) => target)
  if (
    projectTargets.length !== project.enabledTargets.length
    || JSON.stringify(manifestTargets) !== JSON.stringify(projectTargets)
  ) {
    throw new IconError(
      'doctor.manifest-target-closure',
      'Doctor Enabled Targets disagree with the final Delivery Manifest.',
    )
  }
  const artifacts = doctorArtifactProjectionFromManifest(deliveryManifest)

  const report: DoctorReport = {
    schemaVersion: 7,
    exportedAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    rendererVersion: 'mvp-raster-vector-v5',
    project: {
      name: project.name,
      schemaVersion: project.schemaVersion,
      sourceSha256: project.source.sha256,
      sourceOrigin: project.sourceOrigin,
      ...(project.source.kind === 'text'
        ? {
            text: {
              intent: project.source.intent,
              compilation: project.source.compilation,
              canonicalAssetSha256: project.source.canonicalAsset.sha256,
            },
          }
        : {}),
      ...(project.source.kind === 'catalog'
        ? {
            catalog: {
              intent: project.source.intent,
              provenance: project.source.provenance,
              canonicalAssetSha256: project.source.canonicalAsset.sha256,
            },
          }
        : {}),
    },
    status: issues.some((issue) => issue.severity === 'warning') ? 'passed-with-warnings' : 'passed',
    issues: Object.freeze([...issues]),
    vectorEligibility,
    effectRendering: {
      foreground: project.recipe.foreground.effect,
      androidForeground: androidRecipe.foreground.effect,
      monochrome: 'none',
      monochromePolicy: 'shared-effects-excluded',
    },
    resolvedScopes: resolvedScopes(project, plans),
    renderingFixtures: [{
      id: foregroundEffectsFixture.fixtureId,
      version: foregroundEffectsFixture.fixtureVersion,
      hash: foregroundEffectsFixture.fixtureHash,
    }],
    fixtures,
    artifacts,
    deliveryManifest,
  }
  await validateClosedDoctorReport(report)
  return report
}
