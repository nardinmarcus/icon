import { IconError } from '../core/IconError'
import { decodeCanonicalRgbaPng } from '../export/png'
import { isPlatformArtifact, type ArtifactNode } from '../export/artifact'
import {
  resolveFinalDeliveryManifestArtifacts,
  type DeliveryManifestArtifactReader,
  type DeliveryManifestRevision,
} from '../export/delivery-manifest'
import type { ForegroundRecipe, ProjectDocument, Target } from '../model/types'
import type { TargetDeliveryPlan } from '../platforms/delivery-plan'
import type { PlatformSpecDocument } from '../platforms/fixtures'
import { isSupportedTarget } from '../platforms/supported-targets'
import { renderForegroundPng } from '../render/raster'
import { doctorConfirmationKey, doctorRecipeHashFromScopes } from './confirmation'

export const doctorIssueSchemaVersion = 1 as const

export type DoctorSeverity = 'error' | 'warning' | 'info'
export type DoctorTarget = Target | 'export'

export type DoctorIssue = Readonly<{
  schemaVersion: typeof doctorIssueSchemaVersion
  issueId: string
  severity: DoctorSeverity
  target: DoctorTarget
  ruleId: string
  classification: 'deterministic' | 'heuristic'
  enforcement: 'validator' | 'doctor' | 'integration-doc' | 'export'
  title: string
  summary: string
  appliesTo: readonly string[]
  affectedArtifacts: readonly Readonly<{
    artifactId: string
    path: string
  }>[]
  sourceDetails: readonly Readonly<{
    sourceId: string
    title: string
    sourceUrl: string
    locator: string
    documentVersion: string
    checkedAt: string
  }>[]
  nextAction: string
  fixture?: Readonly<{
    id: string
    version: string
    hash: string
  }>
  confirmation?: Readonly<{
    key: string
    recipeHash: string
    target: Target
    fixtureHash: string
    ruleId: string
    acknowledged: boolean
  }>
}>

type FixtureRule = PlatformSpecDocument['rules'][number]
type DiagnosticRule = Extract<FixtureRule, { enforcement: 'doctor' | 'integration-doc' }>

function framingExceedsSafeZone(foreground: ForegroundRecipe): boolean {
  const extent = foreground.scale * (1 - foreground.padding * 2)
  return Math.abs(foreground.positionX) + extent > 1
    || Math.abs(foreground.positionY) + extent > 1
}

function nodeFor(nodes: readonly ArtifactNode[], target: Target, artifactId: string): ArtifactNode | undefined {
  return nodes.find((node) => node.target === target && node.artifactId === artifactId)
}

function pngHasTransparency(node: ArtifactNode | undefined): boolean {
  if (!node) return false
  const { rgba } = decodeCanonicalRgbaPng(node.bytes)
  for (let index = 3; index < rgba.length; index += 4) {
    if (rgba[index] < 255) return true
  }
  return false
}

function pngHasTransparentCorner(node: ArtifactNode | undefined): boolean {
  if (!node) return false
  const { width, height, rgba } = decodeCanonicalRgbaPng(node.bytes)
  return [
    3,
    (width - 1) * 4 + 3,
    ((height - 1) * width) * 4 + 3,
    (width * height - 1) * 4 + 3,
  ].some((offset) => rgba[offset] < 255)
}

function webMaskableForegroundExceedsSafeZone(
  plan: Extract<TargetDeliveryPlan, { target: 'web' }>,
): boolean {
  const spec = plan.fixtures.spec
  if (spec.platform !== 'web') throw new Error('Expected Web fixture.')
  const safeZone = spec.spec.maskableSafeZone
  const definition = plan.definitions.find((candidate) => candidate.artifactId === 'web-icon-192-maskable')
  const size = definition?.widthPx
  if (!size || size !== definition.heightPx) {
    throw new IconError(
      'doctor.web-maskable-definition-invalid',
      'The current Web maskable artifact definition must have equal positive dimensions.',
    )
  }
  const safeZoneDiameter = safeZone.radiusOfMinimumDimensionRatio * 2
  const rendered = decodeCanonicalRgbaPng(renderForegroundPng(plan.renderProjects.maskable, {
    size,
    safeZoneRatio: safeZoneDiameter,
  }))
  const radius = Math.min(rendered.width, rendered.height) * safeZone.radiusOfMinimumDimensionRatio
  const centerX = rendered.width * safeZone.centerXRatio
  const centerY = rendered.height * safeZone.centerYRatio
  const radiusSquared = radius * radius
  for (let y = 0; y < rendered.height; y += 1) {
    for (let x = 0; x < rendered.width; x += 1) {
      const alpha = rendered.rgba[(y * rendered.width + x) * 4 + 3]
      if (alpha === 0) continue
      const deltaX = x + 0.5 - centerX
      const deltaY = y + 0.5 - centerY
      if (deltaX * deltaX + deltaY * deltaY > radiusSquared) return true
    }
  }
  return false
}

