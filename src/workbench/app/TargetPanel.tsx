import type { KeyboardEvent, RefObject } from 'react'
import sharedStyles from '../../App.module.css'
import styles from './TargetPanel.module.css'
import type { AndroidLegacyShape, ProjectDocument, Target } from '../../model/types'
import { defaultEnabledTargets, supportedTargets as targets } from '../../platforms/supported-targets'
import type { WorkbenchCommand } from '../command-registry'
import type {
  IosAppearance,
  TargetRecipeInspection,
  TargetRecipeSummary,
  TargetScope,
} from '../target-recipe-editor'
import { androidLegacySpec, targetRecipeEditor } from './platform-fixtures'
import { androidLegacyShapes } from './recipe-catalog'
import type { WorkbenchTranslator } from './translators'
import type { TargetDiagnosticState } from './workbench-types'

type TargetPanelProps = Readonly<{
  activeRecipeInspection: TargetRecipeInspection | undefined
  activeTarget: Target
  busy: boolean
  compactEditing: boolean
  customizeOpen: boolean
  dispatchWorkbenchCommand: (command: WorkbenchCommand, invocation: 'visible' | 'shortcut', eventTarget: EventTarget | null, startedAt?: number) => boolean
  displayTargetScopeLabel: (scope: TargetScope) => string
  displayTargetScopeParentLabel: (target: Target, scope: TargetScope) => string
  enabledSupportedTargets: readonly Target[]
  handleCustomizeTarget: (target: Target) => void
  handleIosAppearanceEnabled: (appearance: IosAppearance, enabled: boolean) => void
  handleLegacyShapeChange: (shape: AndroidLegacyShape) => void
  handleResetTarget: (target: Target) => void
  handleResetTargetScope: (target: Target) => void
  handleTargetEnabled: (target: Target, enabled: boolean) => void
  handleTargetPreviewKeyDown: (event: KeyboardEvent<HTMLButtonElement>, target: Target) => void
  handleTargetScope: (target: Target, scope: TargetScope) => void
  project: ProjectDocument | undefined
  targetButtonRefs: RefObject<Record<Target, HTMLButtonElement | null>>
  targetCustomizeButtonRefs: RefObject<Record<Target, HTMLButtonElement | null>>
  targetDiagnosticLabel: (target: Target) => string
  targetDiagnosticState: (target: Target) => TargetDiagnosticState
  targetRecipeSummary: TargetRecipeSummary
  targetScopes: Readonly<Record<Target, TargetScope>>
  totalOverrideFields: number
  totalOverrideScopes: number
  wt: WorkbenchTranslator
}>

