import styles from './CalibrationLegend.module.css'
import type { WorkbenchTranslator } from './translators'

type CalibrationLegendProps = Readonly<{
  calibrationGuideContext: "android-adaptive" | "web-maskable" | undefined
  calibrationGuidesVisible: boolean
  wt: WorkbenchTranslator
}>

export function CalibrationLegend({
  calibrationGuideContext,
  calibrationGuidesVisible,
  wt,
}: CalibrationLegendProps) {
  return calibrationGuidesVisible && calibrationGuideContext === 'android-adaptive' ? (
    <div className={styles.calibrationLegend} role="note" aria-label={wt('preview.androidLegend')}>
      <span>{wt('preview.androidLegendContext')}</span>
      <span><i className={styles.solidKey} />{wt('preview.androidLegendViewport')}</span>
      <span><i className={styles.dashedKey} />{wt('preview.androidLegendSafe')}</span>
      <span>{wt('preview.androidLegendCaveat')}</span>
    </div>
  ) : calibrationGuidesVisible && calibrationGuideContext === 'web-maskable' ? (
    <div className={styles.calibrationLegend} role="note" aria-label={wt('preview.webLegend')}>
      <span>{wt('preview.webLegendContext')}</span>
      <span><i className={styles.dashedKey} />{wt('preview.webLegendSafe')}</span>
      <span>{wt('preview.webLegendCaveat')}</span>
    </div>
  ) : null
}
