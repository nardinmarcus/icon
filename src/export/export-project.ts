import { IconError } from '../core/IconError'
import { isolateProject } from '../model/project'
import type { ProjectDocument, Target } from '../model/types'
import { validateArtifactGraph } from '../diagnostics/validate-artifacts'
import { createDoctorReport, type DoctorReport } from '../diagnostics/report'
import {
  acknowledgeDoctorWarnings,
  doctorIssueFromError,
  evaluateDoctorIssues,
  type DoctorIssue,
} from '../diagnostics/issues'
import { androidAdapter } from '../platforms/android/adapter'
import { iosAdapter } from '../platforms/ios/adapter'
import { webAdapter } from '../platforms/web/adapter'
import { fixtureCatalog } from '../platforms/fixtures'
import type { FixtureIntegrityResult } from '../platforms/fixtures'
import { resolveTargetDeliveryPlan, type TargetDeliveryPlan } from '../platforms/delivery-plan'
import {
  isSupportedTarget,
  orderSupportedTargets,
  supportedTargetRegistry,
  supportedTargets,
} from '../platforms/supported-targets'
import { verifyForegroundEffectsFixture } from '../render/effects'
import { sourceExampleCatalog } from '../source-examples/catalog'
import {
  artifactArchivePath,
  isPlatformArtifact,
  sha256Hex,
  textBytes,
  type PlatformAdapter,
  type StagedArtifactNode,
} from './artifact'
import { createSourceLicenseArtifacts } from './source-license-artifacts'
import { packageZip, unpackZip } from './zip'

export type ExportPhase = 'render' | 'validate' | 'review' | 'report' | 'package' | 'verify' | 'complete'

export type WarningReviewDecision = Readonly<
  | { kind: 'confirm'; confirmationKeys: readonly string[] }
  | { kind: 'cancel' }
>

export type ExportResult = Readonly<{
  filename: string
  bytes: Uint8Array
  report: DoctorReport
}>

type ExportDependencies = Readonly<{
  adapters: readonly PlatformAdapter[]
  validate: typeof validateArtifactGraph
  package: typeof packageZip
  unpack: typeof unpackZip
  verifyFixtures: (project: ProjectDocument) => Promise<readonly FixtureIntegrityResult[]>
  diagnose: typeof evaluateDoctorIssues
}>

async function verifyActiveSourceExample(project: ProjectDocument): Promise<readonly FixtureIntegrityResult[]> {
  const origin = project.sourceOrigin
  if (origin.kind !== 'sample') return []
  const currentFixture = sourceExampleCatalog.fixture
  if (
    origin.registryId !== currentFixture.fixtureId
    || origin.registryVersion !== currentFixture.fixtureVersion
    || origin.registryHash !== currentFixture.fixtureHash
  ) {
    // Historical samples keep using their embedded project asset; current registry drift is non-blocking.
    return []
  }
  const integrity = await sourceExampleCatalog.verifyIntegrity()
  const sample = sourceExampleCatalog.list().find((candidate) => candidate.id === origin.sampleId)
  const identityMatches = Boolean(
    sample
    && sample.name === origin.sampleName
    && sample.normalizedSha256 === origin.assetSha256
    && sample.license === origin.license,
  )
  return [{
    fixtureId: integrity.fixtureId,
    expectedHash: integrity.expectedHash,
    actualHash: integrity.actualHash,
    valid: integrity.valid && identityMatches,
  }]
}

const defaultAdapterByTarget: Readonly<Record<Target, PlatformAdapter>> = Object.freeze({
  android: androidAdapter,
  ios: iosAdapter,
  web: webAdapter,
})

const defaults: ExportDependencies = {
  adapters: supportedTargets.map((target) => defaultAdapterByTarget[target.id]),
  validate: validateArtifactGraph,
  package: packageZip,
  unpack: unpackZip,
  verifyFixtures: async (project) => [
    ...(await fixtureCatalog.verifyIntegrity()),
    await verifyForegroundEffectsFixture(),
    ...(await verifyActiveSourceExample(project)),
  ],
  diagnose: evaluateDoctorIssues,
}

type DiagnosticStage = Exclude<ExportPhase, 'complete'>

function nextActionFor(stage: DiagnosticStage): string {
  if (stage === 'render') return 'Review the source and target recipe, then retry the export.'
  if (stage === 'validate') return 'Review the reported rule and fix the blocking artifact or fixture mismatch.'
  return 'Retry the export; if the failure repeats, copy diagnostics before changing the project.'
}

