import type { ChangeEvent, ReactElement, RefObject } from 'react'
import sharedStyles from '../../App.module.css'
import styles from './BackgroundPanel.module.css'
import type { BackgroundRecipe, Color, ForegroundRecipe, Target } from '../../model/types'
import type { TargetScope } from '../target-recipe-editor'
import type { DoctorFixControl } from './doctor-fix'
import { percentage } from './format'
import { RecipeNumericInput, type RecipeNumericSharedProps } from './RecipeNumericInput'
import type { WorkbenchTranslator } from './translators'
import type { BackgroundColorField, WorkbenchCopy } from './workbench-types'

type BackgroundPanelProps = Readonly<{
  activeScope: TargetScope
  registerAuthoritativeControl: (control: DoctorFixControl) => (node: HTMLElement | null) => void
  background: BackgroundRecipe
  backgroundColorControl: (field: BackgroundColorField, label: string, color: Color) => ReactElement
  backgroundImageError: WorkbenchCopy | undefined
  backgroundImageInputRef: RefObject<HTMLInputElement | null>
  busy: boolean
  commitBackgroundFit: (fit: 'cover' | 'contain') => void
  commitBackgroundKind: (kind: BackgroundRecipe['kind']) => void
  darkBackgroundIsOpaque: boolean
  darkBackgroundTransparencyExplicit: boolean
  displayBackgroundAlphaSummary: (value: BackgroundRecipe) => string
  displayWorkbenchCopy: (copy: WorkbenchCopy) => string
  editingDarkAppearance: boolean
  editingScope: Readonly<{ target: Target; scope: TargetScope }> | undefined
  handleBackgroundAngleChange: (value: number) => void
  handleBackgroundImage: (event: ChangeEvent<HTMLInputElement>) => Promise<void>
  handleBackgroundPositionChange: (field: 'positionX' | 'positionY', value: number) => void
  handleDarkTransparentBackground: () => void
  handleForegroundPointerDown: () => void
  handleForegroundPointerEnd: () => void
  overrideFieldMarker: (section: 'background' | 'foreground', field: keyof ForegroundRecipe | 'background') => ReactElement | null
  recipeNumericSharedProps: RecipeNumericSharedProps
  wt: WorkbenchTranslator
}>

