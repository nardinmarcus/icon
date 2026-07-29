import { IconError } from '../core/IconError'
import { artifactArchivePath, isPlatformArtifact, type StagedArtifactNode } from '../export/artifact'
import {
  doctorArtifactProjectionFromManifest,
  verifyDeliveryManifestRevision,
  type DeliveryManifestRevision,
  type DoctorArtifactProjection,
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
import type { TargetDeliveryPlan } from '../platforms/delivery-plan'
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
  scope: 'adaptive' | 'monochrome' | 'legacy' | 'play-store' | 'any' | 'dark' | 'tinted' | 'regular' | 'maskable'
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
  deliveryManifest?: DeliveryManifestRevision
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
  nodes: readonly StagedArtifactNode[],
  plans: readonly TargetDeliveryPlan[],
  issues: readonly DoctorIssue[],
  deliveryManifest?: DeliveryManifestRevision,
): Promise<DoctorReport> {
  const androidPlan = plans.find((plan) => plan.target === 'android')
  if (!androidPlan || androidPlan.target !== 'android') throw new Error('Doctor requires an Android delivery plan.')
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

  const stagedArtifacts: readonly DoctorArtifactProjection[] = [...nodes]
    .sort((left, right) => artifactArchivePath(left).localeCompare(artifactArchivePath(right)))
    .map((node) => ({
      target: isPlatformArtifact(node) ? node.target : node.scope,
      path: node.relativePath,
      mediaType: node.mediaType,
      byteLength: node.byteLength,
      sha256: node.sha256,
      sourceRuleIds: node.sourceRuleIds,
    }))
  let artifacts = stagedArtifacts
  if (deliveryManifest) {
    await verifyDeliveryManifestRevision(deliveryManifest)
    if (!deliveryManifest.isFinal) {
      throw new IconError('doctor.manifest-final', 'Doctor can close only a final Delivery Manifest revision.')
    }
    const manifestArtifacts = doctorArtifactProjectionFromManifest(deliveryManifest)
    const sortedManifestArtifacts = [...manifestArtifacts].sort((left, right) => {
      const leftPath = left.target === 'export' ? left.path : `${left.target}/${left.path}`
      const rightPath = right.target === 'export' ? right.path : `${right.target}/${right.path}`
      return leftPath.localeCompare(rightPath)
    })
    if (JSON.stringify(sortedManifestArtifacts) !== JSON.stringify(stagedArtifacts)) {
      throw new IconError(
        'doctor.manifest-projection',
        'Doctor Artifact projection differs from the final Delivery Manifest.',
      )
    }
    artifacts = manifestArtifacts
  }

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
    ...(deliveryManifest ? { deliveryManifest } : {}),
  }
  await validateClosedDoctorReport(report)
  return report
}