function diagnosticError(
  caught: unknown,
  stage: DiagnosticStage,
  target?: Target,
  plans?: readonly TargetDeliveryPlan[],
): Error {
  if (caught instanceof DOMException && caught.name === 'AbortError') return caught
  const source = caught instanceof IconError ? caught : undefined
  const details = source?.details ?? {}
  const detailsTarget = details.target
  const resolvedTarget = target ?? (isSupportedTarget(detailsTarget) ? detailsTarget : undefined)
  const code = source?.code ?? `export.${stage}-failed`
  const ruleId = typeof details.ruleId === 'string' ? details.ruleId : code
  const message = caught instanceof Error ? caught.message : 'Unknown export failure.'
  const scope = resolvedTarget ? `${resolvedTarget} · ${stage}` : stage
  const doctorIssue = doctorIssueFromError(caught, { stage, target: resolvedTarget, plans })
  return new IconError(code, `[${scope}] ${message}`, {
    ...details,
    ...(resolvedTarget ? { target: resolvedTarget } : {}),
    stage,
    ruleId,
    nextAction: nextActionFor(stage),
    doctorIssue,
  })
}

async function runStage<T>(
  stage: DiagnosticStage,
  target: Target | undefined,
  plans: readonly TargetDeliveryPlan[],
  operation: () => T | Promise<T>,
): Promise<T> {
  try {
    return await operation()
  } catch (caught) {
    throw diagnosticError(caught, stage, target, plans)
  }
}

function safeFilename(name: string): string {
  const normalized = name
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  return `${normalized || 'icon-project'}.zip`
}

function checkAbort(signal?: AbortSignal): void {
  signal?.throwIfAborted()
}

async function waitForReview<T>(review: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return review
  signal.throwIfAborted()
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new DOMException('Export cancelled.', 'AbortError'))
    signal.addEventListener('abort', onAbort, { once: true })
    review.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (caught) => {
        signal.removeEventListener('abort', onAbort)
        reject(caught)
      },
    )
  })
}

async function verifyPackage(
  bytes: Uint8Array,
  nodes: readonly StagedArtifactNode[],
  report: DoctorReport,
  unpack: typeof unpackZip,
): Promise<void> {
  const entries = unpack(bytes)
  const expectedPaths = [...nodes.map(artifactArchivePath), 'icon-doctor.json'].sort()
  const actualPaths = Object.keys(entries).sort()
  if (JSON.stringify(actualPaths) !== JSON.stringify(expectedPaths)) {
    throw new IconError('zip.entry-set', 'ZIP entry set does not match the staged artifact graph.')
  }
  for (const node of nodes) {
    const archivePath = artifactArchivePath(node)
    const bytes = entries[archivePath]
    if (bytes.byteLength !== node.byteLength || (await sha256Hex(bytes)) !== node.sha256) {
      throw new IconError('zip.artifact-integrity', `ZIP artifact changed: ${archivePath}.`)
    }
  }
  const packagedReport = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json'])) as DoctorReport
  if (JSON.stringify(packagedReport) !== JSON.stringify(report)) {
    throw new IconError('zip.report-integrity', 'Packaged Doctor report differs from the validated report.')
  }
}

