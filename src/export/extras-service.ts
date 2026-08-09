import type { ProjectDocument } from '../model/types'
import {
  createExtrasCompiler,
  type ExtrasBundle,
  type ExtrasCompilationAttempt,
  type ExtrasRequest,
} from './extras-compiler'

export type ExtrasServiceCompiler = Readonly<{
  createAttempt(
    project: ProjectDocument,
    request: ExtrasRequest,
    options?: Readonly<{ signal?: AbortSignal }>,
  ): Promise<ExtrasCompilationAttempt>
}>

type ActiveRun = {
  readonly controller: AbortController
  attempt?: ExtrasCompilationAttempt
  cancelled: boolean
  attemptCancelled: boolean
  reason?: unknown
}

function abortError(reason: unknown, fallback: string): DOMException {
  return new DOMException(typeof reason === 'string' ? reason : fallback, 'AbortError')
}

function requestFromSizeDraft(sizeDraft: string): ExtrasRequest {
  const tokens = sizeDraft.trim() === '' ? [] : sizeDraft.trim().split(/[\s,]+/)
  return {
    outputs: tokens.map((token) => {
      const size = Number(token)
      return { format: 'png', width: size, height: size }
    }),
  }
}

export function createExtrasService(
  compiler: ExtrasServiceCompiler = createExtrasCompiler(),
): Readonly<{
  start(project: ProjectDocument, sizeDraft: string): Promise<ExtrasBundle>
  cancel(reason?: unknown): void
}> {
  let current: ActiveRun | undefined

  const cancelAttempt = (run: ActiveRun) => {
    if (!run.attempt || run.attemptCancelled) return
    run.attemptCancelled = true
    run.attempt.cancel(run.reason)
  }

  const cancelRun = (run: ActiveRun, reason: unknown) => {
    if (run.cancelled) return
    run.cancelled = true
    run.reason = reason
    run.controller.abort(reason)
    cancelAttempt(run)
    if (current === run) current = undefined
  }

  return Object.freeze({
    async start(project, sizeDraft) {
      if (current) cancelRun(current, 'extras-service-superseded')
      const run: ActiveRun = {
        controller: new AbortController(),
        cancelled: false,
        attemptCancelled: false,
      }
      current = run

      try {
        run.attempt = await compiler.createAttempt(
          project,
          requestFromSizeDraft(sizeDraft),
          { signal: run.controller.signal },
        )
        if (run.cancelled || current !== run) {
          cancelAttempt(run)
          throw abortError(run.reason, 'Extras compilation was superseded.')
        }
        const bundle = await run.attempt.compile()
        if (run.cancelled || current !== run) {
          throw abortError(run.reason, 'Extras compilation was superseded.')
        }
        return bundle
      } catch (error) {
        if (run.cancelled || current !== run) {
          throw abortError(run.reason, 'Extras compilation was cancelled.')
        }
        throw error
      } finally {
        if (current === run) current = undefined
      }
    },
    cancel(reason = 'extras-service-cancelled') {
      if (current) cancelRun(current, reason)
    },
  })
}