function warningApplies(
  rule: Extract<DiagnosticRule, { enforcement: 'doctor' }>,
  plan: TargetDeliveryPlan,
  nodes: readonly ArtifactNode[],
): boolean {
  switch (rule.ruleId) {
    case 'android.launcher.adaptive.safe-zone':
      return plan.target === 'android' && (
        framingExceedsSafeZone(plan.renderProjects.base.recipe.foreground)
        || framingExceedsSafeZone(plan.renderProjects.monochrome.recipe.foreground)
      )
    case 'android.play.icon.no-pre-mask':
      return plan.target === 'android'
        && pngHasTransparentCorner(nodeFor(nodes, 'android', 'android-play-store-icon'))
    case 'android.play.icon.no-outer-shadow':
      return plan.target === 'android'
        && ['drop-shadow', 'cast-shadow'].includes(plan.renderProjects.playStore.recipe.foreground.effect)
    case 'web.maskable.safe-zone':
      return plan.target === 'web'
        && nodeFor(nodes, 'web', 'web-icon-192-maskable') !== undefined
        && webMaskableForegroundExceedsSafeZone(plan)
    case 'web.maskable.transparency':
      return plan.target === 'web' && ['web-icon-192-maskable', 'web-icon-512-maskable']
        .some((artifactId) => pngHasTransparency(nodeFor(nodes, 'web', artifactId)))
    default:
      throw new IconError('doctor.rule-unsupported', `Doctor rule has no evaluator: ${rule.ruleId}.`, {
        target: plan.target,
        ruleId: rule.ruleId,
      })
  }
}

function sourceDetails(rule: FixtureRule, plan: TargetDeliveryPlan): DoctorIssue['sourceDetails'] {
  return Object.freeze(rule.sourceIds.map((sourceId) => {
    const source = plan.fixtures.spec.sources.find((candidate) => candidate.sourceId === sourceId)
    if (!source) throw new IconError('doctor.source-missing', `Doctor rule references an unknown source: ${sourceId}.`)
    return Object.freeze({
      sourceId,
      title: source.title,
      sourceUrl: source.sourceUrl,
      locator: source.locator,
      documentVersion: source.documentVersion,
      checkedAt: source.checkedAt,
    })
  }))
}

function affectedArtifacts(
  ruleId: string,
  target: Target,
  nodes: readonly ArtifactNode[],
): DoctorIssue['affectedArtifacts'] {
  return Object.freeze(nodes
    .filter((node) => node.target === target && node.sourceRuleIds.includes(ruleId))
    .map((node) => Object.freeze({ artifactId: node.artifactId, path: node.relativePath })))
}

async function issueForRule(
  rule: DiagnosticRule,
  plan: TargetDeliveryPlan,
  nodes: readonly ArtifactNode[],
  targetRecipeHash: string,
): Promise<DoctorIssue> {
  const confirmation = rule.severity === 'warning'
    ? Object.freeze({
        key: await doctorConfirmationKey({
          recipeHash: targetRecipeHash,
          target: plan.target,
          fixtureHash: plan.fixtures.spec.fixtureHash,
          ruleId: rule.ruleId,
        }),
        recipeHash: targetRecipeHash,
        target: plan.target,
        fixtureHash: plan.fixtures.spec.fixtureHash,
        ruleId: rule.ruleId,
        acknowledged: false,
      })
    : undefined

  return Object.freeze({
    schemaVersion: doctorIssueSchemaVersion,
    issueId: `${plan.target}:${rule.ruleId}`,
    severity: rule.severity,
    target: plan.target,
    ruleId: rule.ruleId,
    classification: rule.classification,
    enforcement: rule.enforcement,
    title: rule.presentation.title,
    summary: rule.summary,
    appliesTo: Object.freeze([...rule.appliesTo]),
    affectedArtifacts: affectedArtifacts(rule.ruleId, plan.target, nodes),
    sourceDetails: sourceDetails(rule, plan),
    nextAction: rule.presentation.nextAction,
    fixture: Object.freeze({
      id: plan.fixtures.spec.fixtureId,
      version: plan.fixtures.spec.fixtureVersion,
      hash: plan.fixtures.spec.fixtureHash,
    }),
    ...(confirmation ? { confirmation } : {}),
  })
}

