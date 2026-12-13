import type { KeyboardEvent, RefObject } from 'react'
import sharedStyles from '../../App.module.css'
import styles from './ScenarioGalleryPanel.module.css'
import type { ProjectDocument, Target } from '../../model/types'
import { supportedTargets as targets } from '../../platforms/supported-targets'
import type { DisplayLocale } from '../../presentation/display-locale'
import type { ScenarioGalleryId, ScenarioGalleryItem } from '../../presentation/scenario-gallery'
import { translateStoredWorkbenchMessage } from '../../presentation/workbench-messages'
import type { WorkbenchCommand } from '../command-registry'
import { scenarioGalleryGroups, scenarioGalleryScenarios, scenarioGalleryTargets } from './scenario-catalog'
import { ScenarioPreviewCanvas } from './ScenarioPreviewCanvas'
import type { WorkbenchTranslator } from './translators'

type ScenarioGalleryPanelProps = Readonly<{
  activeScenario: ScenarioGalleryItem | undefined
  activeScenarioId: ScenarioGalleryId | undefined
  busy: boolean
  dispatchWorkbenchCommand: (command: WorkbenchCommand, invocation: 'visible' | 'shortcut', eventTarget: EventTarget | null, startedAt?: number) => boolean
  displayLocale: DisplayLocale
  handleGalleryScenarioKeyDown: (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => void
  handleTargetEnabled: (target: Target, enabled: boolean) => void
  project: ProjectDocument | undefined
  scenarioGalleryRefs: RefObject<Partial<Record<ScenarioGalleryId, HTMLButtonElement | null>>>
  targetDiagnosticLabel?: (target: Target) => string
  targetDiagnosticState?: (target: Target) => string
  targetOverrideCount?: (target: Target) => number
  wt: WorkbenchTranslator
}>

export function ScenarioGalleryPanel({
  activeScenario,
  activeScenarioId,
  busy,
  dispatchWorkbenchCommand,
  displayLocale,
  handleGalleryScenarioKeyDown,
  handleTargetEnabled,
  project,
  scenarioGalleryRefs,
  targetDiagnosticLabel,
  targetDiagnosticState,
  targetOverrideCount,
  wt,
}: ScenarioGalleryPanelProps) {
  return (
    <section
      className={styles.scenarioGallery}
      role="region"
      aria-labelledby="scenario-gallery-title"
      aria-describedby="scenario-gallery-description"
      data-workbench-section="scenarios"
      data-project-ready={project ? 'true' : undefined}
    >
      <div className={sharedStyles.scenarioGalleryHeading}>
        <div>
          <h3 id="scenario-gallery-title">{wt('scenario.heading')}</h3>
          <p id="scenario-gallery-description">{wt('scenario.description')}</p>
        </div>
        <div className={styles.scenarioGalleryMeta}>
          <div className={styles.scenarioPlatformChips} role="group" aria-label={wt('targets.heading')}>
            {scenarioGalleryTargets.map((target) => {
              const enabled = project?.enabledTargets.includes(target.id) ?? false
              return (
                <button
                  key={target.id}
                  type="button"
                  className={styles.scenarioPlatformChip}
                  data-enabled={enabled}
                  data-platform={target.id}
                  aria-pressed={enabled}
                  disabled={busy || !project}
                  onClick={() => handleTargetEnabled(target.id, !enabled)}
                >
                  {target.name}
                </button>
              )
            })}
          </div>
          <span className={styles.scenarioScopeCaption}>
            {wt('scenario.scopeCaption', { count: project?.enabledTargets.length ?? 0 })}
          </span>
        </div>
      </div>
      <div
        className={styles.scenarioGroups}
        role="radiogroup"
        aria-label={wt('scenario.group')}
        tabIndex={project ? undefined : 0}
      >
        {scenarioGalleryGroups.map((group) => {
          const targetName = targets.find(({ id }) => id === group.target)?.name ?? group.target
          const enabled = project?.enabledTargets.includes(group.target) ?? false
          return (
            <div className={sharedStyles.scenarioGroup} key={group.target} data-platform={group.target} data-enabled={enabled}>
              <div className={sharedStyles.scenarioGroupHeading}>
                <h4>{targetName}</h4>
                {project ? (
                  <span className={styles.scenarioGroupState} data-enabled={enabled}>
                    {enabled ? wt('downloadScope.included') : wt('downloadScope.excluded')}
                  </span>
                ) : null}
                {enabled && targetDiagnosticLabel && targetDiagnosticState ? (
                  <span
                    className={styles.scenarioGroupDiagnostic}
                    role="img"
                    aria-label={wt('targets.diagnosticLabel', { target: targetName }) + ': ' + targetDiagnosticLabel(group.target)}
                    data-state={targetDiagnosticState(group.target)}
                    data-label={targetDiagnosticLabel(group.target)}
                  />
                ) : null}
                {enabled && (targetOverrideCount?.(group.target) ?? 0) > 0 ? (
                  <span className={styles.scenarioGroupOverrides}>
                    {wt('scenario.overrides', { count: targetOverrideCount?.(group.target) ?? 0 })}
                  </span>
                ) : null}
              </div>
              <div className={sharedStyles.scenarioOptions}>
                {group.scenarios.map((scenario) => {
                  const index = scenarioGalleryScenarios.findIndex(({ id }) => id === scenario.id)
                  const label = wt(scenario.labelMessageId)
                  const checked = activeScenarioId === scenario.id
                  return (
                    <button
                      ref={(node) => { scenarioGalleryRefs.current[scenario.id] = node }}
                      key={scenario.id}
                      type="button"
                      role="radio"
                      aria-label={`${targetName} · ${label} · ${wt('scenario.previewOnly')}`}
                      aria-checked={checked}
                      tabIndex={checked ? 0 : -1}
                      disabled={busy || !project || !enabled}
                      onClick={(event) => dispatchWorkbenchCommand(
                        { id: 'preview.scenario.select', payload: { scenarioId: scenario.id } },
                        'visible',
                        event.currentTarget,
                      )}
                      onKeyDown={(event) => handleGalleryScenarioKeyDown(event, index)}
                    >
                      <ScenarioPreviewCanvas project={project} scenario={scenario} />
                      <strong>{label}</strong>
                      <small>{targetName}</small>
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
      <div className={sharedStyles.scenarioAuthority} role="note">
        <span>{wt('scenario.selectionNote')}</span>
        {project && activeScenario ? (
          <code>{translateStoredWorkbenchMessage(displayLocale, activeScenario.authorityMessage)}</code>
        ) : null}
      </div>
    </section>
  )
}
