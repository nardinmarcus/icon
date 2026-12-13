import type { ClipboardEvent, DragEvent, ReactElement, ReactNode, RefObject } from 'react'
import sharedStyles from '../../App.module.css'
import styles from './PreviewStage.module.css'
import type { Target, ProjectDocument } from '../../model/types'
import { resolveTargetDeliveryPlan } from '../../platforms/delivery-plan'
import { sourceExampleCatalog } from '../../source-examples/catalog'
import type { TargetScope } from '../target-recipe-editor'
import type { PreviewScene } from './preview-scenes'
import type { Translator, WorkbenchTranslator } from './translators'
import type { CanvasManipulation } from './use-canvas-manipulation'

const sourceExamples = sourceExampleCatalog.list()

function previewDeliveryState(
  project: ProjectDocument,
  target: Target,
  scope: TargetScope,
): 'Delivered' | 'Preview only' {
  const deliveryScope = target === 'web' && scope === 'base'
    ? 'regular'
    : target === 'windows-win32' && scope === 'win32-appicon'
      ? 'win32-application-icon'
      : scope
  const plan = resolveTargetDeliveryPlan(project, target)
  const resolved = plan.scopes.find((candidate) => candidate.scope === deliveryScope)
  return resolved?.delivery === 'preview-only' || !resolved ? 'Preview only' : 'Delivered'
}

type PreviewStageProps = Readonly<{
  activeSceneName: string
  activeScope: TargetScope
  activeScopeName: string
  activeTarget: Target
  activeTargetName: string
  baselineCanvasRef: RefObject<HTMLCanvasElement | null>
  busy: boolean
  calibrationLegend: ReactElement | null
  canvasRef: RefObject<HTMLCanvasElement | null>
  clearSourceDragState: () => void
  compareBaseline: ProjectDocument | undefined
  compareMatchesCurrent: boolean
  handleBrowseIcons: () => void
  handleExampleChange: (id: string) => Promise<void>
  handleSourceDragEnter: (event: DragEvent<HTMLDivElement>) => void
  handleSourceDragLeave: (event: DragEvent<HTMLDivElement>) => void
  handleSourceDragOver: (event: DragEvent<HTMLDivElement>) => void
  handleSourceDrop: (event: DragEvent<HTMLDivElement>) => void
  handleSourcePaste: (event: ClipboardEvent<HTMLDivElement>) => void
  ladderRefs: RefObject<(HTMLCanvasElement | null)[]>
  previewScene: PreviewScene
  project: ProjectDocument | undefined
  renderSceneFrame: (reference: RefObject<HTMLCanvasElement | null>, canvasLabel: string, testId: string, includeGuidance: boolean, calibrationLegendNode?: ReactNode, surfaceOverlay?: ReactNode) => ReactElement
  selectingExampleId: string | undefined
  sourceDragActive: boolean
  sourceFileInputRef: RefObject<HTMLInputElement | null>
  sourceImporting: boolean
  t: Translator
  manipulation?: CanvasManipulation
  wt: WorkbenchTranslator
}>

