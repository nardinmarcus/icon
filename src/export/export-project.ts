import type { ProjectDocument, Target } from '../model/types'
import type { DoctorIssue } from '../diagnostics/issues'
import {
  createDeliveryCompiler,
  type DeliveryCompilerOverrides,
  type ExportPhase,
  type ExportResult,
  type WarningReviewDecision,
} from './delivery-compiler'

export type { ExportPhase, ExportResult, WarningReviewDecision } from './delivery-compiler'

type ExportProjectOptions = Readonly<{
  signal?: AbortSignal
  onProgress?: (phase: ExportPhase, target?: Target) => void
  onIssues?: (issues: readonly DoctorIssue[]) => void
  reviewWarnings?: (warnings: readonly DoctorIssue[]) => Promise<WarningReviewDecision>
}>

export function createExportService(overrides: DeliveryCompilerOverrides = {}) {
  const compiler = createDeliveryCompiler(overrides)
  return Object.freeze({
    async exportProject(
      project: ProjectDocument,
      options: ExportProjectOptions = {},
    ): Promise<ExportResult> {
      const attempt = await compiler.createAttempt(project, {
        signal: options.signal,
        onProgress: options.onProgress,
        onIssues: options.onIssues,
      })
      return attempt.finalize({ reviewWarnings: options.reviewWarnings })
    },
  })
}

export const exportService = createExportService()