export function BackgroundPanel({
  activeScope,
  registerAuthoritativeControl,
  background,
  backgroundColorControl,
  backgroundImageError,
  backgroundImageInputRef,
  busy,
  commitBackgroundFit,
  commitBackgroundKind,
  darkBackgroundIsOpaque,
  darkBackgroundTransparencyExplicit,
  displayBackgroundAlphaSummary,
  displayWorkbenchCopy,
  editingDarkAppearance,
  editingScope,
  handleBackgroundAngleChange,
  handleBackgroundImage,
  handleBackgroundPositionChange,
  handleDarkTransparentBackground,
  handleForegroundPointerDown,
  handleForegroundPointerEnd,
  overrideFieldMarker,
  recipeNumericSharedProps,
  wt,
}: BackgroundPanelProps) {
  return (
    <div className={sharedStyles.panel} data-workbench-section="background">
      <div className={sharedStyles.panelHeading}>
        <div>
          <h2>{wt('background.heading')}</h2>
        </div>
        <span className={sharedStyles.fileState}>
          {editingScope && activeScope === 'monochrome'
            ? wt('background.inheritedAndroid')
            : background.kind === 'image'
            ? `${wt('background.image')} · ${background.fit === 'cover' ? wt('background.cover') : wt('background.contain')}`
            : `${background.kind === 'solid' ? wt('background.solid') : wt('background.linear')} · ${displayBackgroundAlphaSummary(background)}`}
        </span>
      </div>
      {editingScope && activeScope === 'monochrome' ? (
        <div className={sharedStyles.scopeReadOnly}>
          {wt('background.monochromeInherited')}
        </div>
      ) : (
        <div className={sharedStyles.recipeEditor}>
        {editingDarkAppearance ? (
          <div className={sharedStyles.scopeReadOnly}>
            <button
              ref={registerAuthoritativeControl('ios-dark-transparent-background')}
              data-doctor-fix-destination="ios-dark-transparent-background"
              className={sharedStyles.scopeAction}
              type="button"
              disabled={busy || (background.kind === 'solid' && background.color.alpha === 0)}
              onClick={handleDarkTransparentBackground}
            >
              {wt('background.useTransparent')}
            </button>
            {darkBackgroundIsOpaque ? (
              <p role="alert">{wt('background.darkRequired')}</p>
            ) : darkBackgroundTransparencyExplicit ? (
              <p>{wt('background.darkExplicit')}</p>
            ) : (
              <p>{wt('background.darkValidation')}</p>
            )}
          </div>
        ) : null}
        <input
          ref={backgroundImageInputRef}
          className={styles.backgroundImageInput}
          type="file"
          tabIndex={-1}
          accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
          aria-label={wt('background.image.choose')}
          disabled={busy}
          onChange={handleBackgroundImage}
        />
        {editingScope ? (
          <div className={sharedStyles.overrideFieldHeading}>
            <span>{wt('background.type')}</span>
            {overrideFieldMarker('background', 'background')}
          </div>
        ) : null}
        <div
          ref={registerAuthoritativeControl('background')}
          data-doctor-fix-destination="background"
          className={styles.backgroundModes}
          role="group"
          aria-label={wt('background.type')}
          tabIndex={-1}
        >
          <button
            type="button"
            aria-pressed={background.kind === 'solid'}
            disabled={busy}
            onClick={() => commitBackgroundKind('solid')}
          >
            {wt('background.solid')}
          </button>
          <button
            type="button"
            aria-pressed={background.kind === 'linear-gradient'}
            disabled={busy}
            onClick={() => commitBackgroundKind('linear-gradient')}
          >
            {wt('background.linear')}
          </button>
          <button
            type="button"
            aria-pressed={background.kind === 'image'}
            aria-describedby={backgroundImageError ? 'background-image-error' : undefined}
            disabled={busy}
            onClick={() => commitBackgroundKind('image')}
          >
            {wt('background.image')}
          </button>
        </div>
        {background.kind === 'solid' ? backgroundColorControl('solid', wt('background.heading'), background.color) : background.kind === 'linear-gradient' ? (
          <div className={sharedStyles.gradientControls}>
            {backgroundColorControl('start', wt('background.gradientStart'), background.startColor)}
            {backgroundColorControl('end', wt('background.gradientEnd'), background.endColor)}
            <div className={sharedStyles.recipeControl}>
              <div className={sharedStyles.recipeHeading}>
                <label htmlFor="background-angle">{wt('background.angle')}</label>
                <span className={sharedStyles.recipeState}>
                  <span className={sharedStyles.recipeValue}>{background.angleDegrees}°</span>
                  {overrideFieldMarker('background', 'background')}
                </span>
              </div>
              <div className={sharedStyles.recipeInputPair}>
                <input
                  id="background-angle"
                  type="range"
                  min="0"
                  max="359"
                  step="1"
                  value={background.angleDegrees}
                  disabled={busy}
                  onPointerDown={handleForegroundPointerDown}
                  onPointerUp={handleForegroundPointerEnd}
                  onPointerCancel={handleForegroundPointerEnd}
                  onBlur={handleForegroundPointerEnd}
                  onChange={(event) => handleBackgroundAngleChange(Number(event.target.value))}
                />
                <RecipeNumericInput
                  {...recipeNumericSharedProps}
                  field="background-angle"
                  label={wt('background.angleExact')}
                  value={background.angleDegrees}
                  min={0}
                  max={359}
                  unit="°"
                  onValidChange={(value) => handleBackgroundAngleChange(value)}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className={sharedStyles.backgroundImageControls}>
            <div className={styles.backgroundAsset}>
              <span className={styles.backgroundAssetMark} aria-hidden="true">IMG</span>
              <span className={styles.backgroundAssetName}>
                <strong title={background.image.name}>{background.image.name}</strong>
                <small>{wt('background.imageNormalized', { width: background.image.width, height: background.image.height })}</small>
              </span>
              <button
                type="button"
                aria-describedby={backgroundImageError ? 'background-image-error' : undefined}
                disabled={busy}
                onClick={() => backgroundImageInputRef.current?.click()}
              >
                {wt('background.replace')}
              </button>
            </div>
            <div className={sharedStyles.recipeControl}>
              <div className={sharedStyles.recipeHeading}>
                <span>{wt('background.fit')}</span>
                {overrideFieldMarker('background', 'background')}
              </div>
              <div className={`${styles.backgroundModes} ${styles.fitModes}`} role="group" aria-label={wt('background.fitLabel')}>
                <button
                  type="button"
                  aria-pressed={background.fit === 'cover'}
                  disabled={busy}
                  onClick={() => commitBackgroundFit('cover')}
                >
                  {wt('background.cover')}
                </button>
                <button
                  type="button"
                  aria-pressed={background.fit === 'contain'}
                  disabled={busy}
                  onClick={() => commitBackgroundFit('contain')}
                >
                  {wt('background.contain')}
                </button>
              </div>
            </div>
            <div className={sharedStyles.framingGrid}>
              <div className={sharedStyles.recipeControl}>
                <div className={sharedStyles.recipeHeading}>
                  <label htmlFor="background-image-position-x">{wt('background.positionX')}</label>
                  <span className={sharedStyles.recipeState}>
                    <span className={sharedStyles.recipeValue}>{percentage(background.positionX, true)}</span>
                    {overrideFieldMarker('background', 'background')}
                  </span>
                </div>
                <div className={sharedStyles.recipeInputPair}>
                  <input
                    id="background-image-position-x"
                    type="range"
                    min="-1"
                    max="1"
                    step="0.01"
                    value={background.positionX}
                    disabled={busy}
                    onPointerDown={handleForegroundPointerDown}
                    onPointerUp={handleForegroundPointerEnd}
                    onPointerCancel={handleForegroundPointerEnd}
                    onBlur={handleForegroundPointerEnd}
                    onChange={(event) => handleBackgroundPositionChange('positionX', Number(event.target.value))}
                  />
                  <RecipeNumericInput
                    {...recipeNumericSharedProps}
                    field="background-image-position-x"
                    label={wt('background.positionXExact')}
                    value={background.positionX * 100}
                    min={-100}
                    max={100}
                    unit="%"
                    onValidChange={(value) => handleBackgroundPositionChange('positionX', value / 100)}
                  />
                </div>
              </div>
              <div className={sharedStyles.recipeControl}>
                <div className={sharedStyles.recipeHeading}>
                  <label htmlFor="background-image-position-y">{wt('background.positionY')}</label>
                  <span className={sharedStyles.recipeState}>
                    <span className={sharedStyles.recipeValue}>{percentage(background.positionY, true)}</span>
                    {overrideFieldMarker('background', 'background')}
                  </span>
                </div>
                <div className={sharedStyles.recipeInputPair}>
                  <input
                    id="background-image-position-y"
                    type="range"
                    min="-1"
                    max="1"
                    step="0.01"
                    value={background.positionY}
                    disabled={busy}
                    onPointerDown={handleForegroundPointerDown}
                    onPointerUp={handleForegroundPointerEnd}
                    onPointerCancel={handleForegroundPointerEnd}
                    onBlur={handleForegroundPointerEnd}
                    onChange={(event) => handleBackgroundPositionChange('positionY', Number(event.target.value))}
                  />
                  <RecipeNumericInput
                    {...recipeNumericSharedProps}
                    field="background-image-position-y"
                    label={wt('background.positionYExact')}
                    value={background.positionY * 100}
                    min={-100}
                    max={100}
                    unit="%"
                    onValidChange={(value) => handleBackgroundPositionChange('positionY', value / 100)}
                  />
                </div>
              </div>
            </div>
            <small className={sharedStyles.controlHint}>{wt('background.positionHelp')}</small>
          </div>
        )}
          {backgroundImageError ? (
            <p id="background-image-error" className={sharedStyles.fieldError} role="alert">
              {displayWorkbenchCopy(backgroundImageError)}
            </p>
          ) : null}
        </div>
      )}
    </div>
  )
}
