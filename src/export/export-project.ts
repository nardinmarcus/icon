import type { ProjectDocument, Target } from '../model/types'
import type { DoctorIssue } from '../diagnostics/issues'
import {
  createDeliveryCompiler,
  type DeliveryAttemptOptions,
  type DeliveryCompilationAttempt,
  type DeliveryCompilerOverrides,
  type ExportPhase,
  type ExportResult,
  type WarningReviewDecision,
} from './delivery-compiler'

export type {
  DeliveryAttemptOptions,
  DeliveryCompilationAttempt,
  ExportPhase,
  ExportResult,
  WarningReviewDecision,
} from './delivery-compiler'

type ExportProjectOptions = Readonly<{
  signal?: AbortSignal
  onProgress?: (phase: ExportPhase, target?: Target) => void
  onIssues?: (issues: readonly DoctorIssue[]) => void
  reviewWarnings?: (warnings: readonly DoctorIssue[]) => Promise<WarningReviewDecision>
}>

export function createExportService(overrides: DeliveryCompilerOverrides = {}) {
  const compiler = createDeliveryCompiler(overrides)
  const createAttempt = (
    project: ProjectDocument,
    options: DeliveryAttemptOptions = {},
  ): Promise<DeliveryCompilationAttempt> => compiler.createAttempt(project, options)

  return Object.freeze({
    createAttempt,
    async exportProject(
      project: ProjectDocument,
      options: ExportProjectOptions = {},
    ): Promise<ExportResult> {
      const attempt = await createAttempt(project, {
        signal: options.signal,
        onProgress: options.onProgress,
        onIssues: options.onIssues,
      })
      await attempt.prepare()
      return attempt.finalize({ reviewWarnings: options.reviewWarnings })
    },
  })
}

export const exportService = createExportService()
