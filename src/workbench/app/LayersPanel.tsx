import styles from './LayersPanel.module.css'
import type { ProjectDocument, SharedRecipe } from '../../model/types'
import type { RecipeIntentState } from '../target-recipe-editor'
import { foregroundEffectDefinition } from './recipe-catalog'
import type { Translator, WorkbenchTranslator } from './translators'

type LayersPanelProps = Readonly<{
  activeScopeName: string
  activeTargetName: string
  compareBaseline: ProjectDocument | undefined
  handleLayersNavigation: (destination: 'source' | 'foreground' | 'background') => void
  layersBackgroundState: RecipeIntentState
  layersForegroundState: RecipeIntentState
  layersRecipe: SharedRecipe
  t: Translator
  wt: WorkbenchTranslator
}>

export function LayersPanel({
  activeScopeName,
  activeTargetName,
  compareBaseline,
  handleLayersNavigation,
  layersBackgroundState,
  layersForegroundState,
  layersRecipe,
  t,
  wt,
}: LayersPanelProps) {
  return (
    <section
      id="layers-summary"
      className={styles.layersSummary}
      role="region"
      aria-label={wt('preview.layersLabel', { target: activeTargetName, scope: activeScopeName })}
    >
      <div className={styles.layersSummaryHeading}>
        <div>
          <strong>{compareBaseline ? wt('preview.layersCurrent') : ''}{activeTargetName} / {activeScopeName}</strong>
          <span>{wt('preview.layersSummary')}</span>
        </div>
        <p>{wt('preview.layersIntro')}</p>
      </div>
      <ol className={styles.layersList}>
        <li>
          <div>
            <strong>{wt('foreground.heading')}</strong>
            <span className={styles.layersState}>
              {layersForegroundState === 'Customized' ? wt('preview.layersCustomized') : wt('targets.shared')}
            </span>
            <p>{wt('preview.layersForeground', { effect: foregroundEffectDefinition(layersRecipe.foreground.effect).label })}</p>
          </div>
          <button type="button" onClick={() => handleLayersNavigation('foreground')}>{wt('preview.goForeground')}</button>
        </li>
        <li>
          <div>
            <strong>{t('source.heading')}</strong>
            <span className={styles.layersState}>{wt('targets.shared')}</span>
            <p>{wt('preview.layersSource')}</p>
          </div>
          <button type="button" onClick={() => handleLayersNavigation('source')}>{wt('preview.goSource')}</button>
        </li>
        <li>
          <div>
            <strong>{wt('background.heading')}</strong>
            <span className={styles.layersState}>
              {layersBackgroundState === 'Customized' ? wt('preview.layersCustomized') : wt('targets.shared')}
            </span>
            <p>{wt('preview.layersBackground', { kind: layersRecipe.background.kind === 'solid' ? wt('background.solid') : layersRecipe.background.kind === 'linear-gradient' ? wt('background.linear') : wt('background.image') })}</p>
          </div>
          <button type="button" onClick={() => handleLayersNavigation('background')}>{wt('preview.goBackground')}</button>
        </li>
      </ol>
    </section>
  )
}
