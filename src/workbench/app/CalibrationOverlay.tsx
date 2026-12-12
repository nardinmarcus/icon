import styles from './CalibrationOverlay.module.css'
import { androidAdaptiveSpec, webMaskableSafeZone } from './platform-fixtures'
import type { WorkbenchTranslator } from './translators'

type CalibrationOverlayProps = Readonly<{
  calibrationGuideContext: 'android-adaptive' | 'web-maskable' | undefined
  calibrationGuidesVisible: boolean
  wt: WorkbenchTranslator
}>

export function CalibrationOverlay({
  calibrationGuideContext,
  calibrationGuidesVisible,
  wt,
}: CalibrationOverlayProps) {
  return (
    <>
      {calibrationGuidesVisible && calibrationGuideContext === 'android-adaptive' ? (
        <div className={styles.calibrationOverlay} role="group" aria-label={wt('preview.androidGuides')}>
          <span
            className={`${styles.calibrationShape} ${styles.androidMaskedViewport}`}
            role="img"
            aria-label={wt('preview.androidViewportGuide')}
            style={{
              width: `${androidAdaptiveSpec.maskedViewportDp / androidAdaptiveSpec.layerCanvasDp * 100}%`,
              height: `${androidAdaptiveSpec.maskedViewportDp / androidAdaptiveSpec.layerCanvasDp * 100}%`,
            }}
          />
          <span
            className={`${styles.calibrationShape} ${styles.androidSafeZone}`}
            role="img"
            aria-label={wt('preview.androidSafeGuide')}
            style={{
              width: `${androidAdaptiveSpec.guaranteedSafeZoneDp / androidAdaptiveSpec.layerCanvasDp * 100}%`,
              height: `${androidAdaptiveSpec.guaranteedSafeZoneDp / androidAdaptiveSpec.layerCanvasDp * 100}%`,
            }}
          />
        </div>
      ) : null}
      {calibrationGuidesVisible && calibrationGuideContext === 'web-maskable' ? (
        <div className={styles.calibrationOverlay} role="group" aria-label={wt('preview.webGuides')}>
          <span
            className={`${styles.calibrationShape} ${styles.webSafeZone}`}
            role="img"
            aria-label={wt('preview.webSafeGuide')}
            style={{
              left: `${webMaskableSafeZone.centerXRatio * 100}%`,
              top: `${webMaskableSafeZone.centerYRatio * 100}%`,
              width: `${webMaskableSafeZone.radiusOfMinimumDimensionRatio * 200}%`,
              height: `${webMaskableSafeZone.radiusOfMinimumDimensionRatio * 200}%`,
            }}
          />
        </div>
      ) : null}
    </>
  )
}