export function PreviewStage({
  activeSceneName,
  activeScope,
  activeScopeName,
  activeTarget,
  activeTargetName,
  baselineCanvasRef,
  busy,
  calibrationLegend,
  canvasRef,
  clearSourceDragState,
  compareBaseline,
  compareMatchesCurrent,
  handleBrowseIcons,
  handleExampleChange,
  handleSourceDragEnter,
  handleSourceDragLeave,
  handleSourceDragOver,
  handleSourceDrop,
  handleSourcePaste,
  ladderRefs,
  previewScene,
  project,
  renderSceneFrame,
  selectingExampleId,
  sourceDragActive,
  sourceFileInputRef,
  sourceImporting,
  t,
  manipulation,
  wt,
}: PreviewStageProps) {
  return (
    <div
      className={sharedStyles.stage}
      data-scene={project ? previewScene : undefined}
      data-compare={compareBaseline ? 'active' : undefined}
    >
      <p className={styles.stageSpecCaption} data-stage-caption="" aria-hidden="true">
        {activeTargetName} · {activeScopeName} · {activeSceneName}
      </p>
      {project ? compareBaseline ? (
        <div className={styles.compareStage}>
          <div className={styles.compareGrid}>
            {([
              { id: 'baseline', label: wt('preview.baseline'), paneProject: compareBaseline, reference: baselineCanvasRef },
              { id: 'current', label: wt('preview.current'), paneProject: project, reference: canvasRef },
            ] as const).map((pane) => {
              const delivery = previewDeliveryState(pane.paneProject, activeTarget, activeScope)
              const deliveryLabel = delivery === 'Delivered' ? wt('preview.delivered') : wt('preview.previewOnly')
              const accessibleName = `${pane.label} · ${activeTargetName} · ${activeScopeName} · ${activeSceneName} · ${deliveryLabel}`
              return (
                <div key={pane.id} className={styles.comparePane} role="group" aria-label={accessibleName}>
                  <div className={styles.comparePaneHeading}>
                    <h3>{pane.label}</h3>
                    <p>{activeTargetName} / {activeScopeName} · {activeSceneName}</p>
                    <strong data-delivery={delivery === 'Delivered' ? 'delivered' : 'preview-only'}>{deliveryLabel}</strong>
                  </div>
                  <div className={`${sharedStyles.previewComposition} ${styles.compareComposition} ${previewScene === 'home-screen' ? styles.previewCompositionHome : ''}`}>
                    {renderSceneFrame(
                      pane.reference,
                      wt('preview.renderedIconPreview', { pane: pane.label }),
                      `${pane.id}-${previewScene}-scene`,
                      false,
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          {compareMatchesCurrent ? <p className={styles.compareMatch}>{wt('preview.noChanges')}</p> : null}
          {calibrationLegend}
        </div>
      ) : (
        <div className={sharedStyles.stageColumn}>
          <div
            className={`${sharedStyles.previewComposition} ${previewScene === 'home-screen' ? styles.previewCompositionHome : ''}`}
            title={manipulation?.hint}
            onPointerDown={manipulation ? (event) => {
              if ((event.target as HTMLElement).closest('canvas')) manipulation.onPointerDown(event, 'move')
            } : undefined}
          >
            {renderSceneFrame(canvasRef, t('preview.canvas'), `${previewScene}-scene`, true, calibrationLegend, manipulation ? (
              <span
                className={styles.manipulationFrame}
                aria-hidden="true"
                style={{
                  left: `${manipulation.bounds.left * 100}%`,
                  top: `${manipulation.bounds.top * 100}%`,
                  width: `${manipulation.bounds.size * 100}%`,
                  height: `${manipulation.bounds.size * 100}%`,
                }}
              >
                {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                  <span
                    key={corner}
                    className={styles.manipulationHandle}
                    data-corner={corner}
                    onPointerDown={(event) => manipulation.onPointerDown(event, 'scale')}
                  />
                ))}
                {manipulation.dragging === 'scale' ? (
                  <span className={styles.manipulationReadout} data-stage-readout="">{`${Math.round(manipulation.scale * 100)}%`}</span>
                ) : null}
              </span>
            ) : null)}
          </div>
          {manipulation ? <p className={styles.manipulationHint} data-stage-hint="">{manipulation.hint}</p> : null}
          <div className={styles.sizeLadder} data-stage-ladder="" aria-hidden="true">
            {[48, 32, 16].map((px, index) => (
              <figure key={px} className={styles.ladderItem}>
                <canvas
                  ref={(node) => { ladderRefs.current[index] = node }}
                  style={{ width: px, height: px }}
                />
                <figcaption>{px}px</figcaption>
              </figure>
            ))}
          </div>
        </div>
      ) : (
        <div
          className={sharedStyles.stageIntake}
          role="group"
          aria-label={wt('stage.intake.label')}
          aria-busy={sourceImporting}
          aria-describedby="stage-intake-hint"
          data-drag-active={sourceDragActive ? 'true' : undefined}
          tabIndex={busy ? -1 : 0}
          onDragEnter={handleSourceDragEnter}
          onDragOver={handleSourceDragOver}
          onDragLeave={handleSourceDragLeave}
          onDragEnd={clearSourceDragState}
          onDrop={handleSourceDrop}
          onPaste={handleSourcePaste}
        >
          <p className={styles.stageIntakeTitle}>
            {sourceDragActive ? wt('source.image.release') : wt('stage.intake.title')}
          </p>
          <p className={styles.stageIntakeHint} id="stage-intake-hint">{wt('stage.intake.hint')}</p>
          <button
            className={styles.stageIntakeUpload}
            type="button"
            disabled={busy}
            onClick={() => sourceFileInputRef.current?.click()}
          >
            {wt('stage.intake.upload')}
          </button>
          <div className={styles.stageIntakeSecondary}>
            <button
              type="button"
              disabled={busy || selectingExampleId !== undefined}
              onClick={() => { void handleExampleChange(sourceExamples[0].id) }}
            >
              {wt('source.image.trySample')}
            </button>
            <button type="button" disabled={busy} onClick={handleBrowseIcons}>
              {wt('stage.intake.browse')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