export async function evaluateDoctorIssues(
  project: ProjectDocument,
  nodes: readonly ArtifactNode[],
  plans: readonly TargetDeliveryPlan[],
): Promise<readonly DoctorIssue[]> {
  const issues: DoctorIssue[] = []
  for (const plan of plans) {
    if (!project.enabledTargets.includes(plan.target)) continue
    const targetRecipeHash = await doctorRecipeHashFromScopes(plan.scopes)
    for (const rule of plan.fixtures.spec.rules) {
      if (rule.enforcement !== 'doctor' && rule.enforcement !== 'integration-doc') continue
      if (!plan.definitions.some((definition) => definition.sourceRuleIds.includes(rule.ruleId))) continue
      if (rule.enforcement === 'doctor' && !warningApplies(rule, plan, nodes)) continue
      issues.push(await issueForRule(rule, plan, nodes, targetRecipeHash))
    }
  }
  return Object.freeze(issues)
}

export async function evaluateManifestDoctorIssues(
  project: ProjectDocument,
  manifest: DeliveryManifestRevision,
  readArtifact: DeliveryManifestArtifactReader,
  plans: readonly TargetDeliveryPlan[],
): Promise<readonly DoctorIssue[]> {
  const nodes = await resolveFinalDeliveryManifestArtifacts(manifest, readArtifact)
  return evaluateDoctorIssues(project, nodes.filter(isPlatformArtifact), plans)
}

export function acknowledgeDoctorWarnings(
  issues: readonly DoctorIssue[],
  confirmationKeys: readonly string[],
): readonly DoctorIssue[] {
  const expected = issues.flatMap((issue) => issue.severity === 'warning' && issue.confirmation
    ? [issue.confirmation.key]
    : [])
  const provided = new Set(confirmationKeys)
  if (
    provided.size !== confirmationKeys.length
    || provided.size !== expected.length
    || expected.some((key) => !provided.has(key))
  ) {
    throw new IconError(
      'doctor.warning-confirmation-invalid',
      'Warning confirmations do not match the current immutable ExportAttempt.',
    )
  }
  return Object.freeze(issues.map((issue) => issue.confirmation
    ? Object.freeze({
        ...issue,
        confirmation: Object.freeze({ ...issue.confirmation, acknowledged: true }),
      })
    : issue))
}

export type DoctorErrorContext = Readonly<{
  stage?: 'validate' | 'render' | 'review' | 'report' | 'package' | 'verify'
  target?: Target
  plans?: readonly TargetDeliveryPlan[]
}>

const genericExportSummary = 'The export attempt failed before a fixture-backed validation issue was available.'
const genericExportNextAction = 'Review the failed export stage, correct the project or environment, then retry the export.'
const exportStages = new Set<NonNullable<DoctorErrorContext['stage']>>([
  'validate',
  'render',
  'review',
  'report',
  'package',
  'verify',
])

function targetFrom(value: unknown): Target | undefined {
  return isSupportedTarget(value) ? value : undefined
}

function stageFrom(value: unknown): DoctorErrorContext['stage'] {
  return typeof value === 'string' && exportStages.has(value as NonNullable<DoctorErrorContext['stage']>)
    ? value as NonNullable<DoctorErrorContext['stage']>
    : undefined
}

function safeRuleId(value: unknown): string | undefined {
  return typeof value === 'string' && /^[a-z0-9.-]+$/.test(value) ? value : undefined
}

function isDoctorIssue(value: unknown): value is DoctorIssue {
  if (!value || typeof value !== 'object') return false
  const issue = value as Partial<DoctorIssue>
  return issue.schemaVersion === doctorIssueSchemaVersion
    && typeof issue.issueId === 'string'
    && (issue.severity === 'error' || issue.severity === 'warning' || issue.severity === 'info')
    && (isSupportedTarget(issue.target) || issue.target === 'export')
    && typeof issue.ruleId === 'string'
    && (issue.classification === 'deterministic' || issue.classification === 'heuristic')
    && (issue.enforcement === 'validator'
      || issue.enforcement === 'doctor'
      || issue.enforcement === 'integration-doc'
      || issue.enforcement === 'export')
    && typeof issue.title === 'string'
    && typeof issue.summary === 'string'
    && Array.isArray(issue.appliesTo)
    && Array.isArray(issue.affectedArtifacts)
    && Array.isArray(issue.sourceDetails)
    && typeof issue.nextAction === 'string'
}

function resolvedArtifactDetails(
  plan: TargetDeliveryPlan,
  details: Readonly<Record<string, unknown>> | undefined,
): DoctorIssue['affectedArtifacts'] {
  const artifactId = typeof details?.artifactId === 'string' ? details.artifactId : undefined
  const path = typeof details?.path === 'string' ? details.path : undefined
  if (!artifactId && !path) return Object.freeze([])
  const candidates = plan.definitions.flatMap((definition) => (
    definition.variants?.map((variant) => ({ artifactId: definition.artifactId, path: variant.path }))
    ?? (definition.pathTemplate.includes('{')
      ? []
      : [{ artifactId: definition.artifactId, path: definition.pathTemplate }])
  ))
  return Object.freeze(candidates
    .filter((candidate) => (!artifactId || candidate.artifactId === artifactId) && (!path || candidate.path === path))
    .map((candidate) => Object.freeze(candidate)))
}

