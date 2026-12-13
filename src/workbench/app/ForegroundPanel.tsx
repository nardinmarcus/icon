import type { ChangeEvent, ReactElement } from 'react'
import sharedStyles from '../../App.module.css'
import styles from './ForegroundPanel.module.css'
import type { ProjectHistory } from '../../history/project-history'
import type { ForegroundEffect, ForegroundRecipe, ProjectDocument, SharedRecipe, Target } from '../../model/types'
import { supportedTargets as targets } from '../../platforms/supported-targets'
import { recipePresetCatalog, type RecipePreset } from '../../recipe-presets/catalog'
import type { diffRecipePreset, RecipePresetDiffValue } from '../../recipe-presets/recipe-presets'
import type { TargetScope } from '../target-recipe-editor'
import type { DoctorFixControl } from './doctor-fix'
import { percentage } from './format'
import type { ForegroundNumericField } from './recipe-numeric'
import { foregroundEffects } from './recipe-catalog'
import { RecipeNumericInput, type RecipeNumericSharedProps } from './RecipeNumericInput'
import type { WorkbenchTranslator } from './translators'

type ForegroundPanelProps = Readonly<{
  activeScope: TargetScope
  activeTarget: Target
  registerAuthoritativeControl: (control: DoctorFixControl) => (node: HTMLElement | null) => void
  busy: boolean
  displayRecipePresetDiffValue: (value: RecipePresetDiffValue) => string
  displayTargetScopeLabel: (scope: TargetScope) => string
  editingRecipe: SharedRecipe
  editingScope: Readonly<{ target: Target; scope: TargetScope }> | undefined
  foregroundEffect: ForegroundEffect
  handleApplyRecipePreset: () => void
  handleForegroundChange: (field: ForegroundNumericField, value: number, label: string, startedAt: number, signed?: boolean) => void
  handleForegroundEffectChange: (event: ChangeEvent<HTMLInputElement>, effect: ForegroundEffect) => void
  handleForegroundPointerDown: () => void
  handleForegroundPointerEnd: () => void
  handleRecipePresetSelection: (id: string) => Promise<void>
  handleTrimChange: (event: ChangeEvent<HTMLInputElement>) => void
  history: ProjectHistory | undefined
  overrideFieldMarker: (section: 'background' | 'foreground', field: keyof ForegroundRecipe | 'background') => ReactElement | null
  project: ProjectDocument
  recipeNumericSharedProps: RecipeNumericSharedProps
  recipePresetDiff: ReturnType<typeof diffRecipePreset>
  recipePresetLoading: boolean
  selectedRecipePreset: RecipePreset | undefined
  selectedRecipePresetProvenanceMatches: boolean
  wt: WorkbenchTranslator
}>

