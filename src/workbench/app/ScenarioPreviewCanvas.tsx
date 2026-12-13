import { useEffect, useRef } from 'react'
import styles from './ScenarioPreviewCanvas.module.css'
import type { ProjectDocument } from '../../model/types'
import type { ScenarioGalleryItem } from '../../presentation/scenario-gallery'
import { renderPreviewCanvas } from './preview-canvas'

// Tiles show the icon at about 64 CSS px; match the display density instead of a fixed large raster.
function scenarioRenderSize(): number {
  return Math.min(128, Math.max(64, Math.round(64 * (window.devicePixelRatio || 1))))
}

export function ScenarioPreviewCanvas({
  project,
  scenario,
}: Readonly<{
  project: ProjectDocument | undefined
  scenario: ScenarioGalleryItem
}>) {
  const reference = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = reference.current
    if (!canvas) return
    if (!project) {
      canvas.width = 0
      canvas.height = 0
      return
    }
    let frame = window.requestAnimationFrame(() => {
      try {
        renderPreviewCanvas(canvas, project, scenario.target, scenario.scope, scenarioRenderSize())
      } catch {
        canvas.width = 0
        canvas.height = 0
      }
    })
    return () => {
      window.cancelAnimationFrame(frame)
      frame = 0
    }
  }, [project, scenario])

  return (
    <span className={styles.scenarioPreview} aria-hidden="true" data-scenario={scenario.id}>
      <canvas
        ref={reference}
        aria-hidden="true"
        data-scenario-preview={scenario.id}
      />
    </span>
  )
}