function fixtureValidatorIssue(
  ruleId: string,
  target: Target | undefined,
  details: Readonly<Record<string, unknown>> | undefined,
  plans: readonly TargetDeliveryPlan[] | undefined,
): DoctorIssue | undefined {
  const plan = plans?.find((candidate) => (!target || candidate.target === target)
    && candidate.fixtures.spec.rules.some((rule) => rule.ruleId === ruleId && rule.enforcement === 'validator'))
  const rule = plan?.fixtures.spec.rules.find((candidate) => (
    candidate.ruleId === ruleId && candidate.enforcement === 'validator'
  ))
  if (!plan || !rule) return undefined
  return Object.freeze({
    schemaVersion: doctorIssueSchemaVersion,
    issueId: `${plan.target}:${rule.ruleId}`,
    severity: 'error',
    target: plan.target,
    ruleId: rule.ruleId,
    classification: rule.classification,
    enforcement: rule.enforcement,
    title: `${plan.target.toUpperCase()} fixture validation failed`,
    summary: rule.summary,
    appliesTo: Object.freeze([...rule.appliesTo]),
    affectedArtifacts: resolvedArtifactDetails(plan, details),
    sourceDetails: sourceDetails(rule, plan),
    nextAction: `Review the affected generated ${plan.target} artifact against ${rule.ruleId}, correct it, then retry the export.`,
    fixture: Object.freeze({
      id: plan.fixtures.spec.fixtureId,
      version: plan.fixtures.spec.fixtureVersion,
      hash: plan.fixtures.spec.fixtureHash,
    }),
  })
}

export function doctorIssueFromError(caught: unknown, context: DoctorErrorContext = {}): DoctorIssue {
  const source = caught instanceof IconError ? caught : undefined
  const details = source?.details
  if (isDoctorIssue(details?.doctorIssue)) return details.doctorIssue
  const target = context.target ?? targetFrom(details?.target)
  const ruleId = safeRuleId(details?.ruleId) ?? safeRuleId(source?.code) ?? 'export.unknown-failure'
  const fixtureIssue = fixtureValidatorIssue(ruleId, target, details, context.plans)
  if (fixtureIssue) return fixtureIssue
  const stage = context.stage ?? stageFrom(details?.stage) ?? 'export'
  return Object.freeze({
    schemaVersion: doctorIssueSchemaVersion,
    issueId: `${target ?? 'export'}:${ruleId}`,
    severity: 'error',
    target: target ?? 'export',
    ruleId,
    classification: 'deterministic',
    enforcement: 'export',
    title: 'Export failed',
    summary: genericExportSummary,
    appliesTo: Object.freeze([stage]),
    affectedArtifacts: Object.freeze([]),
    sourceDetails: Object.freeze([]),
    nextAction: genericExportNextAction,
  })
}

export function serializeDoctorDiagnostics(
  state: string,
  issues: readonly DoctorIssue[],
): string {
  const counts = {
    error: issues.filter((issue) => issue.severity === 'error').length,
    warning: issues.filter((issue) => issue.severity === 'warning').length,
    info: issues.filter((issue) => issue.severity === 'info').length,
  }
  return `${JSON.stringify({
    schemaVersion: doctorIssueSchemaVersion,
    state,
    counts,
    issues: issues.map((issue) => {
      const genericExport = issue.enforcement === 'export'
      const safeExportStages = issue.appliesTo.filter((value) => value === 'export' || stageFrom(value) !== undefined)
      return {
        issueId: issue.issueId,
        severity: issue.severity,
        target: issue.target,
        ruleId: issue.ruleId,
        classification: issue.classification,
        enforcement: issue.enforcement,
        title: genericExport ? 'Export failed' : issue.title,
        summary: genericExport ? genericExportSummary : issue.summary,
        appliesTo: genericExport ? (safeExportStages.length > 0 ? safeExportStages : ['export']) : issue.appliesTo,
        affectedArtifacts: genericExport ? [] : issue.affectedArtifacts,
        sourceDetails: genericExport ? [] : issue.sourceDetails,
        nextAction: genericExport ? genericExportNextAction : issue.nextAction,
        fixture: genericExport ? undefined : issue.fixture,
        ...(issue.confirmation
          ? {
              confirmation: {
                target: issue.confirmation.target,
                fixtureHash: issue.confirmation.fixtureHash,
                ruleId: issue.confirmation.ruleId,
                acknowledged: issue.confirmation.acknowledged,
              },
            }
          : {}),
      }
    }),
  }, null, 2)}\n`
}