export function ForegroundPanel({
  activeScope,
  registerAuthoritativeControl,
  activeTarget,
  busy,
  displayRecipePresetDiffValue,
  displayTargetScopeLabel,
  editingRecipe,
  editingScope,
  foregroundEffect,
  handleApplyRecipePreset,
  handleForegroundChange,
  handleForegroundEffectChange,
  handleForegroundPointerDown,
  handleForegroundPointerEnd,
  handleRecipePresetSelection,
  handleTrimChange,
  history,
  overrideFieldMarker,
  project,
  recipeNumericSharedProps,
  recipePresetDiff,
  recipePresetLoading,
  selectedRecipePreset,
  selectedRecipePresetProvenanceMatches,
  wt,
}: ForegroundPanelProps) {
  return (
    <div className={sharedStyles.panel} data-workbench-section="foreground">
      <div className={sharedStyles.panelHeading}>
        <div>
          <h2>{wt('foreground.heading')}</h2>
        </div>
        <span className={sharedStyles.fileState}>
          {editingScope
            ? wt('authoring.customizing', {
                target: targets.find((target) => target.id === activeTarget)?.name ?? activeTarget,
                scope: displayTargetScopeLabel(activeScope),
              })
            : wt('authoring.shared')}
        </span>
      </div>
      {!editingScope ? (
        <section className={styles.recipePreset} aria-labelledby="recipe-preset-title">
          <div className={styles.recipePresetHeading}>
            <div>
              <h3 id="recipe-preset-title">{wt('recipePreset.heading')}</h3>
            </div>
            {selectedRecipePreset ? (
              <span>{wt('recipePreset.selected', {
                name: selectedRecipePreset.name,
                version: selectedRecipePreset.version,
              })}</span>
            ) : null}
          </div>
          <label className={styles.recipePresetSelect}>
            <select
              aria-label={wt('recipePreset.select')}
              value={selectedRecipePreset?.id ?? ''}
              disabled={busy || recipePresetLoading || Boolean(history?.gestureStart)}
              onChange={(event) => { void handleRecipePresetSelection(event.currentTarget.value) }}
            >
              <option value="">{wt('recipePreset.choose')}</option>
              {recipePresetCatalog.list().map((preset) => (
                <option key={preset.id} value={preset.id}>{preset.name}</option>
              ))}
            </select>
          </label>
          {selectedRecipePreset ? (
            <section
              className={styles.recipePresetReview}
              role="region"
              aria-labelledby="recipe-preset-review-title"
            >
              <h4 id="recipe-preset-review-title">{wt('recipePreset.review')}</h4>
              {recipePresetDiff.length > 0 ? (
                <div className={styles.recipePresetTableScroll}>
                  <table className={styles.recipePresetTable}>
                    <thead>
                      <tr>
                        <th scope="col">{wt('recipePreset.field')}</th>
                        <th scope="col">{wt('recipePreset.before')}</th>
                        <th scope="col">{wt('recipePreset.after')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recipePresetDiff.map((change) => (
                        <tr key={change.field}>
                          <th scope="row">{wt('recipePreset.fieldName', { field: change.field })}</th>
                          <td>{displayRecipePresetDiffValue(change.before)}</td>
                          <td>{displayRecipePresetDiffValue(change.after)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p>{wt('recipePreset.noChanges')}</p>}
              <button
                type="button"
                disabled={busy
                  || recipePresetLoading
                  || Boolean(history?.gestureStart)
                  || (recipePresetDiff.length === 0 && selectedRecipePresetProvenanceMatches)}
                onClick={handleApplyRecipePreset}
              >
                {wt('recipePreset.apply')}
              </button>
            </section>
          ) : null}
        </section>
      ) : null}
      <div className={sharedStyles.recipeEditor}>
        <div className={sharedStyles.recipeControl}>
          <div className={sharedStyles.recipeHeading}>
            <label htmlFor="foreground-scale">{wt('foreground.scale')}</label>
            <span className={sharedStyles.recipeState}>
              <span className={sharedStyles.recipeValue}>{percentage(editingRecipe.foreground.scale)}</span>
              {overrideFieldMarker('foreground', 'scale')}
            </span>
          </div>
          <div className={sharedStyles.recipeInputPair}>
            <input
              ref={registerAuthoritativeControl('foreground-scale')}
              data-doctor-fix-destination="foreground-scale"
              id="foreground-scale"
              aria-label={wt('foreground.scaleLabel')}
              aria-valuetext={percentage(editingRecipe.foreground.scale)}
              type="range"
              min="0.25"
              max="1.5"
              step="0.01"
              value={editingRecipe.foreground.scale}
              disabled={busy}
              onPointerDown={handleForegroundPointerDown}
              onPointerUp={handleForegroundPointerEnd}
              onPointerCancel={handleForegroundPointerEnd}
              onBlur={handleForegroundPointerEnd}
              onChange={(event) => handleForegroundChange(
                'scale',
                Number(event.target.value),
                'Foreground scale',
                event.timeStamp,
              )}
            />
            <RecipeNumericInput
              {...recipeNumericSharedProps}
              field="foreground-scale"
              label={wt('foreground.scaleExact')}
              value={editingRecipe.foreground.scale * 100}
              min={25}
              max={150}
              unit="%"
              onValidChange={(value, startedAt) => handleForegroundChange(
                'scale', value / 100, 'Foreground scale', startedAt,
              )}
            />
          </div>
        </div>
        <div className={sharedStyles.framingGrid}>
          <div className={sharedStyles.recipeControl}>
            <div className={sharedStyles.recipeHeading}>
              <label htmlFor="foreground-position-x">{wt('foreground.positionX')}</label>
              <span className={sharedStyles.recipeState}>
                <span className={sharedStyles.recipeValue}>{percentage(editingRecipe.foreground.positionX, true)}</span>
                {overrideFieldMarker('foreground', 'positionX')}
              </span>
            </div>
            <div className={sharedStyles.recipeInputPair}>
              <input
                id="foreground-position-x"
                aria-valuetext={percentage(editingRecipe.foreground.positionX, true)}
                type="range"
                min="-1"
                max="1"
                step="0.01"
                value={editingRecipe.foreground.positionX}
                disabled={busy}
                onPointerDown={handleForegroundPointerDown}
                onPointerUp={handleForegroundPointerEnd}
                onPointerCancel={handleForegroundPointerEnd}
                onBlur={handleForegroundPointerEnd}
                onChange={(event) => handleForegroundChange(
                  'positionX',
                  Number(event.target.value),
                  'Foreground X',
                  event.timeStamp,
                  true,
                )}
              />
              <RecipeNumericInput
                {...recipeNumericSharedProps}
                field="foreground-position-x"
                label={wt('foreground.positionXExact')}
                value={editingRecipe.foreground.positionX * 100}
                min={-100}
                max={100}
                unit="%"
                onValidChange={(value, startedAt) => handleForegroundChange(
                  'positionX', value / 100, 'Foreground X', startedAt, true,
                )}
              />
            </div>
          </div>
          <div className={sharedStyles.recipeControl}>
            <div className={sharedStyles.recipeHeading}>
              <label htmlFor="foreground-position-y">{wt('foreground.positionY')}</label>
              <span className={sharedStyles.recipeState}>
                <span className={sharedStyles.recipeValue}>{percentage(editingRecipe.foreground.positionY, true)}</span>
                {overrideFieldMarker('foreground', 'positionY')}
              </span>
            </div>
            <div className={sharedStyles.recipeInputPair}>
              <input
                id="foreground-position-y"
                aria-valuetext={percentage(editingRecipe.foreground.positionY, true)}
                type="range"
                min="-1"
                max="1"
                step="0.01"
                value={editingRecipe.foreground.positionY}
                disabled={busy}
                onPointerDown={handleForegroundPointerDown}
                onPointerUp={handleForegroundPointerEnd}
                onPointerCancel={handleForegroundPointerEnd}
                onBlur={handleForegroundPointerEnd}
                onChange={(event) => handleForegroundChange(
                  'positionY',
                  Number(event.target.value),
                  'Foreground Y',
                  event.timeStamp,
                  true,
                )}
              />
              <RecipeNumericInput
                {...recipeNumericSharedProps}
                field="foreground-position-y"
                label={wt('foreground.positionYExact')}
                value={editingRecipe.foreground.positionY * 100}
                min={-100}
                max={100}
                unit="%"
                onValidChange={(value, startedAt) => handleForegroundChange(
                  'positionY', value / 100, 'Foreground Y', startedAt, true,
                )}
              />
            </div>
          </div>
        </div>
        {!editingScope || (activeScope !== 'maskable' && activeScope !== 'play-store') ? (
          <div className={sharedStyles.recipeControl}>
            <div className={sharedStyles.recipeHeading}>
              <label htmlFor="foreground-padding">{wt('foreground.padding')}</label>
              <span className={sharedStyles.recipeState}>
                <span className={sharedStyles.recipeValue}>{percentage(editingRecipe.foreground.padding)}</span>
                {overrideFieldMarker('foreground', 'padding')}
              </span>
            </div>
            <div className={sharedStyles.recipeInputPair}>
              <input
                id="foreground-padding"
                aria-valuetext={percentage(editingRecipe.foreground.padding)}
                type="range"
                min="0"
                max="0.45"
                step="0.01"
                value={editingRecipe.foreground.padding}
                disabled={busy}
                onPointerDown={handleForegroundPointerDown}
                onPointerUp={handleForegroundPointerEnd}
                onPointerCancel={handleForegroundPointerEnd}
                onBlur={handleForegroundPointerEnd}
                onChange={(event) => handleForegroundChange(
                  'padding',
                  Number(event.target.value),
                  'Foreground padding',
                  event.timeStamp,
                )}
              />
              <RecipeNumericInput
                {...recipeNumericSharedProps}
                field="foreground-padding"
                label={wt('foreground.paddingExact')}
                value={editingRecipe.foreground.padding * 100}
                min={0}
                max={45}
                unit="%"
                onValidChange={(value, startedAt) => handleForegroundChange(
                  'padding', value / 100, 'Foreground padding', startedAt,
                )}
              />
            </div>
          </div>
        ) : null}
        {!editingScope || (activeScope !== 'maskable' && activeScope !== 'play-store') ? (
          <label className={sharedStyles.trimControl}>
            <input
              type="checkbox"
              aria-label={wt('foreground.trim')}
              checked={editingRecipe.foreground.trim}
              disabled={busy || (project.source.kind === 'path-only-svg' && !project.source.filledBounds)}
              onChange={handleTrimChange}
            />
            <span>
              <strong>{wt('foreground.trim')}</strong>
            </span>
            {overrideFieldMarker('foreground', 'trim')}
          </label>
        ) : null}
        {!editingScope || activeScope === 'base' || activeScope === 'adaptive' || activeScope === 'legacy' ? (
          <fieldset
            ref={registerAuthoritativeControl('effect')}
            data-doctor-fix-destination="effect"
            className={sharedStyles.effectControl}
            disabled={busy}
            tabIndex={-1}
            aria-describedby="foreground-effect-help"
          >
            <legend><span>{wt('foreground.effect')}</span>{overrideFieldMarker('foreground', 'effect')}</legend>
            <div className={sharedStyles.effectModes}>
              {foregroundEffects.map((effect) => (
                <label className={sharedStyles.effectOption} key={effect.value}>
                  <input
                    type="radio"
                    name="foreground-effect"
                    value={effect.value}
                    checked={foregroundEffect === effect.value}
                    onChange={(event) => handleForegroundEffectChange(event, effect.value)}
                  />
                  <span>{wt(effect.value === 'none'
                    ? 'foreground.effect.none'
                    : effect.value === 'drop-shadow'
                      ? 'foreground.effect.dropShadow'
                      : effect.value === 'cast-shadow'
                        ? 'foreground.effect.castShadow'
                        : 'foreground.effect.score')}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : (
          <small className={sharedStyles.controlHint}>
            {activeScope === 'monochrome'
              ? wt('foreground.effect.monochromeHelp')
              : activeScope === 'play-store'
                ? wt('foreground.effect.playStoreHelp')
                : activeScope === 'dark' || activeScope === 'tinted'
                  ? wt('foreground.effect.iosAppearanceHelp')
                  : wt('foreground.effect.maskableHelp')}
          </small>
        )}
      </div>
    </div>
  )
}
