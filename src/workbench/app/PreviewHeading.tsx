import type { Dispatch, KeyboardEvent, RefObject, SetStateAction } from 'react'
import sharedStyles from '../../App.module.css'
import styles from './PreviewHeading.module.css'
import type { Target, ProjectDocument } from '../../model/types'
import { supportedTargets } from '../../platforms/supported-targets'
import type { TextDraftSnapshot } from '../../source-text/draft'
import type { WorkbenchCommand } from '../command-registry'
import type { TargetScope } from '../target-recipe-editor'
import { previewScenes, type PreviewScene } from './preview-scenes'
import type { Translator, WorkbenchTranslator } from './translators'

type PreviewHeadingProps = Readonly<{
  activatePreviewScene: (scene: PreviewScene, focus?: boolean) => void
  activeSceneName: string
  activeScope: TargetScope
  activeTarget: Target
  busy: boolean
  calibrationGuideContext: 'android-adaptive' | 'web-maskable' | undefined
  calibrationGuidesVisible: boolean
  compareAvailable: boolean
  compareBaseline: ProjectDocument | undefined
  compareButtonRef: RefObject<HTMLButtonElement | null>
  compareExitButtonRef: RefObject<HTMLButtonElement | null>
  compareMatchesCurrent: boolean
  dispatchWorkbenchCommand: (command: WorkbenchCommand, invocation: 'visible' | 'shortcut', eventTarget: EventTarget | null, startedAt?: number) => boolean
  displayTargetScopeLabel: (scope: TargetScope) => string
  handlePreviewSceneKeyDown: (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => void
  layersAvailable: boolean
  layersOpen: boolean
  previewContextRef: RefObject<HTMLSpanElement | null>
  previewScene: PreviewScene
  previewSceneRefs: RefObject<Record<PreviewScene, HTMLButtonElement | null>>
  project: ProjectDocument | undefined
  selectingExampleId: string | undefined
  setCalibrationGuidesVisible: Dispatch<SetStateAction<boolean>>
  setLayersOpen: Dispatch<SetStateAction<boolean>>
  sourceImporting: boolean
  t: Translator
  textCompilation: TextDraftSnapshot['compilation']
  wt: WorkbenchTranslator
}>

export function PreviewHeading({
  activatePreviewScene,
  activeSceneName,
  activeScope,
  activeTarget,
  busy,
  calibrationGuideContext,
  calibrationGuidesVisible,
  compareAvailable,
  compareBaseline,
  compareButtonRef,
  compareExitButtonRef,
  compareMatchesCurrent,
  dispatchWorkbenchCommand,
  displayTargetScopeLabel,
  handlePreviewSceneKeyDown,
  layersAvailable,
  layersOpen,
  previewContextRef,
  previewScene,
  previewSceneRefs,
  project,
  selectingExampleId,
  setCalibrationGuidesVisible,
  setLayersOpen,
  sourceImporting,
  t,
  textCompilation,
  wt,
}: PreviewHeadingProps) {
  return (
    <div className={sharedStyles.previewHeading}>
      <div>
        <h2>{t('preview.heading')}</h2>
      </div>
      <div className={sharedStyles.previewMeta}>
        <span
          ref={previewContextRef}
          className={sharedStyles.previewContext}
          data-doctor-fix-destination="preview-context"
          tabIndex={-1}
        >
          {t('preview.context', {
            target: supportedTargets.find((target) => target.id === activeTarget)?.name ?? activeTarget,
            scope: displayTargetScopeLabel(activeScope),
            ...(project ? { scene: activeSceneName } : {}),
          })}
        </span>
        {project ? (
          <div className={sharedStyles.sceneSelector} role="radiogroup" aria-label={t('preview.scene.group')}>
            {previewScenes.map((scene, index) => (
              <button
                ref={(node) => { previewSceneRefs.current[scene.id] = node }}
                key={scene.id}
                type="button"
                role="radio"
                aria-checked={previewScene === scene.id}
                tabIndex={previewScene === scene.id ? 0 : -1}
                disabled={busy}
                onClick={() => activatePreviewScene(scene.id)}
                onKeyDown={(event) => handlePreviewSceneKeyDown(event, index)}
              >
                {t(scene.messageId)}
              </button>
            ))}
          </div>
        ) : null}
        {calibrationGuideContext ? (
          <button
            className={styles.calibrationToggle}
            type="button"
            aria-label={wt('preview.calibration')}
            aria-pressed={calibrationGuidesVisible}
            onClick={() => setCalibrationGuidesVisible((visible) => !visible)}
          >
            <span>{wt('preview.calibration')}</span>
            <strong>{calibrationGuidesVisible ? wt('preview.on') : wt('preview.off')}</strong>
          </button>
        ) : null}
        {layersAvailable ? (
          <button
            className={styles.layersButton}
            type="button"
            aria-expanded={layersOpen}
            aria-controls="layers-summary"
            disabled={busy || sourceImporting || selectingExampleId !== undefined || textCompilation.state === 'loading'}
            onClick={() => setLayersOpen((open) => !open)}
          >
            {wt('preview.layers')}
          </button>
        ) : null}
        {compareBaseline ? (
          <div className={styles.compareActions}>
            <button
              type="button"
              disabled={busy || compareMatchesCurrent}
              onClick={(event) => dispatchWorkbenchCommand(
                { id: 'comparison.update-baseline' },
                'visible',
                event.currentTarget,
              )}
            >
              {wt('preview.updateBaseline')}
            </button>
            <button
              ref={compareExitButtonRef}
              type="button"
              disabled={busy}
              onClick={(event) => dispatchWorkbenchCommand(
                { id: 'comparison.exit' },
                'visible',
                event.currentTarget,
              )}
            >
              {wt('preview.exitCompare')}
            </button>
          </div>
        ) : compareAvailable ? (
          <button
            ref={compareButtonRef}
            className={styles.compareButton}
            type="button"
            onClick={(event) => dispatchWorkbenchCommand(
              { id: 'comparison.start' },
              'visible',
              event.currentTarget,
            )}
          >
            {wt('preview.compare')}
          </button>
        ) : null}
      </div>
    </div>
  )
}
