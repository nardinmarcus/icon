import type { ProjectDocument, Target } from '../../model/types'
import type { TargetScope } from '../target-recipe-editor'
import type { WorkbenchError } from './workbench-types'
import type { useSingleColumnLayout } from './responsive-layout'
import { performanceMetricNames, recordPerformanceMeasure } from '../../performance/metrics'
import { renderPreviewCanvas } from './preview-canvas'
import { type Dispatch, type RefObject, type SetStateAction, useEffect } from 'react'
import { workbenchMessage } from '../../presentation/workbench-messages'

type UsePreviewCanvasRenderDeps = Readonly<{
  activeScope: TargetScope
  activeTarget: Target
  baselineCanvasRef: RefObject<HTMLCanvasElement | null>
  canvasRef: RefObject<HTMLCanvasElement | null>
  compareBaseline: ProjectDocument | undefined
  ladderRefs: RefObject<Array<HTMLCanvasElement | null>>
  pendingImportPerformanceRef: RefObject<number | undefined>
  pendingPreviewPerformanceRef: RefObject<number | undefined>
  project: ProjectDocument | undefined
  setError: Dispatch<SetStateAction<WorkbenchError | undefined>>
  singleColumnLayout: ReturnType<typeof useSingleColumnLayout>['singleColumn']
}>

export function usePreviewCanvasRender({
  activeScope,
  activeTarget,
  baselineCanvasRef,
  canvasRef,
  compareBaseline,
  ladderRefs,
  pendingImportPerformanceRef,
  pendingPreviewPerformanceRef,
  project,
  setError,
  singleColumnLayout,
}: UsePreviewCanvasRenderDeps) {
  useEffect(() => {
    if (!project || !canvasRef.current) return
    let active = true
    let settleFrame: number | undefined
    let measureFrame: number | undefined
    const renderFrame = window.requestAnimationFrame(() => {
      try {
        if (!active || !canvasRef.current) return
        renderPreviewCanvas(canvasRef.current, project, activeTarget, activeScope)
        if (compareBaseline && baselineCanvasRef.current) {
          renderPreviewCanvas(baselineCanvasRef.current, compareBaseline, activeTarget, activeScope)
        }
        ladderRefs.current.forEach((ladderCanvas, index) => {
          if (!ladderCanvas || compareBaseline) return
          renderPreviewCanvas(ladderCanvas, project, activeTarget, activeScope, [48, 32, 16][index])
        })
        const importStartedAt = pendingImportPerformanceRef.current
        const previewStartedAt = pendingPreviewPerformanceRef.current
        if (importStartedAt === undefined && previewStartedAt === undefined) return
        settleFrame = window.requestAnimationFrame(() => {
          measureFrame = window.requestAnimationFrame(() => {
            if (!active) return
            if (importStartedAt !== undefined && pendingImportPerformanceRef.current === importStartedAt) {
              pendingImportPerformanceRef.current = undefined
              recordPerformanceMeasure(performanceMetricNames.pathOnlyImport, importStartedAt)
            }
            if (previewStartedAt !== undefined && pendingPreviewPerformanceRef.current === previewStartedAt) {
              pendingPreviewPerformanceRef.current = undefined
              recordPerformanceMeasure(performanceMetricNames.previewResponse, previewStartedAt)
            }
          })
        })
      } catch {
        queueMicrotask(() => {
          if (!active) return
          setError((current) => current
            ?? { surface: 'preview', message: workbenchMessage('error.previewRender') })
        })
      }
    })
    return () => {
      active = false
      if (renderFrame !== undefined) window.cancelAnimationFrame(renderFrame)
      if (settleFrame !== undefined) window.cancelAnimationFrame(settleFrame)
      if (measureFrame !== undefined) window.cancelAnimationFrame(measureFrame)
    }
  }, [activeScope, activeTarget, compareBaseline, project, singleColumnLayout, baselineCanvasRef, canvasRef, ladderRefs, pendingImportPerformanceRef, pendingPreviewPerformanceRef, setError])
}
