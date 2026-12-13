import type { ReactNode, RefObject } from 'react'
import sharedStyles from '../../App.module.css'
import styles from './SceneFrame.module.css'
import type { ScenarioGalleryId } from '../../presentation/scenario-gallery'
import { CalibrationOverlay } from './CalibrationOverlay'
import type { PreviewScene } from './preview-scenes'
import type { Translator, WorkbenchTranslator } from './translators'
import type { WorkbenchError } from './workbench-types'

type SceneFrameProps = Readonly<{
  activeScenarioId: ScenarioGalleryId | undefined
  calibrationGuideContext: 'android-adaptive' | 'web-maskable' | undefined
  calibrationGuidesVisible: boolean
  calibrationLegendNode?: ReactNode
  surfaceOverlay?: ReactNode
  canvasLabel: string
  error: WorkbenchError | undefined
  includeGuidance: boolean
  previewScene: PreviewScene
  reference: RefObject<HTMLCanvasElement | null>
  t: Translator
  testId: string
  wt: WorkbenchTranslator
}>

export function SceneFrame({
  activeScenarioId,
  calibrationGuideContext,
  calibrationGuidesVisible,
  calibrationLegendNode,
  surfaceOverlay,
  canvasLabel,
  error,
  includeGuidance,
  previewScene,
  reference,
  t,
  testId,
  wt,
}: SceneFrameProps) {
  return (
    <div
      className={`${styles.sceneFrame} ${previewScene === 'home-screen' ? styles.homeScreenScene : styles.canvasScene}`}
      data-testid={testId}
      data-scenario={activeScenarioId}
    >
      {previewScene === 'home-screen' ? (
        <div className={styles.homeScreenContext} aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => <span key={index} />)}
        </div>
      ) : null}
      <div className={styles.previewSurface}>
        <canvas
          ref={reference}
          className={sharedStyles.previewCanvas}
          role="img"
          aria-label={canvasLabel}
          aria-describedby={error?.surface === 'preview' ? 'preview-error' : undefined}
        />
        <CalibrationOverlay
          calibrationGuideContext={calibrationGuideContext}
          calibrationGuidesVisible={calibrationGuidesVisible}
          wt={wt}
        />
        {surfaceOverlay}
      </div>
      {calibrationLegendNode}
      {includeGuidance ? previewScene === 'home-screen' ? (
        <p
          className={styles.homeScreenGuidance}
          role="note"
          aria-label={t('preview.guidance.home')}
        >
          {t('preview.guidance.home')}
        </p>
      ) : (
        <p
          className={styles.canvasPrecision}
          role="note"
          aria-label={t('preview.guidance.canvas')}
        >
          {t('preview.guidance.canvas')}
        </p>
      ) : null}
    </div>
  )
}
