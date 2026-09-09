import { canonicalJson } from '../core/canonical-json'
import { IconError } from '../core/IconError'
import { sha256Hex, textBytes } from '../export/artifact'
import type { BackgroundRecipe, ForegroundRecipe, Target } from '../model/types'
import { fixtureCatalog } from '../platforms/fixtures'
import { formalMacosFixture } from '../platforms/macos/formal-fixture'
import { formalWindowsWin32Fixture } from '../platforms/windows-win32/formal-fixture'
import { isSupportedTarget } from '../platforms/supported-targets'

type ReportImageBackground = Readonly<{
  kind: 'image'
  assetSha256: string
  fit: 'cover' | 'contain'
  positionX: number
  positionY: number
}>

export type DoctorRecipeScope = Readonly<{
  target?: Target
  scope: string
  delivery: string
  enabled?: boolean
  shape?: string
  recipe: Readonly<{
    background: BackgroundRecipe | ReportImageBackground
    foreground: ForegroundRecipe
  }>
}>

export type DoctorConfirmationBinding = Readonly<{
  recipeHash: string
  target: Target
  fixtureHash: string
  ruleId: string
}>

type ClosedReport = Readonly<{
  schemaVersion: number
  status: string
  resolvedScopes: readonly DoctorRecipeScope[]
  fixtures: readonly Readonly<{
    target: string
    spec?: Readonly<{ id?: string; version?: string; hash?: string }>
  }>[]
  issues: readonly Readonly<{
    issueId?: string
    severity?: string
    target?: string
    ruleId?: string
    enforcement?: string
    fixture?: Readonly<{ id?: string; version?: string; hash?: string }>
    confirmation?: Readonly<{
      key?: string
      recipeHash?: string
      target?: string
      fixtureHash?: string
      ruleId?: string
      acknowledged?: boolean
    }>
  }>[]
}>

function reportBackground(background: BackgroundRecipe | ReportImageBackground): unknown {
  if (background.kind !== 'image') return background
  const assetSha256 = 'assetSha256' in background
    ? background.assetSha256
    : background.image.sha256
  return {
    kind: 'image',
    assetSha256,
    fit: background.fit,
    positionX: background.positionX,
    positionY: background.positionY,
  }
}

export async function doctorRecipeHashFromScopes(
  scopes: readonly DoctorRecipeScope[],
): Promise<string> {
  const projection = scopes.map((scope) => ({
    scope: scope.scope,
    delivery: scope.delivery,
    ...('enabled' in scope ? { enabled: scope.enabled } : {}),
    ...('shape' in scope ? { shape: scope.shape } : {}),
    recipe: {
      background: reportBackground(scope.recipe.background),
      foreground: scope.recipe.foreground,
    },
  }))
  return `sha256-${await sha256Hex(textBytes(canonicalJson(projection)))}`
}

export async function doctorConfirmationKey(
  binding: DoctorConfirmationBinding,
): Promise<string> {
  return `sha256-${await sha256Hex(textBytes(canonicalJson(binding)))}`
}

function fail(message: string): never {
  throw new IconError('doctor.report-confirmation-invalid', message)
}

export async function validateClosedDoctorReport(report: ClosedReport): Promise<void> {
  if (report.schemaVersion !== 7 || !Array.isArray(report.issues)) {
    fail('Doctor report schema or issue collection is invalid.')
  }
  const warnings = report.issues.filter((issue) => issue.severity === 'warning')
  const expectedStatus = warnings.length > 0 ? 'passed-with-warnings' : 'passed'
  if (report.status !== expectedStatus) fail('Doctor report status does not match its warning set.')
  if (report.issues.some((issue) => issue.severity !== 'warning' && issue.severity !== 'info')) {
    fail('A closed Doctor report can contain only Warning and Info issues.')
  }

  const issueIdentities = new Set<string>()
  const targetRecipeHashes = new Map<Target, string>()
  for (const issue of report.issues) {
    const target = issue.target
    if (!isSupportedTarget(target)) {
      fail('A closed Doctor issue must reference an enabled platform target.')
    }
    const issueIdentity = `${target}:${issue.ruleId ?? ''}`
    if (issue.issueId !== issueIdentity) {
      fail(`Doctor issue ID does not match its canonical identity: ${issueIdentity}.`)
    }
    if (issueIdentities.has(issueIdentity)) fail(`Doctor report repeats issue ${issueIdentity}.`)
    issueIdentities.add(issueIdentity)

    const bundle = target === 'macos'
      ? formalMacosFixture
      : target === 'windows-win32'
        ? formalWindowsWin32Fixture
        : fixtureCatalog.get(target)
    const fixture = report.fixtures.find((candidate) => candidate.target === target)
    if (
      !fixture?.spec
      || fixture.spec.id !== bundle.spec.fixtureId
      || fixture.spec.version !== bundle.spec.fixtureVersion
      || fixture.spec.hash !== bundle.spec.fixtureHash
      || issue.fixture?.id !== bundle.spec.fixtureId
      || issue.fixture.version !== bundle.spec.fixtureVersion
      || issue.fixture.hash !== bundle.spec.fixtureHash
    ) {
      fail(`Doctor issue fixture identity does not match current ${target} fixtures.`)
    }
    const rule = bundle.spec.rules.find((candidate) => candidate.ruleId === issue.ruleId)
    const expectedEnforcement = issue.severity === 'warning' ? 'doctor' : 'integration-doc'
    if (
      !rule
      || rule.severity !== issue.severity
      || rule.enforcement !== expectedEnforcement
      || issue.enforcement !== expectedEnforcement
    ) {
      fail(`Doctor issue rule is not a current ${expectedEnforcement} rule: ${issue.ruleId ?? 'unknown'}.`)
    }

    if (issue.severity === 'info') {
      if (issue.confirmation) fail('Doctor Info issues cannot contain warning confirmations.')
      continue
    }

    const confirmation = issue.confirmation
    if (!confirmation?.acknowledged) fail(`Doctor warning is not acknowledged: ${issue.ruleId}.`)
    let recipeHash = targetRecipeHashes.get(target)
    if (!recipeHash) {
      const targetScopes = report.resolvedScopes.filter((scope) => scope.target === target)
      if (targetScopes.length === 0) fail(`Doctor report has no resolved scopes for ${target}.`)
      recipeHash = await doctorRecipeHashFromScopes(targetScopes)
      targetRecipeHashes.set(target, recipeHash)
    }
    const binding = {
      recipeHash,
      target,
      fixtureHash: bundle.spec.fixtureHash,
      ruleId: rule.ruleId,
    } as const
    const key = await doctorConfirmationKey(binding)
    if (
      confirmation.recipeHash !== binding.recipeHash
      || confirmation.target !== binding.target
      || confirmation.fixtureHash !== binding.fixtureHash
      || confirmation.ruleId !== binding.ruleId
      || confirmation.key !== key
    ) {
      fail(`Doctor warning confirmation is stale or forged: ${issue.ruleId}.`)
    }
  }
}