export function TargetPanel({
  activeRecipeInspection,
  activeTarget,
  busy,
  compactEditing,
  customizeOpen,
  dispatchWorkbenchCommand,
  displayTargetScopeLabel,
  displayTargetScopeParentLabel,
  enabledSupportedTargets,
  handleCustomizeTarget,
  handleIosAppearanceEnabled,
  handleLegacyShapeChange,
  handleResetTarget,
  handleResetTargetScope,
  handleTargetEnabled,
  handleTargetPreviewKeyDown,
  handleTargetScope,
  project,
  targetButtonRefs,
  targetCustomizeButtonRefs,
  targetDiagnosticLabel,
  targetDiagnosticState,
  targetRecipeSummary,
  targetScopes,
  totalOverrideFields,
  totalOverrideScopes,
  wt,
}: TargetPanelProps) {
  return (
    <div className={sharedStyles.panel} data-workbench-section="targets">
      <div className={sharedStyles.panelHeading}>
        <div>
          <h2>{wt('targets.heading')}</h2>
        </div>
        <span className={sharedStyles.fileState}>{project ? wt('targets.enabled', { count: enabledSupportedTargets.length }) : wt('targets.default')}</span>
      </div>
      <ul className={styles.targetList} aria-label={wt('targets.list')} tabIndex={project ? undefined : 0}>
        {targets.map((target) => {
          const enabled = project?.enabledTargets.includes(target.id) ?? (defaultEnabledTargets as readonly string[]).includes(target.id)
          const overrideCount = targetRecipeSummary.targetOverrideFields[target.id]
          const selectedScope = targetScopes[target.id]
          const scopeCatalog = targetRecipeEditor.scopeCatalogFor(target.id)
          const expanded = !compactEditing && customizeOpen && activeTarget === target.id
          const inspection = expanded ? activeRecipeInspection : undefined
          const iosAppearance = inspection?.iosAppearance
          const legacyShape = inspection?.androidLegacyShape ?? androidLegacySpec.defaultShape
          return (
            <li key={target.id} data-platform={target.id} data-active={activeTarget === target.id} data-enabled={enabled}>
              <button
                ref={(node) => { targetButtonRefs.current[target.id] = node }}
                className={styles.targetPreview}
                type="button"
                aria-label={wt('targets.preview', { target: target.name })}
                aria-describedby={`target-summary-${target.id}`}
                aria-pressed={activeTarget === target.id}
                tabIndex={activeTarget === target.id && enabled ? 0 : -1}
                disabled={!project || busy || !enabled}
                onClick={(event) => dispatchWorkbenchCommand(
                  { id: 'preview.target.select', payload: { targetId: target.id } },
                  'visible',
                  event.currentTarget,
                  event.nativeEvent.timeStamp,
                )}
                onKeyDown={(event) => handleTargetPreviewKeyDown(event, target.id)}
              >
                <strong>{target.name}</strong>
                <small>
                  <span
                    className={styles.targetDiagnostic}
                    aria-label={wt('targets.diagnosticLabel', { target: target.name })}
                    data-state={targetDiagnosticState(target.id)}
                  >
                    {targetDiagnosticLabel(target.id)}
                  </span>
                  {' · '}
                  <span className={styles.targetOverrides} aria-label={wt('targets.overridesLabel', { target: target.name })}>
                    {overrideCount > 0 ? wt('targets.custom', { count: overrideCount }) : wt('targets.shared')}
                  </span>
                  {' · '}{target.detail}
                </small>
              </button>
              <span id={`target-summary-${target.id}`} className={styles.assistiveText}>
                {activeTarget === target.id ? wt('targets.active') : wt('targets.inactive')}
                {enabled ? wt('targets.included') : wt('targets.excluded')}
                {wt('targets.diagnostic', { state: targetDiagnosticLabel(target.id) })}
                {overrideCount > 0
                  ? wt('targets.customFields', { count: overrideCount })
                  : wt('targets.sharedRecipe')}
                {expanded
                  ? wt('targets.customizing', { target: target.name, scope: displayTargetScopeLabel(selectedScope) })
                  : wt('targets.previewOnly')}
              </span>
              {!compactEditing ? (
                <button
                  ref={(node) => { targetCustomizeButtonRefs.current[target.id] = node }}
                  className={sharedStyles.targetCustomize}
                  type="button"
                  aria-label={wt('targets.customizeLabel', { target: target.name })}
                  aria-expanded={expanded}
                  aria-controls={`target-customize-${target.id}`}
                  disabled={!project || busy || !enabled}
                  onClick={() => handleCustomizeTarget(target.id)}
                >
                  {wt('targets.customize')}
                </button>
              ) : null}
              <label className={styles.targetSwitch}>
                <input
                  type="checkbox"
                  aria-label={wt('targets.includeLabel', { target: target.name })}
                  checked={enabled}
                  disabled={!project || busy || (enabled && enabledSupportedTargets.length === 1)}
                  onChange={(event) => handleTargetEnabled(target.id, event.target.checked)}
                />
                <span>{enabled ? wt('downloadScope.included') : wt('downloadScope.excluded')}</span>
              </label>
              {expanded ? (
                <div id={`target-customize-${target.id}`} className={sharedStyles.targetDisclosure}>
                  <div className={sharedStyles.targetScopes} role="group" aria-label={wt('targets.scopeLabel', { target: target.name })}>
                    {scopeCatalog.scopes.map((scope) => (
                      <button
                        key={scope}
                        type="button"
                        aria-pressed={selectedScope === scope}
                        onClick={() => handleTargetScope(target.id, scope)}
                      >
                        {displayTargetScopeLabel(scope)}
                      </button>
                    ))}
                  </div>
                  <p>{wt('targets.scopeHelp')}</p>
                  {target.id === 'ios' ? iosAppearance ? (
                    <div className={sharedStyles.scopeReadOnly}>
                      <p>
                        {iosAppearance.enabled
                          ? wt('targets.delivered', { target: 'iOS', scope: displayTargetScopeLabel(selectedScope) })
                          : wt('targets.notDelivered', { target: 'iOS', scope: displayTargetScopeLabel(selectedScope) })}
                      </p>
                      <button
                        className={sharedStyles.scopeAction}
                        type="button"
                        aria-label={wt('targets.enableAppearance', {
                          action: iosAppearance.enabled ? wt('targets.disable') : wt('targets.enable'),
                          scope: displayTargetScopeLabel(selectedScope),
                        })}
                        disabled={busy}
                        onClick={() => handleIosAppearanceEnabled(iosAppearance.id, !iosAppearance.enabled)}
                      >
                        {iosAppearance.enabled ? wt('targets.disable') : wt('targets.enable')}
                      </button>
                      <p>
                        {iosAppearance.configured
                          ? wt('targets.appearancePreserved')
                          : wt('targets.appearanceIntent')}
                      </p>
                    </div>
                  ) : (
                    <p>{wt('targets.delivered', { target: 'iOS', scope: 'Any' })}</p>
                  ) : null}
                  {target.id === 'android' && selectedScope === 'legacy' ? (
                    <fieldset className={sharedStyles.effectControl} disabled={busy}>
                      <legend><span>{wt('targets.legacyShape')}</span></legend>
                      <div className={`${sharedStyles.effectModes} ${styles.legacyShapeModes}`}>
                        {androidLegacyShapes.map((shape) => (
                          <label className={sharedStyles.effectOption} key={shape}>
                            <input
                              type="radio"
                              name="android-legacy-shape"
                              value={shape}
                              checked={legacyShape === shape}
                              onChange={() => handleLegacyShapeChange(shape)}
                            />
                            <span>{shape[0].toUpperCase()}{shape.slice(1)}</span>
                          </label>
                        ))}
                      </div>
                      <small className={styles.effectHint}>
                        {wt('targets.legacyHelp')}
                      </small>
                    </fieldset>
                  ) : null}
                  <div className={sharedStyles.targetResetActions}>
                    <button
                      type="button"
                      aria-label={wt('targets.resetScopeLabel', { target: target.name, scope: displayTargetScopeLabel(selectedScope), parent: displayTargetScopeParentLabel(target.id, selectedScope) })}
                      disabled={busy || (inspection?.scopeOverrideCount ?? 0) === 0}
                      onClick={() => handleResetTargetScope(target.id)}
                    >
                      {wt('targets.resetScope', { scope: displayTargetScopeLabel(selectedScope) })}
                    </button>
                    <button
                      type="button"
                      aria-label={wt('targets.resetTargetLabel', { target: target.name })}
                      disabled={busy || overrideCount === 0}
                      onClick={() => handleResetTarget(target.id)}
                    >
                      {wt('targets.resetTarget')}
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
      {compactEditing ? (
        <p className={sharedStyles.targetMobileNote}>
          {totalOverrideFields > 0
            ? wt('targets.mobileOverrides', { fields: totalOverrideFields, scopes: totalOverrideScopes })
            : wt('targets.noOverrides')}
          {wt('targets.mobileHelp')}
        </p>
      ) : null}
    </div>
  )
}