export function createExportService(overrides: Partial<ExportDependencies> = {}) {
  const dependencies = { ...defaults, ...overrides }
  return Object.freeze({
    async exportProject(
      project: ProjectDocument,
      options: Readonly<{
        signal?: AbortSignal
        onProgress?: (phase: ExportPhase, target?: Target) => void
        onIssues?: (issues: readonly DoctorIssue[]) => void
        reviewWarnings?: (warnings: readonly DoctorIssue[]) => Promise<WarningReviewDecision>
      }> = {},
    ): Promise<ExportResult> {
      checkAbort(options.signal)
      const snapshot = isolateProject(project)
      const unsupportedTarget = snapshot.enabledTargets.find((target) => !isSupportedTarget(target))
      if (unsupportedTarget) {
        const definition = supportedTargetRegistry.find((target) => target.id === unsupportedTarget)
        throw new IconError(
          'export.target-unsupported',
          `${definition?.name ?? unsupportedTarget} is governed but does not have a complete Supported Target delivery contract.`,
          { target: unsupportedTarget, status: definition?.status ?? 'unknown' },
        )
      }
      const enabledTargets = orderSupportedTargets(snapshot.enabledTargets.filter(isSupportedTarget))
      const deliveryPlans: readonly TargetDeliveryPlan[] = supportedTargets.map((target) => (
        resolveTargetDeliveryPlan(snapshot, target.id)
      ))
      options.onProgress?.('validate')
      await runStage('validate', undefined, deliveryPlans, async () => {
        const results = await dependencies.verifyFixtures(snapshot)
        const invalid = results.filter((result) => !result.valid)
        if (invalid.length > 0) {
          throw new IconError('fixture.integrity', 'One or more platform fixtures failed their current content hash.', {
            fixtureIds: invalid.map((result) => result.fixtureId),
          })
        }
      })
      const staged: StagedArtifactNode[] = []
      for (const target of enabledTargets) {
        checkAbort(options.signal)
        options.onProgress?.('render', target)
        const adapter = dependencies.adapters.find((candidate) => candidate.target === target)
        if (!adapter) throw new IconError('export.adapter-missing', `No adapter is registered for ${target}.`)
        const deliveryPlan = deliveryPlans.find((candidate) => candidate.target === target)
        if (!deliveryPlan) throw new IconError('export.delivery-plan-missing', `No delivery plan is available for ${target}.`)
        staged.push(...(await runStage(
          'render',
          target,
          deliveryPlans,
          () => adapter.render(deliveryPlan, options.signal),
        )))
      }
      staged.push(...(await runStage(
        'render',
        undefined,
        deliveryPlans,
        () => createSourceLicenseArtifacts(snapshot),
      )))

      checkAbort(options.signal)
      options.onProgress?.('validate')
      await runStage(
        'validate',
        undefined,
        deliveryPlans,
        () => dependencies.validate(snapshot, staged, deliveryPlans),
      )

      checkAbort(options.signal)
      options.onProgress?.('review')
      let issues = await runStage(
        'review',
        undefined,
        deliveryPlans,
        () => dependencies.diagnose(snapshot, staged.filter(isPlatformArtifact), deliveryPlans),
      )
      await runStage('review', undefined, deliveryPlans, () => options.onIssues?.(issues))
      const warnings = issues.filter((issue) => issue.severity === 'warning')
      if (warnings.length > 0) {
        if (!options.reviewWarnings) {
          throw diagnosticError(
            new IconError(
              'doctor.warning-confirmation-required',
              'The current ExportAttempt has warnings that require explicit review.',
            ),
            'review',
            undefined,
            deliveryPlans,
          )
        }
        const decision = await runStage('review', undefined, deliveryPlans, () => waitForReview(
          options.reviewWarnings?.(Object.freeze(warnings)) ?? Promise.resolve({ kind: 'cancel' as const }),
          options.signal,
        ))
        if (decision.kind === 'cancel') throw new DOMException('Export cancelled during warning review.', 'AbortError')
        issues = await runStage('review', undefined, deliveryPlans, () => (
          acknowledgeDoctorWarnings(issues, decision.confirmationKeys)
        ))
        await runStage('review', undefined, deliveryPlans, () => options.onIssues?.(issues))
      }

      checkAbort(options.signal)
      options.onProgress?.('report')
      const report = await runStage(
        'report',
        undefined,
        deliveryPlans,
        () => createDoctorReport(snapshot, staged, deliveryPlans, issues),
      )
      const reportBytes = textBytes(`${JSON.stringify(report, null, 2)}\n`)

      checkAbort(options.signal)
      options.onProgress?.('package')
      const entries = Object.fromEntries([
        ...staged.map((node) => [artifactArchivePath(node), node.bytes] as const),
        ['icon-doctor.json', reportBytes] as const,
      ])
      const zip = await runStage('package', undefined, deliveryPlans, () => dependencies.package(entries))

      checkAbort(options.signal)
      options.onProgress?.('verify')
      await runStage(
        'verify',
        undefined,
        deliveryPlans,
        () => verifyPackage(zip, staged, report, dependencies.unpack),
      )
      checkAbort(options.signal)
      options.onProgress?.('complete')
      return Object.freeze({ filename: safeFilename(snapshot.name), bytes: zip, report })
    },
  })
}

export const exportService = createExportService()
