import type { ProjectDocument } from '../model/types'
import {
  type ExtrasBundle,
  type ExtrasCompilationAttempt,
  type ExtrasCompileProgress,
  type ExtrasRequest,
} from './extras-compiler'
import { createExtrasWorkerCompilerClient } from './extras-worker-client'

export type ExtrasServiceCompiler = Readonly<{
  createAttempt(
    project: ProjectDocument,
    request: ExtrasRequest,
    options?: Readonly<{ signal?: AbortSignal; onProgress?: (progress: ExtrasCompileProgress) => void }>,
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

export type ExtrasServiceFormat = 'png' | 'webp' | 'svg'

const RASTER_FORMATS: readonly Exclude<ExtrasServiceFormat, 'svg'>[] = Object.freeze(['png', 'webp'])

function requestFromDraft(sizeDraft: string, formats: readonly ExtrasServiceFormat[]): ExtrasRequest {
  const tokens = sizeDraft.trim() === '' ? [] : sizeDraft.trim().split(/[\s,]+/)
  const rasterFormats = RASTER_FORMATS.filter((format) => formats.includes(format))
  return {
    outputs: tokens.flatMap((token) => {
      const size = Number(token)
      return rasterFormats.map((format) => ({ format, width: size, height: size }))
    }),
    svg: formats.includes('svg'),
  }
}

export function createExtrasService(
  compiler: ExtrasServiceCompiler = createExtrasWorkerCompilerClient(),
): Readonly<{
  start(
    project: ProjectDocument,
    sizeDraft: string,
    formats?: readonly ExtrasServiceFormat[],
    options?: Readonly<{ onProgress?: (progress: ExtrasCompileProgress) => void }>,
  ): Promise<ExtrasBundle>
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
    async start(project, sizeDraft, formats = ['png'], options) {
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
          requestFromDraft(sizeDraft, formats),
          { signal: run.controller.signal, onProgress: options?.onProgress },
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
