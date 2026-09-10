import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent as ReactClipboardEvent,
  type DragEvent as ReactDragEvent,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type SyntheticEvent,
} from 'react'
import styles from './App.module.css'
import { IconError } from './core/IconError'
import {
  exportService,
  type DeliveryCompilationAttempt,
  type ExportPhase,
  type WarningReviewDecision,
} from './export/export-project'
import type { DeliveryManifestRevision } from './export/delivery-manifest'
import type { ExtrasBundle } from './export/extras-compiler'
import { createExtrasService } from './export/extras-service'
import {
  doctorIssueFromError,
  serializeDoctorDiagnostics,
  type DoctorIssue,
} from './diagnostics/issues'
import {
  createLivePreflightSnapshot,
  type LivePreflightSnapshot,
} from './diagnostics/live-preflight'
import { rasterImporter } from './import/raster'
import { isEditableControl, parseSourceTransfer, type SourceTransferKind } from './import/source-transfer'
import { importSvgSource } from './import/svg-source'
import { createDefaultProject, isolateProject, replaceProjectSource } from './model/project'
import { resolveTargetRecipe } from './model/target-recipe'
import { resolveTargetDeliveryPlan } from './platforms/delivery-plan'
import { isSupportedTarget, supportedTargets } from './platforms/supported-targets'
import type {
  AndroidLegacyShape,
  AndroidTargetOverrides,
  BackgroundRecipe,
  CatalogLicense,
  Color,
  ForegroundEffect,
  ForegroundRecipe,
  ImportedCatalog,
  ImportedSource,
  ImportedText,
  IosTargetOverrides,
  MacosTargetOverrides,
  ProjectDocument,
  RecipeOverride,
  SharedRecipe,
  SourceOrigin,
  Target,
  TargetOverrides,
  TargetRecipeContext,
  WebTargetOverrides,
  WindowsWin32TargetOverrides,
} from './model/types'
import { resolveAndroidLegacyClip } from './platforms/android/legacy-shape'
import { fixtureCatalog } from './platforms/fixtures/catalog'
import { renderIosAppearancePixels } from './platforms/ios/appearance'
import {
  openIconProject,
  saveIconProject,
  saveReadOnlyAssets,
  type ReadOnlyProjectOpenResult,
} from './project-file/icon-project'
import { browserProjectShareAdapter } from './project-file/browser-project-share'
import { shareIconProject, type ProjectShareAdapter } from './project-file/project-share'
import { recoveryService } from './recovery/recovery'
import { createRenderPlan, createRenderProject } from './render/plan'
import { renderPlanPixels, renderProjectPixels } from './render/raster'
import {
  beginProjectGesture,
  cancelProjectGesture,
  commitProject,
  createProjectHistory,
  endProjectGesture,
  redoProject,
  sameProjectDocument,
  undoProject,
  updateProjectGesture,
  type ProjectHistory,
} from './history/project-history'
import { recipePresetCatalog, type RecipePreset } from './recipe-presets/catalog'
import {
  applyRecipePresetToHistory,
  diffRecipePreset,
  type RecipePresetDiffValue,
} from './recipe-presets/recipe-presets'
import { sourceExampleCatalog } from './source-examples/catalog'
import { sourceTextCatalog, sourceTextRenderer } from './source-text/catalog'
import { sourceTextCompiler } from './source-text/compiler'
import { countGraphemeClusters, normalizeGraphemePolicyText } from './source-text/graphemes'
import { isFontAssetCached } from './pwa/font-cache'
import { usePwaRuntime, type PwaRuntime } from './pwa/runtime'
import {
  acquireArtifactGalleryOwner,
  armArtifactGalleryPreviewPaintHandshake,
  nextArtifactGalleryLeaseId,
  notifyArtifactGalleryPreviewPaintConsumed,
  performanceMetricNames,
  readArtifactGalleryQualificationContext,
  recordArtifactGalleryObjectUrl,
  recordArtifactGalleryMeasure,
  recordPerformanceMeasure,
  releaseArtifactGalleryOwner,
  type ArtifactGalleryLeaseIdentity,
} from './performance/metrics'
import {
  createSourceIconsService,
  sourceIconResultFromCatalogSource,
  sourceIconReplacementIdentity,
  sourceIconResultIdentity,
  type SourceIconResult,
  type SourceIconActionOutcome,
  type SourceIconSearchWindow,
} from './source-icons/service'
import { offlineSourceIconRegistry } from './source-icons/registry'
import { openSourceIconRegistry } from './source-icons/open-source-registry'
import { createCompositeSourceIconRegistry } from './source-icons/composite-registry'
import { iconifySourceIconRegistry } from './source-icons/iconify-registry'
import { compileCatalogSource } from './source-icons/compiler'
import {
  createTranslator,
  displayLocaleOptions,
  localizedMessage,
  persistDisplayLocale,
  readDisplayLocale,
  translateDoctorIssue,
  translateLocalizedMessage,
  type DisplayLocale,
  type LocalizedMessage,
} from './presentation/display-locale'
import {
  applyWorkbenchAppearance,
  persistAppearancePreference,
  readAppearancePreference,
  readSystemAppearance,
  resolveWorkbenchAppearance,
  subscribeToSystemAppearance,
} from './presentation/appearance-preference'
import {
  createWorkbenchTranslator,
  presentExtrasRequestError,
  presentRecoveryWarning,
  translateStoredWorkbenchMessage,
  workbenchMessage,
  type WorkbenchMessage,
  type WorkbenchMessageId,
} from './presentation/workbench-messages'
import {
  projectDownloadReview,
  type DownloadReviewProjection,
} from './presentation/download-review'
import {
  isBrowserDisplayableArtifact,
  projectArtifactGallery,
  type ArtifactGalleryEntry,
  type ArtifactGalleryProjection,
} from './presentation/artifact-gallery'
import {
  createArtifactGalleryAttemptBinding,
  type ArtifactGalleryAttemptBinding,
} from './presentation/artifact-gallery-attempt-binding'
import {
  deriveScenarioGallery,
  type ScenarioGalleryId,
  type ScenarioGalleryItem,
} from './presentation/scenario-gallery'
import {
  blockedReasonForWorkbenchCommand,
  resolveWorkbenchShortcut,
  workbenchCommandIds,
  workbenchCommandRegistry,
  type WorkbenchCommand,
  type WorkbenchCommandBlockedReason,
  type WorkbenchCommandId,
  type WorkbenchPlatform,
  type WorkbenchShortcut,
} from './workbench/command-registry'

const defaultSourceIconRegistry = createCompositeSourceIconRegistry({
  offlineCore: offlineSourceIconRegistry,
  openSource: openSourceIconRegistry,
  iconify: iconifySourceIconRegistry,
})
const defaultSourceIconsService = createSourceIconsService({
  registry: defaultSourceIconRegistry,
  resolver: compileCatalogSource,
})

type SourceIconsService = ReturnType<typeof createSourceIconsService>

const targets = supportedTargets

const artifactGalleryAppearanceMessageIds = Object.freeze({
  Any: 'gallery.appearance.any',
  Dark: 'gallery.appearance.dark',
  Tinted: 'gallery.appearance.tinted',
  Default: 'gallery.appearance.default',
  'N/A': 'gallery.appearance.na',
} satisfies Record<ArtifactGalleryEntry['appearance'], WorkbenchMessageId>)

const workbenchCommandMessageIds: Readonly<Record<WorkbenchCommandId, WorkbenchMessageId>> = Object.freeze({
  'project.save': 'commands.project.save',
  'project.open': 'commands.project.open',
  'history.undo': 'commands.history.undo',
  'history.redo': 'commands.history.redo',
  'comparison.start': 'commands.comparison.start',
  'comparison.update-baseline': 'commands.comparison.updateBaseline',
  'comparison.exit': 'commands.comparison.exit',
  'preview.target.select': 'commands.preview.targetSelect',
  'preview.scenario.select': 'commands.preview.scenarioSelect',
  'doctor.open': 'commands.doctor.open',
  'download-review.open': 'commands.downloadReview.open',
  'help.open': 'commands.help.open',
})

function currentWorkbenchPlatform(): WorkbenchPlatform {
  return /^(Mac|iPhone|iPad|iPod)/.test(window.navigator.platform) ? 'macos' : 'other'
}

function workbenchShortcutLabel(shortcut: WorkbenchShortcut, platform: WorkbenchPlatform): string {
  if (shortcut === '?') return shortcut
  const primary = platform === 'macos' ? '⌘' : 'Ctrl+'
  if (shortcut === 'Primary+Shift+Z') return platform === 'macos' ? '⇧⌘Z' : 'Ctrl+Shift+Z'
  return `${primary}${shortcut.at(-1)}`
}

function enabledSupportedTargetsFor(project: Pick<ProjectDocument, 'enabledTargets'>): readonly Target[] {
  return project.enabledTargets.filter(isSupportedTarget)
}

function firstEnabledSupportedTarget(project: Pick<ProjectDocument, 'enabledTargets'>): Target {
  return enabledSupportedTargetsFor(project)[0] ?? 'android'
}

function createTargetRefRecord(): Record<Target, HTMLButtonElement | null> {
  return Object.fromEntries(targets.map((target) => [target.id, null])) as Record<Target, HTMLButtonElement | null>
}

const sourceTabs = [
  { id: 'icons', messageId: 'source.tab.icons' },
  { id: 'image', messageId: 'source.tab.image' },
  { id: 'text', messageId: 'source.tab.text' },
] as const

const catalogCategories = [
  { id: 'all', messageId: 'source.category.all' },
  { id: 'open-source', messageId: 'source.category.openSource' },
  { id: 'brands', messageId: 'source.category.brands' },
  { id: 'emoji', messageId: 'source.category.emoji' },
] as const

const previewScenes = [
  { id: 'home-screen', messageId: 'preview.scene.home' },
  { id: 'canvas', messageId: 'preview.scene.canvas' },
] as const

const scenarioGalleryGroups = deriveScenarioGallery()
const scenarioGalleryScenarios = scenarioGalleryGroups.flatMap((group) => group.scenarios)

type SourceView = (typeof sourceTabs)[number]['id']
type CatalogCategory = (typeof catalogCategories)[number]['id']
type PreviewScene = (typeof previewScenes)[number]['id']
type WorkbenchStatus = string | LocalizedMessage | WorkbenchMessage
type TargetScope = 'adaptive' | 'any' | 'base' | 'dark' | 'monochrome' | 'legacy' | 'play-store' | 'tinted' | 'maskable' | 'appicon' | 'win32-appicon'
type IosAppearance = 'dark' | 'tinted'
type DoctorFixControl = 'background' | 'effect' | 'foreground-scale' | 'ios-dark-transparent-background'

type DoctorFixDestination = Readonly<{
  target: Target
  scope: TargetScope
  control: DoctorFixControl
  property: string
  severity: DoctorIssue['severity']
  alternative?: string
}>

const sourceExamples = sourceExampleCatalog.list()
const sourceFonts = sourceTextCatalog.list()
const defaultSourceFontId = sourceFonts[0]?.id ?? ''
const sourceTextSpacingValues = sourceTextRenderer.layout.letterSpacing.values
const defaultSourceTextSpacing = sourceTextRenderer.layout.letterSpacing.default

function textSpacingLabel(value: number): string {
  return `${value} em`
}
const androidFixtures = fixtureCatalog.get('android')
if (androidFixtures.spec.platform !== 'android') throw new Error('Expected Android fixture.')
const androidLegacySpec = androidFixtures.spec.spec.legacy
const androidAdaptiveSpec = androidFixtures.spec.spec.adaptive
const iosFixtures = fixtureCatalog.get('ios')
const webFixtures = fixtureCatalog.get('web')
if (webFixtures.spec.platform !== 'web') throw new Error('Expected Web fixture.')
const webMaskableSafeZone = webFixtures.spec.spec.maskableSafeZone
const androidLegacyShapes = ['square', 'squircle', 'circle'] as const satisfies readonly AndroidLegacyShape[]
const defaultTargetScopes: Readonly<Record<Target, TargetScope>> = {
  android: 'adaptive',
  ios: 'any',
  web: 'base',
  macos: 'appicon',
  'windows-win32': 'win32-appicon',
}
const targetScopeMessageIds = {
  adaptive: 'scope.adaptive',
  any: 'scope.any',
  base: 'scope.base',
  appicon: 'scope.appicon',
  'win32-appicon': 'scope.win32AppIcon',
  dark: 'scope.dark',
  monochrome: 'scope.monochrome',
  legacy: 'scope.legacy',
  'play-store': 'scope.playStore',
  tinted: 'scope.tinted',
  maskable: 'scope.maskable',
} as const

const doctorFixDestinations: Readonly<Record<string, DoctorFixDestination>> = Object.freeze({
  'android.launcher.adaptive.safe-zone': Object.freeze({
    target: 'android',
    scope: 'adaptive',
    control: 'foreground-scale',
    property: 'Foreground Scale',
    severity: 'warning',
    alternative: 'Position X/Y is an alternative',
  }),
  'android.play.icon.no-pre-mask': Object.freeze({
    target: 'android',
    scope: 'play-store',
    control: 'background',
    property: 'Background',
    severity: 'warning',
  }),
  'android.play.icon.no-outer-shadow': Object.freeze({
    target: 'android',
    scope: 'adaptive',
    control: 'effect',
    property: 'Effect',
    severity: 'warning',
  }),
  'web.maskable.safe-zone': Object.freeze({
    target: 'web',
    scope: 'maskable',
    control: 'foreground-scale',
    property: 'Foreground Scale',
    severity: 'warning',
    alternative: 'Position X/Y is an alternative',
  }),
  'web.maskable.transparency': Object.freeze({
    target: 'web',
    scope: 'maskable',
    control: 'background',
    property: 'Background',
    severity: 'warning',
  }),
  'ios.appicon.dark-has-transparency': Object.freeze({
    target: 'ios',
    scope: 'dark',
    control: 'ios-dark-transparent-background',
    property: 'Use transparent background',
    severity: 'error',
  }),
})

const singleColumnQuery = '(max-width: 1179px)'
const compactEditingQuery = '(max-width: 899px)'
const compareLayoutQuery = '(min-width: 1180px)'
const defaultBackgroundColor: Color = { red: 11, green: 107, blue: 211, alpha: 255 }

type ResponsiveFocusTarget = Readonly<{
  tagName: string
  recipeNumeric?: boolean
  id?: string
  ariaLabel?: string
  section?: string
  name?: string
  value?: string
  inputType?: string
  text?: string
}>

type WorkbenchCopy = string | LocalizedMessage | WorkbenchMessage

type WorkbenchError = Readonly<{
  surface: 'project' | 'source' | 'preview' | 'doctor'
  message: WorkbenchCopy
  sourceControl?: 'icons' | 'image' | 'text'
  projectControl?: 'save' | 'share' | 'open' | 'extract' | 'clear'
}>

function revealInClosedDetails(element: HTMLElement): void {
  let details = element.closest<HTMLDetailsElement>('details:not([open])')
  while (details) {
    details.open = true
    details = details.parentElement?.closest<HTMLDetailsElement>('details:not([open])') ?? null
  }
}

function captureResponsiveFocusTarget(): ResponsiveFocusTarget | undefined {
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || active === document.body) return undefined
  const text = active.textContent?.replace(/\s+/g, ' ').trim()
  const section = active.closest<HTMLElement>('[data-workbench-section]')?.dataset.workbenchSection
  const name = active.getAttribute('name')
  const value = active instanceof HTMLInputElement ? active.value : active.getAttribute('value')
  const inputType = active instanceof HTMLInputElement ? active.type : undefined
  return {
    tagName: active.tagName,
    ...(active.dataset.recipeNumeric === 'true' ? { recipeNumeric: true } : {}),
    ...(active.id ? { id: active.id } : {}),
    ...(active.getAttribute('aria-label') ? { ariaLabel: active.getAttribute('aria-label') ?? undefined } : {}),
    ...(section ? { section } : {}),
    ...(name ? { name } : {}),
    ...(value ? { value } : {}),
    ...(inputType ? { inputType } : {}),
    ...(text ? { text } : {}),
  }
}

function restoreResponsiveFocusTarget(target: ResponsiveFocusTarget): boolean {
  const scope = (target.section
    ? [...document.querySelectorAll<HTMLElement>('[data-workbench-section]')].find((candidate) => (
        candidate.dataset.workbenchSection === target.section
      ))
    : undefined) ?? document
  const candidates = [...scope.querySelectorAll<HTMLElement>(target.tagName.toLowerCase())]
  const byId = target.id ? document.getElementById(target.id) : null
  const byAriaLabel = target.ariaLabel
    ? candidates.find((candidate) => candidate.getAttribute('aria-label') === target.ariaLabel)
    : undefined
  const byFormIdentity = target.name
    ? candidates.find((candidate) => (
        candidate.getAttribute('name') === target.name
        && (!(candidate instanceof HTMLInputElement) || (
          candidate.value === target.value && candidate.type === target.inputType
        ))
      ))
    : undefined
  const byText = target.text
    ? candidates.find((candidate) => (
        candidate.textContent?.replace(/\s+/g, ' ').trim() === target.text
      ))
    : undefined
  const candidate = byId ?? byAriaLabel ?? byFormIdentity ?? byText
  if (!candidate || candidate.matches(':disabled')) return false
  revealInClosedDetails(candidate)
  candidate.focus({ preventScroll: true })
  return document.activeElement === candidate
}

function hasProjectGestureChange(history: ProjectHistory | undefined): boolean {
  return Boolean(
    history?.gestureStart
    && !sameProjectDocument(history.gestureStart, history.present),
  )
}

function useSingleColumnLayout(onBeforeChange: () => void): { singleColumn: boolean; compactEditing: boolean } {
  const readLayout = () => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return { singleColumn: false, compactEditing: false }
    }
    return {
      singleColumn: window.matchMedia(singleColumnQuery).matches,
      compactEditing: window.matchMedia(compactEditingQuery).matches,
    }
  }
  const [layout, setLayout] = useState(readLayout)
  const onBeforeChangeRef = useRef(onBeforeChange)

  useEffect(() => {
    onBeforeChangeRef.current = onBeforeChange
  }, [onBeforeChange])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const singleColumnMedia = window.matchMedia(singleColumnQuery)
    const compactEditingMedia = window.matchMedia(compactEditingQuery)
    const handleChange = () => {
      onBeforeChangeRef.current()
      setLayout(readLayout())
    }
    singleColumnMedia.addEventListener('change', handleChange)
    compactEditingMedia.addEventListener('change', handleChange)
    return () => {
      singleColumnMedia.removeEventListener('change', handleChange)
      compactEditingMedia.removeEventListener('change', handleChange)
    }
  }, [])

  return layout
}

function useCompareLayout(onChange: (matches: boolean) => void): boolean {
  const [matches, setMatches] = useState(() => (
    typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia(compareLayoutQuery).matches
  ))
  const onChangeRef = useRef(onChange)

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const media = window.matchMedia(compareLayoutQuery)
    const handleChange = (event: MediaQueryListEvent) => {
      onChangeRef.current(event.matches)
      setMatches(event.matches)
    }
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])

  return matches
}

function colorHex(color: Color): string {
  return `#${[color.red, color.green, color.blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

function colorFromHex(hex: string, alpha = 255): Color {
  return {
    red: Number.parseInt(hex.slice(1, 3), 16),
    green: Number.parseInt(hex.slice(3, 5), 16),
    blue: Number.parseInt(hex.slice(5, 7), 16),
    alpha,
  }
}

function alphaPercentage(alpha: number): string {
  return `${Math.round((alpha / 255) * 100)}%`
}

type AppProps = Readonly<{
  exporter?: typeof exportService
  extrasService?: ReturnType<typeof createExtrasService>
  recovery?: typeof recoveryService
  textCompiler?: typeof sourceTextCompiler
  sourceIcons?: ReturnType<typeof createSourceIconsService>
  pwaRuntime?: PwaRuntime
  projectShareAdapter?: ProjectShareAdapter
  createLivePreflight?: typeof createLivePreflightSnapshot
}>

type ForegroundNumericField = 'scale' | 'positionX' | 'positionY' | 'padding'
type RecipeNumericField =
  | 'foreground-scale'
  | 'foreground-position-x'
  | 'foreground-position-y'
  | 'foreground-padding'
  | 'background-angle'
  | 'background-image-position-x'
  | 'background-image-position-y'
const recipeNumericFieldLabels: Readonly<Record<RecipeNumericField, string>> = Object.freeze({
  'foreground-scale': 'Foreground scale',
  'foreground-position-x': 'Foreground position X',
  'foreground-position-y': 'Foreground position Y',
  'foreground-padding': 'Foreground padding',
  'background-angle': 'Background angle',
  'background-image-position-x': 'Background image X',
  'background-image-position-y': 'Background image Y',
})
type RecipeNumericDraft = Readonly<{
  field: RecipeNumericField
  value: string
  error?: WorkbenchMessage
}>
type RecipeNumericInputProps = Readonly<{
  locale: DisplayLocale
  field: RecipeNumericField
  label: string
  value: number
  min: number
  max: number
  unit: '%' | '°'
  draft?: RecipeNumericDraft
  disabled: boolean
  onBegin: (field: RecipeNumericField, value: string) => void
  onDraft: (draft: RecipeNumericDraft) => void
  onValidChange: (value: number, startedAt: number) => void
  onFinish: (field: RecipeNumericField) => void
  onCancel: (field: RecipeNumericField) => void
}>

function RecipeNumericInput({
  locale,
  field,
  label,
  value,
  min,
  max,
  unit,
  draft,
  disabled,
  onBegin,
  onDraft,
  onValidChange,
  onFinish,
  onCancel,
}: RecipeNumericInputProps) {
  const displayedValue = String(Math.round(value))
  const activeDraft = draft?.field === field ? draft : undefined
  const errorId = `${field}-numeric-error`
  // Uncontrolled while editing: the DOM holds the truth, so an interleaved
  // render (async status, automation fill) can never swallow in-flight input.
  // External value changes (project load, preset, undo) sync the DOM only when
  // the field is not focused.
  const inputRef = useRef<HTMLInputElement | null>(null)
  const shownValueRef = useRef(displayedValue)
  useEffect(() => {
    const element = inputRef.current
    if (!element) return
    if (activeDraft) {
      // Editing: the DOM holds the user's draft and stays untouched.
      shownValueRef.current = element.value
      return
    }
    if (document.activeElement === element) return
    if (shownValueRef.current === displayedValue) return
    element.value = displayedValue
    shownValueRef.current = displayedValue
  })
  const writeShown = (next: string) => {
    const element = inputRef.current
    if (element) element.value = next
    shownValueRef.current = next
  }
  return (
    <div className={styles.recipeNumericControl}>
      <label className={styles.recipeNumericField}>
        <span className={styles.visuallyHidden}>{label}</span>
        <input
          ref={inputRef}
          type="text"
          role="spinbutton"
          inputMode="text"
          data-recipe-numeric="true"
          aria-label={label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={Math.round(value)}
          aria-valuetext={`${displayedValue}${unit}`}
          aria-invalid={Boolean(activeDraft?.error)}
          aria-describedby={activeDraft?.error ? errorId : undefined}
          defaultValue={displayedValue}
          disabled={disabled}
          onFocus={(event) => onBegin(field, event.currentTarget.value)}
          onChange={(event) => {
            shownValueRef.current = event.target.value
            const nextDraft = event.target.value
            const trimmed = nextDraft.trim()
            const incomplete = trimmed === ''
              || /^[+-]$/.test(trimmed)
              || /^[+-]?\.$/.test(trimmed)
              || /^[+-]?\d+\.$/.test(trimmed)
              || /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)[eE][+-]?$/.test(trimmed)
            if (incomplete) {
              onDraft({ field, value: nextDraft, error: workbenchMessage('error.numericComplete', { field }) })
              return
            }
            if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
              onDraft({ field, value: nextDraft, error: workbenchMessage('error.numericValue', { field }) })
              return
            }
            const numeric = Number(trimmed)
            if (!Number.isFinite(numeric)) {
              onDraft({ field, value: nextDraft, error: workbenchMessage('error.numericFinite', { field }) })
              return
            }
            if (numeric < min || numeric > max) {
              onDraft({
                field,
                value: nextDraft,
                error: workbenchMessage('error.numericRange', { field, min, max, unit }),
              })
              return
            }
            if (Math.abs(numeric - Math.round(numeric)) > Number.EPSILON) {
              onDraft({
                field,
                value: nextDraft,
                error: workbenchMessage('error.numericStep', { field, value: trimmed, unit }),
              })
              return
            }
            onDraft({ field, value: nextDraft })
            onValidChange(numeric, event.timeStamp)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault()
              const parsed = Number(activeDraft?.value ?? displayedValue)
              const base = Number.isFinite(parsed) && Number.isInteger(parsed) && parsed >= min && parsed <= max
                ? parsed
                : Math.round(value)
              const next = base + (event.key === 'ArrowUp' ? 1 : -1)
              if (next < min || next > max) return
              writeShown(String(next))
              onDraft({ field, value: String(next) })
              onValidChange(next, event.timeStamp)
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              onFinish(field)
              event.currentTarget.blur()
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              onCancel(field)
              event.currentTarget.blur()
            }
          }}
          onBlur={() => onFinish(field)}
        />
        <span aria-hidden="true">{unit}</span>
      </label>
      {activeDraft?.error ? (
        <p id={errorId} className={styles.fieldError} role="alert">
          {translateStoredWorkbenchMessage(locale, activeDraft.error)}
        </p>
      ) : null}
    </div>
  )
}
type BackgroundColorField = 'solid' | 'start' | 'end'
type DoctorState = 'unvalidated' | 'validating' | 'prepared' | 'reviewing' | 'passed' | 'passed-with-warnings' | 'failed'
type LivePreflightState = Readonly<
  | { state: 'pending'; project: ProjectDocument }
  | { state: 'ready'; project: ProjectDocument; snapshot: LivePreflightSnapshot }
  | { state: 'rejected'; project: ProjectDocument }
>
type DoctorResult = Readonly<{
  state: Exclude<DoctorState, 'unvalidated'>
  project: ProjectDocument
  attempt?: DeliveryCompilationAttempt
  issues: readonly DoctorIssue[]
  phase: ExportPhase
}>
type PendingDoctorFix = Readonly<{
  phase: 'focus' | 'navigate' | 'refocus' | 'restore'
  destination: DoctorFixDestination
  doctorResult: DoctorResult
  issueId: string
  previousTarget: Target
  previousScopes: Readonly<Record<Target, TargetScope>>
  previousCustomizeOpen: boolean
}>
type WarningReviewState = Readonly<{
  project: ProjectDocument
  attempt: DeliveryCompilationAttempt
  warnings: readonly DoctorIssue[]
  reviewedConfirmationKeys: readonly string[]
}>
type ActiveDeliveryRun = {
  readonly project: ProjectDocument
  target: Target
  readonly controller: AbortController
  binding?: ArtifactGalleryAttemptBinding
  galleryRequestGeneration: number
  requestGalleryTarget?: (target: Target) => void
  preparation?: Promise<Readonly<{
    attempt: DeliveryCompilationAttempt
    manifest: DeliveryManifestRevision
    issues: readonly DoctorIssue[]
  }>>
  attempt?: DeliveryCompilationAttempt
  manifest?: DeliveryManifestRevision
  issues: readonly DoctorIssue[]
  phase: ExportPhase
  state: 'preparing' | 'prepared' | 'cancelled' | 'failed' | 'complete'
  downloadRequested: boolean
  qualificationTiming?: {
    readonly startedAt: number
    readonly target: Target
    activeTargetConsumed: boolean
    activeTargetPreparedAt?: number
    allTargetsConsumed: boolean
    previewVisibleConsumed: boolean
  }
}
type ArtifactGalleryState = Readonly<{
  project: ProjectDocument
  target: Target
  phase: 'editing' | 'out-of-scope' | 'preparing' | 'prepared' | 'cancelled' | 'failed'
  attempt?: DeliveryCompilationAttempt
  manifest?: DeliveryManifestRevision
}>

function deriveArtifactGalleryPhase(
  run: Pick<ActiveDeliveryRun, 'state' | 'target'>,
  manifest: DeliveryManifestRevision,
): ArtifactGalleryState['phase'] {
  if (run.state === 'failed') return 'failed'
  if (run.state === 'cancelled') return 'cancelled'
  const targetStatus = manifest.targets.find((state) => state.target === run.target)?.status
  if (targetStatus === 'failed') return 'failed'
  return targetStatus === 'ready' ? 'prepared' : 'preparing'
}

type ArtifactPreviewState = Readonly<{
  attemptId: string
  projectIdentity: string
  generation: number
  artifactIdentity: string
  leaseId: string
  target: Target
  visibleStartedAt?: number
  url: string
}>
type PendingArtifactGallerySelection = Readonly<{
  startedAt: number
  operation: 'target' | 'artifact'
  projectIdentity: string
  attemptId: string
  generation: number
  target: Target
  artifactIdentity?: string
}>
type DownloadReviewState = Readonly<{
  project: ProjectDocument
  projectGeneration: number
  manifest: DeliveryManifestRevision
  selectedArtifactIdentity?: string
  focusedTreeItemId?: string
  reviewConfirmed?: boolean
  phase: 'preparing' | 'reviewing' | 'finalizing' | 'complete' | 'failed'
}>
type DownloadReviewResolver = Readonly<{
  attempt: DeliveryCompilationAttempt
  resolve: (confirmed: boolean) => void
}>
type WarningReviewResolver = Readonly<{
  attempt: DeliveryCompilationAttempt
  resolve: (decision: WarningReviewDecision) => void
}>

function downloadReviewTreeItemIds(
  projection: DownloadReviewProjection,
  includeDoctor: boolean,
): readonly string[] {
  return [
    ...projection.groups.flatMap((group) => [
      `group:${group.target}`,
      ...group.entries.map(({ entry }) => `entry:${entry.artifactIdentity}`),
    ]),
    ...(includeDoctor ? ['doctor'] : []),
  ]
}

function reconcileDownloadReviewTreeItemId(
  projection: DownloadReviewProjection,
  currentTreeItemId: string | undefined,
  includeDoctor: boolean,
): string | undefined {
  const treeItemIds = downloadReviewTreeItemIds(projection, includeDoctor)
  if (currentTreeItemId && treeItemIds.includes(currentTreeItemId)) return currentTreeItemId
  if (projection.selected) return `entry:${projection.selected.entry.artifactIdentity}`
  return treeItemIds[0]
}
type TextCompilationState = Readonly<
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'ready'; source: ImportedText }
  | { state: 'error'; message: WorkbenchCopy }
>

type ExtrasBundleState = Readonly<
  | { state: 'pending'; project: ProjectDocument }
  | { state: 'ready'; project: ProjectDocument; bundle: ExtrasBundle }
  | { state: 'error'; project: ProjectDocument; message: WorkbenchCopy }
>

type ExtrasProgressFacts = Readonly<{ completedAssets: number; totalAssets: number }>

type CatalogSearchState = Readonly<
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'ready'; window: SourceIconSearchWindow; onlineLoading?: boolean }
  | { state: 'error'; message: string }
>

const foregroundEffects = [
  { value: 'none', label: 'None', description: 'Use the source without an added foreground effect.' },
  { value: 'drop-shadow', label: 'Drop Shadow', description: 'Add a compact shadow behind the color foreground.' },
  { value: 'cast-shadow', label: 'Cast Shadow', description: 'Project a longer directional shadow from the color foreground.' },
  { value: 'score', label: 'Score', description: 'Add a centered horizontal crease inside the foreground.' },
] as const satisfies readonly Readonly<{ value: ForegroundEffect; label: string; description: string }>[]

function foregroundEffectDefinition(effect: ForegroundEffect) {
  return foregroundEffects.find((candidate) => candidate.value === effect) ?? foregroundEffects[0]
}

function percentage(value: number, signed = false): string {
  const rounded = Math.round(value * 100)
  return `${signed && rounded > 0 ? '+' : ''}${rounded}%`
}

function sourceViewForProject(project: ProjectDocument): SourceView {
  return project.sourceOrigin.kind === 'catalog'
    ? 'icons'
    : project.sourceOrigin.kind === 'text'
      ? 'text'
      : 'image'
}

function replaceSourceHistory(
  history: ProjectHistory | undefined,
  source: ImportedSource,
  origin: SourceOrigin,
): ProjectHistory {
  if (!history) return createProjectHistory(createDefaultProject(source, origin))
  return commitProject(history, replaceProjectSource(history.present, source, origin))
}

function examplePreviewUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function CatalogIconPreview({
  result,
  sourceIcons,
}: Readonly<{
  result: SourceIconResult
  sourceIcons: SourceIconsService
}>) {
  const containerRef = useRef<HTMLSpanElement>(null)
  const [previewUrl, setPreviewUrl] = useState<string>()
  const [previewFailed, setPreviewFailed] = useState(false)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const controller = new AbortController()
    let active = true
    let requested = false
    setPreviewFailed(false)
    const load = () => {
      if (requested) return
      requested = true
      void sourceIcons.preview(result, { signal: controller.signal })
        .then((svg) => {
          if (active) setPreviewUrl(examplePreviewUrl(svg))
        })
        .catch(() => {
          if (active && !controller.signal.aborted) setPreviewFailed(true)
        })
    }
    const cleanup = () => {
      active = false
      controller.abort()
    }
    if (typeof IntersectionObserver === 'undefined') {
      load()
      return cleanup
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      observer.disconnect()
      load()
    }, { rootMargin: '64px' })
    observer.observe(container)
    return () => {
      cleanup()
      observer.disconnect()
    }
  }, [result, sourceIcons])

  return (
    <span ref={containerRef} className={styles.iconCatalogGlyph}>
      {previewUrl ? <img src={previewUrl} alt="" loading="lazy" decoding="async" /> : null}
      {previewFailed ? (
        <span className={styles.visuallyHidden} role="status" aria-label={`${result.name} preview unavailable`}>
          {result.name} preview unavailable.
        </span>
      ) : null}
    </span>
  )
}

function sourceIdentityKey(project: ProjectDocument): string {
  const source = project.source
  if (source.kind === 'catalog') {
    return `catalog:${sourceIconReplacementIdentity(source.intent)}`
  }
  const intent = source.kind === 'text'
    ? `${source.intent.text}:${source.intent.font.id}:${source.intent.font.version}:${source.intent.font.fingerprint}`
    : ''
  const sample = project.sourceOrigin.kind === 'sample' ? project.sourceOrigin.sampleId : ''
  return `${source.kind}:${source.sha256}:${intent}:${project.sourceOrigin.kind}:${sample}`
}

function sourceFontName(id: string): string {
  const font = sourceFonts.find((candidate) => candidate.id === id)
  return font ? `${font.family} · ${font.style}` : id
}

function emojiCodePoint(codePoint: number): boolean {
  return (codePoint >= 0x1f000 && codePoint <= 0x1faff)
    || (codePoint >= 0x2600 && codePoint <= 0x27bf)
    || (codePoint >= 0x1f3fb && codePoint <= 0x1f3ff)
    || codePoint === 0xfe0f
    || codePoint === 0x200d
}

function textPolicyDraftError(text: string): 'error.textRule' | 'error.textScript' | 'error.textEmojiSequence' | undefined {
  if (text.length === 0) return undefined
  try {
    normalizeGraphemePolicyText(text)
    return undefined
  } catch (caught) {
    if (caught instanceof IconError) {
      if (caught.code === 'source-text.multiscalar-grapheme') return 'error.textEmojiSequence'
      if (caught.code === 'source-text.unsupported-script') {
        // Emoji scalars sit outside the script allowlist; name the real reason.
        const codePoint = Number.parseInt(String(caught.details?.codePoint ?? '').replace(/^U\+/, ''), 16)
        if (Number.isFinite(codePoint) && emojiCodePoint(codePoint)) return 'error.textEmojiSequence'
      }
    }
    return 'error.textRule'
  }
}

function targetRecipeContext(target: Target, scope: TargetScope): TargetRecipeContext {
  if (target === 'android') {
    if (scope === 'monochrome') return { target, subconfig: 'monochrome' }
    if (scope === 'legacy') return { target, subconfig: 'legacy' }
    if (scope === 'play-store') return { target, subconfig: 'play-store' }
    return { target }
  }
  if (target === 'ios') {
    if (scope === 'dark') return { target, appearance: 'dark' }
    if (scope === 'tinted') return { target, appearance: 'tinted' }
    return { target }
  }
  if (target === 'web') return scope === 'maskable' ? { target, subconfig: 'maskable' } : { target }
  if (target === 'macos') return { target: 'macos' }
  return { target: 'windows-win32' }
}

function targetScopeOptions(target: Target): readonly TargetScope[] {
  if (target === 'android') return ['adaptive', 'monochrome', 'legacy', 'play-store']
  if (target === 'ios') return ['any', 'dark', 'tinted']
  if (target === 'web') return ['base', 'maskable']
  if (target === 'macos') return ['appicon']
  return ['win32-appicon']
}

function doctorFixDestination(issue: DoctorIssue): DoctorFixDestination | undefined {
  const destination = doctorFixDestinations[issue.ruleId]
  return destination?.target === issue.target && destination.severity === issue.severity
    ? destination
    : undefined
}

function iosAppearanceForScope(scope: TargetScope): IosAppearance | undefined {
  if (scope === 'dark' || scope === 'tinted') return scope
  return undefined
}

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

function renderPreviewCanvas(
  canvas: HTMLCanvasElement,
  project: ProjectDocument,
  target: Target,
  scope: TargetScope,
  size = 512,
): void {
  const recipe = resolveTargetRecipe(project, targetRecipeContext(target, scope))
  const legacyShape = project.overrides.android?.subconfigs?.legacy?.shape ?? androidLegacySpec.defaultShape
  const clip = target === 'android' && scope === 'legacy'
    ? resolveAndroidLegacyClip(androidFixtures, legacyShape)
    : undefined
  const renderProject = createRenderProject(project.source, recipe)
  const pixels = target === 'ios'
    ? renderIosAppearancePixels(
        renderProject,
        iosAppearanceForScope(scope) ?? 'any',
        iosFixtures,
        size,
      )
    : target === 'android' && scope === 'monochrome'
      ? renderPlanPixels(createRenderPlan(renderProject, {
          size,
          safeZoneRatio: 1,
          composition: 'foreground',
          monochrome: true,
        }))
      : renderProjectPixels(renderProject, { size, safeZoneRatio: 1, clip })
  const context = canvas.getContext('2d', { colorSpace: 'srgb' })
  if (!context) throw new Error('Canvas is unavailable.')
  canvas.width = size
  canvas.height = size
  context.putImageData(
    new ImageData(Uint8ClampedArray.from(pixels), size, size, { colorSpace: 'srgb' }),
    0,
    0,
  )
}

function ScenarioPreviewCanvas({
  project,
  scenario,
}: Readonly<{
  project: ProjectDocument | undefined
  scenario: ScenarioGalleryItem
}>) {
  const reference = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = reference.current
    if (!canvas) return
    if (!project) {
      canvas.width = 0
      canvas.height = 0
      return
    }
    let frame = window.requestAnimationFrame(() => {
      try {
        renderPreviewCanvas(canvas, project, scenario.target, scenario.scope, 64)
      } catch {
        canvas.width = 0
        canvas.height = 0
      }
    })
    return () => {
      window.cancelAnimationFrame(frame)
      frame = 0
    }
  }, [project, scenario])

  return (
    <span className={styles.scenarioPreview} aria-hidden="true" data-scenario={scenario.id}>
      <canvas
        ref={reference}
        aria-hidden="true"
        data-scenario-preview={scenario.id}
      />
    </span>
  )
}

function targetRecipeOverrideAtContext(
  project: ProjectDocument,
  context: TargetRecipeContext,
): RecipeOverride | undefined {
  if (context.target === 'android') {
    if (context.subconfig === 'monochrome') return project.overrides.android?.subconfigs?.monochrome?.recipe
    if (context.subconfig === 'legacy') return project.overrides.android?.subconfigs?.legacy?.recipe
    if (context.subconfig === 'play-store') return project.overrides.android?.subconfigs?.playStore?.recipe
    return project.overrides.android?.recipe
  }
  if (context.target === 'web') {
    return context.subconfig === 'maskable'
      ? project.overrides.web?.subconfigs?.maskable?.recipe
      : project.overrides.web?.recipe
  }
  if (context.target === 'macos') return project.overrides.macos?.recipe
  if (context.target === 'windows-win32') return project.overrides['windows-win32']?.recipe
  if (context.appearance === 'dark') return project.overrides.ios?.appearances?.dark?.recipe
  if (context.appearance === 'tinted') return project.overrides.ios?.appearances?.tinted?.recipe
  return project.overrides.ios?.recipe
}

function recipeOverrideCustomizesIntent(
  override: RecipeOverride | undefined,
  intent: 'foreground' | 'background',
): boolean {
  return intent === 'foreground'
    ? Object.keys(override?.foreground ?? {}).length > 0
    : override?.background !== undefined
}

function layersIntentOwnerScope(
  project: ProjectDocument,
  target: Target,
  scope: TargetScope,
  intent: 'foreground' | 'background',
  state: 'Shared' | 'Customized',
): TargetScope | undefined {
  if (state === 'Shared') return undefined
  const baseScope = defaultTargetScopes[target]
  if (
    scope !== baseScope
    && recipeOverrideCustomizesIntent(
      targetRecipeOverrideAtContext(project, targetRecipeContext(target, scope)),
      intent,
    )
  ) return scope
  return baseScope
}

function sameColor(left: Color, right: Color): boolean {
  return left.red === right.red
    && left.green === right.green
    && left.blue === right.blue
    && left.alpha === right.alpha
}

function sameBackground(left: BackgroundRecipe, right: BackgroundRecipe): boolean {
  if (left.kind !== right.kind) return false
  if (left.kind === 'solid' && right.kind === 'solid') return sameColor(left.color, right.color)
  if (left.kind === 'linear-gradient' && right.kind === 'linear-gradient') {
    return sameColor(left.startColor, right.startColor)
      && sameColor(left.endColor, right.endColor)
      && left.angleDegrees === right.angleDegrees
  }
  if (left.kind === 'image' && right.kind === 'image') {
    return left.image.sha256 === right.image.sha256
      && left.fit === right.fit
      && left.positionX === right.positionX
      && left.positionY === right.positionY
  }
  return false
}

function sameForeground(left: ForegroundRecipe, right: ForegroundRecipe): boolean {
  return left.scale === right.scale
    && left.positionX === right.positionX
    && left.positionY === right.positionY
    && left.padding === right.padding
    && left.trim === right.trim
    && left.effect === right.effect
}

function recipeOverrideForScope(
  recipe: SharedRecipe,
  parent: SharedRecipe,
  context: TargetRecipeContext,
): RecipeOverride {
  const allowBackground = context.target !== 'android' || context.subconfig !== 'monochrome'
  const scalePositionOnly = (context.target === 'android' && context.subconfig === 'play-store')
    || (context.target === 'web' && context.subconfig === 'maskable')
  const allowPaddingAndTrim = !scalePositionOnly
  const allowEffect = !(
    (context.target === 'android' && (context.subconfig === 'monochrome' || context.subconfig === 'play-store'))
    || (context.target === 'web' && context.subconfig === 'maskable')
  )
  const foreground = {
    ...(recipe.foreground.scale !== parent.foreground.scale ? { scale: recipe.foreground.scale } : {}),
    ...(recipe.foreground.positionX !== parent.foreground.positionX ? { positionX: recipe.foreground.positionX } : {}),
    ...(recipe.foreground.positionY !== parent.foreground.positionY ? { positionY: recipe.foreground.positionY } : {}),
    ...(allowPaddingAndTrim && recipe.foreground.padding !== parent.foreground.padding
      ? { padding: recipe.foreground.padding }
      : {}),
    ...(allowPaddingAndTrim && recipe.foreground.trim !== parent.foreground.trim
      ? { trim: recipe.foreground.trim }
      : {}),
    ...(allowEffect && recipe.foreground.effect !== parent.foreground.effect
      ? { effect: recipe.foreground.effect }
      : {}),
  }
  return {
    ...(allowBackground && !sameBackground(recipe.background, parent.background)
      ? { background: recipe.background }
      : {}),
    ...(Object.keys(foreground).length > 0 ? { foreground } : {}),
  }
}

function replaceTargetOverride(
  overrides: TargetOverrides,
  target: Target,
  next: AndroidTargetOverrides | IosTargetOverrides | MacosTargetOverrides | WebTargetOverrides | WindowsWin32TargetOverrides | undefined,
): TargetOverrides {
  return {
    ...(target === 'android'
      ? next && Object.keys(next).length > 0 ? { android: next as AndroidTargetOverrides } : {}
      : overrides.android ? { android: overrides.android } : {}),
    ...(target === 'ios'
      ? next && Object.keys(next).length > 0 ? { ios: next as IosTargetOverrides } : {}
      : overrides.ios ? { ios: overrides.ios } : {}),
    ...(target === 'web'
      ? next && Object.keys(next).length > 0 ? { web: next as WebTargetOverrides } : {}
      : overrides.web ? { web: overrides.web } : {}),
    ...(target === 'macos'
      ? next && Object.keys(next).length > 0 ? { macos: next as MacosTargetOverrides } : {}
      : overrides.macos ? { macos: overrides.macos } : {}),
    ...(target === 'windows-win32'
      ? next && Object.keys(next).length > 0 ? { 'windows-win32': next as WindowsWin32TargetOverrides } : {}
      : overrides['windows-win32'] ? { 'windows-win32': overrides['windows-win32'] } : {}),
  }
}

function applyResolvedTargetRecipe(
  project: ProjectDocument,
  context: TargetRecipeContext,
  recipe: SharedRecipe,
): ProjectDocument {
  const contextual = (context.target === 'android' && context.subconfig !== undefined)
    || (context.target === 'ios' && context.appearance !== undefined)
    || (context.target === 'web' && context.subconfig === 'maskable')
  const parent = contextual
    ? resolveTargetRecipe(project, { target: context.target } as TargetRecipeContext)
    : project.recipe
  const override = recipeOverrideForScope(recipe, parent, context)
  const hasOverride = Object.keys(override).length > 0

  if (context.target === 'android') {
    const current = project.overrides.android
    if (context.subconfig === 'monochrome') {
      const subconfigs = {
        ...(hasOverride ? { monochrome: { recipe: override } } : {}),
        ...(current?.subconfigs?.legacy ? { legacy: current.subconfigs.legacy } : {}),
        ...(current?.subconfigs?.playStore ? { playStore: current.subconfigs.playStore } : {}),
      }
      const next: AndroidTargetOverrides = {
        ...(current?.recipe ? { recipe: current.recipe } : {}),
        ...(Object.keys(subconfigs).length > 0 ? { subconfigs } : {}),
      }
      return { ...project, overrides: replaceTargetOverride(project.overrides, 'android', next) }
    }
    if (context.subconfig === 'legacy') {
      const currentLegacy = current?.subconfigs?.legacy
      const customShape = currentLegacy?.shape !== undefined
        && currentLegacy.shape !== androidLegacySpec.defaultShape
        ? currentLegacy.shape
        : undefined
      const keepLegacy = hasOverride || customShape !== undefined
      const subconfigs = {
        ...(current?.subconfigs?.monochrome ? { monochrome: current.subconfigs.monochrome } : {}),
        ...(keepLegacy
          ? {
              legacy: {
                ...(customShape ? { shape: customShape } : {}),
                recipe: override,
              },
            }
          : {}),
        ...(current?.subconfigs?.playStore ? { playStore: current.subconfigs.playStore } : {}),
      }
      const next: AndroidTargetOverrides = {
        ...(current?.recipe ? { recipe: current.recipe } : {}),
        ...(Object.keys(subconfigs).length > 0 ? { subconfigs } : {}),
      }
      return { ...project, overrides: replaceTargetOverride(project.overrides, 'android', next) }
    }
    if (context.subconfig === 'play-store') {
      const subconfigs = {
        ...(current?.subconfigs?.monochrome ? { monochrome: current.subconfigs.monochrome } : {}),
        ...(current?.subconfigs?.legacy ? { legacy: current.subconfigs.legacy } : {}),
        ...(hasOverride ? { playStore: { recipe: override } } : {}),
      }
      const next: AndroidTargetOverrides = {
        ...(current?.recipe ? { recipe: current.recipe } : {}),
        ...(Object.keys(subconfigs).length > 0 ? { subconfigs } : {}),
      }
      return { ...project, overrides: replaceTargetOverride(project.overrides, 'android', next) }
    }
    const next: AndroidTargetOverrides = {
      ...(hasOverride ? { recipe: override } : {}),
      ...(current?.subconfigs ? { subconfigs: current.subconfigs } : {}),
    }
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'android', next) }
  }

  if (context.target === 'web') {
    const current = project.overrides.web
    if (context.subconfig === 'maskable') {
      const subconfigs = hasOverride ? { maskable: { recipe: override } } : undefined
      const next: WebTargetOverrides = {
        ...(current?.recipe ? { recipe: current.recipe } : {}),
        ...(subconfigs ? { subconfigs } : {}),
      }
      return { ...project, overrides: replaceTargetOverride(project.overrides, 'web', next) }
    }
    const next: WebTargetOverrides = {
      ...(hasOverride ? { recipe: override } : {}),
      ...(current?.subconfigs ? { subconfigs: current.subconfigs } : {}),
    }
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'web', next) }
  }

  if (context.target === 'macos') {
    const next: MacosTargetOverrides = hasOverride ? { recipe: override } : {}
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'macos', next) }
  }

  if (context.target === 'windows-win32') {
    const next: WindowsWin32TargetOverrides = hasOverride ? { recipe: override } : {}
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'windows-win32', next) }
  }

  const current = project.overrides.ios
  if (context.appearance) {
    const appearances = {
      ...(context.appearance === 'dark'
        ? { dark: { enabled: true, recipe: override } }
        : current?.appearances?.dark ? { dark: current.appearances.dark } : {}),
      ...(context.appearance === 'tinted'
        ? { tinted: { enabled: true, recipe: override } }
        : current?.appearances?.tinted ? { tinted: current.appearances.tinted } : {}),
    }
    const next: IosTargetOverrides = {
      ...(current?.recipe ? { recipe: current.recipe } : {}),
      appearances,
    }
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'ios', next) }
  }
  const next: IosTargetOverrides = {
    ...(hasOverride ? { recipe: override } : {}),
    ...(current?.appearances ? { appearances: current.appearances } : {}),
  }
  return { ...project, overrides: replaceTargetOverride(project.overrides, 'ios', next) }
}

function resetTargetScopeOverride(project: ProjectDocument, context: TargetRecipeContext): ProjectDocument {
  if (context.target === 'android') {
    const current = project.overrides.android
    const subconfigs = {
      ...(context.subconfig !== 'monochrome' && current?.subconfigs?.monochrome
        ? { monochrome: current.subconfigs.monochrome }
        : {}),
      ...(context.subconfig !== 'legacy' && current?.subconfigs?.legacy
        ? { legacy: current.subconfigs.legacy }
        : {}),
      ...(context.subconfig !== 'play-store' && current?.subconfigs?.playStore
        ? { playStore: current.subconfigs.playStore }
        : {}),
    }
    const next: AndroidTargetOverrides = {
      ...(context.subconfig !== undefined && current?.recipe ? { recipe: current.recipe } : {}),
      ...(Object.keys(subconfigs).length > 0 ? { subconfigs } : {}),
    }
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'android', next) }
  }
  if (context.target === 'web') {
    const current = project.overrides.web
    const next: WebTargetOverrides = {
      ...(context.subconfig === 'maskable' && current?.recipe ? { recipe: current.recipe } : {}),
      ...(context.subconfig !== 'maskable' && current?.subconfigs ? { subconfigs: current.subconfigs } : {}),
    }
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'web', next) }
  }
  if (context.target === 'macos') {
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'macos', undefined) }
  }
  if (context.target === 'windows-win32') {
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'windows-win32', undefined) }
  }
  const current = project.overrides.ios
  if (context.appearance) {
    const appearances = {
      ...(context.appearance !== 'dark' && current?.appearances?.dark
        ? { dark: current.appearances.dark }
        : {}),
      ...(context.appearance !== 'tinted' && current?.appearances?.tinted
        ? { tinted: current.appearances.tinted }
        : {}),
    }
    const next: IosTargetOverrides = {
      ...(current?.recipe ? { recipe: current.recipe } : {}),
      ...(Object.keys(appearances).length > 0 ? { appearances } : {}),
    }
    return { ...project, overrides: replaceTargetOverride(project.overrides, 'ios', next) }
  }
  const next: IosTargetOverrides = {
    ...(current?.appearances ? { appearances: current.appearances } : {}),
  }
  return { ...project, overrides: replaceTargetOverride(project.overrides, 'ios', next) }
}

function resetTargetOverride(project: ProjectDocument, target: Target): ProjectDocument {
  return { ...project, overrides: replaceTargetOverride(project.overrides, target, undefined) }
}

function setIosAppearanceEnabled(
  project: ProjectDocument,
  appearance: IosAppearance,
  enabled: boolean,
): ProjectDocument {
  const current = project.overrides.ios
  const currentAppearance = current?.appearances?.[appearance]
  if (currentAppearance?.enabled === enabled) return project
  const appearances = {
    ...(appearance === 'dark'
      ? { dark: { enabled, recipe: currentAppearance?.recipe ?? {} } }
      : current?.appearances?.dark ? { dark: current.appearances.dark } : {}),
    ...(appearance === 'tinted'
      ? { tinted: { enabled, recipe: currentAppearance?.recipe ?? {} } }
      : current?.appearances?.tinted ? { tinted: current.appearances.tinted } : {}),
  }
  const next: IosTargetOverrides = {
    ...(current?.recipe ? { recipe: current.recipe } : {}),
    appearances,
  }
  return { ...project, overrides: replaceTargetOverride(project.overrides, 'ios', next) }
}

function recipeOverrideCount(override: RecipeOverride | undefined): number {
  if (!override) return 0
  return (override.background ? 1 : 0) + Object.keys(override.foreground ?? {}).length
}

function targetOverrideCount(project: ProjectDocument | undefined, target: Target): number {
  if (!project) return 0
  if (target === 'android') {
    const override = project.overrides.android
    const legacy = override?.subconfigs?.legacy
    return recipeOverrideCount(override?.recipe)
      + recipeOverrideCount(override?.subconfigs?.monochrome?.recipe)
      + recipeOverrideCount(legacy?.recipe)
      + (legacy?.shape !== undefined && legacy.shape !== androidLegacySpec.defaultShape ? 1 : 0)
      + recipeOverrideCount(override?.subconfigs?.playStore?.recipe)
  }
  if (target === 'ios') {
    const override = project.overrides.ios
    return recipeOverrideCount(override?.recipe)
      + recipeOverrideCount(override?.appearances?.dark?.recipe)
      + (override?.appearances?.dark ? 1 : 0)
      + recipeOverrideCount(override?.appearances?.tinted?.recipe)
      + (override?.appearances?.tinted ? 1 : 0)
  }
  if (target === 'macos') return recipeOverrideCount(project.overrides.macos?.recipe)
  if (target === 'windows-win32') return recipeOverrideCount(project.overrides['windows-win32']?.recipe)
  const override = project.overrides.web
  return recipeOverrideCount(override?.recipe) + recipeOverrideCount(override?.subconfigs?.maskable?.recipe)
}

function targetScopeOverrideCount(project: ProjectDocument | undefined, target: Target, scope: TargetScope): number {
  if (!project) return 0
  if (target === 'android') {
    const override = project.overrides.android
    if (scope === 'monochrome') return recipeOverrideCount(override?.subconfigs?.monochrome?.recipe)
    if (scope === 'legacy') {
      const legacy = override?.subconfigs?.legacy
      return recipeOverrideCount(legacy?.recipe)
        + (legacy?.shape !== undefined && legacy.shape !== androidLegacySpec.defaultShape ? 1 : 0)
    }
    if (scope === 'play-store') return recipeOverrideCount(override?.subconfigs?.playStore?.recipe)
    return recipeOverrideCount(override?.recipe)
  }
  if (target === 'web') {
    return scope === 'maskable'
      ? recipeOverrideCount(project.overrides.web?.subconfigs?.maskable?.recipe)
      : recipeOverrideCount(project.overrides.web?.recipe)
  }
  if (target === 'macos') return recipeOverrideCount(project.overrides.macos?.recipe)
  if (target === 'windows-win32') return recipeOverrideCount(project.overrides['windows-win32']?.recipe)
  const appearance = iosAppearanceForScope(scope)
  if (appearance) {
    const node = project.overrides.ios?.appearances?.[appearance]
    return node ? 1 + recipeOverrideCount(node.recipe) : 0
  }
  return recipeOverrideCount(project.overrides.ios?.recipe)
}

function targetCustomScopeCount(project: ProjectDocument | undefined): number {
  if (!project) return 0
  return [
    recipeOverrideCount(project.overrides.android?.recipe),
    recipeOverrideCount(project.overrides.android?.subconfigs?.monochrome?.recipe),
    project.overrides.android?.subconfigs?.legacy ? 1 : 0,
    recipeOverrideCount(project.overrides.android?.subconfigs?.playStore?.recipe),
    recipeOverrideCount(project.overrides.ios?.recipe),
    project.overrides.ios?.appearances?.dark ? 1 : 0,
    project.overrides.ios?.appearances?.tinted ? 1 : 0,
    recipeOverrideCount(project.overrides.web?.recipe),
    recipeOverrideCount(project.overrides.web?.subconfigs?.maskable?.recipe),
    recipeOverrideCount(project.overrides.macos?.recipe),
    recipeOverrideCount(project.overrides['windows-win32']?.recipe),
  ].filter((count) => count > 0).length
}

export function App({
  exporter = exportService,
  extrasService: injectedExtrasService,
  recovery = recoveryService,
  textCompiler = sourceTextCompiler,
  sourceIcons = defaultSourceIconsService,
  pwaRuntime,
  projectShareAdapter = browserProjectShareAdapter,
  createLivePreflight = createLivePreflightSnapshot,
}: AppProps = {}) {
  const contextPwaRuntime = usePwaRuntime()
  const pwa = pwaRuntime ?? contextPwaRuntime
  const [extrasService] = useState(() => injectedExtrasService ?? createExtrasService())
  const [history, setHistory] = useState<ProjectHistory>()
  const [displayLocale, setDisplayLocale] = useState(readDisplayLocale)
  const [appearancePreference, setAppearancePreference] = useState(readAppearancePreference)
  const [systemAppearance, setSystemAppearance] = useState(readSystemAppearance)
  const historyRef = useRef<ProjectHistory | undefined>(undefined)
  const [savedProject, setSavedProject] = useState<ProjectDocument>()
  const [readOnlyProject, setReadOnlyProject] = useState<ReadOnlyProjectOpenResult>()
  const [sourceView, setSourceView] = useState<SourceView>('icons')
  const [catalogCategory, setCatalogCategory] = useState<CatalogCategory>('all')
  const [catalogQuery, setCatalogQuery] = useState('')
  const [catalogSearch, setCatalogSearch] = useState<CatalogSearchState>({ state: 'idle' })
  const catalogPerformanceMeasure = useRef<Readonly<{
    name: string
    startedAt: number
    visibleCount: number
  }> | undefined>(undefined)
  const [catalogAction, setCatalogAction] = useState<'select' | 'style' | 'color'>()
  const [activeCatalogResult, setActiveCatalogResult] = useState<SourceIconResult>()
  const [selectingExampleId, setSelectingExampleId] = useState<string>()
  const [rawSvgDraft, setRawSvgDraft] = useState('')
  const [rawSvgError, setRawSvgError] = useState<string>()
  const [textDraft, setTextDraft] = useState('')
  const [textFontId, setTextFontId] = useState(defaultSourceFontId)
  const [textSpacingDraft, setTextSpacingDraft] = useState(defaultSourceTextSpacing)
  const textDraftRef = useRef(textDraft)
  const textFontIdRef = useRef(textFontId)
  const textSpacingRef = useRef(textSpacingDraft)
  useEffect(() => {
    textDraftRef.current = textDraft
    textFontIdRef.current = textFontId
    textSpacingRef.current = textSpacingDraft
  })
  const textComposing = useRef(false)
  const [textCompositionActive, setTextCompositionActive] = useState(false)
  const textCompositionCommit = useRef<string | undefined>(undefined)
  const [textCompilation, setTextCompilation] = useState<TextCompilationState>({ state: 'idle' })
  const [sourceImporting, setSourceImporting] = useState(false)
  const [sourceDragActive, setSourceDragActive] = useState(false)
  const [cachedFontIds, setCachedFontIds] = useState<ReadonlySet<string>>(() => new Set())
  const [fontCacheChecked, setFontCacheChecked] = useState(false)
  const [recoverySaveRevision, setRecoverySaveRevision] = useState(0)
  const [error, setError] = useState<WorkbenchError>()
  const [updateError, setUpdateError] = useState<WorkbenchCopy>()
  const [backgroundDraft, setBackgroundDraft] = useState<Readonly<{ field: BackgroundColorField; value: string }>>()
  const [backgroundError, setBackgroundError] = useState<Readonly<{ field: BackgroundColorField; message: WorkbenchCopy }>>()
  const [backgroundImageError, setBackgroundImageError] = useState<WorkbenchCopy>()
  const [recipeNumericDraft, setRecipeNumericDraft] = useState<RecipeNumericDraft>()
  const [selectedRecipePreset, setSelectedRecipePreset] = useState<RecipePreset>()
  const [recipePresetLoading, setRecipePresetLoading] = useState(false)
  const [status, setStatus] = useState<WorkbenchStatus>(() => localizedMessage('status.chooseSource'))
  const [activity, setActivity] = useState<'export' | 'save' | 'share' | 'open' | 'background' | 'update' | 'clear'>()
  const [doctorResult, setDoctorResult] = useState<DoctorResult>()
  const [livePreflightState, setLivePreflightState] = useState<LivePreflightState>()
  const [extrasSizeDraft, setExtrasSizeDraft] = useState('64, 128, 256, 512')
  const [extrasPngEnabled, setExtrasPngEnabled] = useState(true)
  const [extrasWebpEnabled, setExtrasWebpEnabled] = useState(false)
  const [extrasSvgEnabled, setExtrasSvgEnabled] = useState(false)
  const [extrasBundleState, setExtrasBundleState] = useState<ExtrasBundleState>()
  const [extrasProgress, setExtrasProgress] = useState<ExtrasProgressFacts>()
  const [extrasHeartbeat, setExtrasHeartbeat] = useState(0)
  const [doctorExpanded, setDoctorExpanded] = useState(false)
  const [warningReview, setWarningReview] = useState<WarningReviewState>()
  const [downloadScopeOpen, setDownloadScopeOpen] = useState(false)
  const [downloadReview, setDownloadReview] = useState<DownloadReviewState>()
  const [artifactGallery, setArtifactGallery] = useState<ArtifactGalleryState>()
  const [deliveryPreparationRevision, setDeliveryPreparationRevision] = useState(0)
  const [artifactGalleryBindingRevision, setArtifactGalleryBindingRevision] = useState(0)
  const [artifactGalleryPrepareTimingRevision, setArtifactGalleryPrepareTimingRevision] = useState(0)
  const [shareReturnFocusRevision, setShareReturnFocusRevision] = useState(0)
  const [selectedArtifactIdentity, setSelectedArtifactIdentity] = useState<string>()
  const [artifactPreview, setArtifactPreview] = useState<ArtifactPreviewState>()
  const [doctorFixRevision, setDoctorFixRevision] = useState(0)
  const [activeTarget, setActiveTarget] = useState<Target>('android')
  const [targetScopes, setTargetScopes] = useState<Readonly<Record<Target, TargetScope>>>(defaultTargetScopes)
  const [customizeOpen, setCustomizeOpen] = useState(false)
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false)
  const [inspectorOpen, setInspectorOpen] = useState(true)
  const [calibrationGuidesVisible, setCalibrationGuidesVisible] = useState(true)
  const [previewScene, setPreviewScene] = useState<PreviewScene>('canvas')
  const [selectedScenarioId, setSelectedScenarioId] = useState<ScenarioGalleryId>('android-adaptive')
  const [layersOpen, setLayersOpen] = useState(false)
  const [compareBaseline, setCompareBaseline] = useState<ProjectDocument>()
  const [helpOpen, setHelpOpen] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const ladderRefs = useRef<Array<HTMLCanvasElement | null>>([null, null, null])
  const baselineCanvasRef = useRef<HTMLCanvasElement>(null)
  const compareButtonRef = useRef<HTMLButtonElement>(null)
  const compareExitButtonRef = useRef<HTMLButtonElement>(null)
  const projectOpenInputRef = useRef<HTMLInputElement>(null)
  const saveButtonRef = useRef<HTMLButtonElement>(null)
  const shareReturnFocusPending = useRef(false)
  const helpButtonRef = useRef<HTMLButtonElement>(null)
  const helpCloseButtonRef = useRef<HTMLButtonElement>(null)
  const helpReturnFocusRef = useRef<HTMLElement | null>(null)
  const backgroundImageInputRef = useRef<HTMLInputElement>(null)
  const sourceTabRefs = useRef<Record<SourceView, HTMLButtonElement | null>>({ icons: null, image: null, text: null })
  const previewSceneRefs = useRef<Record<PreviewScene, HTMLButtonElement | null>>({
    'home-screen': null,
    canvas: null,
  })
  const scenarioGalleryRefs = useRef<Partial<Record<ScenarioGalleryId, HTMLButtonElement | null>>>({})
  const sourceViewGeneration = useRef(0)
  const textDraftGeneration = useRef(0)
  const targetButtonRefs = useRef<Record<Target, HTMLButtonElement | null>>(createTargetRefRecord())
  const targetCustomizeButtonRefs = useRef<Record<Target, HTMLButtonElement | null>>(createTargetRefRecord())
  const authoritativeControlRefs = useRef<Record<DoctorFixControl, HTMLElement | null>>({
    background: null,
    effect: null,
    'foreground-scale': null,
    'ios-dark-transparent-background': null,
  })
  const doctorIssueRefs = useRef<Record<string, HTMLLIElement | null>>({})
  const previewContextRef = useRef<HTMLSpanElement>(null)
  const doctorHeadingRef = useRef<HTMLHeadingElement>(null)
  const downloadButtonRef = useRef<HTMLButtonElement>(null)
  const downloadScopeHeadingRef = useRef<HTMLHeadingElement>(null)
  const downloadReviewHeadingRef = useRef<HTMLHeadingElement>(null)
  const downloadReviewTreeRef = useRef<HTMLDivElement>(null)
  const previousDownloadReviewTreeFocusId = useRef<string | undefined>(undefined)
  const criticalUpdateNoticeRef = useRef<HTMLElement>(null)
  const extrasGenerateButtonRef = useRef<HTMLButtonElement>(null)
  const pendingTargetFocus = useRef<Target | undefined>(undefined)
  const userActionGeneration = useRef(0)
  const sourceImportingRef = useRef(false)
  const sourceDragDepth = useRef(0)
  const textCompilationGeneration = useRef(0)
  const activeDeliveryRun = useRef<ActiveDeliveryRun | undefined>(undefined)
  const artifactPreviewRef = useRef<ArtifactPreviewState | undefined>(undefined)
  const artifactPreviewFrames = useRef<Readonly<{
    first: number
    second?: number
  }> | undefined>(undefined)
  const pendingArtifactGallerySelection = useRef<PendingArtifactGallerySelection | undefined>(undefined)
  const artifactGallerySelectionFrames = useRef<Readonly<{
    first: number
    second?: number
  }> | undefined>(undefined)
  const canExport = useRef(pwa.canExport)
  const warningReviewResolver = useRef<WarningReviewResolver | undefined>(undefined)
  const downloadReviewResolver = useRef<DownloadReviewResolver | undefined>(undefined)
  const downloadReviewProjectGeneration = useRef(0)
  const statusGeneration = useRef(0)
  const recoverySaveEpoch = useRef(0)
  const recoverySaveSuppressed = useRef(false)
  const recipeNumericEditing = useRef(false)
  const skipRecipeRecoveryProject = useRef<ProjectDocument | undefined>(undefined)
  const responsiveFocusTarget = useRef<ResponsiveFocusTarget | undefined>(undefined)
  const pendingCompareFocus = useRef(false)
  const pendingCompareEntryFocus = useRef(false)
  const pendingLayersFocus = useRef<'foreground' | 'background' | undefined>(undefined)
  const pendingDoctorFocus = useRef(false)
  const pendingDownloadReviewFocus = useRef(false)
  const pendingDoctorFix = useRef<PendingDoctorFix | undefined>(undefined)
  const pendingImportPerformance = useRef<number | undefined>(undefined)
  const pendingPreviewPerformance = useRef<number | undefined>(undefined)
  const pendingArtifactGalleryQualificationEdit = useRef<Readonly<{
    startedAt: number
  }> | undefined>(undefined)
  const dispatchWorkbenchCommandRef = useRef<(
    command: WorkbenchCommand,
    invocation: 'visible' | 'shortcut',
    eventTarget: EventTarget | null,
  ) => boolean>(() => false)
  const abortActiveDelivery = useCallback((reason?: unknown) => {
    const active = activeDeliveryRun.current
    if (!active) return
    const downloadReview = downloadReviewResolver.current
    if (downloadReview && (!active.attempt || downloadReview.attempt === active.attempt)) {
      downloadReviewResolver.current = undefined
      downloadReview.resolve(false)
    }
    const review = warningReviewResolver.current
    if (!review || !active.attempt || review.attempt === active.attempt) {
      warningReviewResolver.current = undefined
      review?.resolve({ kind: 'cancel' })
    }
    active.controller.abort(reason)
    active.attempt?.cancel(reason)
  }, [])
  const updateStatus = useCallback((value: WorkbenchStatus) => {
    statusGeneration.current += 1
    setStatus(value)
  }, [])
  const readActiveTarget = useEffectEvent(() => activeTarget)
  const t = createTranslator(displayLocale)
  const wt = createWorkbenchTranslator(displayLocale)
  const workbenchPlatform = currentWorkbenchPlatform()
  const resolvedAppearance = resolveWorkbenchAppearance(
    appearancePreference,
    systemAppearance,
  )
  const displayWorkbenchCopy = (copy: WorkbenchCopy): string => (
    typeof copy === 'string'
      ? copy
      : 'kind' in copy
        ? translateStoredWorkbenchMessage(displayLocale, copy)
        : translateLocalizedMessage(displayLocale, copy)
  )
  const displayTargetScopeLabel = (scope: TargetScope): string => wt(targetScopeMessageIds[scope])
  const displayTargetScopeParentLabel = (target: Target, scope: TargetScope): string => {
    if ((target === 'android' && scope === 'adaptive')
      || (target === 'ios' && scope === 'any')
      || (target === 'web' && scope === 'base')) return wt('targets.sharedParent')
    if (target === 'android') return wt('scope.adaptive')
    if (target === 'ios') return wt('scope.any')
    return wt('scope.base')
  }
  const displayCatalogLicenseLabel = (license: CatalogLicense): string => (
    license.status === 'known' ? license.spdxId ?? license.name : wt('source.licenseUnavailable')
  )
  const displaySourceAssetDetail = (source: ImportedSource): string => {
    if (source.kind === 'catalog') {
      return source.canonicalAsset.kind === 'path-only-svg'
        ? wt('source.detail.catalogPaths', { count: source.canonicalAsset.paths.length })
        : wt('source.detail.catalogElements', { count: source.canonicalAsset.elementCount })
    }
    return source.kind === 'path-only-svg'
      ? wt('source.detail.paths', { count: source.paths.length })
      : source.kind === 'text'
        ? wt('source.detail.text', { width: source.canonicalAsset.width, height: source.canonicalAsset.height })
        : source.kind === 'safe-svg'
          ? wt('source.detail.svgElements', { count: source.elementCount })
          : wt('source.detail.raster', { width: source.width, height: source.height })
  }
  const displayBackgroundAlphaSummary = (value: BackgroundRecipe): string => {
    if (value.kind === 'solid') return wt('background.alpha', { value: alphaPercentage(value.color.alpha) })
    if (value.kind === 'linear-gradient') {
      const start = alphaPercentage(value.startColor.alpha)
      const end = alphaPercentage(value.endColor.alpha)
      return start === end
        ? wt('background.alpha', { value: start })
        : wt('background.alphaRange', { start, end })
    }
    return wt('background.imageAlpha')
  }

  useLayoutEffect(() => {
    const previousLanguage = document.documentElement.lang
    persistDisplayLocale(displayLocale)
    document.documentElement.lang = displayLocale
    return () => { document.documentElement.lang = previousLanguage }
  }, [displayLocale])

  useLayoutEffect(() => {
    persistAppearancePreference(appearancePreference)
    return applyWorkbenchAppearance(resolvedAppearance)
  }, [appearancePreference, resolvedAppearance])

  useEffect(() => {
    if (appearancePreference !== 'system') return undefined
    return subscribeToSystemAppearance(setSystemAppearance)
  }, [appearancePreference])

  useLayoutEffect(() => {
    canExport.current = pwa.canExport
  }, [pwa.canExport])

  useLayoutEffect(() => {
    historyRef.current = history
  }, [history])

  useEffect(() => {
    let active = true
    const catalogBrowseStartedAt = performance.now()
    catalogPerformanceMeasure.current = undefined
    void Promise.resolve().then(async () => {
      if (!active) return
      if (!sourceIcons) {
        setCatalogSearch({ state: 'idle' })
        return
      }
      setCatalogSearch({ state: 'loading' })
      if (pwa.offline) {
        const cachedOutcome = await sourceIcons.searchCached({ query: catalogQuery, category: catalogCategory })
        if (!active || cachedOutcome.status === 'superseded') return
        const cachedWindow = cachedOutcome.status === 'applied' ? cachedOutcome.value : undefined
        if (cachedWindow) setCatalogSearch({ state: 'ready', window: cachedWindow })
        if (!cachedWindow && cachedOutcome.status === 'failed') {
          setCatalogSearch({ state: 'error', message: cachedOutcome.error.message })
        }
        return
      }
      let cachedWindow: SourceIconSearchWindow | undefined
      const outcome = await sourceIcons.searchProgressive(
        { query: catalogQuery, category: catalogCategory },
        (window) => {
          cachedWindow = window
          if (active && window.results.length > 0) {
            setCatalogSearch({ state: 'ready', window, onlineLoading: true })
          }
        },
      )
      if (!active || outcome.status === 'superseded') return
      if (outcome.status === 'applied') {
        catalogPerformanceMeasure.current = Object.freeze({
          name: performanceMetricNames.catalogBrowseReady,
          startedAt: catalogBrowseStartedAt,
          visibleCount: outcome.value.visibleCount,
        })
      }
      setCatalogSearch(outcome.status === 'applied'
        ? { state: 'ready', window: outcome.value }
        : cachedWindow
          ? { state: 'ready', window: cachedWindow }
          : { state: 'error', message: outcome.error.message })
    })
    return () => { active = false }
  }, [catalogCategory, catalogQuery, pwa.offline, sourceIcons])

  useEffect(() => {
    const pending = catalogPerformanceMeasure.current
    if (
      !pending
      || catalogSearch.state !== 'ready'
      || catalogSearch.window.visibleCount !== pending.visibleCount
    ) return
    let secondFrame: number | undefined
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        if (catalogPerformanceMeasure.current !== pending) return
        recordPerformanceMeasure(pending.name, pending.startedAt)
        catalogPerformanceMeasure.current = undefined
      })
    })
    return () => {
      window.cancelAnimationFrame(firstFrame)
      if (secondFrame !== undefined) window.cancelAnimationFrame(secondFrame)
    }
  }, [catalogSearch])

  useEffect(() => () => {
    abortActiveDelivery('workbench-unmounted')
    activeDeliveryRun.current = undefined
  }, [abortActiveDelivery])

  useEffect(() => {
    let secondFrame: number | undefined
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        recordPerformanceMeasure(performanceMetricNames.shellReady, 0)
      })
    })
    return () => {
      window.cancelAnimationFrame(firstFrame)
      if (secondFrame !== undefined) window.cancelAnimationFrame(secondFrame)
    }
  }, [])

  const project: ProjectDocument | undefined = history?.present
  const projectGestureChanged = hasProjectGestureChange(history)
  const activeTargetEnabled = Boolean(project?.enabledTargets.includes(activeTarget))
  const activeExtrasBundleState = extrasBundleState?.project === project
    ? extrasBundleState
    : undefined
  const extrasPending = activeExtrasBundleState?.state === 'pending'
  useEffect(() => {
    if (!extrasPending) return undefined
    const interval = window.setInterval(() => {
      setExtrasHeartbeat((value) => value + 1)
    }, 200)
    return () => {
      window.clearInterval(interval)
    }
  }, [extrasPending])
  useEffect(() => () => {
    extrasService.cancel('extras-project-superseded')
  }, [extrasService, project])
  useEffect(() => {
    if (!project) return undefined
    let active = true
    // Live Preflight is an external snapshot request; publish pending at its project boundary.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLivePreflightState({ state: 'pending', project })
    void createLivePreflight(project).then(
      (snapshot) => {
        if (active) setLivePreflightState({ state: 'ready', project, snapshot })
      },
      () => {
        if (active) setLivePreflightState({ state: 'rejected', project })
      },
    )
    return () => { active = false }
  }, [createLivePreflight, project])

  useEffect(() => {
    downloadReviewProjectGeneration.current += 1
    if (activeDeliveryRun.current) {
      abortActiveDelivery('delivery-revision-superseded')
      activeDeliveryRun.current = undefined
    }
    // The Delivery Compiler is an external lifecycle; reset its projection at the revision boundary.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWarningReview(undefined)
    setDownloadReview(undefined)
    setActivity(undefined)
    setSelectedArtifactIdentity(undefined)
    setArtifactPreview(undefined)
    if (!project) {
      setArtifactGallery(undefined)
      setDoctorResult(undefined)
      return
    }
    const initialTarget = readActiveTarget()
    if (projectGestureChanged) {
      setArtifactGallery({ project, target: initialTarget, phase: 'editing' })
      setDoctorResult(undefined)
      return
    }
    if (!project.enabledTargets.includes(initialTarget)) {
      setArtifactGallery({ project, target: initialTarget, phase: 'out-of-scope' })
      setDoctorResult(undefined)
      return
    }

    const controller = new AbortController()
    const qualificationEdit = pendingArtifactGalleryQualificationEdit.current
    pendingArtifactGalleryQualificationEdit.current = undefined
    const run: ActiveDeliveryRun = {
      project,
      target: initialTarget,
      controller,
      galleryRequestGeneration: 0,
      issues: [],
      phase: 'validate',
      state: 'preparing',
      downloadRequested: false,
      ...(qualificationEdit ? {
        qualificationTiming: {
          startedAt: qualificationEdit.startedAt,
          target: initialTarget,
          activeTargetConsumed: false,
          allTargetsConsumed: false,
          previewVisibleConsumed: false,
        },
      } : {}),
    }
    activeDeliveryRun.current = run
    setArtifactGallery({ project, target: initialTarget, phase: 'preparing' })
    setDoctorResult((current) => current?.project === project
      ? current
      : { state: 'validating', project, issues: [], phase: 'validate' })
    setError((current) => current?.surface === 'doctor' ? undefined : current)

    const isCurrent = () => (
      activeDeliveryRun.current === run
      && historyRef.current?.present === project
      && !controller.signal.aborted
    )
    run.requestGalleryTarget = (target) => {
      if (!isCurrent()) return
      run.target = target
      const requestGeneration = run.galleryRequestGeneration += 1
      setSelectedArtifactIdentity(undefined)
      setArtifactPreview(undefined)
      const binding = run.binding
      if (!binding) {
        const manifest = run.attempt?.manifest ?? run.manifest
        setArtifactGallery({
          project,
          target,
          phase: manifest ? deriveArtifactGalleryPhase(run, manifest) : 'preparing',
          attempt: run.attempt,
          ...(manifest ? { manifest } : {}),
        })
        return
      }
      const request = binding.coordinator.request(target)
      if (request.kind === 'out-of-scope') {
        setArtifactGallery({ project, target, phase: 'out-of-scope' })
        return
      }
      const manifest = binding.attempt.manifest
      setArtifactGallery({
        project,
        target,
        phase: deriveArtifactGalleryPhase(run, manifest),
        attempt: binding.attempt,
        manifest,
      })
      const settleRequest = (
        targetPrepared: boolean,
        preparedManifest?: DeliveryManifestRevision,
        preparedAt?: number,
      ) => {
        if (
          !isCurrent()
          || run.target !== target
          || run.galleryRequestGeneration !== requestGeneration
        ) return
        const qualificationTiming = run.qualificationTiming
        if (
          targetPrepared
          && preparedManifest
          && preparedAt !== undefined
        ) {
          const targetReady = preparedManifest.targets.some((state) => (
            state.target === target && state.status === 'ready'
          ))
          // Attempt-8 (issue #204, browser-side diagnosis in
          // .scratch/decisions/j-diagnosis.md): a qualifying prepare means the
          // completed preview is about to be created and painted — arm the
          // scheduler's preview-paint handshake regardless of qualification
          // context so the remaining-target train holds for real users too.
          if (
            preparedManifest.attemptId === binding.attempt.attemptId
            && targetReady
          ) {
            armArtifactGalleryPreviewPaintHandshake()
            if (
              qualificationTiming
              && !qualificationTiming.activeTargetConsumed
              && target === qualificationTiming.target
            ) {
              qualificationTiming.activeTargetConsumed = true
              qualificationTiming.activeTargetPreparedAt = preparedAt
              // Attempt-5 (R5): the preparedAt timestamp lives on the mutable run
              // object, so preview states created before this settle carry no
              // visibleStartedAt and the completed-preview measure could never
              // record. Bump a reactive revision so the preview effect re-runs
              // (fresh blob URL -> one load event -> one measure) exactly once
              // per qualifying prepare.
              setArtifactGalleryPrepareTimingRevision((revision) => revision + 1)
              recordArtifactGalleryMeasure(
                performanceMetricNames.artifactGalleryActiveTargetPrepare,
                qualificationTiming.startedAt,
                preparedAt,
                {
                  projectIdentity: binding.attempt.projectIdentity,
                  attemptId: binding.attempt.attemptId,
                  generation: binding.attempt.generation,
                  target,
                },
              )
            }
          }
        }
        const manifest = binding.attempt.manifest
        run.manifest = manifest
        const derivedPhase = deriveArtifactGalleryPhase(run, manifest)
        setArtifactGallery({
          project,
          target,
          phase: targetPrepared && derivedPhase === 'preparing' ? 'prepared' : derivedPhase,
          attempt: binding.attempt,
          manifest,
        })
      }
      void request.preparation.then(
        (preparedManifest) => {
          const preparedAt = performance.now()
          settleRequest(true, preparedManifest, preparedAt)
        },
        () => settleRequest(false),
      )
    }
    const preparation = (async () => {
      try {
        const binding = await createArtifactGalleryAttemptBinding(exporter, project, {
          activeTarget: initialTarget,
          signal: controller.signal,
          onProgress: (phase) => {
            if (!isCurrent()) return
            run.phase = phase
            setDoctorResult((current) => current?.project === project
              && (!current.attempt || current.attempt === run.attempt)
              ? { ...current, phase }
              : current)
          },
          onIssues: (issues) => {
            if (!isCurrent() || !run.attempt) return
            run.issues = issues
            if (!issues.some((issue) => issue.severity === 'warning' && !issue.confirmation?.acknowledged)) return
            setDoctorResult({
              state: 'reviewing',
              project,
              attempt: run.attempt,
              issues,
              phase: run.phase,
            })
          },
          onManifest: (manifest) => {
            if (!isCurrent()) return
            run.manifest = manifest
            setArtifactGallery({
              project,
              target: run.target,
              phase: deriveArtifactGalleryPhase(run, manifest),
              attempt: run.attempt,
              manifest,
            })
            if (run.downloadRequested) updateDownloadReview(run, manifest)
          },
        })
        run.binding = binding
        setArtifactGalleryBindingRevision((revision) => revision + 1)
        const { attempt } = binding
        run.attempt = attempt
        run.manifest = attempt.manifest
        if (!isCurrent()) {
          attempt.cancel('delivery-revision-superseded')
          throw new DOMException('Delivery Compilation Attempt was superseded.', 'AbortError')
        }
        setArtifactGallery({
          project,
          target: run.target,
          phase: 'preparing',
          attempt,
          manifest: attempt.manifest,
        })
        if (run.downloadRequested) updateDownloadReview(run, attempt.manifest)

        const prepared = await attempt.prepare()
        const allTargetsPreparedAt = performance.now()
        if (!isCurrent()) throw new DOMException('Delivery preparation was superseded.', 'AbortError')
        const qualificationTiming = run.qualificationTiming
        if (qualificationTiming && !qualificationTiming.allTargetsConsumed) {
          qualificationTiming.allTargetsConsumed = true
          const allTargetsReady = project.enabledTargets.every((target) => prepared.manifest.targets.some((state) => (
            state.target === target && state.status === 'ready'
          )))
          if (
            prepared.manifest.attemptId === attempt.attemptId
            && prepared.manifest.isFinal
            && allTargetsReady
          ) {
            recordArtifactGalleryMeasure(
              performanceMetricNames.artifactGalleryAllTargetsPrepare,
              qualificationTiming.startedAt,
              allTargetsPreparedAt,
              {
                projectIdentity: attempt.projectIdentity,
                attemptId: attempt.attemptId,
                generation: attempt.generation,
              },
            )
          }
        }
        run.state = 'prepared'
        run.manifest = prepared.manifest
        run.issues = prepared.issues
        setArtifactGallery({
          project,
          target: run.target,
          phase: deriveArtifactGalleryPhase(run, prepared.manifest),
          attempt,
          manifest: prepared.manifest,
        })
        setDoctorResult({
          state: prepared.issues.some((issue) => issue.severity === 'warning' && !issue.confirmation?.acknowledged)
            ? 'reviewing'
            : 'prepared',
          project,
          attempt,
          issues: prepared.issues,
          phase: run.phase,
        })
        if (run.downloadRequested) updateDownloadReview(run, prepared.manifest, 'reviewing')
        return { attempt, manifest: prepared.manifest, issues: prepared.issues }
      } catch (caught) {
        if (
          !isCurrent()
          || controller.signal.aborted
          || (caught instanceof Error && caught.name === 'AbortError')
        ) throw caught
        run.state = 'failed'
        const failureIssue = doctorIssueFromError(caught)
        run.issues = [
          ...run.issues.filter((issue) => issue.issueId !== failureIssue.issueId),
          failureIssue,
        ]
        const manifest = run.attempt?.manifest ?? run.manifest
        setArtifactGallery({
          project,
          target: run.target,
          phase: manifest ? deriveArtifactGalleryPhase(run, manifest) : 'failed',
          attempt: run.attempt,
          ...(manifest ? { manifest } : {}),
        })
        setDoctorResult({
          state: 'failed',
          project,
          attempt: run.attempt,
          issues: run.issues,
          phase: run.phase,
        })
        setError({
          surface: 'doctor',
          message: caught instanceof Error ? caught.message : workbenchMessage('error.export'),
        })
        updateStatus(workbenchMessage('status.exportStopped'))
        throw caught
      }
    })()
    run.preparation = preparation
    void preparation.catch(() => {})

    return () => {
      if (activeDeliveryRun.current !== run) return
      abortActiveDelivery('delivery-revision-superseded')
      activeDeliveryRun.current = undefined
    }
  }, [
    abortActiveDelivery,
    deliveryPreparationRevision,
    exporter,
    project,
    projectGestureChanged,
    updateStatus,
  ])
  useEffect(() => {
    if (!project || !activeTargetEnabled || projectGestureChanged) return
    const run = activeDeliveryRun.current
    if (run?.project !== project || run.controller.signal.aborted) return
    run.requestGalleryTarget?.(activeTarget)
  }, [
    activeTarget,
    activeTargetEnabled,
    artifactGalleryBindingRevision,
    project,
    projectGestureChanged,
  ])
  const enabledSupportedTargets = project ? enabledSupportedTargetsFor(project) : []
  const { singleColumn: singleColumnLayout, compactEditing } = useSingleColumnLayout(() => {
    const focusTarget = captureResponsiveFocusTarget()
    const activeHistory = historyRef.current
    const changed = hasProjectGestureChange(activeHistory)
    recipeNumericEditing.current = false
    setRecipeNumericDraft(undefined)
    setHistory((current) => current?.gestureStart ? endProjectGesture(current) : current)
    if (changed) {
      recoverySaveEpoch.current += 1
      setRecoverySaveRevision(recoverySaveEpoch.current)
    }
    if (recipeNumericDraft?.error) updateStatus(workbenchMessage('status.recipeInvalidLayout'))
    responsiveFocusTarget.current = focusTarget?.recipeNumeric ? undefined : focusTarget
  })
  const compareLayout = useCompareLayout((matches) => {
    if (matches) return
    setLayersOpen(false)
    if (compareBaseline) {
      setCompareBaseline(undefined)
      updateStatus(workbenchMessage('status.compareLayoutExit'))
    }
  })

  useLayoutEffect(() => {
    const target = responsiveFocusTarget.current
    responsiveFocusTarget.current = undefined
    if (!target) return
    const restored = restoreResponsiveFocusTarget(target)
    if (!restored && singleColumnLayout && target.section === 'targets') {
      const fallbackButton = targetButtonRefs.current[activeTarget]
      if (fallbackButton) revealInClosedDetails(fallbackButton)
      fallbackButton?.focus({ preventScroll: true })
    }
  }, [activeTarget, singleColumnLayout])

  const activeScope = targetScopes[activeTarget]
  const selectedScenario = scenarioGalleryScenarios.find(({ id }) => id === selectedScenarioId)
  const activeScenario = selectedScenario?.scope === activeScope && selectedScenario.target === activeTarget
    ? selectedScenario
    : scenarioGalleryScenarios.find((scenario) => scenario.target === activeTarget && scenario.scope === activeScope)
      ?? scenarioGalleryScenarios.find((scenario) => scenario.target === activeTarget)
  const activeScenarioId = activeScenario?.id
  const calibrationGuideContext = project && activeTarget === 'android' && activeScope === 'adaptive'
    ? 'android-adaptive'
    : project && activeTarget === 'web' && activeScope === 'maskable'
      ? 'web-maskable'
      : undefined
  const activeContext = targetRecipeContext(activeTarget, activeScope)
  const activeIosAppearance = activeTarget === 'ios' ? iosAppearanceForScope(activeScope) : undefined
  useLayoutEffect(() => {
    const destination = pendingLayersFocus.current
    if (!destination) return
    pendingLayersFocus.current = undefined
    focusLayersDestination(destination)
  }, [activeScope, activeTarget, customizeOpen])
  const activeIosAppearanceNode = activeIosAppearance
    ? project?.overrides.ios?.appearances?.[activeIosAppearance]
    : undefined
  const editingContext = customizeOpen && !compactEditing ? activeContext : undefined
  const editingRecipe = project
    ? editingContext ? resolveTargetRecipe(project, editingContext) : project.recipe
    : undefined
  const editingOverride = project && editingContext
    ? targetRecipeOverrideAtContext(project, editingContext)
    : undefined
  const recipePresetDiff = project && selectedRecipePreset
    ? diffRecipePreset(project.recipe, selectedRecipePreset)
    : []
  const selectedRecipePresetProvenanceMatches = Boolean(
    selectedRecipePreset
    && project?.appliedRecipePreset?.presetId === selectedRecipePreset.id
    && project.appliedRecipePreset.presetVersion === selectedRecipePreset.version
    && project.appliedRecipePreset.presetFingerprint === selectedRecipePreset.fingerprint,
  )
  const totalOverrideFields = targets.reduce((total, target) => total + targetOverrideCount(project, target.id), 0)
  const totalOverrideScopes = targetCustomScopeCount(project)
  const activeSampleId = project?.sourceOrigin.kind === 'sample' ? project.sourceOrigin.sampleId : undefined
  const currentCatalogSource = project?.source.kind === 'catalog' ? project.source : undefined
  const activeCatalogResultMatchesSource = Boolean(
    activeCatalogResult
    && currentCatalogSource
    && activeCatalogResult.provider === currentCatalogSource.intent.provider
    && activeCatalogResult.collectionId === currentCatalogSource.intent.collectionId
    && activeCatalogResult.iconId === currentCatalogSource.intent.iconId
    && activeCatalogResult.variant === currentCatalogSource.intent.variant,
  )
  const currentCatalogResult = currentCatalogSource
    ? (activeCatalogResultMatchesSource ? activeCatalogResult : undefined) ?? (catalogSearch.state === 'ready'
        ? catalogSearch.window.results.find((result) => (
            result.provider === currentCatalogSource.intent.provider
            && result.collectionId === currentCatalogSource.intent.collectionId
            && result.iconId === currentCatalogSource.intent.iconId
            && result.variant === currentCatalogSource.intent.variant
          ))
        : undefined) ?? sourceIconResultFromCatalogSource(currentCatalogSource)
    : undefined
  const foregroundEffect = editingRecipe?.foreground.effect ?? 'none'
  const sharedForegroundEffect = project?.recipe.foreground.effect ?? 'none'
  const doctorState: DoctorState = doctorResult && doctorResult.project === project
    ? doctorResult.state
    : 'unvalidated'
  const activeArtifactGallery = artifactGallery && artifactGallery.project === project
    ? artifactGallery.phase === 'editing'
      ? { ...artifactGallery, target: activeTarget }
      : artifactGallery.target === activeTarget
        ? artifactGallery
        : undefined
    : undefined
  const artifactGalleryProjection: ArtifactGalleryProjection | undefined = activeArtifactGallery?.manifest
    ? projectArtifactGallery(
        activeArtifactGallery.manifest,
        activeTarget,
        selectedArtifactIdentity,
      )
    : undefined
  const selectedArtifact = artifactGalleryProjection?.selected
  const artifactPreviewAttempt = activeArtifactGallery?.attempt
  const artifactPreviewPhase = activeArtifactGallery?.phase
  const artifactPreviewIdentity = selectedArtifact?.entry.artifactIdentity
  const artifactPreviewMediaType = selectedArtifact?.entry.mediaType
  const artifactPreviewByteLength = selectedArtifact?.entry.byteLength
  const artifactPreviewIsDisplayable = selectedArtifact
    ? isBrowserDisplayableArtifact(selectedArtifact.entry)
    : false

  useEffect(() => {
    const pending = pendingArtifactGallerySelection.current
    if (
      !pending
      || activeArtifactGallery?.attempt?.attemptId !== pending.attemptId
      || activeArtifactGallery.phase !== 'prepared'
      || activeTarget !== pending.target
      || (pending.operation === 'artifact'
        && selectedArtifact?.entry.artifactIdentity !== pending.artifactIdentity)
    ) return
    pendingArtifactGallerySelection.current = undefined
    const first = window.requestAnimationFrame(() => {
      const second = window.requestAnimationFrame(() => {
        artifactGallerySelectionFrames.current = undefined
        const run = activeDeliveryRun.current
        if (
          run?.attempt?.attemptId !== pending.attemptId
          || run.attempt.generation !== pending.generation
          || run.target !== pending.target
        ) return
        recordArtifactGalleryMeasure(
          performanceMetricNames.artifactGallerySelectionPaint,
          pending.startedAt,
          performance.now(),
          {
            projectIdentity: pending.projectIdentity,
            attemptId: pending.attemptId,
            generation: pending.generation,
            target: pending.target,
            operation: pending.operation,
            ...(pending.artifactIdentity ? { artifactIdentity: pending.artifactIdentity } : {}),
          },
        )
      })
      artifactGallerySelectionFrames.current = { first, second }
    })
    artifactGallerySelectionFrames.current = { first }
    return () => {
      const frames = artifactGallerySelectionFrames.current
      if (!frames) return
      window.cancelAnimationFrame(frames.first)
      if (frames.second !== undefined) window.cancelAnimationFrame(frames.second)
      artifactGallerySelectionFrames.current = undefined
    }
  }, [
    activeArtifactGallery?.attempt?.attemptId,
    activeArtifactGallery?.phase,
    activeTarget,
    selectedArtifact?.entry.artifactIdentity,
  ])

  useLayoutEffect(() => {
    artifactPreviewRef.current = artifactPreview
  }, [artifactPreview])

  useEffect(() => () => {
    const pending = artifactPreviewFrames.current
    if (!pending) return
    window.cancelAnimationFrame(pending.first)
    if (pending.second !== undefined) window.cancelAnimationFrame(pending.second)
    artifactPreviewFrames.current = undefined
  }, [artifactPreview])

  useEffect(() => {
    console.warn('[EFFDIAG] preview effect run phase=', artifactPreviewPhase, 'hasAttempt=', !!artifactPreviewAttempt)
    if (
      artifactPreviewPhase !== 'prepared'
      || !artifactPreviewAttempt
      || !artifactPreviewIdentity
      || !artifactPreviewMediaType
      || artifactPreviewByteLength === undefined
      || !artifactPreviewIsDisplayable
      || typeof URL.createObjectURL !== 'function'
      || typeof URL.revokeObjectURL !== 'function'
    ) return
    const run = activeDeliveryRun.current
    const qualificationTiming = run?.attempt === artifactPreviewAttempt
      && run.target === activeTarget
      ? run.qualificationTiming
      : undefined
    const leaseIdentity: ArtifactGalleryLeaseIdentity = {
      generation: artifactPreviewAttempt.generation,
      attemptId: artifactPreviewAttempt.attemptId,
      artifactIdentity: artifactPreviewIdentity,
      leaseId: nextArtifactGalleryLeaseId(),
    }
    const sourceBytes = artifactPreviewAttempt.readArtifactBytes(artifactPreviewIdentity)
    if (!sourceBytes || sourceBytes.byteLength !== artifactPreviewByteLength) return
    const qualificationEnabled = Boolean(readArtifactGalleryQualificationContext())
    if (qualificationEnabled) {
      acquireArtifactGalleryOwner({
        ...leaseIdentity,
        role: 'read-copy',
        byteLength: sourceBytes.byteLength,
        payload: sourceBytes,
      })
    }
    console.warn('[EFFDIAG] preview effect BODY ran, preparedAt=', qualificationTiming?.activeTargetPreparedAt)
    const blobBytes = Uint8Array.from(sourceBytes)
    if (qualificationEnabled) {
      acquireArtifactGalleryOwner({
        ...leaseIdentity,
        role: 'staging-copy',
        byteLength: blobBytes.byteLength,
        payload: blobBytes,
      })
    }
    const blob = new Blob([blobBytes.buffer], { type: artifactPreviewMediaType })
    if (blob.size !== artifactPreviewByteLength) {
      releaseArtifactGalleryOwner({ ...leaseIdentity, role: 'read-copy' })
      releaseArtifactGalleryOwner({ ...leaseIdentity, role: 'staging-copy' })
      return
    }
    if (qualificationEnabled) {
      acquireArtifactGalleryOwner({
        ...leaseIdentity,
        role: 'blob',
        byteLength: blob.size,
        payload: blob,
      })
    }
    let url: string
    try {
      url = URL.createObjectURL(blob)
    } catch (caught) {
      releaseArtifactGalleryOwner({ ...leaseIdentity, role: 'read-copy' })
      releaseArtifactGalleryOwner({ ...leaseIdentity, role: 'staging-copy' })
      releaseArtifactGalleryOwner({ ...leaseIdentity, role: 'blob' })
      throw caught
    }
    if (qualificationEnabled) recordArtifactGalleryObjectUrl(leaseIdentity, 'publish')
    releaseArtifactGalleryOwner({ ...leaseIdentity, role: 'read-copy' })
    releaseArtifactGalleryOwner({ ...leaseIdentity, role: 'staging-copy' })
    let active = true
    void Promise.resolve().then(() => {
      if (!active) return
      console.warn('[EFFDIAG] setArtifactPreview vsi=', qualificationTiming?.activeTargetPreparedAt)
      setArtifactPreview({
        attemptId: artifactPreviewAttempt.attemptId,
        projectIdentity: artifactPreviewAttempt.projectIdentity,
        generation: artifactPreviewAttempt.generation,
        artifactIdentity: artifactPreviewIdentity,
        leaseId: leaseIdentity.leaseId,
        target: activeTarget,
        ...(qualificationTiming?.activeTargetPreparedAt !== undefined
          ? { visibleStartedAt: qualificationTiming.activeTargetPreparedAt }
          : {}),
        url,
      })
    })
    return () => {
      active = false
      URL.revokeObjectURL(url)
      if (qualificationEnabled) recordArtifactGalleryObjectUrl(leaseIdentity, 'revoke')
      releaseArtifactGalleryOwner({ ...leaseIdentity, role: 'blob' })
    }
  }, [
    artifactPreviewAttempt,
    artifactPreviewByteLength,
    artifactPreviewIdentity,
    artifactPreviewIsDisplayable,
    artifactPreviewMediaType,
    artifactPreviewPhase,
    activeTarget,
    artifactGalleryPrepareTimingRevision,
  ])

  function handleArtifactPreviewLoad(
    event: SyntheticEvent<HTMLImageElement>,
    preview: ArtifactPreviewState,
  ): void {
    const image = event.currentTarget
    if (!image.complete || image.naturalWidth <= 0) return
    const run = activeDeliveryRun.current
    if (
      !run
      || run.attempt?.attemptId !== preview.attemptId
      || run.attempt.generation !== preview.generation
      || run.target !== preview.target
      || artifactPreviewRef.current !== preview
    ) return
    // Attempt-8 (issue #204, browser-side diagnosis in
    // .scratch/decisions/j-diagnosis.md): the two-rAF confirmation runs for
    // every current-run preview (not only under qualification context) so the
    // delivery scheduler's preview-paint handshake can release for real users;
    // the qualification measure recording keeps its own guards below.
    const first = window.requestAnimationFrame(() => {
      const second = window.requestAnimationFrame(() => {
        artifactPreviewFrames.current = undefined
        notifyArtifactGalleryPreviewPaintConsumed()
        const currentRun = activeDeliveryRun.current
        const timing = currentRun?.qualificationTiming
        if (
          currentRun !== run
          || artifactPreviewRef.current !== preview
          || !image.isConnected
          || !image.complete
          || image.naturalWidth <= 0
          || preview.visibleStartedAt === undefined
          || !timing
          || timing.previewVisibleConsumed
        ) return
        timing.previewVisibleConsumed = true
        recordArtifactGalleryMeasure(
          performanceMetricNames.artifactGalleryCompletedPreviewVisible,
          preview.visibleStartedAt as number,
          performance.now(),
          {
            projectIdentity: preview.projectIdentity,
            attemptId: preview.attemptId,
            generation: preview.generation,
            target: preview.target,
            artifactIdentity: preview.artifactIdentity,
            leaseId: preview.leaseId,
          },
        )
      })
      artifactPreviewFrames.current = { first, second }
    })
    artifactPreviewFrames.current = { first }
  }

  const activeDownloadReview = downloadReview && downloadReview.project === project
    && downloadReview.projectGeneration === downloadReviewProjectGeneration.current
    ? downloadReview
    : undefined
  const downloadReviewProjection = activeDownloadReview
    ? projectDownloadReview(activeDownloadReview.manifest, activeDownloadReview.selectedArtifactIdentity)
    : undefined
  const downloadReviewTreeFocusId = activeDownloadReview && downloadReviewProjection
    ? reconcileDownloadReviewTreeItemId(
        downloadReviewProjection,
        activeDownloadReview.focusedTreeItemId,
        activeDownloadReview.phase === 'complete',
      )
    : undefined

  useLayoutEffect(() => {
    if (downloadScopeOpen) downloadScopeHeadingRef.current?.focus({ preventScroll: true })
  }, [downloadScopeOpen])

  useLayoutEffect(() => {
    if (!pendingDownloadReviewFocus.current || !activeDownloadReview) return
    pendingDownloadReviewFocus.current = false
    downloadReviewHeadingRef.current?.focus()
  }, [activeDownloadReview])

  useLayoutEffect(() => {
    const previousTreeItemId = previousDownloadReviewTreeFocusId.current
    previousDownloadReviewTreeFocusId.current = downloadReviewTreeFocusId
    if (
      !downloadReviewTreeFocusId
      || !previousTreeItemId
      || previousTreeItemId === downloadReviewTreeFocusId
      || (document.activeElement !== document.body && document.activeElement?.isConnected)
    ) return
    const fallback = [...(downloadReviewTreeRef.current?.querySelectorAll<HTMLElement>('[data-review-tree-item]') ?? [])]
      .find((treeItem) => treeItem.dataset.reviewTreeItem === downloadReviewTreeFocusId)
    fallback?.focus({ preventScroll: true })
  }, [downloadReviewTreeFocusId])

  useLayoutEffect(() => {
    if (!pendingDoctorFocus.current || !['passed', 'passed-with-warnings', 'failed'].includes(doctorState)) return
    pendingDoctorFocus.current = false
    doctorHeadingRef.current?.focus()
  }, [doctorState])
  const doctorIssues = doctorResult && doctorResult.project === project
    ? doctorResult.issues
    : []
  const activeDoctorResult = doctorResult && doctorResult.project === project
    ? doctorResult
    : undefined
  const artifactGalleryDoctorResult = activeArtifactGallery?.phase !== 'cancelled'
    && activeArtifactGallery?.attempt
    && activeDoctorResult?.attempt === activeArtifactGallery.attempt
    ? activeDoctorResult
    : undefined
  const artifactGalleryDoctorState = artifactGalleryDoctorResult?.state ?? 'pending'
  const activeWarningReview = warningReview
    && warningReview.project === project
    && activeDeliveryRun.current?.attempt === warningReview.attempt
    ? warningReview
    : undefined
  const warningConfirmationKeys = activeWarningReview?.warnings.flatMap((issue) => (
    issue.confirmation ? [issue.confirmation.key] : []
  )) ?? []
  const warningReviewReady = Boolean(
    activeWarningReview
    && warningConfirmationKeys.length === activeWarningReview.warnings.length
    && warningConfirmationKeys.every((key) => activeWarningReview.reviewedConfirmationKeys.includes(key)),
  )
  const background = editingRecipe?.background
  const editingDarkAppearance = editingContext?.target === 'ios' && editingContext.appearance === 'dark'
  const darkBackgroundIsOpaque = background?.kind === 'solid'
    ? background.color.alpha === 255
    : background?.kind === 'linear-gradient'
      ? background.startColor.alpha === 255 && background.endColor.alpha === 255
      : false
  const darkBackgroundTransparencyExplicit = background?.kind === 'solid'
    ? background.color.alpha < 255
    : background?.kind === 'linear-gradient'
      ? background.startColor.alpha < 255 || background.endColor.alpha < 255
      : false
  const committedTextSource = project?.source.kind === 'text' ? project.source : undefined
  const committedText = committedTextSource?.intent
  const textDraftDirty = committedText
    ? textDraft !== committedText.text
      || textFontId !== committedText.font.id
      || textSpacingDraft !== committedText.letterSpacing
    : textDraft.length > 0
  const projectDirty = Boolean(project && (!savedProject || !sameProjectDocument(savedProject, project)))
  const hasUnsavedWork = projectDirty || textDraftDirty || backgroundDraft !== undefined
  const activeTextUnready = project?.source.kind === 'text'
    && !textDraftDirty
    && textCompilation.state !== 'ready'
  const busy = activity !== undefined

  useEffect(() => {
    if (activity !== undefined || !shareReturnFocusPending.current) return
    shareReturnFocusPending.current = false
    saveButtonRef.current?.focus({ preventScroll: true })
  }, [activity, shareReturnFocusRevision])
  const compareAvailable = Boolean(
    compareLayout
    && project
    && !readOnlyProject
    && !busy
    && !sourceImporting
    && selectingExampleId === undefined
    && catalogAction === undefined
    && textCompilation.state !== 'loading',
  )
  const compareMatchesCurrent = Boolean(
    compareBaseline && project && sameProjectDocument(compareBaseline, project),
  )
  const layersAvailable = Boolean(compareLayout && project && !readOnlyProject)
  const layersRecipe = project ? resolveTargetRecipe(project, activeContext) : undefined
  const layersSharedRecipe = project
    ? resolveTargetRecipe({ ...project, overrides: {} }, activeContext)
    : undefined
  const layersForegroundState = layersRecipe && layersSharedRecipe
    && !sameForeground(layersRecipe.foreground, layersSharedRecipe.foreground)
    ? 'Customized'
    : 'Shared'
  const layersBackgroundState = layersRecipe && layersSharedRecipe
    && !sameBackground(layersRecipe.background, layersSharedRecipe.background)
    ? 'Customized'
    : 'Shared'
  const layersForegroundOwnerScope = project
    ? layersIntentOwnerScope(project, activeTarget, activeScope, 'foreground', layersForegroundState)
    : undefined
  const layersBackgroundOwnerScope = project
    ? layersIntentOwnerScope(project, activeTarget, activeScope, 'background', layersBackgroundState)
    : undefined
  const selectedFontCached = cachedFontIds.has(textFontId)
  const offlineFontChecking = pwa.offline && !fontCacheChecked
  const selectedFontUnavailableOffline = pwa.offline && fontCacheChecked && !selectedFontCached
  const updateBlocker = readOnlyProject
    ? wt('pwa.blocker.readOnly')
    : sourceImporting
      ? wt('pwa.blocker.source')
      : selectingExampleId !== undefined
        ? wt('pwa.blocker.sample')
        : textCompositionActive || textCompilation.state === 'loading'
          ? wt('pwa.blocker.text')
          : textDraftDirty
            ? wt('pwa.blocker.draft')
            : backgroundDraft
              ? wt('pwa.blocker.background')
              : history?.gestureStart
                ? wt('pwa.blocker.gesture')
                : undefined
  useLayoutEffect(() => {
    if (compareBaseline || !pendingCompareFocus.current) return
    pendingCompareFocus.current = false
    compareButtonRef.current?.focus({ preventScroll: true })
  }, [compareBaseline])
  useLayoutEffect(() => {
    const pending = pendingDoctorFix.current
    if (!pending || activity !== undefined) return
    const advance = (phase: PendingDoctorFix['phase']) => {
      pendingDoctorFix.current = { ...pending, phase }
      setDoctorFixRevision((current) => current + 1)
    }

    if (project !== pending.doctorResult.project) {
      pendingDoctorFix.current = undefined
      const issueItem = doctorIssueRefs.current[pending.issueId]
      const fallback = issueItem?.isConnected ? issueItem : doctorHeadingRef.current
      fallback?.focus({ preventScroll: true })
      updateStatus(workbenchMessage('status.fixUnavailable'))
      return
    }
    const restore = () => {
      setActiveTarget(pending.previousTarget)
      setTargetScopes(pending.previousScopes)
      setCustomizeOpen(pending.previousCustomizeOpen)
      setDoctorResult(pending.doctorResult)
      advance('refocus')
    }

    if (pending.phase === 'navigate') {
      const destinationAvailable = Boolean(
        project?.enabledTargets.includes(pending.destination.target)
        && targetScopeOptions(pending.destination.target).includes(pending.destination.scope),
      )
      if (!destinationAvailable) {
        advance('restore')
        return
      }
      pendingDoctorFix.current = { ...pending, phase: 'focus' }
      setActiveTarget(pending.destination.target)
      setTargetScopes((current) => ({
        ...current,
        [pending.destination.target]: pending.destination.scope,
      }))
      setCustomizeOpen(!compactEditing)
      setDoctorFixRevision((current) => current + 1)
      return
    }

    if (pending.phase === 'restore') {
      restore()
      return
    }

    if (pending.phase === 'refocus') {
      const issueItem = doctorIssueRefs.current[pending.issueId]
      if (!issueItem?.isConnected) return
      pendingDoctorFix.current = undefined
      issueItem.focus({ preventScroll: true })
      updateStatus(workbenchMessage('status.fixUnavailable'))
      return
    }

    const destinationContextReady = activeTarget === pending.destination.target
      && activeScope === pending.destination.scope
      && customizeOpen === !compactEditing
    if (!destinationContextReady) {
      advance('restore')
      return
    }
    const control = compactEditing
      ? previewContextRef.current
      : authoritativeControlRefs.current[pending.destination.control]
    if (!control?.isConnected) {
      advance('restore')
      return
    }
    revealInClosedDetails(control)
    control.focus()
    if (document.activeElement !== control) {
      advance('restore')
      return
    }
    control.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    pendingDoctorFix.current = undefined
    setDoctorResult(pending.doctorResult)
    updateStatus(workbenchMessage(compactEditing ? 'status.fixWideRequired' : 'status.fix', {
      target: targets.find((target) => target.id === pending.destination.target)?.name ?? pending.destination.target,
      scope: pending.destination.scope,
      property: pending.destination.property,
      alternative: pending.destination.alternative,
    }))
  }, [activity, activeScope, activeTarget, compactEditing, customizeOpen, doctorFixRevision, project, targetScopes, updateStatus])
  useLayoutEffect(() => {
    if (!compareBaseline || !pendingCompareEntryFocus.current) return
    pendingCompareEntryFocus.current = false
    compareExitButtonRef.current?.focus({ preventScroll: true })
  }, [compareBaseline])
  useEffect(() => {
    if (pwa.updatePolicy.state !== 'blocked') return
    if (activeDeliveryRun.current) {
      abortActiveDelivery('critical-update')
      updateStatus(workbenchMessage('status.exportBlocked'))
    }
  }, [abortActiveDelivery, pwa.updatePolicy.state, updateStatus])
  const suppressRecoverySave = (suppressed: boolean) => {
    recoverySaveEpoch.current += 1
    recoverySaveSuppressed.current = suppressed
    setRecoverySaveRevision(recoverySaveEpoch.current)
  }
  const refreshFontCacheState = useCallback(async () => {
    const states = await Promise.all(sourceFonts.map(async (font) => {
      try {
        return [font.id, await isFontAssetCached(sourceTextCatalog.assetUrl(font.id))] as const
      } catch {
        return [font.id, false] as const
      }
    }))
    // Merge monotonically: nothing in-session evicts icon-font-assets-v1, so a
    // transient Cache Storage error must not revoke a font already proven cached
    // (a revoked set would permanently disable offline text updates).
    setCachedFontIds((previous) => new Set([...previous, ...states.flatMap(([id, cached]) => cached ? [id] : [])]))
    setFontCacheChecked(true)
  }, [])
  const syncTextDraftFromProject = useCallback((nextProject: ProjectDocument | undefined, options?: Readonly<{ preserveDirtyDraft?: boolean }>) => {
    if (options?.preserveDirtyDraft) {
      // User input wins: a recovery restore landing after in-flight edits must
      // not silently discard the draft. The dirty-draft badge already surfaces
      // the divergence between the draft and the restored committed source.
      // Dirtiness is measured against the pre-restore committed source, so an
      // untouched draft still receives the restored text normally.
      const present = historyRef.current?.present
      const committed = present?.source.kind === 'text' ? present.source : undefined
      const draftDirty = committed
        ? textDraftRef.current !== committed.intent.text
          || textFontIdRef.current !== committed.intent.font.id
          || textSpacingRef.current !== committed.intent.letterSpacing
        : textDraftRef.current.length > 0
      if (draftDirty) return
    }
    textCompilationGeneration.current += 1
    textComposing.current = false
    setTextCompositionActive(false)
    textCompositionCommit.current = undefined
    if (nextProject?.source.kind === 'text') {
      textDraftRef.current = nextProject.source.intent.text
      textFontIdRef.current = nextProject.source.intent.font.id
      textSpacingRef.current = nextProject.source.intent.letterSpacing
      setTextDraft(nextProject.source.intent.text)
      setTextFontId(nextProject.source.intent.font.id)
      setTextSpacingDraft(nextProject.source.intent.letterSpacing)
      setTextCompilation({ state: 'ready', source: nextProject.source })
    } else {
      textDraftRef.current = ''
      textFontIdRef.current = defaultSourceFontId
      textSpacingRef.current = defaultSourceTextSpacing
      setTextDraft('')
      setTextFontId(defaultSourceFontId)
      setTextSpacingDraft(defaultSourceTextSpacing)
      setTextCompilation({ state: 'idle' })
    }
  }, [])

  useEffect(() => {
    if (!pwa.offline) return
    let active = true
    void Promise.all(sourceFonts.map(async (font) => {
      try {
        return [font.id, await isFontAssetCached(sourceTextCatalog.assetUrl(font.id))] as const
      } catch {
        return [font.id, false] as const
      }
    })).then((states) => {
      if (!active) return
      // Monotonic merge — see refreshFontCacheState: cached cannot honestly
      // become uncached while the session holds the cache.
      setCachedFontIds((previous) => new Set([...previous, ...states.flatMap(([id, cached]) => cached ? [id] : [])]))
      setFontCacheChecked(true)
    })
    return () => { active = false }
  }, [pwa.offline])

  function compileTextDraft(nextText: string, nextFontId: string, nextSpacing: number) {
    const generation = textCompilationGeneration.current + 1
    textCompilationGeneration.current = generation
    if (nextText.length === 0) {
      setTextCompilation({ state: 'idle' })
      return
    }
    if (
      committedTextSource
      && nextText === committedTextSource.intent.text
      && nextFontId === committedTextSource.intent.font.id
      && nextSpacing === committedTextSource.intent.letterSpacing
    ) {
      setTextCompilation({ state: 'ready', source: committedTextSource })
      return
    }
    const policyError = textPolicyDraftError(nextText)
    if (policyError) {
      setTextCompilation({ state: 'error', message: workbenchMessage(policyError) })
      return
    }
    setTextCompilation({ state: 'loading' })
    void textCompiler.compile({ text: nextText, fontId: nextFontId, letterSpacing: nextSpacing }).then((source) => {
      if (textCompilationGeneration.current === generation) {
        setTextCompilation({ state: 'ready', source })
        if (pwa.offline) void refreshFontCacheState()
      }
    }).catch((caught) => {
      if (textCompilationGeneration.current !== generation) return
      setTextCompilation({
        state: 'error',
        message: caught instanceof Error ? caught.message : workbenchMessage('error.textCompile'),
      })
    })
  }

  useEffect(() => {
    let active = true
    const generation = userActionGeneration.current
    const viewGeneration = sourceViewGeneration.current
    const draftGeneration = textDraftGeneration.current
    void recovery.load().then((outcome) => {
      if (!active || userActionGeneration.current !== generation || !outcome.project) {
        if (active && userActionGeneration.current === generation && outcome.warning) {
          updateStatus(presentRecoveryWarning(outcome.warning))
        }
        return
      }
      if (outcome.project.mode === 'editable') {
        setHistory(createProjectHistory(outcome.project.project))
        setSavedProject(undefined)
        setActiveTarget(firstEnabledSupportedTarget(outcome.project.project))
        setCustomizeOpen(false)
        if (sourceViewGeneration.current === viewGeneration) setSourceView(sourceViewForProject(outcome.project.project))
        if (textDraftGeneration.current === draftGeneration) syncTextDraftFromProject(outcome.project.project, { preserveDirtyDraft: true })
        updateStatus(workbenchMessage('status.recoveryRestored'))
      } else {
        setSavedProject(undefined)
        setReadOnlyProject(outcome.project)
        updateStatus(workbenchMessage('status.recoveryRestoredReadOnly', { name: outcome.project.name, schema: outcome.project.schemaVersion }))
      }
    })
    return () => { active = false }
  }, [recovery, syncTextDraftFromProject, updateStatus])

  useEffect(() => {
    if (!hasUnsavedWork) return
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [hasUnsavedWork])

  useEffect(() => {
    if (!project || recoverySaveSuppressed.current) return
    if (skipRecipeRecoveryProject.current === project) {
      skipRecipeRecoveryProject.current = undefined
      return
    }
    if (recipeNumericEditing.current) return
    const generation = statusGeneration.current
    const epoch = recoverySaveEpoch.current
    const timer = window.setTimeout(() => {
      if (recoverySaveSuppressed.current || recoverySaveEpoch.current !== epoch) return
      void recovery.save(project).then((outcome) => {
        if (statusGeneration.current === generation) {
          updateStatus(outcome.warning
            ? presentRecoveryWarning(outcome.warning)
            : localizedMessage('status.recoverySaved'))
        }
      }).catch(() => {
        if (statusGeneration.current === generation) updateStatus(workbenchMessage('status.recoveryFailed'))
      })
    }, 700)
    return () => window.clearTimeout(timer)
  }, [project, recovery, recoverySaveRevision, updateStatus])

  useEffect(() => {
    const target = pendingTargetFocus.current
    if (!target || target !== activeTarget) return
    pendingTargetFocus.current = undefined
    targetButtonRefs.current[target]?.focus()
  }, [activeTarget, project?.enabledTargets])

  useEffect(() => {
    if (!project || !canvasRef.current) return
    let active = true
    let settleFrame: number | undefined
    let measureFrame: number | undefined
    const renderFrame = window.requestAnimationFrame(() => {
      try {
        if (!active || !canvasRef.current) return
        renderPreviewCanvas(canvasRef.current, project, activeTarget, activeScope)
        if (compareBaseline && baselineCanvasRef.current) {
          renderPreviewCanvas(baselineCanvasRef.current, compareBaseline, activeTarget, activeScope)
        }
        ladderRefs.current.forEach((ladderCanvas, index) => {
          if (!ladderCanvas || compareBaseline) return
          renderPreviewCanvas(ladderCanvas, project, activeTarget, activeScope, [48, 32, 16][index])
        })
        const importStartedAt = pendingImportPerformance.current
        const previewStartedAt = pendingPreviewPerformance.current
        if (importStartedAt === undefined && previewStartedAt === undefined) return
        settleFrame = window.requestAnimationFrame(() => {
          measureFrame = window.requestAnimationFrame(() => {
            if (!active) return
            if (importStartedAt !== undefined && pendingImportPerformance.current === importStartedAt) {
              pendingImportPerformance.current = undefined
              recordPerformanceMeasure(performanceMetricNames.pathOnlyImport, importStartedAt)
            }
            if (previewStartedAt !== undefined && pendingPreviewPerformance.current === previewStartedAt) {
              pendingPreviewPerformance.current = undefined
              recordPerformanceMeasure(performanceMetricNames.previewResponse, previewStartedAt)
            }
          })
        })
      } catch {
        queueMicrotask(() => {
          if (!active) return
          setError((current) => current
            ?? { surface: 'preview', message: workbenchMessage('error.previewRender') })
        })
      }
    })
    return () => {
      active = false
      if (renderFrame !== undefined) window.cancelAnimationFrame(renderFrame)
      if (settleFrame !== undefined) window.cancelAnimationFrame(settleFrame)
      if (measureFrame !== undefined) window.cancelAnimationFrame(measureFrame)
    }
  }, [activeScope, activeTarget, compareBaseline, project, singleColumnLayout])

  function activateSourceView(view: SourceView, focus = false) {
    clearSourceDragState()
    sourceViewGeneration.current += 1
    setSourceView(view)
    if (focus) sourceTabRefs.current[view]?.focus()
  }

  function handleSourceTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex: number | undefined
    if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + sourceTabs.length) % sourceTabs.length
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % sourceTabs.length
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = sourceTabs.length - 1
    if (nextIndex === undefined) return
    event.preventDefault()
    activateSourceView(sourceTabs[nextIndex].id, true)
  }

  function activatePreviewScene(scene: PreviewScene, focus = false) {
    setPreviewScene(scene)
    if (focus) previewSceneRefs.current[scene]?.focus()
  }

  function activateGalleryScenario(scenario: ScenarioGalleryItem, focus = false) {
    if (!project?.enabledTargets.includes(scenario.target)) return
    setSelectedScenarioId(scenario.id)
    setActiveTarget(scenario.target)
    setTargetScopes((current) => ({ ...current, [scenario.target]: scenario.scope }))
    setCustomizeOpen(false)
    if (focus) scenarioGalleryRefs.current[scenario.id]?.focus()
  }

  function discardCompareBaseline() {
    setCompareBaseline(undefined)
  }

  async function applyCatalogAction(
    action: 'select' | 'style' | 'color',
    result: SourceIconResult,
    operation: () => Promise<SourceIconActionOutcome<ImportedCatalog>>,
  ) {
    if (!sourceIcons || busy) return
    const generation = userActionGeneration.current + 1
    userActionGeneration.current = generation
    clearSupersededSourceImport()
    setSelectingExampleId(undefined)
    setCatalogAction(action)
    setError(undefined)
    setBackgroundImageError(undefined)
    try {
      const outcome = await operation()
      if (userActionGeneration.current !== generation || outcome.status === 'superseded') return
      if (outcome.status === 'failed') {
        setError({ surface: 'source', sourceControl: 'icons', message: outcome.error.message })
        updateStatus(workbenchMessage('status.catalogFailed'))
        return
      }
      const previous = historyRef.current?.present
      if (previous && sourceIdentityKey(previous) !== `catalog:${result.sourceReplacementIdentity}`) {
        discardCompareBaseline()
      }
      const nextHistory = replaceSourceHistory(historyRef.current, outcome.value, { kind: 'catalog' })
      historyRef.current = nextHistory
      setHistory(nextHistory)
      setReadOnlyProject(undefined)
      setSourceView('icons')
      syncTextDraftFromProject(undefined)
      setActiveCatalogResult(result)
      setBackgroundDraft(undefined)
      setBackgroundError(undefined)
      setBackgroundImageError(undefined)
      updateStatus(workbenchMessage('status.iconSelected', { name: outcome.value.name }))
    } finally {
      if (userActionGeneration.current === generation) setCatalogAction(undefined)
    }
  }

  function handleCatalogSelect(result: SourceIconResult) {
    if (!sourceIcons) return
    void applyCatalogAction('select', result, () => sourceIcons.select(result))
  }

  function handleCatalogStyle(variant: string) {
    if (!sourceIcons || !currentCatalogResult) return
    const selectedVariant = currentCatalogResult.variants.find((candidate) => candidate.id === variant)
    if (!selectedVariant) return
    const nextResult: SourceIconResult = {
      ...currentCatalogResult,
      variant,
      asset: selectedVariant.asset,
      resultIdentity: sourceIconResultIdentity({ ...currentCatalogResult, variant }),
    }
    const color = project?.source.kind === 'catalog' && project.source.intent.colorMode === 'monochrome'
      ? project.source.intent.color
      : undefined
    void applyCatalogAction('style', nextResult, () => sourceIcons.style(currentCatalogResult, variant, color))
  }

  function handleCatalogColor(value: string) {
    if (!sourceIcons || !currentCatalogResult || project?.source.kind !== 'catalog' || project.source.intent.colorMode !== 'monochrome') return
    const color = colorFromHex(value, project.source.intent.color.alpha)
    void applyCatalogAction('color', currentCatalogResult, () => sourceIcons.color(currentCatalogResult, color))
  }

  function handleStartCompare() {
    if (!project || !compareAvailable) return
    pendingCompareEntryFocus.current = true
    setCompareBaseline(isolateProject(project))
    updateStatus(workbenchMessage('status.compareCaptured'))
  }

  function handleUpdateCompareBaseline() {
    if (!project || !compareBaseline || compareMatchesCurrent || busy) return
    setCompareBaseline(isolateProject(project))
    updateStatus(workbenchMessage('status.compareUpdated'))
  }

  function handleExitCompare() {
    if (!compareBaseline) return
    pendingCompareFocus.current = true
    setCompareBaseline(undefined)
    updateStatus(workbenchMessage('status.compareExited'))
  }

  function focusLayersDestination(destination: 'foreground' | 'background') {
    const control = destination === 'foreground'
      ? authoritativeControlRefs.current['foreground-scale']
      : authoritativeControlRefs.current.background
    control?.focus({ preventScroll: true })
    control?.scrollIntoView?.({ block: 'center' })
  }

  function handleLayersNavigation(destination: 'source' | 'foreground' | 'background') {
    if (!project) return
    if (destination === 'source') {
      activateSourceView(sourceViewForProject(project), true)
      updateStatus(workbenchMessage('status.layersSource'))
      return
    }
    const state = destination === 'foreground' ? layersForegroundState : layersBackgroundState
    const ownerScope = destination === 'foreground'
      ? layersForegroundOwnerScope
      : layersBackgroundOwnerScope
    const alreadyAtDestination = ownerScope
      ? customizeOpen && activeScope === ownerScope
      : !customizeOpen
    if (alreadyAtDestination) {
      focusLayersDestination(destination)
    } else {
      pendingLayersFocus.current = destination
      if (ownerScope) {
        setTargetScopes((current) => ({ ...current, [activeTarget]: ownerScope }))
        setCustomizeOpen(true)
      } else {
        setCustomizeOpen(false)
      }
    }
    updateStatus(workbenchMessage('status.layersDestination', {
      destination: destination === 'foreground' ? 'Foreground' : 'Background',
      state,
    }))
  }

  function handlePreviewSceneKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex: number | undefined
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + previewScenes.length) % previewScenes.length
    }
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % previewScenes.length
    }
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = previewScenes.length - 1
    if (nextIndex === undefined) return
    event.preventDefault()
    activatePreviewScene(previewScenes[nextIndex].id, true)
  }

  function handleGalleryScenarioKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    if (!project) return
    const currentScenario = scenarioGalleryScenarios[currentIndex]
    const enabledScenarios = scenarioGalleryScenarios.filter(({ target }) => project.enabledTargets.includes(target))
    const enabledIndex = enabledScenarios.findIndex(({ id }) => id === currentScenario?.id)
    if (enabledIndex < 0 || enabledScenarios.length === 0) return
    let nextIndex: number | undefined
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (enabledIndex - 1 + enabledScenarios.length) % enabledScenarios.length
    }
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (enabledIndex + 1) % enabledScenarios.length
    }
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = enabledScenarios.length - 1
    if (nextIndex === undefined) return
    event.preventDefault()
    const nextScenario = enabledScenarios[nextIndex]
    const accepted = dispatchWorkbenchCommand(
      { id: 'preview.scenario.select', payload: { scenarioId: nextScenario.id } },
      'visible',
      event.currentTarget,
    )
    if (accepted) scenarioGalleryRefs.current[nextScenario.id]?.focus()
  }

  function clearSupersededSourceImport() {
    clearSourceDragState()
    if (!sourceImportingRef.current) return
    sourceImportingRef.current = false
    pendingImportPerformance.current = undefined
    setSourceImporting(false)
  }

  function clearSourceDragState() {
    sourceDragDepth.current = 0
    setSourceDragActive(false)
  }

  function transferContainsFile(transfer: DataTransfer): boolean {
    return Array.from({ length: transfer.items.length }, (_, index) => transfer.items[index])
      .some((item) => item?.kind === 'file')
      || transfer.files.length > 0
  }

  async function handleSourceFileIntake(file: File, startedAt: number) {
    clearSourceDragState()
    if (busy) return
    discardCompareBaseline()
    pendingImportPerformance.current = startedAt
    const generation = userActionGeneration.current + 1
    userActionGeneration.current = generation
    sourceImportingRef.current = true
    setSourceImporting(true)
    setSelectingExampleId(undefined)

    setError(undefined)
    setBackgroundImageError(undefined)
    try {
      const svgFile = file.name.toLowerCase().endsWith('.svg')
      const source = svgFile
        ? await (async () => {
            if (file.type !== 'image/svg+xml') throw new IconError('svg.mime', 'The file MIME type is not image/svg+xml.')
            return importSvgSource({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })
          })()
        : await rasterImporter.importRaster({
            name: file.name,
            mediaType: file.type,
            bytes: new Uint8Array(await file.arrayBuffer()),
          })
      if (userActionGeneration.current !== generation) return
      const nextHistory = replaceSourceHistory(historyRef.current, source, { kind: 'upload' })
      historyRef.current = nextHistory
      setHistory(nextHistory)
      setReadOnlyProject(undefined)
      setSourceView('image')
      syncTextDraftFromProject(undefined)
      setBackgroundDraft(undefined)
      setBackgroundError(undefined)
      setBackgroundImageError(undefined)
      updateStatus(workbenchMessage(source.kind === 'raster'
        ? 'status.sourceRasterReady'
        : source.kind === 'safe-svg'
          ? 'status.sourceSafeSvgReady'
          : 'status.sourceVectorReady'))
    } catch (caught) {
      if (userActionGeneration.current !== generation) return
      pendingImportPerformance.current = undefined
      setError({
        surface: 'source',
        sourceControl: 'image',
        message: caught instanceof Error ? caught.message : workbenchMessage('error.importSource'),
      })
    } finally {
      if (userActionGeneration.current === generation) {
        sourceImportingRef.current = false
        setSourceImporting(false)
        clearSourceDragState()
      }
    }
  }

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) void handleSourceFileIntake(file, event.timeStamp)
  }

  async function handleRawSvgSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || sourceImporting || rawSvgDraft.length === 0) return
    discardCompareBaseline()
    const generation = userActionGeneration.current + 1
    userActionGeneration.current = generation
    clearSupersededSourceImport()
    sourceImportingRef.current = true
    setSourceImporting(true)
    setSelectingExampleId(undefined)
    setError(undefined)
    setRawSvgError(undefined)
    setBackgroundImageError(undefined)
    try {
      const source = await importSvgSource({ name: 'Pasted SVG.svg', text: rawSvgDraft })
      if (userActionGeneration.current !== generation) return
      const nextHistory = replaceSourceHistory(historyRef.current, source, { kind: 'upload' })
      historyRef.current = nextHistory
      setHistory(nextHistory)
      setReadOnlyProject(undefined)
      setSourceView('image')
      syncTextDraftFromProject(undefined)
      setBackgroundDraft(undefined)
      setBackgroundError(undefined)
      setBackgroundImageError(undefined)
      updateStatus(workbenchMessage(source.kind === 'safe-svg'
        ? 'status.sourceSafeSvgReady'
        : 'status.sourceVectorReady'))
    } catch (caught) {
      if (userActionGeneration.current !== generation) return
      setRawSvgError(caught instanceof Error ? caught.message : wt('error.importSource'))
      updateStatus(workbenchMessage('status.imageRejected'))
    } finally {
      if (userActionGeneration.current === generation) {
        sourceImportingRef.current = false
        setSourceImporting(false)
      }
    }
  }

  function intakeSourceTransfer(transfer: DataTransfer, kind: SourceTransferKind, startedAt: number) {
    const decision = parseSourceTransfer(transfer, kind)
    if (decision.kind === 'ignore') return
    if (decision.kind === 'reject') {
      rejectSourceTransfer(decision.message)
      return
    }
    void handleSourceFileIntake(decision.file, startedAt)
  }

  function handleSourceDragEnter(event: ReactDragEvent<HTMLDivElement>) {
    if (busy || !transferContainsFile(event.dataTransfer)) return
    event.preventDefault()
    sourceDragDepth.current += 1
    setSourceDragActive(true)
  }

  function handleSourceDragOver(event: ReactDragEvent<HTMLDivElement>) {
    if (busy) return
    event.preventDefault()
  }

  function handleSourceDragLeave(event: ReactDragEvent<HTMLDivElement>) {
    event.preventDefault()
    sourceDragDepth.current = Math.max(0, sourceDragDepth.current - 1)
    if (sourceDragDepth.current === 0) setSourceDragActive(false)
  }

  function handleSourceDrop(event: ReactDragEvent<HTMLDivElement>) {
    event.preventDefault()
    clearSourceDragState()
    if (!busy) intakeSourceTransfer(event.dataTransfer, 'drop', event.timeStamp)
  }

  function handleSourcePaste(event: ReactClipboardEvent<HTMLDivElement>) {
    if (busy || document.activeElement !== event.currentTarget || isEditableControl(event.target)) return
    const decision = parseSourceTransfer(event.clipboardData, 'paste')
    if (decision.kind === 'ignore') return
    event.preventDefault()
    if (decision.kind === 'reject') {
      rejectSourceTransfer(decision.message)
      return
    }
    void handleSourceFileIntake(decision.file, event.timeStamp)
  }

  function rejectSourceTransfer(message: string) {
    discardCompareBaseline()
    userActionGeneration.current += 1
    clearSupersededSourceImport()
    setSelectingExampleId(undefined)
    pendingImportPerformance.current = undefined
    setError({ surface: 'source', sourceControl: 'image', message })
    updateStatus(workbenchMessage('status.imageRejected'))
  }

  async function handleExampleChange(id: string) {
    if (busy || activeSampleId === id) return
    discardCompareBaseline()
    const generation = userActionGeneration.current + 1
    userActionGeneration.current = generation
    clearSupersededSourceImport()
    setSelectingExampleId(id)
    setError(undefined)
    setBackgroundImageError(undefined)
    try {
      const selected = await sourceExampleCatalog.select(id)
      if (userActionGeneration.current !== generation) return
      setHistory((current) => replaceSourceHistory(current, selected.source, selected.origin))
      setReadOnlyProject(undefined)
      setSourceView('image')
      syncTextDraftFromProject(undefined)
      setBackgroundDraft(undefined)
      setBackgroundError(undefined)
      setBackgroundImageError(undefined)
      updateStatus(localizedMessage('status.sampleSelected', { sampleName: selected.origin.sampleName }))
    } catch (caught) {
      if (userActionGeneration.current !== generation) return
      setError({
        surface: 'source',
        sourceControl: 'image',
        message: caught instanceof Error ? caught.message : workbenchMessage('error.importSample'),
      })
      updateStatus(workbenchMessage('status.sampleFailed'))
    } finally {
      if (userActionGeneration.current === generation) setSelectingExampleId(undefined)
    }
  }

  function handleTextSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !textDraftDirty || textCompilation.state !== 'ready') return
    discardCompareBaseline()
    userActionGeneration.current += 1
    clearSupersededSourceImport()
    setSelectingExampleId(undefined)
    setError(undefined)
    try {
      setHistory(replaceSourceHistory(history, textCompilation.source, { kind: 'text' }))
      setReadOnlyProject(undefined)
      setSourceView('text')
      setBackgroundDraft(undefined)
      setBackgroundError(undefined)
      setBackgroundImageError(undefined)
      updateStatus(workbenchMessage('status.textApplied', { text: textDraft, font: sourceFontName(textFontId) }))
    } catch (caught) {
      setError({
        surface: 'source',
        sourceControl: 'text',
        message: caught instanceof Error ? caught.message : workbenchMessage('error.applyText'),
      })
      updateStatus(workbenchMessage('status.textFailed'))
    }
  }

  function triggerDownload(bytes: Uint8Array, filename: string, mediaType: string) {
    const blobBytes = Uint8Array.from(bytes)
    const url = URL.createObjectURL(new Blob([blobBytes.buffer], { type: mediaType }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  async function handleGenerateExtras() {
    if (!project) return
    const snapshotProject = project
    const requestedFormats: Array<'png' | 'webp' | 'svg'> = []
    if (extrasPngEnabled) requestedFormats.push('png')
    if (extrasWebpEnabled) requestedFormats.push('webp')
    if (extrasSvgEnabled) requestedFormats.push('svg')
    if (requestedFormats.length === 0) return
    setExtrasBundleState({ state: 'pending', project: snapshotProject })
    setExtrasProgress(undefined)
    setExtrasHeartbeat(0)
    try {
      const bundle = await extrasService.start(snapshotProject, extrasSizeDraft, requestedFormats, {
        onProgress: (progress) => { setExtrasProgress(progress) },
      })
      if (historyRef.current?.present !== snapshotProject) return
      setExtrasBundleState({ state: 'ready', project: snapshotProject, bundle })
    } catch (caught) {
      if (
        historyRef.current?.present !== snapshotProject
        || (caught instanceof DOMException && caught.name === 'AbortError')
      ) return
      setExtrasBundleState({
        state: 'error',
        project: snapshotProject,
        message: caught instanceof IconError
          ? presentExtrasRequestError(caught.code) ?? workbenchMessage('extras.error')
          : workbenchMessage('extras.error'),
      })
    } finally {
      setExtrasProgress(undefined)
    }
  }

  function handleCancelExtras() {
    extrasService.cancel('extras-user-cancelled')
    setExtrasBundleState(undefined)
    setExtrasProgress(undefined)
    window.setTimeout(() => {
      extrasGenerateButtonRef.current?.focus({ preventScroll: true })
    }, 0)
  }

  function handleDownloadExtras() {
    if (activeExtrasBundleState?.state !== 'ready') return
    triggerDownload(activeExtrasBundleState.bundle.bytes, activeExtrasBundleState.bundle.filename, 'application/zip')
  }

  function updateDownloadReview(
    run: ActiveDeliveryRun,
    manifest: DeliveryManifestRevision,
    requestedPhase?: DownloadReviewState['phase'],
  ) {
    if (activeDeliveryRun.current !== run || historyRef.current?.present !== run.project) return
    setDownloadReview((current) => {
      const sameAttempt = current?.project === run.project
        && current.manifest.attemptId === manifest.attemptId
      const reviewConfirmed = sameAttempt ? current.reviewConfirmed : false
      const phase = requestedPhase ?? (reviewConfirmed ? 'finalizing' : 'preparing')
      const projection = projectDownloadReview(
        manifest,
        sameAttempt ? current.selectedArtifactIdentity : undefined,
      )
      return {
        project: run.project,
        projectGeneration: downloadReviewProjectGeneration.current,
        manifest,
        selectedArtifactIdentity: projection.selected?.entry.artifactIdentity,
        focusedTreeItemId: reconcileDownloadReviewTreeItemId(
          projection,
          sameAttempt ? current.focusedTreeItemId : undefined,
          phase === 'complete',
        ),
        reviewConfirmed,
        phase,
      }
    })
  }

  function handleDownload() {
    if (!project || busy || !pwa.canExport()) return
    setError(undefined)
    setDownloadScopeOpen(true)
  }

  function handleCloseDownloadScope() {
    setDownloadScopeOpen(false)
    window.setTimeout(() => downloadButtonRef.current?.focus({ preventScroll: true }), 0)
  }

  async function handleCompileDownload() {
    if (!project || busy || !pwa.canExport()) return
    setDownloadScopeOpen(false)
    const run = activeDeliveryRun.current
    if (
      !run
      || run.project !== project
      || run.target !== activeTarget
      || run.state === 'failed'
      || run.state === 'cancelled'
      || !run.preparation
    ) return
    const exportStartedAt = performance.now()
    setActivity('export')
    run.downloadRequested = true
    setWarningReview(undefined)
    setDownloadReview(undefined)
    pendingDownloadReviewFocus.current = true
    setError(undefined)
    const isCurrent = () => (
      activeDeliveryRun.current === run
      && historyRef.current?.present === project
      && run.target === activeTarget
      && !run.controller.signal.aborted
    )
    try {
      if (run.manifest) updateDownloadReview(run, run.manifest)
      const prepared = await run.preparation
      if (!isCurrent()) throw new DOMException('Delivery preparation was superseded.', 'AbortError')
      const { attempt } = prepared
      updateDownloadReview(run, prepared.manifest, 'reviewing')
      const reviewConfirmed = await new Promise<boolean>((resolve) => {
        if (!isCurrent() || run.attempt !== attempt) {
          resolve(false)
          return
        }
        downloadReviewResolver.current = { attempt, resolve }
        updateStatus(workbenchMessage('status.downloadReviewReady'))
      })
      if (!reviewConfirmed || !isCurrent()) {
        if (run.controller.signal.aborted) {
          throw new DOMException('Delivery attempt was cancelled.', 'AbortError')
        }
        dismissDownloadReview('download')
        updateStatus(workbenchMessage('status.exportCancelled'))
        return
      }
      const result = await attempt.finalize({
        reviewWarnings: (warnings) => {
          if (!isCurrent() || run.attempt !== attempt) return Promise.resolve({ kind: 'cancel' })
          return new Promise<WarningReviewDecision>((resolve) => {
            run.phase = 'review'
            warningReviewResolver.current = { attempt, resolve }
            setWarningReview({ project, attempt, warnings, reviewedConfirmationKeys: [] })
            setDoctorResult({ state: 'reviewing', project, attempt, issues: run.issues, phase: 'review' })
            updateStatus(workbenchMessage('status.warningReview', { count: warnings.length }))
          })
        },
      })
      if (!isCurrent()) throw new DOMException('Delivery finalization was superseded.', 'AbortError')
      if (!canExport.current()) {
        abortActiveDelivery('critical-update')
        throw new DOMException('Delivery was blocked by a critical update.', 'AbortError')
      }
      triggerDownload(result.bytes, result.filename, 'application/zip')
      run.state = 'complete'
      run.manifest = attempt.manifest
      run.issues = result.report.issues
      recordPerformanceMeasure(performanceMetricNames.defaultExport, exportStartedAt)
      pendingDoctorFocus.current = true
      setDoctorResult({
        state: result.report.status,
        project,
        attempt,
        issues: result.report.issues,
        phase: 'complete',
      })
      setArtifactGallery({
        project,
        target: activeTarget,
        phase: 'prepared',
        attempt,
        manifest: attempt.manifest,
      })
      updateDownloadReview(run, attempt.manifest, 'complete')
      updateStatus(localizedMessage('status.downloaded', {
        filename: result.filename,
        artifactCount: result.report.artifacts.length,
      }))
    } catch (caught) {
      if (activeDeliveryRun.current !== run || historyRef.current?.present !== project) return
      if (
        run.controller.signal.aborted
        || (caught instanceof DOMException && caught.name === 'AbortError')
        || (caught instanceof Error && caught.name === 'AbortError')
      ) {
        const userCancelled = run.controller.signal.reason === 'user-cancelled'
        run.state = userCancelled ? 'cancelled' : 'failed'
        const manifest = run.attempt?.manifest ?? run.manifest
        setArtifactGallery({
          project,
          target: activeTarget,
          phase: userCancelled ? 'cancelled' : 'failed',
          attempt: run.attempt,
          ...(manifest ? { manifest } : {}),
        })
        dismissDownloadReview(run.controller.signal.reason === 'critical-update' ? 'critical-update' : undefined)
        updateStatus(run.controller.signal.reason === 'critical-update'
          ? workbenchMessage('status.exportBlocked')
          : workbenchMessage('status.exportCancelled'))
      } else {
        const failureIssue = doctorIssueFromError(caught)
        const issues = [
          ...run.issues.filter((issue) => issue.issueId !== failureIssue.issueId),
          failureIssue,
        ]
        run.state = 'failed'
        run.issues = issues
        pendingDoctorFocus.current = true
        setDoctorResult({ state: 'failed', project, attempt: run.attempt, issues, phase: run.phase })
        if (run.attempt) {
          setArtifactGallery({
            project,
            target: activeTarget,
            phase: 'failed',
            attempt: run.attempt,
            manifest: run.attempt.manifest,
          })
          updateDownloadReview(run, run.attempt.manifest, 'failed')
        }
        setError({
          surface: 'doctor',
          message: caught instanceof Error ? caught.message : workbenchMessage('error.export'),
        })
        updateStatus(workbenchMessage('status.exportStopped'))
      }
    } finally {
      if (activeDeliveryRun.current === run) {
        if (downloadReviewResolver.current?.attempt === run.attempt) {
          downloadReviewResolver.current = undefined
        }
        warningReviewResolver.current = undefined
        setWarningReview(undefined)
        setActivity(undefined)
      }
    }
  }

  function handleCancelExport(event: ReactMouseEvent<HTMLButtonElement>) {
    event.currentTarget.focus()
    abortActiveDelivery('user-cancelled')
    updateStatus(workbenchMessage('status.exportCancelling'))
  }

  function handlePrepareAgain() {
    if (!project || artifactGallery?.project !== project || artifactGallery.phase !== 'cancelled') return
    setDeliveryPreparationRevision((revision) => revision + 1)
  }

  function handleCloseDownloadReview() {
    const review = downloadReviewResolver.current
    downloadReviewResolver.current = undefined
    review?.resolve(false)
    dismissDownloadReview('download')
  }

  function dismissDownloadReview(focusDestination?: 'download' | 'critical-update') {
    pendingDownloadReviewFocus.current = false
    setDownloadReview(undefined)
    if (!focusDestination) return
    window.setTimeout(() => {
      if (focusDestination === 'critical-update') {
        criticalUpdateNoticeRef.current?.focus({ preventScroll: true })
        return
      }
      downloadButtonRef.current?.focus({ preventScroll: true })
    }, 0)
  }

  function handleConfirmDownloadReview() {
    const review = downloadReviewResolver.current
    if (
      !review
      || !activeDownloadReview
      || !downloadReviewProjection?.isComplete
      || review.attempt !== activeDeliveryRun.current?.attempt
      || review.attempt.attemptId !== activeDownloadReview.manifest.attemptId
    ) return
    downloadReviewResolver.current = undefined
    setDownloadReview((current) => current
      ? { ...current, reviewConfirmed: true, phase: 'finalizing' }
      : current)
    updateStatus(workbenchMessage('status.downloadReviewConfirmed'))
    review.resolve(true)
  }

  function handleDownloadReviewTreeFocus(treeItemId: string, artifactIdentity?: string) {
    setDownloadReview((current) => current
      ? {
          ...current,
          focusedTreeItemId: treeItemId,
          selectedArtifactIdentity: artifactIdentity ?? current.selectedArtifactIdentity,
        }
      : current)
  }

  function handleReviewWarning(confirmationKey: string) {
    setWarningReview((current) => {
      if (!current || current.reviewedConfirmationKeys.includes(confirmationKey)) return current
      return {
        ...current,
        reviewedConfirmationKeys: [...current.reviewedConfirmationKeys, confirmationKey],
      }
    })
  }

  function handleContinueWarningReview() {
    const review = warningReviewResolver.current
    if (
      !review
      || !activeWarningReview
      || review.attempt !== activeWarningReview.attempt
      || !warningReviewReady
    ) return
    warningReviewResolver.current = undefined
    setWarningReview(undefined)
    updateStatus(workbenchMessage('status.warningContinued'))
    review.resolve({ kind: 'confirm', confirmationKeys: warningConfirmationKeys })
  }

  function handleDoctorFix(issue: DoctorIssue) {
    const destination = doctorFixDestination(issue)
    if (!destination || !doctorResult || (activity !== undefined && activity !== 'export')) return
    pendingDoctorFix.current = {
      phase: 'navigate',
      destination,
      doctorResult,
      issueId: issue.issueId,
      previousTarget: activeTarget,
      previousScopes: targetScopes,
      previousCustomizeOpen: customizeOpen,
    }
    setDoctorFixRevision((current) => current + 1)
    abortActiveDelivery('doctor-fix')
  }

  async function handleCopyDiagnostics() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable.')
      await navigator.clipboard.writeText(serializeDoctorDiagnostics(doctorState, doctorIssues))
      updateStatus(localizedMessage('status.diagnosticsCopied'))
    } catch {
      updateStatus(localizedMessage('status.diagnosticsCopyFailed'))
    }
  }

  async function handleSaveProject() {
    if (!project || busy) return
    setActivity('save')
    setError(undefined)
    updateStatus(localizedMessage('status.projectSaving'))
    try {
      const result = await saveIconProject(project)
      triggerDownload(result.bytes, result.filename, 'application/vnd.icon-project+zip')
      setSavedProject(project)
      updateStatus(localizedMessage('status.projectSaved', { filename: result.filename }))
    } catch (caught) {
      setError({
        surface: 'project',
        projectControl: 'save',
        message: caught instanceof Error ? caught.message : workbenchMessage('error.projectSave'),
      })
      updateStatus(workbenchMessage('status.projectSaveStopped'))
    } finally {
      setActivity(undefined)
    }
  }

  async function handleShareProject() {
    if (!project || busy) return
    const stopShare = () => {
      setError({
        surface: 'project',
        projectControl: 'share',
        message: workbenchMessage('error.projectShare'),
      })
      updateStatus(workbenchMessage('status.projectShareStopped'))
      shareReturnFocusPending.current = true
      setShareReturnFocusRevision((revision) => revision + 1)
    }
    setActivity('share')
    setError(undefined)
    updateStatus(localizedMessage('status.projectSharing'))
    try {
      const result = await shareIconProject(project, { adapter: projectShareAdapter })
      if (result.kind === 'shared') {
        updateStatus(localizedMessage('status.projectShared'))
      } else if (result.kind === 'unavailable') {
        triggerDownload(result.fallback.bytes, result.fallback.filename, 'application/vnd.icon-project+zip')
        setSavedProject(project)
        updateStatus(localizedMessage('status.projectShareFallback', { filename: result.fallback.filename }))
      } else if (result.kind === 'rejected') {
        updateStatus(workbenchMessage('status.projectShareRejected'))
      } else if (result.kind === 'cancelled') {
        updateStatus(workbenchMessage('status.projectShareCancelled'))
      } else {
        stopShare()
      }
      if (result.kind === 'rejected' || result.kind === 'cancelled') {
        shareReturnFocusPending.current = true
        setShareReturnFocusRevision((revision) => revision + 1)
      }
    } catch {
      stopShare()
    } finally {
      setActivity(undefined)
    }
  }

  async function handleOpenProject(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || busy) return
    discardCompareBaseline()
    const generation = userActionGeneration.current + 1
    userActionGeneration.current = generation
    clearSupersededSourceImport()
    setSelectingExampleId(undefined)
    setActivity('open')
    setError(undefined)
    updateStatus(workbenchMessage('status.projectOpening'))
    try {
      if (!file.name.toLowerCase().endsWith('.icon-project')) {
        throw new IconError('project.extension', 'Choose a file with the .icon-project extension.')
      }
      const opened = await openIconProject(new Uint8Array(await file.arrayBuffer()))
      if (userActionGeneration.current !== generation) return
      if (opened.mode === 'read-only') {
        suppressRecoverySave(true)
        setHistory(undefined)
        setSavedProject(undefined)
        setReadOnlyProject(opened)
        setSourceView('icons')
        syncTextDraftFromProject(undefined)
        try {
          await recovery.clear()
          updateStatus(workbenchMessage('status.projectOpenedReadOnly', { name: opened.name, schema: opened.schemaVersion }))
        } catch {
          updateStatus(workbenchMessage('status.projectOpenedReadOnlyCache', { name: opened.name }))
        } finally {
          suppressRecoverySave(false)
        }
      } else {
        setHistory(createProjectHistory(opened.project))
        setSavedProject(opened.project)
        if (!opened.project.enabledTargets.includes(activeTarget)) {
          setActiveTarget(firstEnabledSupportedTarget(opened.project))
          setCustomizeOpen(false)
        }
        setReadOnlyProject(undefined)
        setSourceView(sourceViewForProject(opened.project))
        syncTextDraftFromProject(opened.project)
        setBackgroundDraft(undefined)
        setBackgroundError(undefined)
        setBackgroundImageError(undefined)
        updateStatus(
          opened.fixtureDifferences.length === 0
            ? workbenchMessage('status.projectOpened', { name: file.name })
            : workbenchMessage('status.projectOpenedFixtures', { name: file.name, count: opened.fixtureDifferences.length }),
        )
      }
    } catch (caught) {
      if (userActionGeneration.current !== generation) return
      setError({
        surface: 'project',
        projectControl: 'open',
        message: caught instanceof Error ? caught.message : workbenchMessage('error.projectOpen'),
      })
      updateStatus(workbenchMessage('status.projectOpenStopped'))
    } finally {
      if (userActionGeneration.current === generation) setActivity(undefined)
    }
  }

  async function handleClearProject() {
    if ((!project && !readOnlyProject && !textDraftDirty) || busy) return
    if (!window.confirm(wt('project.confirmClear'))) return

    discardCompareBaseline()
    userActionGeneration.current += 1
    sourceViewGeneration.current += 1
    suppressRecoverySave(true)
    clearSupersededSourceImport()
    setSelectingExampleId(undefined)
    setActivity('clear')
    setError(undefined)
    updateStatus(workbenchMessage('status.projectClearing'))
    try {
      await recovery.clear()
      const cancelledRun = activeDeliveryRun.current
      const cancelClock: { startedAt?: number } = {}
      if (cancelledRun?.attempt && cancelledRun.preparation) {
        const { attempt, preparation, target } = cancelledRun
        void preparation.then(
          () => {},
          (caught) => {
            const cancelSettledAt = performance.now()
            if (
              cancelClock.startedAt === undefined
              || typeof caught !== 'object'
              || caught === null
              || !('name' in caught)
              || caught.name !== 'AbortError'
            ) return
            recordArtifactGalleryMeasure(
              performanceMetricNames.artifactGalleryCancelSettle,
              cancelClock.startedAt,
              cancelSettledAt,
              {
                projectIdentity: attempt.projectIdentity,
                attemptId: attempt.attemptId,
                generation: attempt.generation,
                target,
              },
            )
          },
        )
      }
      cancelClock.startedAt = performance.now()
      abortActiveDelivery('project-cleared')
      activeDeliveryRun.current = undefined
      setHistory(undefined)
      setSavedProject(undefined)
      setReadOnlyProject(undefined)
      setSourceView('icons')
      syncTextDraftFromProject(undefined)
      setActiveTarget('android')
      setTargetScopes(defaultTargetScopes)
      setCustomizeOpen(false)
      setBackgroundDraft(undefined)
      setBackgroundError(undefined)
      setBackgroundImageError(undefined)
      setDoctorResult(undefined)
      setWarningReview(undefined)
      updateStatus(workbenchMessage('status.projectCleared'))
    } catch (caught) {
      setError({
        surface: 'project',
        projectControl: 'clear',
        message: caught instanceof Error ? caught.message : workbenchMessage('error.projectClear'),
      })
      updateStatus(workbenchMessage('status.projectClearStopped'))
    } finally {
      suppressRecoverySave(false)
      setActivity(undefined)
    }
  }

  async function handleApplyUpdate() {
    if (
      (!pwa.updateAvailable && !pwa.reloadRequired)
      || busy
      || updateBlocker
      || sourceImportingRef.current
    ) return

    const checkpointProject = project
    setActivity('update')
    setUpdateError(undefined)
    updateStatus(workbenchMessage(checkpointProject ? 'status.updateSecuring' : 'status.updateApplying'))

    try {
      if (checkpointProject) {
        const checkpoint = await recovery.checkpoint(checkpointProject)
        if (!checkpoint.ok) {
          setUpdateError(workbenchMessage('error.updateCheckpoint', { detail: checkpoint.message }))
          updateStatus(workbenchMessage('status.updatePausedHistory'))
          setActivity(undefined)
          return
        }
      }
      await pwa.activateUpdate()
      updateStatus(workbenchMessage('status.updateActivated'))
    } catch (caught) {
      setUpdateError(caught instanceof Error
        ? workbenchMessage('error.updateActivation', { detail: caught.message })
        : workbenchMessage('error.updateActivationUnknown'))
      updateStatus(workbenchMessage('status.updatePausedProject'))
      setActivity(undefined)
    }
  }

  function handleExtractAssets() {
    if (!readOnlyProject || busy) return
    try {
      const result = saveReadOnlyAssets(readOnlyProject)
      triggerDownload(result.bytes, result.filename, 'application/zip')
      updateStatus(workbenchMessage('status.assetsExtracted', { count: Object.keys(readOnlyProject.assets).length }))
    } catch (caught) {
      setError({
        surface: 'project',
        projectControl: 'extract',
        message: caught instanceof Error ? caught.message : workbenchMessage('error.assetExtract'),
      })
    }
  }

  function editProjectRecipe(
    current: ProjectDocument,
    edit: (recipe: SharedRecipe) => SharedRecipe,
  ): ProjectDocument {
    const recipe = editingContext ? resolveTargetRecipe(current, editingContext) : current.recipe
    const nextRecipe = edit(recipe)
    return editingContext
      ? applyResolvedTargetRecipe(current, editingContext, nextRecipe)
      : { ...current, recipe: nextRecipe }
  }

  async function handleRecipePresetSelection(id: string): Promise<void> {
    setSelectedRecipePreset(undefined)
    if (!id) return
    setRecipePresetLoading(true)
    try {
      setSelectedRecipePreset(await recipePresetCatalog.select(id))
    } catch {
      updateStatus(workbenchMessage('status.recipePresetUnavailable'))
    } finally {
      setRecipePresetLoading(false)
    }
  }

  function handleApplyRecipePreset(): void {
    if (!selectedRecipePreset || busy || history?.gestureStart) return
    setHistory((current) => current
      ? applyRecipePresetToHistory(current, selectedRecipePreset)
      : current)
    updateStatus(workbenchMessage('status.recipePresetApplied', { name: selectedRecipePreset.name }))
  }

  function displayRecipePresetDiffValue(value: RecipePresetDiffValue): string {
    if (value === null) return wt('recipePreset.value.unset')
    if (typeof value === 'boolean') {
      return wt(value ? 'recipePreset.value.on' : 'recipePreset.value.off')
    }
    return typeof value === 'number'
      ? String(value)
      : wt('recipePreset.value', { value })
  }

  function editedForegroundProject(
    current: ProjectDocument,
    field: ForegroundNumericField,
    value: number,
  ): ProjectDocument {
    return editProjectRecipe(current, (recipe) => ({
      ...recipe,
      foreground: { ...recipe.foreground, [field]: value },
    }))
  }

  function handleForegroundPointerDown() {
    setHistory((current) => current && !current.gestureStart ? beginProjectGesture(current) : current)
  }

  function handleForegroundChange(
    field: ForegroundNumericField,
    value: number,
    label: string,
    startedAt: number,
    signed = false,
  ) {
    pendingPreviewPerformance.current = startedAt
    setHistory((current) => {
      if (!current) return current
      const next = editedForegroundProject(current.present, field, value)
      return current.gestureStart ? updateProjectGesture(current, next) : commitProject(current, next)
    })
    updateStatus(workbenchMessage('status.recipeValue', { label, value: percentage(value, signed) }))
  }

  function finishRecipeNumericEdit(field: RecipeNumericField) {
    if (!recipeNumericEditing.current) return
    const activeHistory = historyRef.current
    const changed = hasProjectGestureChange(activeHistory)
    recipeNumericEditing.current = false
    if (recipeNumericDraft?.error) {
      updateStatus(workbenchMessage('status.recipeInvalid', { label: recipeNumericFieldLabels[field] }))
    }
    setRecipeNumericDraft(undefined)
    handleForegroundPointerEnd()
    if (changed) {
      recoverySaveEpoch.current += 1
      setRecoverySaveRevision(recoverySaveEpoch.current)
    }
  }

  function cancelRecipeNumericEdit(field: RecipeNumericField) {
    if (!recipeNumericEditing.current) return
    const activeHistory = historyRef.current
    if (activeHistory?.gestureStart) skipRecipeRecoveryProject.current = activeHistory.gestureStart
    recipeNumericEditing.current = false
    setRecipeNumericDraft(undefined)
    setHistory((current) => current?.gestureStart ? cancelProjectGesture(current) : current)
    updateStatus(workbenchMessage('status.recipeRestored', { label: recipeNumericFieldLabels[field] }))
  }

  const beginRecipeNumericEdit = (field: RecipeNumericField) => {
    // Focus must not commit state: a render here re-asserts the controlled
    // value and would clobber a programmatic value fill racing the focus
    // event (input-mechanism independence for the numeric draft). The field
    // identity stays part of the shared handler contract.
    void field
    recipeNumericEditing.current = true
    handleForegroundPointerDown()
  }

  function handleTrimChange(event: ChangeEvent<HTMLInputElement>) {
    const trim = event.target.checked
    setHistory((current) => current
      ? commitProject(current, editProjectRecipe(current.present, (recipe) => ({
          ...recipe,
          foreground: { ...recipe.foreground, trim },
        })))
      : current)
    updateStatus(workbenchMessage('status.trim', { enabled: trim }))
  }

  function handleForegroundEffectChange(event: ChangeEvent<HTMLInputElement>, effect: ForegroundEffect) {
    const startedAt = event.nativeEvent.timeStamp
    if (!project || foregroundEffect === effect) return
    if (readArtifactGalleryQualificationContext()) {
      pendingArtifactGalleryQualificationEdit.current = Object.freeze({ startedAt })
    }
    setHistory((current) => current
      ? commitProject(current, editProjectRecipe(current.present, (recipe) => ({
          ...recipe,
          foreground: { ...recipe.foreground, effect },
        })))
      : current)
    updateStatus(workbenchMessage('status.effect', { effect: foregroundEffectDefinition(effect).label }))
  }

  function handleForegroundPointerEnd() {
    setHistory((current) => current?.gestureStart ? endProjectGesture(current) : current)
  }

  function handleUndo() {
    if (!history) return
    userActionGeneration.current += 1
    clearSupersededSourceImport()
    setSelectingExampleId(undefined)
    const next = undoProject(history)
    if (sourceIdentityKey(next.present) !== sourceIdentityKey(history.present)) discardCompareBaseline()
    setHistory(next)
    if (!next.present.enabledTargets.includes(activeTarget)) {
      setActiveTarget(firstEnabledSupportedTarget(next.present))
      setCustomizeOpen(false)
    }
    if (sourceIdentityKey(next.present) !== sourceIdentityKey(history.present)) {
      setSourceView(sourceViewForProject(next.present))
      syncTextDraftFromProject(next.present)
    }
    setBackgroundDraft(undefined)
    setBackgroundError(undefined)
    setBackgroundImageError(undefined)
    updateStatus(workbenchMessage('status.undo'))
  }

  function handleRedo() {
    if (!history) return
    userActionGeneration.current += 1
    clearSupersededSourceImport()
    setSelectingExampleId(undefined)
    const next = redoProject(history)
    if (sourceIdentityKey(next.present) !== sourceIdentityKey(history.present)) discardCompareBaseline()
    setHistory(next)
    if (!next.present.enabledTargets.includes(activeTarget)) {
      setActiveTarget(firstEnabledSupportedTarget(next.present))
      setCustomizeOpen(false)
    }
    if (sourceIdentityKey(next.present) !== sourceIdentityKey(history.present)) {
      setSourceView(sourceViewForProject(next.present))
      syncTextDraftFromProject(next.present)
    }
    setBackgroundDraft(undefined)
    setBackgroundError(undefined)
    setBackgroundImageError(undefined)
    updateStatus(workbenchMessage('status.redo'))
  }

  function commitBackgroundKind(kind: ProjectDocument['recipe']['background']['kind']) {
    if (kind === 'image') {
      if (background?.kind !== 'image') backgroundImageInputRef.current?.click()
      return
    }
    setHistory((current) => {
      if (!current) return current
      const activeRecipe = editingContext ? resolveTargetRecipe(current.present, editingContext) : current.present.recipe
      if (activeRecipe.background.kind === kind) return current
      const active = activeRecipe.background
      const startColor = active.kind === 'solid'
        ? active.color
        : active.kind === 'linear-gradient'
          ? active.startColor
          : defaultBackgroundColor
      const endColor = active.kind === 'linear-gradient' ? active.endColor : startColor
      const nextBackground: ProjectDocument['recipe']['background'] = kind === 'solid'
        ? { kind: 'solid', color: startColor }
        : {
            kind: 'linear-gradient',
            startColor,
            endColor,
            angleDegrees: active.kind === 'linear-gradient' ? active.angleDegrees : 0,
          }
      return commitProject(current, editProjectRecipe(current.present, (recipe) => ({
        ...recipe,
        background: nextBackground,
      })))
    })
    setBackgroundDraft(undefined)
    setBackgroundError(undefined)
    setBackgroundImageError(undefined)
    updateStatus(workbenchMessage('status.backgroundKind', { kind: kind === 'solid' ? 'Solid' : 'Linear Gradient' }))
  }

  async function handleBackgroundImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || busy || !project) return
    const generation = userActionGeneration.current + 1
    userActionGeneration.current = generation
    clearSupersededSourceImport()
    setSelectingExampleId(undefined)
    setActivity('background')
    setBackgroundImageError(undefined)
    updateStatus(workbenchMessage('status.backgroundImporting'))
    try {
      const image = await rasterImporter.importRaster({
        name: file.name,
        mediaType: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
      })
      if (userActionGeneration.current !== generation) return
      setHistory((current) => {
        if (!current) return current
        const activeRecipe = editingContext ? resolveTargetRecipe(current.present, editingContext) : current.present.recipe
        const active = activeRecipe.background
        const nextBackground: ProjectDocument['recipe']['background'] = {
          kind: 'image',
          image,
          fit: active.kind === 'image' ? active.fit : 'cover',
          positionX: active.kind === 'image' ? active.positionX : 0,
          positionY: active.kind === 'image' ? active.positionY : 0,
        }
        return commitProject(current, editProjectRecipe(current.present, (recipe) => ({
          ...recipe,
          background: nextBackground,
        })))
      })
      setBackgroundDraft(undefined)
      setBackgroundError(undefined)
      updateStatus(workbenchMessage('status.backgroundImageReady', { width: image.width, height: image.height }))
    } catch (caught) {
      if (userActionGeneration.current !== generation) return
      setBackgroundImageError(caught instanceof Error ? caught.message : workbenchMessage('error.backgroundImport'))
      updateStatus(workbenchMessage('status.backgroundImportFailed'))
    } finally {
      if (userActionGeneration.current === generation) setActivity(undefined)
    }
  }

  function commitBackgroundFit(fit: 'cover' | 'contain') {
    setHistory((current) => {
      if (!current) return current
      const activeRecipe = editingContext ? resolveTargetRecipe(current.present, editingContext) : current.present.recipe
      if (activeRecipe.background.kind !== 'image') return current
      return commitProject(current, editProjectRecipe(current.present, (recipe) => ({
        ...recipe,
        background: recipe.background.kind === 'image' ? { ...recipe.background, fit } : recipe.background,
      })))
    })
    updateStatus(workbenchMessage('status.backgroundFit', { fit: fit === 'cover' ? 'Cover' : 'Contain' }))
  }

  function handleBackgroundPositionChange(field: 'positionX' | 'positionY', value: number) {
    setHistory((current) => {
      if (!current) return current
      const activeRecipe = editingContext ? resolveTargetRecipe(current.present, editingContext) : current.present.recipe
      if (activeRecipe.background.kind !== 'image') return current
      const next = editProjectRecipe(current.present, (recipe) => ({
        ...recipe,
        background: recipe.background.kind === 'image'
          ? { ...recipe.background, [field]: value }
          : recipe.background,
      }))
      return current.gestureStart ? updateProjectGesture(current, next) : commitProject(current, next)
    })
    updateStatus(workbenchMessage('status.backgroundPosition', { axis: field === 'positionX' ? 'X' : 'Y', value: percentage(value, true) }))
  }

  function commitBackgroundColor(field: BackgroundColorField, value: string) {
    const normalized = value.trim().toLowerCase()
    if (!/^#[0-9a-f]{6}$/.test(normalized)) {
      setBackgroundDraft({ field, value })
      setBackgroundError({ field, message: workbenchMessage('error.backgroundHexGuide') })
      updateStatus(workbenchMessage('status.backgroundHexInvalid'))
      return
    }
    setHistory((current) => {
      if (!current) return current
      const activeRecipe = editingContext ? resolveTargetRecipe(current.present, editingContext) : current.present.recipe
      const active = activeRecipe.background
      const alpha = active.kind === 'solid' && field === 'solid'
        ? active.color.alpha
        : active.kind === 'linear-gradient' && field === 'start'
          ? active.startColor.alpha
          : active.kind === 'linear-gradient' && field === 'end'
            ? active.endColor.alpha
            : 255
      const color = colorFromHex(normalized, alpha)
      const nextBackground: ProjectDocument['recipe']['background'] | undefined = active.kind === 'solid' && field === 'solid'
        ? { ...active, color }
        : active.kind === 'linear-gradient' && field === 'start'
          ? { ...active, startColor: color }
          : active.kind === 'linear-gradient' && field === 'end'
            ? { ...active, endColor: color }
            : undefined
      if (!nextBackground) return current
      return commitProject(current, editProjectRecipe(current.present, (recipe) => ({
        ...recipe,
        background: nextBackground,
      })))
    })
    setBackgroundDraft(undefined)
    setBackgroundError(undefined)
    updateStatus(workbenchMessage('status.backgroundColor', { color: normalized }))
  }

  function handleBackgroundAngleChange(value: number) {
    setHistory((current) => {
      if (!current) return current
      const activeRecipe = editingContext ? resolveTargetRecipe(current.present, editingContext) : current.present.recipe
      if (activeRecipe.background.kind !== 'linear-gradient') return current
      const next = editProjectRecipe(current.present, (recipe) => ({
        ...recipe,
        background: recipe.background.kind === 'linear-gradient'
          ? { ...recipe.background, angleDegrees: value }
          : recipe.background,
      }))
      return current.gestureStart ? updateProjectGesture(current, next) : commitProject(current, next)
    })
    updateStatus(workbenchMessage('status.backgroundAngle', { angle: value }))
  }

  function displayedBackgroundColor(field: BackgroundColorField, color: Color): string {
    return backgroundDraft?.field === field ? backgroundDraft.value : colorHex(color)
  }

  function beginArtifactGallerySelection(
    operation: 'target' | 'artifact',
    target: Target,
    startedAt: number | undefined,
    artifactIdentity?: string,
  ): void {
    if (startedAt === undefined || !readArtifactGalleryQualificationContext()) return
    const run = activeDeliveryRun.current
    const attempt = run?.attempt
    if (!run || !attempt || run.state !== 'prepared') return
    const pendingFrames = artifactGallerySelectionFrames.current
    if (pendingFrames) {
      window.cancelAnimationFrame(pendingFrames.first)
      if (pendingFrames.second !== undefined) window.cancelAnimationFrame(pendingFrames.second)
      artifactGallerySelectionFrames.current = undefined
    }
    pendingArtifactGallerySelection.current = Object.freeze({
      startedAt,
      operation,
      projectIdentity: attempt.projectIdentity,
      attemptId: attempt.attemptId,
      generation: attempt.generation,
      target,
      ...(artifactIdentity ? { artifactIdentity } : {}),
    })
  }

  function activateTarget(target: Target, focus = false, startedAt?: number) {
    if (!project?.enabledTargets.includes(target)) return
    if (target !== activeTarget) beginArtifactGallerySelection('target', target, startedAt)
    if (target !== activeTarget) setCustomizeOpen(false)
    if (focus) {
      if (target === activeTarget) targetButtonRefs.current[target]?.focus()
      else pendingTargetFocus.current = target
    }
    setActiveTarget(target)
  }

  function handleTargetPreviewKeyDown(event: KeyboardEvent<HTMLButtonElement>, target: Target) {
    if (!project) return
    const enabled = targets.map((candidate) => candidate.id).filter((candidate) => project.enabledTargets.includes(candidate))
    const index = enabled.indexOf(target)
    let nextIndex: number | undefined
    if (event.key === 'ArrowLeft') nextIndex = (index - 1 + enabled.length) % enabled.length
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % enabled.length
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = enabled.length - 1
    if (nextIndex === undefined) return
    event.preventDefault()
    const nextTarget = enabled[nextIndex]
    const accepted = dispatchWorkbenchCommand(
      { id: 'preview.target.select', payload: { targetId: nextTarget } },
      'visible',
      event.currentTarget,
      event.nativeEvent.timeStamp,
    )
    if (!accepted) return
    if (nextTarget === activeTarget) targetButtonRefs.current[nextTarget]?.focus()
    else pendingTargetFocus.current = nextTarget
  }

  function handleTargetEnabled(target: Target, enabled: boolean) {
    if (!project || busy) return
    const currentTargets = project.enabledTargets
    const currentSupportedTargets = enabledSupportedTargetsFor(project)
    if (!enabled && currentSupportedTargets.length === 1) return
    const nextSupportedTargets = targets
      .map((candidate) => candidate.id)
      .filter((candidate) => candidate === target ? enabled : currentTargets.includes(candidate))
    const nextTargets = [
      ...nextSupportedTargets,
      ...currentTargets.filter((candidate) => !isSupportedTarget(candidate)),
    ]
    setHistory((current) => current
      ? commitProject(current, { ...current.present, enabledTargets: nextTargets })
      : current)
    if (!enabled && target === activeTarget) {
      const currentIndex = targets.findIndex((candidate) => candidate.id === target)
      const nextTarget = Array.from({ length: targets.length - 1 }, (_, offset) => (
        targets[(currentIndex + offset + 1) % targets.length].id
      )).find((candidate) => nextTargets.includes(candidate))
      if (nextTarget) {
        pendingTargetFocus.current = nextTarget
        setActiveTarget(nextTarget)
        setCustomizeOpen(false)
      }
    }
    updateStatus(workbenchMessage('status.targetEnabled', {
      target: targets.find((candidate) => candidate.id === target)?.name ?? target,
      enabled,
    }))
  }

  function handleCustomizeTarget(target: Target) {
    if (!project?.enabledTargets.includes(target) || compactEditing) return
    const opening = target !== activeTarget || !customizeOpen
    setActiveTarget(target)
    setCustomizeOpen(opening)
  }

  function handleTargetScope(target: Target, scope: TargetScope) {
    if (!project?.enabledTargets.includes(target)) return
    setActiveTarget(target)
    setTargetScopes((current) => ({ ...current, [target]: scope }))
    setCustomizeOpen(true)
  }

  function handleIosAppearanceEnabled(appearance: IosAppearance, enabled: boolean) {
    setHistory((current) => current
      ? commitProject(current, setIosAppearanceEnabled(current.present, appearance, enabled))
      : current)
    updateStatus(workbenchMessage('status.iosAppearance', {
      scope: appearance,
      state: enabled ? 'Enabled for delivery' : 'Disabled; saved recipe preserved',
    }))
  }

  function handleDarkTransparentBackground() {
    if (activeTarget !== 'ios' || activeScope !== 'dark') return
    setHistory((current) => {
      if (!current) return current
      return commitProject(current, editProjectRecipe(current.present, (recipe) => {
        const active = recipe.background
        const sourceColor = active.kind === 'solid'
          ? active.color
          : active.kind === 'linear-gradient'
            ? active.startColor
            : defaultBackgroundColor
        return {
          ...recipe,
          background: {
            kind: 'solid',
            color: { ...sourceColor, alpha: 0 },
          },
        }
      }))
    })
    setBackgroundDraft(undefined)
    setBackgroundError(undefined)
    setBackgroundImageError(undefined)
    updateStatus(workbenchMessage('status.iosDarkTransparent'))
  }

  function handleLegacyShapeChange(shape: AndroidLegacyShape) {
    setHistory((current) => {
      if (!current) return current
      const android = current.present.overrides.android
      const currentLegacy = android?.subconfigs?.legacy
      const currentShape = currentLegacy?.shape ?? androidLegacySpec.defaultShape
      if (shape === currentShape) return current
      const recipe = currentLegacy?.recipe ?? {}
      const keepLegacy = shape !== androidLegacySpec.defaultShape || recipeOverrideCount(recipe) > 0
      const subconfigs = {
        ...(android?.subconfigs?.monochrome ? { monochrome: android.subconfigs.monochrome } : {}),
        ...(keepLegacy
          ? { legacy: { ...(shape !== androidLegacySpec.defaultShape ? { shape } : {}), recipe } }
          : {}),
        ...(android?.subconfigs?.playStore ? { playStore: android.subconfigs.playStore } : {}),
      }
      const next: AndroidTargetOverrides = {
        ...(android?.recipe ? { recipe: android.recipe } : {}),
        ...(Object.keys(subconfigs).length > 0 ? { subconfigs } : {}),
      }
      return commitProject(current, {
        ...current.present,
        overrides: replaceTargetOverride(current.present.overrides, 'android', next),
      })
    })
    updateStatus(workbenchMessage('status.androidLegacyShape', { shape: `${shape[0].toUpperCase()}${shape.slice(1)}` }))
  }

  function handleResetTargetScope(target: Target) {
    if (!project || busy) return
    const context = targetRecipeContext(target, targetScopes[target])
    setHistory((current) => current
      ? commitProject(current, resetTargetScopeOverride(current.present, context))
      : current)
    targetCustomizeButtonRefs.current[target]?.focus()
    updateStatus(workbenchMessage('status.targetScopeReset', {
      target: targets.find((candidate) => candidate.id === target)?.name ?? target,
      scope: targetScopes[target],
    }))
  }

  function handleResetTarget(target: Target) {
    if (!project || busy) return
    setHistory((current) => current
      ? commitProject(current, resetTargetOverride(current.present, target))
      : current)
    targetCustomizeButtonRefs.current[target]?.focus()
    updateStatus(workbenchMessage('status.targetReset', { target: targets.find((candidate) => candidate.id === target)?.name ?? target }))
  }

  function targetDiagnosticState(target: Target): 'not-checked' | 'excluded' | 'validating' | 'review' | 'checked' | 'passed' | 'confirmed-warning' | 'error' | 'stopped' | 'ready' {
    if (!project) return 'not-checked'
    if (!project.enabledTargets.includes(target)) return 'excluded'
    const targetHasWarning = doctorIssues.some((issue) => issue.severity === 'warning' && issue.target === target)
    const targetHasError = doctorIssues.some((issue) => issue.severity === 'error' && issue.target === target)
    if (doctorState === 'validating') return 'validating'
    if (doctorState === 'reviewing') return targetHasWarning ? 'review' : 'checked'
    if (doctorState === 'passed') return 'passed'
    if (doctorState === 'passed-with-warnings') return targetHasWarning ? 'confirmed-warning' : 'passed'
    if (doctorState === 'failed') return targetHasError ? 'error' : 'stopped'
    return 'ready'
  }

  function targetDiagnosticLabel(target: Target): string {
    const state = targetDiagnosticState(target)
    return wt({
      'not-checked': 'targets.state.notChecked',
      excluded: 'targets.state.excluded',
      validating: 'targets.state.validating',
      review: 'targets.state.review',
      checked: 'targets.state.checked',
      passed: 'targets.state.passed',
      'confirmed-warning': 'targets.state.confirmedWarning',
      error: 'targets.state.error',
      stopped: 'targets.state.stopped',
      ready: 'targets.state.ready',
    }[state] as Parameters<typeof wt>[0])
  }

  function workbenchCommandDisabled(command: WorkbenchCommand): boolean {
    switch (command.id) {
      case 'project.save':
        return !project || busy || textDraftDirty || activeTextUnready
      case 'project.open':
        return busy
      case 'history.undo':
        return busy || Boolean(history?.gestureStart) || !history?.past.length
      case 'history.redo':
        return busy || Boolean(history?.gestureStart) || !history?.future.length
      case 'comparison.start':
        return !compareAvailable
      case 'comparison.update-baseline':
        return !project || !compareBaseline || compareMatchesCurrent || busy
      case 'comparison.exit':
        return !compareBaseline
      case 'preview.target.select':
        return !isSupportedTarget(command.payload.targetId)
          || !project?.enabledTargets.includes(command.payload.targetId)
      case 'preview.scenario.select': {
        const scenario = scenarioGalleryScenarios.find(({ id }) => id === command.payload.scenarioId)
        return busy || !scenario || !project?.enabledTargets.includes(scenario.target)
      }
      case 'download-review.open':
        return !activeDownloadReview
      case 'help.open':
        return helpOpen || downloadScopeOpen
      case 'doctor.open':
        return false
    }
  }

  function announceBlockedWorkbenchCommand(reason: WorkbenchCommandBlockedReason): void {
    if (reason === 'dialog-open') updateStatus(workbenchMessage('commands.blocked.dialog'))
    if (reason === 'busy') updateStatus(workbenchMessage('commands.blocked.busy'))
    if (reason === 'disabled') updateStatus(workbenchMessage('commands.blocked.disabled'))
  }

  function openWorkbenchHelp(): void {
    if (helpOpen) return
    helpReturnFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : helpButtonRef.current
    setHelpOpen(true)
  }

  function closeWorkbenchHelp(): void {
    const returnFocus = helpReturnFocusRef.current
    setHelpOpen(false)
    window.setTimeout(() => returnFocus?.focus({ preventScroll: true }), 0)
  }

  function dispatchWorkbenchCommand(
    command: WorkbenchCommand,
    invocation: 'visible' | 'shortcut',
    eventTarget: EventTarget | null,
    startedAt?: number,
  ): boolean {
    const dialogOpen = helpOpen || downloadScopeOpen || Boolean(activeDownloadReview)
    const blockedReason = blockedReasonForWorkbenchCommand(command, {
      invocation,
      textEntry: isEditableControl(eventTarget),
      dialogOpen: invocation === 'shortcut' && dialogOpen,
      busy,
      disabled: workbenchCommandDisabled(command),
    })
    if (blockedReason) {
      announceBlockedWorkbenchCommand(blockedReason)
      return false
    }

    switch (command.id) {
      case 'project.save':
        void handleSaveProject()
        break
      case 'project.open':
        projectOpenInputRef.current?.click()
        break
      case 'history.undo':
        handleUndo()
        break
      case 'history.redo':
        handleRedo()
        break
      case 'comparison.start':
        handleStartCompare()
        break
      case 'comparison.update-baseline':
        handleUpdateCompareBaseline()
        break
      case 'comparison.exit':
        handleExitCompare()
        break
      case 'preview.target.select':
        if (!isSupportedTarget(command.payload.targetId)) return false
        activateTarget(command.payload.targetId, false, startedAt)
        break
      case 'preview.scenario.select': {
        const scenario = scenarioGalleryScenarios.find(({ id }) => id === command.payload.scenarioId)
        if (!scenario) return false
        activateGalleryScenario(scenario)
        break
      }
      case 'doctor.open':
        setDoctorExpanded(true)
        doctorHeadingRef.current?.focus({ preventScroll: true })
        break
      case 'download-review.open':
        downloadReviewHeadingRef.current?.focus({ preventScroll: true })
        break
      case 'help.open':
        openWorkbenchHelp()
        break
    }
    return true
  }

  dispatchWorkbenchCommandRef.current = dispatchWorkbenchCommand

  useLayoutEffect(() => {
    if (helpOpen) helpCloseButtonRef.current?.focus({ preventScroll: true })
  }, [helpOpen])

  useEffect(() => {
    const handleGlobalWorkbenchShortcut = (event: globalThis.KeyboardEvent) => {
      if (event.repeat || event.isComposing || event.keyCode === 229) return
      const command = resolveWorkbenchShortcut(event, workbenchPlatform)
      if (!command || isEditableControl(event.target)) return
      event.preventDefault()
      dispatchWorkbenchCommandRef.current(command, 'shortcut', event.target)
    }
    window.addEventListener('keydown', handleGlobalWorkbenchShortcut)
    return () => window.removeEventListener('keydown', handleGlobalWorkbenchShortcut)
  }, [workbenchPlatform])

  function overrideFieldMarker(section: 'background' | 'foreground', field: string) {
    if (!editingContext) return null
    const custom = section === 'background'
      ? editingOverride?.background !== undefined
      : Object.prototype.hasOwnProperty.call(editingOverride?.foreground ?? {}, field)
    return (
      <span
        className={styles.overrideState}
        aria-label={wt('authoring.overrideStatus', {
          target: targets.find((target) => target.id === activeTarget)?.name ?? activeTarget,
          scope: displayTargetScopeLabel(activeScope),
          field,
        })}
      >
        {custom ? wt('authoring.custom') : wt('authoring.inherited')}
      </span>
    )
  }

  const updateNoticeVisible = pwa.updateAvailable || pwa.reloadRequired
  const systemNotice = pwa.updatePolicy.state === 'blocked' ? (
    <section
      ref={criticalUpdateNoticeRef}
      className={styles.systemNotice}
      data-tone="error"
      aria-label={wt('pwa.critical.label')}
      role="alert"
      tabIndex={-1}
    >
      <div className={styles.systemNoticeCopy}>
        <strong>{pwa.updatePolicy.reason === 'critical' ? wt('pwa.critical.label') : wt('pwa.exportSafetyUnavailable')}</strong>
        <span id="export-policy-message">
          {pwa.updatePolicy.reason === 'critical'
            ? wt('pwa.critical.required', { version: pwa.updatePolicy.record.targetVersion })
            : wt('pwa.critical.unverified')}
        </span>
        <small>{wt('pwa.custodyAvailable')}</small>
        {updateNoticeVisible && updateBlocker ? <small>{updateBlocker}</small> : null}
        {updateError ? <p>{displayWorkbenchCopy(updateError)}</p> : null}
      </div>
      {updateNoticeVisible ? (
        <div className={styles.systemNoticeActions}>
          <button
            type="button"
            disabled={busy || Boolean(updateBlocker)}
            onClick={() => { void handleApplyUpdate() }}
          >
            {activity === 'update'
              ? wt('pwa.verifyingRecovery')
              : pwa.reloadRequired ? wt('pwa.secureReload') : wt('pwa.secureUpdate')}
          </button>
        </div>
      ) : null}
    </section>
  ) : pwa.updatePolicy.state === 'hydrating' ? (
    <section className={styles.systemNotice} data-tone="update" aria-label={wt('pwa.exportSafetyLabel')} aria-live="polite">
      <div className={styles.systemNoticeCopy}>
        <strong>{wt('pwa.exportSafetyChecking')}</strong>
        <span id="export-policy-message">{wt('pwa.exportSafetyHelp')}</span>
      </div>
    </section>
  ) : updateNoticeVisible ? (
    <section
      className={styles.systemNotice}
      data-tone={updateError ? 'error' : 'update'}
      aria-label={wt('pwa.updateLabel')}
      aria-live="polite"
    >
      <div className={styles.systemNoticeCopy}>
        <strong>{pwa.reloadRequired ? wt('pwa.updateReload') : wt('pwa.updateAvailable')}</strong>
        <span>
          {pwa.reloadRequired
            ? wt('pwa.updateAnotherTab')
            : wt('pwa.updateCheckpoint')}
        </span>
        {updateBlocker ? <small>{updateBlocker}</small> : null}
        {updateError ? <p role="alert">{displayWorkbenchCopy(updateError)}</p> : null}
      </div>
      <div className={styles.systemNoticeActions}>
        <button
          type="button"
          disabled={busy || Boolean(updateBlocker)}
          onClick={() => { void handleApplyUpdate() }}
        >
          {activity === 'update'
            ? wt('pwa.verifyingRecovery')
            : pwa.reloadRequired ? wt('pwa.secureReload') : wt('pwa.secureUpdate')}
        </button>
        {!pwa.reloadRequired ? (
          <button
            type="button"
            disabled={activity === 'update'}
            onClick={() => {
              setUpdateError(undefined)
              pwa.dismissUpdate()
            }}
          >
            {wt('pwa.later')}
          </button>
        ) : null}
      </div>
    </section>
  ) : pwa.offline ? (
    <section className={styles.systemNotice} data-tone="offline" aria-label={wt('pwa.networkLabel')} aria-live="polite">
      <div className={styles.systemNoticeCopy}>
        <strong>{wt('pwa.offline')}</strong>
        <span>{wt('pwa.offlineHelp')}</span>
      </div>
    </section>
  ) : pwa.registrationFailed ? (
    <section className={styles.systemNotice} data-tone="error" aria-label={wt('pwa.offlineSetupLabel')} aria-live="polite">
      <div className={styles.systemNoticeCopy}>
        <strong>{wt('pwa.offlineSetup')}</strong>
        <span>{wt('pwa.offlineSetupHelp')}</span>
      </div>
    </section>
  ) : null

  const projectActions = (
    <details className={styles.fileMenu}>
      <summary>{t('project.menu')}</summary>
      <div className={styles.fileMenuPanel} aria-label={t('project.actions')}>
        <button
          ref={saveButtonRef}
          type="button"
          onClick={(event) => dispatchWorkbenchCommand({ id: 'project.save' }, 'visible', event.currentTarget)}
          disabled={!project || busy || textDraftDirty || activeTextUnready}
          aria-describedby={error?.surface === 'project' && error.projectControl === 'save' ? 'project-action-error' : undefined}
        >
          {activity === 'save' ? t('project.saving') : t('project.save')}
        </button>
        <button
          type="button"
          onClick={() => { void handleShareProject() }}
          disabled={!project || busy || textDraftDirty || activeTextUnready}
          aria-describedby={error?.surface === 'project' && error.projectControl === 'share' ? 'project-action-error' : undefined}
        >
          {activity === 'share' ? t('project.sharing') : t('project.share')}
        </button>
        <div className={styles.projectOpen}>
          <input
            ref={projectOpenInputRef}
            type="file"
            hidden
            aria-label="Open Project"
            accept=".icon-project,application/vnd.icon-project+zip"
            disabled={busy}
            onChange={handleOpenProject}
          />
          <button
            type="button"
            disabled={busy}
            aria-invalid={error?.surface === 'project' && error.projectControl === 'open'}
            aria-describedby={error?.surface === 'project' && error.projectControl === 'open' ? 'project-action-error' : undefined}
            onClick={(event) => dispatchWorkbenchCommand({ id: 'project.open' }, 'visible', event.currentTarget)}
          >
            {t('project.open')}
          </button>
        </div>
        <button
          type="button"
          onClick={() => { void handleClearProject() }}
          disabled={(!project && !readOnlyProject && !textDraftDirty) || busy}
          aria-describedby={error?.surface === 'project' && error.projectControl === 'clear' ? 'project-action-error' : undefined}
        >
          {activity === 'clear' ? t('project.clearing') : t('project.clear')}
        </button>
        {error?.surface === 'project' ? (
          <p id="project-action-error" className={styles.error} role="alert">{displayWorkbenchCopy(error.message)}</p>
        ) : null}
      </div>
    </details>
  )

  const readOnlyNotice = readOnlyProject ? (
    <div className={styles.readOnly} role="region" aria-label={wt('project.readOnly.label')}>
      <span>{wt('project.readOnly.summary', { name: readOnlyProject.name, schema: readOnlyProject.schemaVersion })}</span>
      <button
        type="button"
        onClick={handleExtractAssets}
        disabled={busy || Object.keys(readOnlyProject.assets).length === 0}
        aria-describedby={error?.surface === 'project' && error.projectControl === 'extract' ? 'project-action-error' : undefined}
      >
        {wt('project.readOnly.extract')}
      </button>
    </div>
  ) : null

  const sourcePanel = (
    <div className={styles.panel} data-workbench-section="source">
      <div className={styles.panelHeading}>
        <div>
          <h2>{t('source.heading')}</h2>
        </div>
        <span className={styles.fileState}>
          {project?.source.kind === 'catalog'
            ? wt('source.state.catalog')
            : project?.source.kind === 'text'
              ? wt('source.state.text')
            : project?.sourceOrigin.kind === 'sample'
              ? t('source.state.sample')
              : project
                ? wt('source.state.uploaded')
                : t('source.state.required')}
        </span>
      </div>
      <div
        className={styles.sourceSummary}
        role="group"
        aria-label={t('source.current')}
        data-source-alpha-bounds={
          readArtifactGalleryQualificationContext()
          && project?.source.kind === 'raster'
          && project.source.alphaBounds
            ? [
                project.source.alphaBounds.minX,
                project.source.alphaBounds.minY,
                project.source.alphaBounds.width,
                project.source.alphaBounds.height,
              ].join(',')
            : undefined
        }
      >
        <span className={project?.source.kind === 'catalog'
          ? styles.catalogBadge
          : project?.source.kind === 'text'
            ? styles.textBadge
          : project?.sourceOrigin.kind === 'sample'
            ? styles.sampleBadge
            : styles.uploadBadge}
        >
          {project?.source.kind === 'catalog'
            ? wt('source.badge.icon')
            : project?.source.kind === 'text'
              ? wt('source.badge.text')
            : project?.sourceOrigin.kind === 'sample'
              ? t('source.badge.sample')
              : project
                ? wt('source.badge.upload')
                : t('source.badge.none')}
        </span>
        <span className={styles.sourceSummaryCopy}>
          <strong>
            {project?.source.kind === 'catalog'
              ? project.source.name
              : project?.source.kind === 'text'
                ? `“${project.source.intent.text}”`
              : project?.sourceOrigin.kind === 'sample'
              ? project.sourceOrigin.sampleName
              : project?.source.name ?? t('source.none.title')}
          </strong>
          <small>
            {project
              ? project.source.kind === 'catalog'
                ? `${project.source.provenance.collectionName} · ${project.source.intent.variant} · ${displayCatalogLicenseLabel(project.source.provenance.license)}${project.source.provenance.brand ? ` · ${wt('source.selected.brand')}` : ''} · ${displaySourceAssetDetail(project.source)}`
                : project.source.kind === 'text'
                  ? `${sourceFontName(project.source.intent.font.id)} · ${displaySourceAssetDetail(project.source)}${textDraftDirty ? ` · ${wt('source.text.draftPending')}` : ''}`
                  : `${displaySourceAssetDetail(project.source)}${project.sourceOrigin.kind === 'sample' ? ` · ${project.sourceOrigin.license}` : ''}${textDraftDirty ? ` · ${wt('source.text.draftPending')}` : ''}`
              : textDraftDirty
                ? wt('source.text.draft')
                : t('source.none.help')}
          </small>
        </span>
      </div>
      <div className={styles.sourceTabs} role="tablist" aria-label={t('source.type')}>
        {sourceTabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(element) => { sourceTabRefs.current[tab.id] = element }}
            id={`source-tab-${tab.id}`}
            className={styles.sourceTab}
            type="button"
            role="tab"
            aria-selected={sourceView === tab.id}
            aria-controls={`source-panel-${tab.id}`}
            tabIndex={sourceView === tab.id ? 0 : -1}
            onClick={() => activateSourceView(tab.id)}
            onKeyDown={(event) => handleSourceTabKeyDown(event, index)}
          >
            {t(tab.messageId)}
          </button>
        ))}
      </div>
      <div
        id="source-panel-icons"
        className={styles.sourceTabPanel}
        role="tabpanel"
        aria-labelledby="source-tab-icons"
        hidden={sourceView !== 'icons'}
      >
        <div className={styles.iconCatalog}>
          <div className={styles.iconCatalogSearch}>
            <label htmlFor="source-icon-search" className={styles.visuallyHidden}>{wt('source.search.label')}</label>
            <input
              id="source-icon-search"
              type="search"
              value={catalogQuery}
              autoComplete="off"
              spellCheck={false}
              placeholder={wt('source.search.placeholder')}
              disabled={busy}
              onChange={(event) => setCatalogQuery(event.target.value)}
            />
          </div>
          <fieldset className={styles.iconCatalogFilters} disabled={busy}>
            <legend>{wt('source.category.legend')}</legend>
            <div>
              {catalogCategories.map((category) => (
                <label key={category.id}>
                  <input
                    type="radio"
                    name="icon-category"
                    value={category.id}
                    checked={catalogCategory === category.id}
                    onChange={() => setCatalogCategory(category.id)}
                  />
                  <span>{wt(category.messageId)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {catalogSearch.state === 'error' ? (
            <p className={styles.iconCatalogError} aria-live="polite">{catalogSearch.message}</p>
          ) : null}
          {catalogSearch.state === 'ready' ? catalogSearch.window.notices.map((notice) => (
            <p key={notice} className={styles.iconCatalogError} aria-live="polite">{notice}</p>
          )) : null}
          {catalogSearch.state === 'loading' ? (
            <div className={styles.iconCatalogResults} aria-hidden="true">
              {Array.from({ length: 24 }, (_, index) => (
                <span key={index} className={styles.iconCatalogSkeleton} aria-hidden="true" />
              ))}
            </div>
          ) : null}
          {catalogSearch.state === 'ready' && catalogSearch.window.results.length > 0 ? (
            <div className={styles.iconCatalogResults} aria-label={wt('source.results')}>
              {catalogSearch.window.results.map((result) => {
                const selected = project?.source.kind === 'catalog'
                  && project.source.intent.provider === result.provider
                  && project.source.intent.collectionId === result.collectionId
                  && project.source.intent.iconId === result.iconId
                  && project.source.intent.variant === result.variant
                return (
                  <button
                    key={result.resultIdentity}
                    type="button"
                    aria-pressed={selected}
                    disabled={busy || catalogAction !== undefined}
                    onClick={() => handleCatalogSelect(result)}
                  >
                    {sourceIcons ? <CatalogIconPreview result={result} sourceIcons={sourceIcons} /> : null}
                    <span className={styles.iconCatalogResultCopy}>
                      <strong>{result.name}</strong>
                      <small>{result.provider} · {result.collectionName} · {result.variant}</small>
                      <small>{displayCatalogLicenseLabel(result.license)}{result.brand ? ` · ${wt('source.selected.brand')}` : ''}</small>
                      {result.attribution ? <small>{result.attribution}</small> : null}
                    </span>
                  </button>
                )
              })}
            </div>
          ) : null}
          {catalogSearch.state === 'ready' && catalogSearch.window.hasMore ? (
            <button
              className={styles.iconCatalogMore}
              type="button"
              disabled={busy || catalogAction !== undefined}
              onClick={() => {
                const startedAt = performance.now()
                const window = sourceIcons?.loadMore()
                if (window) {
                  catalogPerformanceMeasure.current = Object.freeze({
                    name: performanceMetricNames.catalogWindowReady,
                    startedAt,
                    visibleCount: window.visibleCount,
                  })
                  setCatalogSearch({ state: 'ready', window })
                }
              }}
            >
              {wt('source.results.more')}
            </button>
          ) : null}
          {project?.source.kind === 'catalog' ? (
            <div className={styles.iconCatalogSelection} role="group" aria-label={wt('source.selected.controls')}>
              {currentCatalogResult && currentCatalogResult.variants.length > 1 ? (
                <label>
                  <span>{wt('source.selected.style')}</span>
                  <select
                    aria-label={wt('source.selected.styleLabel')}
                    value={project.source.intent.variant}
                    disabled={busy || catalogAction !== undefined}
                    onChange={(event) => handleCatalogStyle(event.target.value)}
                  >
                    {currentCatalogResult.variants.map((variant) => (
                      <option key={variant.id} value={variant.id}>{variant.id}</option>
                    ))}
                  </select>
                </label>
              ) : null}
              {project.source.intent.colorMode === 'monochrome' ? (
                <label>
                  <span>{wt('source.selected.color')}</span>
                  <input
                    type="color"
                    aria-label={wt('source.selected.color')}
                    value={colorHex(project.source.intent.color)}
                    disabled={busy || catalogAction !== undefined || !currentCatalogResult}
                    onChange={(event) => handleCatalogColor(event.target.value)}
                  />
                </label>
              ) : null}
              <span className={styles.iconCatalogInfo} tabIndex={0}>
                <span aria-hidden="true">ⓘ</span>
                <span className={styles.iconCatalogInfoTip} role="tooltip">
                  <strong>{project.source.provenance.collectionName}</strong>
                  <small>{wt('source.selected.provider', { provider: project.source.intent.provider })}</small>
                  <small>{project.source.provenance.author} · {displayCatalogLicenseLabel(project.source.provenance.license)}{project.source.provenance.brand ? ` · ${wt('source.selected.brand')}` : ''}</small>
                  {project.source.provenance.attribution ? <small>{project.source.provenance.attribution}</small> : null}
                  {project.source.intent.colorMode !== 'monochrome' ? (
                    <small>{wt('source.selected.palette')}</small>
                  ) : null}
                  {project.source.provenance.brand ? (
                    <small>{wt('source.selected.trademark')}</small>
                  ) : null}
                </span>
              </span>
            </div>
          ) : null}
          <p className={`${styles.iconCatalogStatus} ${styles.visuallyHidden}`} aria-live="polite" aria-atomic="true">
            {catalogAction
              ? wt(catalogAction === 'select' ? 'source.results.selecting' : catalogAction === 'style' ? 'source.results.changingStyle' : 'source.results.changingColor')
              : catalogSearch.state === 'loading'
                ? wt('source.results.loading')
                : catalogSearch.state === 'ready'
                  ? catalogSearch.onlineLoading
                    ? wt('source.results.onlineLoading', {
                        visible: catalogSearch.window.visibleCount,
                        retained: catalogSearch.window.retainedCount,
                      })
                    : catalogSearch.window.results.length === 0
                    ? wt('source.results.none', { offline: pwa.offline })
                    : wt('source.results.count', { offline: pwa.offline, visible: catalogSearch.window.visibleCount, retained: catalogSearch.window.retainedCount })
                  : sourceIcons
                    ? wt('source.results.choose')
                    : wt('source.results.waiting')}
          </p>
        </div>
      </div>
      <div
        id="source-panel-image"
        className={styles.sourceTabPanel}
        role="tabpanel"
        aria-labelledby="source-tab-image"
        hidden={sourceView !== 'image'}
      >
        <div
          className={styles.imageSourceIntake}
          role="group"
          aria-label={wt('source.image.intake')}
          aria-busy={sourceImporting}
          aria-invalid={error?.surface === 'source' && error.sourceControl === 'image'}
          aria-describedby={error?.surface === 'source' && error.sourceControl === 'image' ? 'source-error' : 'image-source-intake-hint'}
          data-drag-active={sourceDragActive ? 'true' : undefined}
          tabIndex={busy ? -1 : 0}
          onDragEnter={handleSourceDragEnter}
          onDragOver={handleSourceDragOver}
          onDragLeave={handleSourceDragLeave}
          onDragEnd={clearSourceDragState}
          onDrop={handleSourceDrop}
          onPaste={handleSourcePaste}
        >
          <label className={styles.filePicker}>
            <input
              type="file"
              accept=".svg,.png,.jpg,.jpeg,.webp,image/svg+xml,image/png,image/jpeg,image/webp"
              aria-label={wt('source.image.chooseLabel')}
              aria-invalid={error?.surface === 'source' && error.sourceControl === 'image'}
              aria-describedby={error?.surface === 'source' && error.sourceControl === 'image' ? 'source-error' : 'image-source-intake-hint'}
              disabled={busy}
              onChange={handleFile}
            />
            <span className={styles.fileAction} aria-live="polite">
              {sourceDragActive ? wt('source.image.release') : project ? wt('source.image.replace') : wt('source.image.choose')}
            </span>
            <span className={styles.fileHint} id="image-source-intake-hint">
              <span>{wt('source.image.formats')}</span>
              <small>{wt('source.image.help')}</small>
            </span>
          </label>
        </div>
        <form
          className={styles.rawSvgSource}
          role="group"
          aria-label={wt('source.rawSvg.group')}
          aria-busy={sourceImporting}
          onSubmit={handleRawSvgSubmit}
        >
          <label htmlFor="raw-svg-source">{wt('source.rawSvg.label')}</label>
          <textarea
            id="raw-svg-source"
            value={rawSvgDraft}
            spellCheck={false}
            disabled={busy || sourceImporting}
            aria-invalid={rawSvgError !== undefined}
            aria-describedby={rawSvgError ? 'raw-svg-error' : 'raw-svg-help'}
            onChange={(event) => {
              setRawSvgDraft(event.target.value)
              setRawSvgError(undefined)
            }}
          />
          <small id="raw-svg-help">{wt('source.rawSvg.help')}</small>
          <button
            className={styles.rawSvgApply}
            type="submit"
            disabled={busy || sourceImporting || rawSvgDraft.length === 0}
          >
            {wt('source.rawSvg.use')}
          </button>
          {rawSvgError ? <p id="raw-svg-error" className={styles.rawSvgError} role="alert">{rawSvgError}</p> : null}
        </form>
        {!project ? (
          <button
            className={styles.trySample}
            type="button"
            disabled={busy || selectingExampleId !== undefined}
            onClick={() => { void handleExampleChange(sourceExamples[0].id) }}
          >
            {wt('source.image.trySample')}
          </button>
        ) : null}
      </div>
      <div
        id="source-panel-text"
        className={styles.sourceTabPanel}
        role="tabpanel"
        aria-labelledby="source-tab-text"
        hidden={sourceView !== 'text'}
      >
        <form
          className={styles.textSourceForm}
          aria-busy={textCompilation.state === 'loading'}
          aria-describedby={error?.surface === 'source' && error.sourceControl === 'text' ? 'source-error' : undefined}
          onSubmit={handleTextSubmit}
        >
          <div className={styles.textSourceField}>
            <div className={styles.textSourceLabel}>
              <label htmlFor="source-text-value">{wt('source.text.label')}</label>
              <span aria-hidden="true">{countGraphemeClusters(textDraft)} / 12</span>
            </div>
            <input
              id="source-text-value"
              type="text"
              value={textDraft}
              autoComplete="off"
              spellCheck={false}
              disabled={busy || offlineFontChecking || selectedFontUnavailableOffline}
              aria-describedby={textCompilation.state === 'error'
                ? 'source-text-status'
                : 'source-text-rule source-text-status'}
              aria-invalid={textCompilation.state === 'error'}
              onChange={(event) => {
                const value = event.target.value
                textDraftGeneration.current += 1
                textDraftRef.current = value
                setTextDraft(value)
                if (textCompositionCommit.current === value) {
                  textCompositionCommit.current = undefined
                  return
                }
                textCompositionCommit.current = undefined
                if (!textComposing.current) compileTextDraft(value, textFontId, textSpacingDraft)
              }}
              onCompositionStart={() => {
                textCompilationGeneration.current += 1
                textComposing.current = true
                setTextCompositionActive(true)
                textCompositionCommit.current = undefined
                setTextCompilation({ state: 'idle' })
              }}
              onCompositionEnd={(event) => {
                textComposing.current = false
                setTextCompositionActive(false)
                textCompositionCommit.current = event.currentTarget.value
                compileTextDraft(event.currentTarget.value, textFontId, textSpacingDraft)
              }}
            />
            <small id="source-text-rule">{wt('source.text.rule')}</small>
          </div>
          <div className={styles.textSourceField}>
            <label htmlFor="source-text-font">{wt('source.text.font')}</label>
            <select
              id="source-text-font"
              value={textFontId}
              disabled={busy || offlineFontChecking}
              aria-describedby="source-text-status"
              aria-invalid={textCompilation.state === 'error'}
              onChange={(event) => {
                const fontId = event.target.value
                textDraftGeneration.current += 1
                textFontIdRef.current = fontId
                setTextFontId(fontId)
                compileTextDraft(textDraft, fontId, textSpacingDraft)
              }}
            >
              {sourceFonts.map((font) => {
                const cached = cachedFontIds.has(font.id)
                const offlineLabel = pwa.offline
                  ? fontCacheChecked
                    ? cached ? ` · ${wt('source.text.cached')}` : ` · ${wt('source.text.unavailableSuffix')}`
                    : ` · ${wt('source.text.checkingSuffix')}`
                  : ''
                return (
                  <option
                    key={font.id}
                    value={font.id}
                    disabled={pwa.offline && fontCacheChecked && !cached}
                  >
                    {sourceFontName(font.id)}{offlineLabel}
                  </option>
                )
              })}
            </select>
          </div>
          <div className={styles.textSourceField}>
            <label htmlFor="source-text-spacing">{wt('source.text.spacing')}</label>
            <select
              id="source-text-spacing"
              value={textSpacingDraft}
              disabled={busy || offlineFontChecking}
              aria-describedby="source-text-status"
              aria-invalid={textCompilation.state === 'error'}
              onChange={(event) => {
                const spacing = Number(event.target.value)
                textDraftGeneration.current += 1
                textSpacingRef.current = spacing
                setTextSpacingDraft(spacing)
                compileTextDraft(textDraft, textFontId, spacing)
              }}
            >
              {sourceTextSpacingValues.map((value) => (
                <option key={value} value={value}>{textSpacingLabel(value)}</option>
              ))}
            </select>
          </div>
          <div className={styles.textSourceState}>
            {textCompilation.state === 'error' ? (
              <p id="source-text-status" className={styles.textSourceError} role="alert">{displayWorkbenchCopy(textCompilation.message)}</p>
            ) : (
              <p id="source-text-status" className={styles.textSourceStatus} aria-live="polite">
                {offlineFontChecking
                  ? wt('source.text.checkingCache')
                  : selectedFontUnavailableOffline
                    ? wt('source.text.unavailableOffline')
                    : textCompilation.state === 'loading'
                  ? wt('source.text.loading')
                  : textCompilation.state === 'ready'
                    ? wt('source.text.coverage', { count: countGraphemeClusters(textDraft), offline: pwa.offline })
                    : wt('source.text.enter')}
              </p>
            )}
            {textDraftDirty ? <p className={styles.textDraftNote}>{wt('source.text.draft')}</p> : null}
          </div>
          <button
            className={styles.textSourceApply}
            type="submit"
            disabled={busy || selectedFontUnavailableOffline || !textDraftDirty || textCompilation.state !== 'ready'}
          >
            {project?.source.kind === 'text' ? wt('source.text.update') : wt('source.text.use')}
          </button>
        </form>
      </div>
      {error?.surface === 'source' ? <p id="source-error" className={styles.error} role="alert">{displayWorkbenchCopy(error.message)}</p> : null}
    </div>
  )

  const recipeNumericSharedProps = {
    locale: displayLocale,
    draft: recipeNumericDraft,
    disabled: busy,
    onBegin: beginRecipeNumericEdit,
    onDraft: setRecipeNumericDraft,
    onFinish: finishRecipeNumericEdit,
    onCancel: cancelRecipeNumericEdit,
  } satisfies Pick<RecipeNumericInputProps, 'locale' | 'draft' | 'disabled' | 'onBegin' | 'onDraft' | 'onFinish' | 'onCancel'>

  const foregroundPanel = project && editingRecipe ? (
    <div className={styles.panel} data-workbench-section="foreground">
      <div className={styles.panelHeading}>
        <div>
          <h2>{wt('foreground.heading')}</h2>
        </div>
        <span className={styles.fileState}>
          {editingContext
            ? wt('authoring.customizing', {
                target: targets.find((target) => target.id === activeTarget)?.name ?? activeTarget,
                scope: displayTargetScopeLabel(activeScope),
              })
            : wt('authoring.shared')}
        </span>
      </div>
      {!editingContext ? (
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
      <div className={styles.recipeEditor}>
        <div className={styles.recipeControl}>
          <div className={styles.recipeHeading}>
            <label htmlFor="foreground-scale">{wt('foreground.scale')}</label>
            <span className={styles.recipeState}>
              <span className={styles.recipeValue}>{percentage(editingRecipe.foreground.scale)}</span>
              {overrideFieldMarker('foreground', 'scale')}
            </span>
          </div>
          <div className={styles.recipeInputPair}>
            <input
              ref={(node) => { authoritativeControlRefs.current['foreground-scale'] = node }}
              data-doctor-fix-destination="foreground-scale"
              id="foreground-scale"
              aria-label={wt('foreground.scaleLabel')}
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
        <div className={styles.framingGrid}>
          <div className={styles.recipeControl}>
            <div className={styles.recipeHeading}>
              <label htmlFor="foreground-position-x">{wt('foreground.positionX')}</label>
              <span className={styles.recipeState}>
                <span className={styles.recipeValue}>{percentage(editingRecipe.foreground.positionX, true)}</span>
                {overrideFieldMarker('foreground', 'positionX')}
              </span>
            </div>
            <div className={styles.recipeInputPair}>
              <input
                id="foreground-position-x"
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
          <div className={styles.recipeControl}>
            <div className={styles.recipeHeading}>
              <label htmlFor="foreground-position-y">{wt('foreground.positionY')}</label>
              <span className={styles.recipeState}>
                <span className={styles.recipeValue}>{percentage(editingRecipe.foreground.positionY, true)}</span>
                {overrideFieldMarker('foreground', 'positionY')}
              </span>
            </div>
            <div className={styles.recipeInputPair}>
              <input
                id="foreground-position-y"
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
        {!editingContext || (activeScope !== 'maskable' && activeScope !== 'play-store') ? (
          <div className={styles.recipeControl}>
            <div className={styles.recipeHeading}>
              <label htmlFor="foreground-padding">{wt('foreground.padding')}</label>
              <span className={styles.recipeState}>
                <span className={styles.recipeValue}>{percentage(editingRecipe.foreground.padding)}</span>
                {overrideFieldMarker('foreground', 'padding')}
              </span>
            </div>
            <div className={styles.recipeInputPair}>
              <input
                id="foreground-padding"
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
        {!editingContext || (activeScope !== 'maskable' && activeScope !== 'play-store') ? (
          <label className={styles.trimControl}>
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
        {!editingContext || activeScope === 'base' || activeScope === 'adaptive' || activeScope === 'legacy' ? (
          <fieldset
            ref={(node) => { authoritativeControlRefs.current.effect = node }}
            data-doctor-fix-destination="effect"
            className={styles.effectControl}
            disabled={busy}
            tabIndex={-1}
            aria-describedby="foreground-effect-help"
          >
            <legend><span>{wt('foreground.effect')}</span>{overrideFieldMarker('foreground', 'effect')}</legend>
            <div className={styles.effectModes}>
              {foregroundEffects.map((effect) => (
                <label className={styles.effectOption} key={effect.value}>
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
          <small className={styles.controlHint}>
            {activeScope === 'monochrome'
              ? wt('foreground.effect.monochromeHelp')
              : activeScope === 'play-store'
                ? wt('foreground.effect.playStoreHelp')
                : wt('foreground.effect.maskableHelp')}
          </small>
        )}
      </div>
    </div>
  ) : null

  function backgroundColorControl(field: BackgroundColorField, label: string, color: Color) {
    const value = colorHex(color)
    const error = backgroundError?.field === field ? backgroundError.message : undefined
    const errorId = `background-${field}-error`
    return (
      <div className={styles.backgroundColorControl}>
        {editingContext ? (
          <div className={styles.overrideFieldHeading}>
            <span>{label}</span>
            {overrideFieldMarker('background', 'background')}
          </div>
        ) : null}
        <div className={styles.backgroundControls}>
          <input
            className={styles.colorSwatch}
            type="color"
            aria-label={wt('background.colorAria', { label })}
            value={value}
            disabled={busy}
            onChange={(event) => commitBackgroundColor(field, event.target.value)}
          />
          <label className={styles.hexField}>
            <span>{field === 'solid' ? wt('background.hex') : field === 'start' ? wt('background.start') : wt('background.end')}</span>
            <input
              type="text"
              aria-label={wt('background.hexAria', { label })}
              value={displayedBackgroundColor(field, color)}
              disabled={busy}
              maxLength={7}
              spellCheck={false}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? errorId : undefined}
              onChange={(event) => {
                setBackgroundDraft({ field, value: event.target.value })
                setBackgroundError(undefined)
              }}
              onBlur={(event) => commitBackgroundColor(field, event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setBackgroundDraft(undefined)
                  setBackgroundError(undefined)
                }
              }}
            />
          </label>
          <span className={styles.alphaState}>{wt('background.alpha', { value: alphaPercentage(color.alpha) })}</span>
        </div>
        {error ? <p id={errorId} className={styles.fieldError} role="alert">{displayWorkbenchCopy(error)}</p> : null}
      </div>
    )
  }

  const backgroundPanel = project && background ? (
    <div className={styles.panel} data-workbench-section="background">
      <div className={styles.panelHeading}>
        <div>
          <h2>{wt('background.heading')}</h2>
        </div>
        <span className={styles.fileState}>
          {editingContext && activeScope === 'monochrome'
            ? wt('background.inheritedAndroid')
            : background.kind === 'image'
            ? `${wt('background.image')} · ${background.fit === 'cover' ? wt('background.cover') : wt('background.contain')}`
            : `${background.kind === 'solid' ? wt('background.solid') : wt('background.linear')} · ${displayBackgroundAlphaSummary(background)}`}
        </span>
      </div>
      {editingContext && activeScope === 'monochrome' ? (
        <div className={styles.scopeReadOnly}>
          {wt('background.monochromeInherited')}
        </div>
      ) : (
        <div className={styles.recipeEditor}>
        {editingDarkAppearance ? (
          <div className={styles.scopeReadOnly}>
            <button
              ref={(node) => { authoritativeControlRefs.current['ios-dark-transparent-background'] = node }}
              data-doctor-fix-destination="ios-dark-transparent-background"
              className={styles.scopeAction}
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
        {editingContext ? (
          <div className={styles.overrideFieldHeading}>
            <span>{wt('background.type')}</span>
            {overrideFieldMarker('background', 'background')}
          </div>
        ) : null}
        <div
          ref={(node) => { authoritativeControlRefs.current.background = node }}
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
          <div className={styles.gradientControls}>
            {backgroundColorControl('start', wt('background.gradientStart'), background.startColor)}
            {backgroundColorControl('end', wt('background.gradientEnd'), background.endColor)}
            <div className={styles.recipeControl}>
              <div className={styles.recipeHeading}>
                <label htmlFor="background-angle">{wt('background.angle')}</label>
                <span className={styles.recipeState}>
                  <span className={styles.recipeValue}>{background.angleDegrees}°</span>
                  {overrideFieldMarker('background', 'background')}
                </span>
              </div>
              <div className={styles.recipeInputPair}>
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
          <div className={styles.backgroundImageControls}>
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
            <div className={styles.recipeControl}>
              <div className={styles.recipeHeading}>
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
            <div className={styles.framingGrid}>
              <div className={styles.recipeControl}>
                <div className={styles.recipeHeading}>
                  <label htmlFor="background-image-position-x">{wt('background.positionX')}</label>
                  <span className={styles.recipeState}>
                    <span className={styles.recipeValue}>{percentage(background.positionX, true)}</span>
                    {overrideFieldMarker('background', 'background')}
                  </span>
                </div>
                <div className={styles.recipeInputPair}>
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
              <div className={styles.recipeControl}>
                <div className={styles.recipeHeading}>
                  <label htmlFor="background-image-position-y">{wt('background.positionY')}</label>
                  <span className={styles.recipeState}>
                    <span className={styles.recipeValue}>{percentage(background.positionY, true)}</span>
                    {overrideFieldMarker('background', 'background')}
                  </span>
                </div>
                <div className={styles.recipeInputPair}>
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
            <small className={styles.controlHint}>{wt('background.positionHelp')}</small>
          </div>
        )}
          {backgroundImageError ? (
            <p id="background-image-error" className={styles.fieldError} role="alert">
              {displayWorkbenchCopy(backgroundImageError)}
            </p>
          ) : null}
        </div>
      )}
    </div>
  ) : null

  const targetPanel = (
    <div className={styles.panel} data-workbench-section="targets">
      <div className={styles.panelHeading}>
        <div>
          <h2>{wt('targets.heading')}</h2>
        </div>
        <span className={styles.fileState}>{project ? wt('targets.enabled', { count: enabledSupportedTargets.length }) : wt('targets.default')}</span>
      </div>
      <ul className={styles.targetList} aria-label={wt('targets.list')} tabIndex={project ? undefined : 0}>
        {targets.map((target) => {
          const enabled = project?.enabledTargets.includes(target.id) ?? true
          const overrideCount = targetOverrideCount(project, target.id)
          const selectedScope = targetScopes[target.id]
          const iosAppearance = target.id === 'ios' ? iosAppearanceForScope(selectedScope) : undefined
          const iosAppearanceNode = iosAppearance ? project?.overrides.ios?.appearances?.[iosAppearance] : undefined
          const legacyShape = project?.overrides.android?.subconfigs?.legacy?.shape ?? androidLegacySpec.defaultShape
          const expanded = !compactEditing && customizeOpen && activeTarget === target.id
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
                  className={styles.targetCustomize}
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
                <div id={`target-customize-${target.id}`} className={styles.targetDisclosure}>
                  <div className={styles.targetScopes} role="group" aria-label={wt('targets.scopeLabel', { target: target.name })}>
                    {targetScopeOptions(target.id).map((scope) => (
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
                    <div className={styles.scopeReadOnly}>
                      <p>
                        {iosAppearanceNode?.enabled
                          ? wt('targets.delivered', { target: 'iOS', scope: displayTargetScopeLabel(selectedScope) })
                          : wt('targets.notDelivered', { target: 'iOS', scope: displayTargetScopeLabel(selectedScope) })}
                      </p>
                      <button
                        className={styles.scopeAction}
                        type="button"
                        aria-label={wt('targets.enableAppearance', {
                          action: iosAppearanceNode?.enabled ? wt('targets.disable') : wt('targets.enable'),
                          scope: displayTargetScopeLabel(selectedScope),
                        })}
                        disabled={busy}
                        onClick={() => handleIosAppearanceEnabled(iosAppearance, !iosAppearanceNode?.enabled)}
                      >
                        {iosAppearanceNode?.enabled ? wt('targets.disable') : wt('targets.enable')}
                      </button>
                      <p>
                        {iosAppearanceNode
                          ? wt('targets.appearancePreserved')
                          : wt('targets.appearanceIntent')}
                      </p>
                    </div>
                  ) : (
                    <p>{wt('targets.delivered', { target: 'iOS', scope: 'Any' })}</p>
                  ) : null}
                  {target.id === 'android' && selectedScope === 'legacy' ? (
                    <fieldset className={styles.effectControl} disabled={busy}>
                      <legend><span>{wt('targets.legacyShape')}</span></legend>
                      <div className={`${styles.effectModes} ${styles.legacyShapeModes}`}>
                        {androidLegacyShapes.map((shape) => (
                          <label className={styles.effectOption} key={shape}>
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
                  <div className={styles.targetResetActions}>
                    <button
                      type="button"
                      aria-label={wt('targets.resetScopeLabel', { target: target.name, scope: displayTargetScopeLabel(selectedScope), parent: displayTargetScopeParentLabel(target.id, selectedScope) })}
                      disabled={busy || targetScopeOverrideCount(project, target.id, selectedScope) === 0}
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
        <p className={styles.targetMobileNote}>
          {totalOverrideFields > 0
            ? wt('targets.mobileOverrides', { fields: totalOverrideFields, scopes: totalOverrideScopes })
            : wt('targets.noOverrides')}
          {wt('targets.mobileHelp')}
        </p>
      ) : null}
    </div>
  )

  const activeTargetName = targets.find((target) => target.id === activeTarget)?.name ?? activeTarget
  const activeScopeName = displayTargetScopeLabel(activeScope)
  const activeSceneMessageId = previewScenes.find((scene) => scene.id === previewScene)?.messageId
  const activeSceneName = activeSceneMessageId ? t(activeSceneMessageId) : previewScene
  const renderCalibrationOverlay = () => (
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
  const renderSceneFrame = (
    reference: typeof canvasRef,
    canvasLabel: string,
    testId: string,
    includeGuidance: boolean,
    calibrationLegendNode?: ReactNode,
  ) => (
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
          className={styles.previewCanvas}
          role="img"
          aria-label={canvasLabel}
          aria-describedby={error?.surface === 'preview' ? 'preview-error' : undefined}
        />
        {renderCalibrationOverlay()}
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
  const calibrationLegend = calibrationGuidesVisible && calibrationGuideContext === 'android-adaptive' ? (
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
  const artifactGalleryPanel = project && activeArtifactGallery ? (
    <section
      className={styles.artifactGallery}
      role="region"
      aria-labelledby="artifact-gallery-title"
      aria-describedby="artifact-gallery-description"
      data-attempt-id={activeArtifactGallery.attempt?.attemptId}
      data-manifest-identity={activeArtifactGallery.manifest?.identity}
      data-manifest-revision={activeArtifactGallery.manifest?.revision}
      data-gallery-phase={activeArtifactGallery.phase}
      data-doctor-state={artifactGalleryDoctorState}
      data-doctor-attempt-id={artifactGalleryDoctorResult?.attempt?.attemptId}
    >
      <header className={styles.artifactGalleryHeading}>
        <div>
          <h3 id="artifact-gallery-title">{wt('gallery.heading')}</h3>
          <p id="artifact-gallery-description">{wt('gallery.description')}</p>
        </div>
        <code>{activeTarget}</code>
      </header>
      {activeArtifactGallery.phase === 'editing' ? (
        <p className={styles.artifactGalleryState} aria-live="polite">{wt('gallery.editing')}</p>
      ) : activeArtifactGallery.phase === 'out-of-scope' ? (
        <div className={styles.artifactGalleryState} aria-live="polite">
          <strong>{wt('gallery.outOfScope')}</strong>
          <span>{wt('gallery.outOfScopeHelp')}</span>
        </div>
      ) : activeArtifactGallery.phase === 'cancelled' ? (
        <div className={styles.artifactGalleryState} aria-live="polite">
          <span>{wt('gallery.cancelled')}</span>
          <button type="button" onClick={handlePrepareAgain}>{wt('gallery.prepareAgain')}</button>
        </div>
      ) : activeArtifactGallery.phase === 'failed' ? (
        <p className={styles.artifactGalleryState} aria-live="polite">{wt('gallery.failed')}</p>
      ) : artifactGalleryProjection ? (
        <>
          <details className={styles.artifactGalleryDisclosure}>
            <summary className={styles.artifactGallerySummary}>
              <span className={styles.artifactGallerySummaryCopy}>
                <strong>{wt('gallery.heading')}</strong>
                <span aria-live="polite">
                  {wt('gallery.summary', {
                    revision: artifactGalleryProjection.manifest.revision,
                    count: artifactGalleryProjection.entries.length,
                  })}
                </span>
              </span>
            <span data-target-status={artifactGalleryProjection.targetState?.status ?? 'pending'}>
              {artifactGalleryProjection.targetState?.status === 'ready'
                ? wt('gallery.status.compiled')
                : artifactGalleryProjection.targetState?.status === 'failed'
                  ? wt('gallery.status.failed')
                  : wt('gallery.status.compiling')}
            </span>
            </summary>
          {artifactGalleryProjection.entries.length > 0 ? (
            <div className={styles.artifactGalleryBody}>
              <div
                className={styles.artifactGalleryList}
                role="listbox"
                aria-label={wt('gallery.files')}
              >
                {artifactGalleryProjection.entries.map(({ entry, archivePath }, index) => {
                  const selected = selectedArtifact?.entry.artifactIdentity === entry.artifactIdentity
                  return (
                    <button
                      key={entry.artifactIdentity}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      data-artifact-identity={entry.artifactIdentity}
                      data-archive-path={archivePath}
                      data-media-type={entry.mediaType}
                      data-byte-length={entry.byteLength}
                      data-sha256={entry.sha256}
                      onClick={(event) => {
                        if (entry.artifactIdentity === selectedArtifact?.entry.artifactIdentity) return
                        beginArtifactGallerySelection(
                          'artifact',
                          activeTarget,
                          event.nativeEvent.timeStamp,
                          entry.artifactIdentity,
                        )
                        setSelectedArtifactIdentity(entry.artifactIdentity)
                      }}
                      onKeyDown={(event) => {
                        let nextIndex: number | undefined
                        if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
                          nextIndex = (index + 1) % artifactGalleryProjection.entries.length
                        } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
                          nextIndex = (index - 1 + artifactGalleryProjection.entries.length)
                            % artifactGalleryProjection.entries.length
                        } else if (event.key === 'Home') {
                          nextIndex = 0
                        } else if (event.key === 'End') {
                          nextIndex = artifactGalleryProjection.entries.length - 1
                        }
                        if (nextIndex === undefined) return
                        event.preventDefault()
                        const next = artifactGalleryProjection.entries[nextIndex]
                        beginArtifactGallerySelection(
                          'artifact',
                          activeTarget,
                          event.nativeEvent.timeStamp,
                          next.entry.artifactIdentity,
                        )
                        setSelectedArtifactIdentity(next.entry.artifactIdentity)
                        const options = event.currentTarget.parentElement
                          ?.querySelectorAll<HTMLButtonElement>('[role="option"]')
                        options?.[nextIndex]?.focus()
                      }}
                    >
                      <code>{archivePath}</code>
                      <span>{entry.mediaType} · {wt('downloadReview.bytes', { count: entry.byteLength })}</span>
                    </button>
                  )
                })}
              </div>
              <div className={styles.artifactGalleryDetails}>
                {selectedArtifact ? (
                  <>
                    <div className={styles.artifactGalleryVisual}>
                      {artifactPreview
                        && artifactPreview.attemptId === activeArtifactGallery.attempt?.attemptId
                        && artifactPreview.artifactIdentity === selectedArtifact.entry.artifactIdentity ? (
                          <img
                            src={artifactPreview.url}
                            alt={wt('gallery.previewAlt', { path: selectedArtifact.archivePath })}
                            onLoad={(event) => handleArtifactPreviewLoad(event, artifactPreview)}
                          />
                        ) : isBrowserDisplayableArtifact(selectedArtifact.entry) ? (
                          <span aria-live="polite">{wt('gallery.preparing')}</span>
                        ) : (
                          <span>{wt('gallery.noVisual')}</span>
                        )}
                    </div>
                    <dl>
                      <div>
                        <dt>{wt('downloadReview.path')}</dt>
                        <dd><code>{selectedArtifact.archivePath}</code></dd>
                      </div>
                      <div>
                        <dt>{wt('gallery.appearance')}</dt>
                        <dd>{wt(artifactGalleryAppearanceMessageIds[selectedArtifact.appearance])}</dd>
                      </div>
                      <div>
                        <dt>{wt('downloadReview.mediaType')}</dt>
                        <dd><code>{selectedArtifact.entry.mediaType}</code></dd>
                      </div>
                      <div>
                        <dt>{wt('downloadReview.byteCount')}</dt>
                        <dd>{wt('downloadReview.bytes', { count: selectedArtifact.entry.byteLength })}</dd>
                      </div>
                      <div>
                        <dt>{wt('downloadReview.sha256')}</dt>
                        <dd><code>{selectedArtifact.entry.sha256}</code></dd>
                      </div>
                    </dl>
                  </>
                ) : <p>{wt('gallery.noFiles')}</p>}
              </div>
            </div>
          ) : (
            <p className={styles.artifactGalleryState}>
              {artifactGalleryProjection.targetState?.status === 'failed'
                ? wt('gallery.failed')
                : wt('gallery.noFiles')}
            </p>
          )}
          <p className={styles.artifactGalleryDoctor}>
            {artifactGalleryDoctorState === 'prepared'
              ? wt('gallery.doctorPrepared')
              : artifactGalleryDoctorState === 'reviewing'
                ? wt('gallery.doctorReviewing')
                : artifactGalleryDoctorState === 'passed' || artifactGalleryDoctorState === 'passed-with-warnings'
                  ? wt('gallery.doctorPassed')
                  : artifactGalleryDoctorState === 'failed'
                    ? wt('gallery.doctorFailed')
                    : wt('gallery.doctorPending')}
          </p>
          </details>
        </>
      ) : (
        <p className={styles.artifactGalleryState} aria-live="polite">{wt('gallery.preparing')}</p>
      )}
      <p className={styles.artifactGalleryNote}>{wt('gallery.inspectionOnly')}</p>
    </section>
  ) : null
  const scenarioGalleryPanel = (
    <section
      className={styles.scenarioGallery}
      role="region"
      aria-labelledby="scenario-gallery-title"
      aria-describedby="scenario-gallery-description"
      data-workbench-section="scenarios"
    >
      <div className={styles.scenarioGalleryHeading}>
        <div>
          <h3 id="scenario-gallery-title">{wt('scenario.heading')}</h3>
          <p id="scenario-gallery-description">{wt('scenario.description')}</p>
        </div>
        <div className={styles.scenarioGalleryMeta}>
          <div className={styles.scenarioPlatformChips} role="group" aria-label={wt('targets.heading')}>
            {targets.map((target) => {
              const enabled = project?.enabledTargets.includes(target.id) ?? false
              return (
                <button
                  key={target.id}
                  type="button"
                  className={styles.scenarioPlatformChip}
                  data-enabled={enabled}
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
            <div className={styles.scenarioGroup} key={group.target} data-platform={group.target} data-enabled={enabled}>
              <div className={styles.scenarioGroupHeading}>
                <h4>{targetName}</h4>
                <span className={styles.scenarioGroupState} data-enabled={enabled}>
                  {enabled ? wt('downloadScope.included') : wt('downloadScope.excluded')}
                </span>
              </div>
              <div className={styles.scenarioOptions}>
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
      <div className={styles.scenarioAuthority} role="note">
        <span>{wt('scenario.selectionNote')}</span>
        {project && activeScenario ? (
          <code>
            {wt('scenario.fixtureBacked', { fixture: activeScenario.fixtureRef })} · {translateStoredWorkbenchMessage(displayLocale, activeScenario.authorityMessage)}
          </code>
        ) : null}
      </div>
    </section>
  )
  const previewPanel = (
    <div
      className={styles.previewPanel}
      data-workbench-section="preview"
      data-layers={layersAvailable && layersOpen ? 'open' : undefined}
      data-artifact-gallery={project ? 'visible' : undefined}
    >
      <div className={styles.previewHeading}>
        <div>
          <h2>{t('preview.heading')}</h2>
        </div>
        <div className={styles.previewMeta}>
          <span
            ref={previewContextRef}
            className={styles.previewContext}
            data-doctor-fix-destination="preview-context"
            tabIndex={-1}
          >
            {t('preview.context', {
              target: targets.find((target) => target.id === activeTarget)?.name ?? activeTarget,
              scope: displayTargetScopeLabel(activeScope),
              ...(project ? { scene: activeSceneName } : {}),
            })}
          </span>
          {project ? (
            <div className={styles.sceneSelector} role="radiogroup" aria-label={t('preview.scene.group')}>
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
      {layersAvailable && layersOpen && layersRecipe ? (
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
      ) : null}
      <div
        className={styles.stage}
        data-scene={project ? previewScene : undefined}
        data-compare={compareBaseline ? 'active' : undefined}
      >
        <p className={styles.stageSpecCaption} aria-hidden="true">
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
                    <div className={`${styles.previewComposition} ${styles.compareComposition} ${previewScene === 'home-screen' ? styles.previewCompositionHome : ''}`}>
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
          <div className={styles.stageColumn}>
            <div className={`${styles.previewComposition} ${previewScene === 'home-screen' ? styles.previewCompositionHome : ''}`}>
              {renderSceneFrame(canvasRef, t('preview.canvas'), `${previewScene}-scene`, true, calibrationLegend)}
            </div>
            <div className={styles.sizeLadder} aria-hidden="true">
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
          <div className={styles.emptyPreview} aria-hidden="true"><span /></div>
        )}
      </div>
      <p className={styles.previewNote}>
        {project ? (
          <>
            {previewScene === 'home-screen'
              ? t('preview.note.home')
              : t('preview.note.canvas')}
            {activeIosAppearance && !activeIosAppearanceNode?.enabled
              ? wt('preview.disabledIos', { scope: displayTargetScopeLabel(activeScope) })
              : t('preview.note.scope')}
          </>
        ) : t('preview.note.empty')}
      </p>
      {error?.surface === 'preview' ? <p id="preview-error" className={styles.error} role="alert">{displayWorkbenchCopy(error.message)}</p> : null}
    </div>
  )

  const downloadButton = (
    <button
      ref={downloadButtonRef}
      className={styles.download}
      type="button"
      disabled={
        !project
        || textDraftDirty
        || activeTextUnready
        || activeArtifactGallery?.phase === 'editing'
        || activeArtifactGallery?.phase === 'out-of-scope'
        || activeArtifactGallery?.phase === 'cancelled'
        || activeArtifactGallery?.phase === 'failed'
        || (activity !== 'export' && pwa.updatePolicy.state !== 'clear')
        || (busy && activity !== 'export')
      }
      aria-describedby={pwa.updatePolicy.state === 'clear' ? undefined : 'export-policy-message'}
      onClick={activity === 'export' ? handleCancelExport : handleDownload}
    >
      {activity === 'export' ? t('download.cancel') : t('download.action')}
    </button>
  )

  const extrasPanel = (
    <section className={styles.panel} role="region" aria-labelledby="extras-bundle-title">
      <div className={styles.panelHeading}>
        <div>
          <span className={styles.step}>Extras</span>
          <h2 id="extras-bundle-title">{wt('extras.heading')}</h2>
        </div>
        <span className={styles.fileState}>{wt('extras.separate')}</span>
      </div>
      <div className={styles.extrasBody}>
      <label htmlFor="extras-size-draft">{wt('extras.sizeLabel')}</label>
      <input
        id="extras-size-draft"
        className={styles.extrasInput}
        type="text"
        value={extrasSizeDraft}
        aria-describedby="extras-size-help"
        disabled={activeExtrasBundleState?.state === 'pending'}
        onChange={(event) => setExtrasSizeDraft(event.currentTarget.value)}
      />
      <p id="extras-size-help" className={styles.visuallyHidden}>{wt('extras.sizeHelp')}</p>
      <fieldset className={styles.extrasFormats} aria-describedby="extras-formats-help">
        <legend>{wt('extras.formatsLabel')}</legend>
        <label htmlFor="extras-format-png">
          <input
            id="extras-format-png"
            type="checkbox"
            checked={extrasPngEnabled}
            disabled={activeExtrasBundleState?.state === 'pending'}
            onChange={(event) => setExtrasPngEnabled(event.currentTarget.checked)}
          />
          {' '}{wt('extras.formatPng')}
        </label>
        <label htmlFor="extras-format-webp">
          <input
            id="extras-format-webp"
            type="checkbox"
            checked={extrasWebpEnabled}
            disabled={activeExtrasBundleState?.state === 'pending'}
            onChange={(event) => setExtrasWebpEnabled(event.currentTarget.checked)}
          />
          {' '}{wt('extras.formatWebp')}
        </label>
        <label htmlFor="extras-format-svg">
          <input
            id="extras-format-svg"
            type="checkbox"
            checked={extrasSvgEnabled}
            aria-describedby="extras-svg-help"
            disabled={activeExtrasBundleState?.state === 'pending'}
            onChange={(event) => setExtrasSvgEnabled(event.currentTarget.checked)}
          />
          {' '}{wt('extras.formatSvg')}
        </label>
      </fieldset>
      <p id="extras-svg-help" className={styles.visuallyHidden}>{wt('extras.svgHelp')}</p>
      <p id="extras-formats-help" className={styles.visuallyHidden}>{wt('extras.formatsHelp')}</p>
      <button
        ref={extrasGenerateButtonRef}
        className={styles.extrasGenerate}
        type="button"
        disabled={!project || (!extrasPngEnabled && !extrasWebpEnabled && !extrasSvgEnabled) || activeExtrasBundleState?.state === 'pending'}
        onClick={() => { void handleGenerateExtras() }}
      >
        {activeExtrasBundleState?.state === 'pending' ? wt('extras.generating') : wt('extras.generate')}
      </button>
      {activeExtrasBundleState?.state === 'pending' ? (
        <button
          className={styles.extrasGenerate}
          type="button"
          onClick={handleCancelExtras}
        >
          {wt('extras.cancel')}
        </button>
      ) : null}
      {activeExtrasBundleState?.state === 'pending' ? (
        <p className={styles.extrasPendingStatus} role="status">
          {extrasProgress
            ? wt('extras.progress', { completed: extrasProgress.completedAssets, total: extrasProgress.totalAssets })
            : null}
          <span className={styles.extrasHeartbeat} data-extras-heartbeat aria-hidden="true">{extrasHeartbeat}</span>
        </p>
      ) : null}
      {activeExtrasBundleState?.state === 'error' ? (
        <p role="alert">{displayWorkbenchCopy(activeExtrasBundleState.message)}</p>
      ) : null}
      {activeExtrasBundleState?.state === 'ready' ? (
        <div data-extras-bundle-identity={activeExtrasBundleState.bundle.inventory.identity}>
          <p aria-live="polite">
            {wt('extras.ready', {
              pngCount: activeExtrasBundleState.bundle.inventory.entries.filter((entry) => entry.format === 'png').length,
              webpCount: activeExtrasBundleState.bundle.inventory.entries.filter((entry) => entry.format === 'webp').length,
              svgCount: activeExtrasBundleState.bundle.inventory.entries.filter((entry) => entry.format === 'svg').length,
            })}
          </p>
          <p>
            {wt('extras.inventoryIdentity')} · <code>{activeExtrasBundleState.bundle.inventory.identity}</code>
          </p>
          <p>
            {wt('extras.projectIdentity')} · <code>{activeExtrasBundleState.bundle.inventory.projectIdentity}</code>
          </p>
          <ul aria-label={wt('extras.inventory')}>
            {activeExtrasBundleState.bundle.inventory.entries.map((entry) => (
              <li key={entry.path}>
                <code>{entry.path}</code>
                {' · '}
                <span>{entry.format === 'svg'
                  ? wt('extras.svgEntryFacts', {
                    width: entry.width,
                    height: entry.height,
                    count: entry.byteLength,
                  })
                  : wt('extras.entryFacts', {
                    width: entry.width,
                    height: entry.height,
                    count: entry.byteLength,
                  })}
                </span>
              </li>
            ))}
          </ul>
          <button className={styles.extrasGenerate} type="button" onClick={handleDownloadExtras}>{wt('extras.download')}</button>
        </div>
      ) : null}
      </div>
    </section>
  )

  const downloadScopeTargetNames = targets
    .filter(({ id }) => project?.enabledTargets.includes(id))
    .map(({ name }) => name)
    .join(' · ')
  const downloadScopePanel = downloadScopeOpen && project ? (
    <div
      className={styles.downloadScopeBackdrop}
      onClick={(event) => {
        if (event.target === event.currentTarget) handleCloseDownloadScope()
      }}
    >
      <section
        className={styles.downloadScope}
        role="dialog"
        aria-modal="true"
        aria-labelledby="download-scope-title"
        aria-describedby="download-scope-description"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            handleCloseDownloadScope()
            return
          }
          if (event.key !== 'Tab') return
          const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled)')]
          if (controls.length === 0) return
          const first = controls[0]
          const last = controls[controls.length - 1]
          const activeControl = controls.includes(document.activeElement as HTMLElement)
          if (event.shiftKey && (!activeControl || document.activeElement === first)) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && (!activeControl || document.activeElement === last)) {
            event.preventDefault()
            first.focus()
          }
        }}
      >
        <header className={styles.downloadScopeHeader}>
          <h2 id="download-scope-title" ref={downloadScopeHeadingRef} tabIndex={-1}>
            {wt('downloadScope.title')}
          </h2>
          <p id="download-scope-description">{wt('downloadScope.description')}</p>
        </header>
        <ul className={styles.downloadScopeTargets} aria-label={wt('targets.heading')}>
          {targets.map((target) => {
            const enabled = project.enabledTargets.includes(target.id)
            return (
              <li key={target.id} data-enabled={enabled}>
                <label>
                  <input
                    type="checkbox"
                    aria-label={wt('targets.includeLabel', { target: target.name })}
                    checked={enabled}
                    disabled={busy || (enabled && enabledSupportedTargets.length === 1)}
                    onChange={(event) => handleTargetEnabled(target.id, event.target.checked)}
                  />
                  <span>
                    <strong>{target.name}</strong>
                    <small>{target.detail}</small>
                  </span>
                  <em>{enabled ? wt('downloadScope.included') : wt('downloadScope.excluded')}</em>
                </label>
              </li>
            )
          })}
        </ul>
        <div className={styles.downloadScopeActions}>
          <button type="button" onClick={handleCloseDownloadScope}>{wt('downloadScope.cancel')}</button>
          <button
            type="button"
            className={styles.downloadScopeCompile}
            disabled={!downloadScopeTargetNames || busy}
            onClick={() => { void handleCompileDownload() }}
          >
            {wt('downloadScope.compile', { targets: downloadScopeTargetNames })}
          </button>
        </div>
      </section>
    </div>
  ) : null

  const downloadReviewPanel = activeDownloadReview && !activeWarningReview && downloadReviewProjection ? (
    <aside
      className={styles.downloadReview}
      role="dialog"
      aria-labelledby="download-review-title"
      data-attempt-id={activeDownloadReview.manifest.attemptId}
      data-manifest-identity={activeDownloadReview.manifest.identity}
      data-manifest-revision={activeDownloadReview.manifest.revision}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        handleCloseDownloadReview()
      }}
    >
      <header className={styles.downloadReviewHeader}>
        <div>
          <span>{wt('downloadReview.eyebrow')}</span>
          <h2 id="download-review-title" ref={downloadReviewHeadingRef} tabIndex={-1}>
            {wt('downloadReview.title')}
          </h2>
        </div>
        <button type="button" onClick={handleCloseDownloadReview} aria-label={wt('downloadReview.close')}>×</button>
      </header>
      <div className={styles.downloadReviewSummary}>
        <span>{wt('downloadReview.summary', {
          revision: activeDownloadReview.manifest.revision,
          count: downloadReviewProjection.totalEntryCount,
        })}</span>
        <strong aria-live="polite" data-review-phase={activeDownloadReview.phase}>
          {activeDownloadReview.phase === 'preparing'
            ? wt('downloadReview.preparing')
            : activeDownloadReview.phase === 'reviewing'
              ? wt('downloadReview.reviewing')
              : activeDownloadReview.phase === 'finalizing'
                ? wt('downloadReview.finalizing')
              : activeDownloadReview.phase === 'complete'
                ? wt('downloadReview.complete')
                : wt('downloadReview.failed')}
        </strong>
      </div>
      <div className={styles.downloadReviewBody}>
        <div
          ref={downloadReviewTreeRef}
          className={styles.downloadReviewTree}
          role="tree"
          aria-label={wt('downloadReview.files')}
          onKeyDown={(event) => {
            if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return
            const treeItems = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-review-tree-item]')]
            if (treeItems.length === 0) return
            const current = document.activeElement as HTMLElement
            const currentIndex = treeItems.indexOf(current)
            let next: HTMLElement | undefined
            if (event.key === 'ArrowRight') {
              next = treeItems.find((treeItem) => (
                treeItem.dataset.reviewTreeParent === current.dataset.reviewTreeItem
              ))
            } else if (event.key === 'ArrowLeft') {
              const parentId = current.dataset.reviewTreeParent
              next = parentId
                ? treeItems.find((treeItem) => treeItem.dataset.reviewTreeItem === parentId)
                : undefined
            } else {
              const nextIndex = event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? treeItems.length - 1
                  : event.key === 'ArrowDown'
                    ? Math.min(treeItems.length - 1, Math.max(0, currentIndex + 1))
                    : Math.max(0, currentIndex < 0 ? 0 : currentIndex - 1)
              next = treeItems[nextIndex]
            }
            if (!next) return
            event.preventDefault()
            handleDownloadReviewTreeFocus(
              next.dataset.reviewTreeItem ?? '',
              next.dataset.artifactIdentity,
            )
            next.focus()
          }}
        >
          {downloadReviewProjection.groups.map((group) => {
            const treeItemId = `group:${group.target}`
            const statusLabel = group.status === 'pending'
              ? wt('downloadReview.status.pending')
              : group.status === 'ready'
                ? wt('downloadReview.status.ready')
                : group.status === 'failed'
                  ? wt('downloadReview.status.failed')
                  : wt('downloadReview.status.manifest')
            return (
              <div
                className={styles.downloadReviewGroup}
                key={group.target}
                role="treeitem"
                aria-label={`${group.target} · ${statusLabel} · ${wt('downloadReview.targetCount', { count: group.entries.length })}`}
                aria-expanded={group.entries.length > 0 ? true : undefined}
                aria-level={1}
                tabIndex={downloadReviewTreeFocusId === treeItemId ? 0 : -1}
                data-review-tree-item={treeItemId}
                onFocus={(event) => {
                  if (event.target === event.currentTarget) handleDownloadReviewTreeFocus(treeItemId)
                }}
              >
                <div className={styles.downloadReviewGroupHeading}>
                  <code>{group.target}</code>
                  <span>{wt('downloadReview.targetCount', { count: group.entries.length })}</span>
                  <span data-target-status={group.status ?? 'manifest'}>{statusLabel}</span>
                </div>
                {group.failure ? (
                  <p>{wt('downloadReview.failure', group.failure)}</p>
                ) : null}
                <div role="group">
                  {group.entries.length === 0 ? (
                    <span className={styles.downloadReviewEmpty}>{wt('downloadReview.noFiles')}</span>
                  ) : group.entries.map(({ entry, archivePath }) => {
                    const selected = downloadReviewProjection.selected?.entry.artifactIdentity === entry.artifactIdentity
                    const entryTreeItemId = `entry:${entry.artifactIdentity}`
                    return (
                      <button
                        className={styles.downloadReviewEntry}
                        type="button"
                        role="treeitem"
                        aria-level={2}
                        aria-selected={selected}
                        tabIndex={downloadReviewTreeFocusId === entryTreeItemId ? 0 : -1}
                        key={entry.artifactIdentity}
                        data-review-tree-item={entryTreeItemId}
                        data-review-tree-parent={treeItemId}
                        data-download-entry=""
                        data-artifact-identity={entry.artifactIdentity}
                        data-archive-path={archivePath}
                        data-media-type={entry.mediaType}
                        data-byte-length={entry.byteLength}
                        data-sha256={entry.sha256}
                        onFocus={() => handleDownloadReviewTreeFocus(entryTreeItemId, entry.artifactIdentity)}
                        onClick={() => handleDownloadReviewTreeFocus(entryTreeItemId, entry.artifactIdentity)}
                      >
                        {archivePath}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
          {activeDownloadReview.phase === 'complete' ? (
            <div
              className={styles.downloadReviewDoctor}
              role="treeitem"
              aria-level={1}
              aria-disabled="true"
              tabIndex={downloadReviewTreeFocusId === 'doctor' ? 0 : -1}
              data-review-tree-item="doctor"
              data-doctor-envelope=""
              onFocus={() => handleDownloadReviewTreeFocus('doctor')}
            >
              {wt('downloadReview.doctorEnvelope')}
            </div>
          ) : null}
        </div>
        <section className={styles.downloadReviewDetails} aria-labelledby="download-review-details-title">
          <h3 id="download-review-details-title">{wt('downloadReview.details')}</h3>
          {downloadReviewProjection.selected ? (
            <dl>
              <div>
                <dt>{wt('downloadReview.path')}</dt>
                <dd><code>{downloadReviewProjection.selected.archivePath}</code></dd>
              </div>
              <div>
                <dt>{wt('downloadReview.mediaType')}</dt>
                <dd><code>{downloadReviewProjection.selected.entry.mediaType}</code></dd>
              </div>
              <div>
                <dt>{wt('downloadReview.byteCount')}</dt>
                <dd>{wt('downloadReview.bytes', { count: downloadReviewProjection.selected.entry.byteLength })}</dd>
              </div>
              <div>
                <dt>{wt('downloadReview.sha256')}</dt>
                <dd><code>{downloadReviewProjection.selected.entry.sha256}</code></dd>
              </div>
              <div>
                <dt>{wt('downloadReview.provenance')}</dt>
                <dd>
                  {downloadReviewProjection.selected.entry.provenanceRefs.length === 0
                    ? wt('downloadReview.none')
                    : (
                        <ul>
                          {downloadReviewProjection.selected.entry.provenanceRefs.map((reference, index) => (
                            <li key={`${reference.kind}:${reference.id}:${index}`}>
                              <code>{reference.kind} · {reference.id}{reference.version ? ` · ${reference.version}` : ''} · {reference.hash}{reference.sourceUrl ? ` · ${reference.sourceUrl}` : ''}</code>
                            </li>
                          ))}
                        </ul>
                      )}
                </dd>
              </div>
              <div>
                <dt>{wt('downloadReview.licenses')}</dt>
                <dd>
                  {downloadReviewProjection.selected.entry.licenseRefs.length === 0
                    ? wt('downloadReview.none')
                    : (
                        <ul>
                          {downloadReviewProjection.selected.entry.licenseRefs.map((reference, index) => (
                            <li key={`${reference.status}:${index}`}>
                              {reference.status === 'unavailable'
                                ? wt('downloadReview.licenseUnavailable')
                                : reference.status === 'declared'
                                  ? <code>{reference.name}</code>
                                  : (
                                      <>
                                        <code>{[reference.spdxId, reference.name, reference.url].filter(Boolean).join(' · ')}</code>
                                        {reference.text.status === 'included' ? (
                                          <>
                                            <br />
                                            <span>{wt('downloadReview.licenseText')} · </span>
                                            <code>{[
                                              reference.text.corpusId,
                                              reference.text.corpusVersion,
                                              reference.text.corpusHash,
                                              reference.text.textId,
                                              reference.text.archivePath,
                                              reference.text.textSha256,
                                            ].join(' · ')}</code>
                                          </>
                                        ) : null}
                                      </>
                                    )}
                            </li>
                          ))}
                        </ul>
                      )}
                </dd>
              </div>
            </dl>
          ) : <p>{wt('downloadReview.select')}</p>}
        </section>
      </div>
      {activeDownloadReview.phase === 'reviewing' && downloadReviewProjection.isComplete ? (
        <div className={styles.downloadReviewActions}>
          <p>{wt('downloadReview.confirmHelp')}</p>
          <button type="button" onClick={handleConfirmDownloadReview}>
            {wt('downloadReview.confirm')}
          </button>
        </div>
      ) : null}
      <p className={styles.downloadReviewNote}>{wt('downloadReview.immutable')}</p>
    </aside>
  ) : null

  const helpPanel = helpOpen ? (
    <div
      className={styles.commandHelpBackdrop}
      onClick={(event) => {
        if (event.target === event.currentTarget) closeWorkbenchHelp()
      }}
    >
      <section
        className={styles.commandHelp}
        role="dialog"
        aria-modal="true"
        aria-labelledby="command-help-title"
        aria-describedby="command-help-description"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            closeWorkbenchHelp()
          }
          if (event.key === 'Tab') {
            event.preventDefault()
            helpCloseButtonRef.current?.focus({ preventScroll: true })
          }
        }}
      >
        <header className={styles.commandHelpHeader}>
          <div>
            <h2 id="command-help-title">{wt('commands.help.title')}</h2>
            <p id="command-help-description">{wt('commands.help.description')}</p>
          </div>
          <button
            ref={helpCloseButtonRef}
            type="button"
            aria-label={wt('commands.help.close')}
            onClick={closeWorkbenchHelp}
          >
            ×
          </button>
        </header>
        <ul className={styles.commandHelpList}>
          {workbenchCommandIds.map((commandId) => {
            const shortcut = workbenchCommandRegistry[commandId].shortcut
            return (
              <li key={commandId}>
                <span>{wt(workbenchCommandMessageIds[commandId])}</span>
                <kbd>{shortcut
                  ? workbenchShortcutLabel(shortcut, workbenchPlatform)
                  : wt('commands.shortcut.unassigned')}</kbd>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  ) : null

  const doctorPresentation = !project
    ? { indicator: styles.doctorIdle, label: t('doctor.waiting') }
    : doctorState === 'validating'
      ? { indicator: styles.doctorIdle, label: t('doctor.validating') }
      : doctorState === 'reviewing'
        ? { indicator: styles.doctorWarning, label: t('doctor.reviewing') }
        : doctorState === 'passed'
          ? { indicator: styles.doctorReady, label: t('doctor.passed') }
          : doctorState === 'passed-with-warnings'
            ? { indicator: styles.doctorWarning, label: t('doctor.passedWarnings') }
            : doctorState === 'failed'
              ? {
                  indicator: styles.doctorError,
                  label: t('doctor.failed', { phase: activeDoctorResult?.phase ?? 'validate' }),
                }
              : { indicator: styles.doctorIdle, label: t('doctor.ready') }

  const doctorIssueCounts = {
    error: doctorIssues.filter((issue) => issue.severity === 'error').length,
    warning: doctorIssues.filter((issue) => issue.severity === 'warning').length,
    info: doctorIssues.filter((issue) => issue.severity === 'info').length,
  }
  const doctorIssueTargets: readonly Readonly<{ id: DoctorIssue['target']; label: string }>[] = [
    ...targets.map((target) => ({ id: target.id, label: target.name })),
    { id: 'export', label: wt('doctor.exportGroup') },
  ]
  const doctorIssueGroups = doctorIssueTargets.flatMap(({ id, label }) => {
    const issues = doctorIssues.filter((issue) => issue.target === id)
    if (issues.length === 0) return []
    return [{ target: id, label, issues }]
  })
  const doctorRequiresDetails = error?.surface === 'doctor'
    || doctorState === 'reviewing'
    || doctorState === 'passed-with-warnings'
    || doctorState === 'failed'
  const doctorDetailsVisible = singleColumnLayout || doctorExpanded || doctorRequiresDetails
  const [preflightDetailsVisible, setPreflightDetailsVisible] = useState(false)

  const currentLivePreflight = livePreflightState?.project === project
    ? livePreflightState
    : undefined
  const livePreflightDotClass = currentLivePreflight?.state === 'rejected'
    ? styles.doctorError
    : currentLivePreflight?.state === 'ready' && currentLivePreflight.snapshot.issues.length > 0
      ? styles.doctorWarning
      : styles.doctorIdle
  const livePreflightPanel = project ? (
    <section
      className={`${styles.doctorPanel} ${styles.livePreflightPanel}`}
      role="region"
      aria-labelledby="live-preflight-title"
    >
      <div className={styles.doctorSummary}>
        <span
          className={currentLivePreflight?.state === 'rejected'
            ? styles.doctorError
            : currentLivePreflight?.state === 'ready' && currentLivePreflight.snapshot.issues.length > 0
              ? styles.doctorWarning
              : styles.doctorIdle}
          aria-hidden="true"
        />
        <div className={styles.doctorSummaryCopy}>
          <h2 id="live-preflight-title">{wt('livePreflight.heading')}</h2>
          <span>{wt('livePreflight.boundary')}</span>
        </div>
        <button
          className={styles.doctorDisclosure}
          type="button"
          aria-expanded={preflightDetailsVisible}
          aria-controls="live-preflight-details"
          onClick={() => setPreflightDetailsVisible((visible) => !visible)}
        >
          {preflightDetailsVisible ? t('doctor.details.open') : t('doctor.details.show')}
        </button>
      </div>
      {currentLivePreflight?.state === 'ready' ? (
        currentLivePreflight.snapshot.issues.length > 0 ? (
          <ul className={styles.doctorIssues} aria-live="polite">
            {currentLivePreflight.snapshot.issues.map((issue) => {
              const issuePresentation = translateDoctorIssue(displayLocale, issue)
              return (
                <li
                  className={styles.doctorIssue}
                  data-severity={issue.severity}
                  key={issue.issueId}
                >
                  <div className={styles.doctorIssueHeader}>
                    <span>{issue.severity}</span>
                    <code>{issue.target} · {issue.ruleId}</code>
                  </div>
                  <strong className={styles.doctorIssueTitle}>{issuePresentation.title}</strong>
                  <p>{issuePresentation.summary}</p>
                  <p><b>{t('doctor.issue.nextAction')}</b> · {issuePresentation.nextAction}</p>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className={styles.doctorIntent} aria-live="polite">{wt('livePreflight.noIssues')}</p>
        )
      ) : currentLivePreflight?.state === 'rejected' ? (
        <p className={styles.error} role="alert">{wt('livePreflight.rejected')}</p>
      ) : (
        <p className={styles.doctorIntent} aria-live="polite">
          {wt('livePreflight.pending')}
        </p>
      )}
      <div id="live-preflight-details" className={styles.doctorDetails} hidden={!preflightDetailsVisible}>
        {currentLivePreflight?.state === 'ready' ? (
          <p className={styles.doctorIntent} aria-live="polite">
            {wt('livePreflight.ready', { identity: currentLivePreflight.snapshot.projectIdentity })}
          </p>
        ) : null}
      </div>
    </section>
  ) : null

  const doctorPanel = (
    <section className={styles.doctorPanel} data-workbench-section="doctor" aria-labelledby="icon-doctor-title">
      <div className={styles.doctorSummary}>
        <span className={doctorPresentation.indicator} aria-hidden="true" />
        <div className={styles.doctorSummaryCopy}>
          <h2 ref={doctorHeadingRef} id="icon-doctor-title" tabIndex={-1}>{t('doctor.heading')}</h2>
          <span>{doctorPresentation.label}</span>
        </div>
        {!singleColumnLayout ? (
          <button
            className={styles.doctorDisclosure}
            type="button"
            aria-expanded={doctorDetailsVisible}
            aria-controls="doctor-details"
            disabled={doctorDetailsVisible}
            onClick={(event) => dispatchWorkbenchCommand(
              { id: 'doctor.open' },
              'visible',
              event.currentTarget,
            )}
          >
            {doctorDetailsVisible
              ? t('doctor.details.open')
              : t('doctor.details.show')}
          </button>
        ) : null}
      </div>
      {doctorDetailsVisible ? (
        <div id="doctor-details" className={styles.doctorDetails}>
          {error?.surface === 'doctor' ? <p id="doctor-error" className={styles.error} role="alert">{displayWorkbenchCopy(error.message)}</p> : null}
          <p className={styles.atomicNote}>{t('doctor.atomicNote')}</p>
          {project ? (
            <div className={styles.doctorIntents}>
              <p className={styles.doctorIntent}>
                {t('doctor.intent.effect', {
                  effect: foregroundEffectDefinition(sharedForegroundEffect).label,
                  monochrome: sharedForegroundEffect === 'none' ? 'none' : 'excluded',
                })}
              </p>
              <p className={styles.doctorIntent}>
                {project.source.kind === 'text'
                  ? wt('doctor.sourceText', { text: project.source.intent.text, font: sourceFontName(project.source.intent.font.id), version: project.source.intent.font.version, spacing: project.source.intent.letterSpacing })
                  : project.source.kind === 'catalog'
                    ? wt('doctor.sourceCatalog', {
                        provider: project.source.intent.provider,
                        collection: project.source.provenance.collectionName,
                        icon: project.source.intent.iconId,
                        license: displayCatalogLicenseLabel(project.source.provenance.license),
                        brand: project.source.provenance.brand,
                      })
                  : project.sourceOrigin.kind === 'sample'
                    ? t('doctor.intent.sample', {
                        sampleName: project.sourceOrigin.sampleName,
                        license: project.sourceOrigin.license,
                      })
                    : wt('doctor.sourceUpload')}
              </p>
              {textDraftDirty ? <p className={styles.doctorIntent}>{wt('doctor.textDraft')}</p> : null}
            </div>
          ) : null}
          {doctorState !== 'unvalidated' ? (
            <div className={styles.doctorResults}>
          <div className={styles.doctorCounts} aria-label={t('doctor.counts')}>
            <span data-severity="error">{t('doctor.count.error')} <strong>{doctorIssueCounts.error}</strong></span>
            <span data-severity="warning">{t('doctor.count.warning')} <strong>{doctorIssueCounts.warning}</strong></span>
            <span data-severity="info">{t('doctor.count.info')} <strong>{doctorIssueCounts.info}</strong></span>
          </div>
          {doctorIssues.length > 0 ? (
            <div className={styles.doctorIssueGroups} aria-label={t('doctor.issue.groups')}>
              {doctorIssueGroups.map((group) => (
                <section
                  className={styles.doctorIssueGroup}
                  aria-label={t('doctor.issue.group', { target: group.label })}
                  key={group.target}
                >
                  <h3>{group.label}</h3>
                  <ul className={styles.doctorIssues}>
                    {group.issues.map((issue) => {
                      const confirmationKey = issue.confirmation?.key
                      const reviewed = Boolean(
                        issue.confirmation?.acknowledged
                        || (confirmationKey && activeWarningReview?.reviewedConfirmationKeys.includes(confirmationKey)),
                      )
                      const canReview = issue.severity === 'warning'
                        && Boolean(activeWarningReview)
                        && Boolean(confirmationKey)
                      const fixDestination = doctorFixDestination(issue)
                      const issuePresentation = translateDoctorIssue(displayLocale, issue)
                      const issueTitle = displayLocale === 'en' ? issue.title : issuePresentation.title
                      return (
                        <li
                          ref={(node) => { doctorIssueRefs.current[issue.issueId] = node }}
                          className={styles.doctorIssue}
                          data-doctor-issue={issue.issueId}
                          data-severity={issue.severity}
                          key={issue.issueId}
                          tabIndex={-1}
                        >
                          <div className={styles.doctorIssueHeader}>
                            <span>{issue.severity}</span>
                            <code>{issue.target} · {issue.ruleId}</code>
                          </div>
                          <strong className={styles.doctorIssueTitle}>{issueTitle}</strong>
                          <p>{issuePresentation.summary}</p>
                          <p><b>{t('doctor.issue.nextAction')}</b> · {issuePresentation.nextAction}</p>
                          {issue.appliesTo.length > 0 ? (
                            <p className={styles.doctorIssueMeta}><b>{t('doctor.issue.appliesTo')}</b> · {issue.appliesTo.join(', ')}</p>
                          ) : null}
                          {issue.affectedArtifacts.length > 0 ? (
                            <p className={styles.doctorIssueMeta}>
                              <b>{t('doctor.issue.affectedArtifacts')}</b> · {issue.affectedArtifacts
                                .map((artifact) => `${artifact.artifactId} (${artifact.path})`)
                                .join(', ')}
                            </p>
                          ) : null}
                          {issue.sourceDetails.length > 0 ? (
                            <p className={styles.doctorIssueMeta}>
                              <b>{t('doctor.issue.sources')}</b> · {issue.sourceDetails
                                .map((source) => `${source.title} · ${source.locator} · ${source.documentVersion}`)
                                .join(', ')}
                            </p>
                          ) : null}
                          {canReview ? (
                            <button
                              className={styles.reviewWarning}
                              type="button"
                              aria-label={wt('doctor.reviewedLabel', {
                                state: reviewed ? wt('doctor.reviewedWarning') : wt('doctor.reviewWarning'),
                                title: issueTitle,
                              })}
                              disabled={reviewed}
                              onClick={() => { if (confirmationKey) handleReviewWarning(confirmationKey) }}
                            >
                              {reviewed ? wt('doctor.reviewed') : wt('doctor.reviewWarning')}
                            </button>
                          ) : null}
                          {fixDestination ? (
                            <button
                              className={styles.doctorFix}
                              type="button"
                              aria-label={wt('doctor.fixLabel', {
                                title: issueTitle,
                              })}
                              disabled={activity !== undefined && activity !== 'export'}
                              onClick={() => handleDoctorFix(issue)}
                            >
                              {wt('doctor.fix')}
                            </button>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))}
            </div>
          ) : null}
          {activeWarningReview ? (
            <div className={styles.warningReviewActions} role="group" aria-label={wt('doctor.reviewActions')}>
              <span>
                {wt('doctor.reviewCount', { reviewed: activeWarningReview.reviewedConfirmationKeys.length, total: activeWarningReview.warnings.length })}
              </span>
              <button type="button" disabled={!warningReviewReady} onClick={handleContinueWarningReview}>
                {wt('doctor.continue')}
              </button>
            </div>
          ) : null}
          {doctorIssues.length > 0 ? (
            <button className={styles.copyDiagnostics} type="button" onClick={() => void handleCopyDiagnostics()}>
              {t('doctor.copy')}
            </button>
          ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
      <p className={styles.status} role="status" aria-live="polite">
        {typeof status === 'string'
          ? status
          : 'kind' in status
            ? translateStoredWorkbenchMessage(displayLocale, status)
            : translateLocalizedMessage(displayLocale, status)}
      </p>
    </section>
  )

  const publicInformation = (
    <footer className={styles.publicFooter} aria-label={wt('footer.label')} role="contentinfo">
      <nav aria-label={wt('footer.links')}>
        <a href="/privacy.html">{wt('footer.privacy')}</a>
        <a href="/notices.html">{wt('footer.notices')}</a>
        <a href="/sources.html">{wt('footer.sources')}</a>
        <a href="/integration.html">{wt('footer.integration')}</a>
      </nav>
    </footer>
  )

  return (
    <div className={styles.shell}>
      <header className={styles.appBar}>
        <span className={styles.brand}>Icon</span>
        <h1 id="workbench-title" className={styles.visuallyHidden}>{t('workbench.title')}</h1>
        <span className={styles.phase} aria-live="polite">
          {pwa.offline
            ? wt('workbench.offline')
            : pwa.offlineReady && !pwa.registrationFailed
              ? wt('workbench.offlineReady')
              : t('workbench.online')}
        </span>
          <div className={styles.appActions} aria-label={t('workbench.actions')}>
          {projectActions}
          {activeDownloadReview ? (
            <button
              className={styles.toolbarButton}
              type="button"
              onClick={(event) => dispatchWorkbenchCommand(
                { id: 'download-review.open' },
                'visible',
                event.currentTarget,
              )}
            >
              {wt('commands.downloadReview.open')}
            </button>
          ) : null}
          <button
            className={styles.commandPaletteButton}
            type="button"
            disabled={helpOpen || downloadScopeOpen || Boolean(activeDownloadReview)}
            onClick={(event) => dispatchWorkbenchCommand({ id: 'help.open' }, 'visible', event.currentTarget)}
          >
            <kbd aria-hidden="true">⌘K</kbd>
            <span className={styles.visuallyHidden}>{wt('commands.help.open')}</span>
          </button>
          <button
            className={styles.toolbarButton}
            type="button"
            onClick={(event) => dispatchWorkbenchCommand({ id: 'history.undo' }, 'visible', event.currentTarget)}
            disabled={busy || Boolean(history?.gestureStart) || !history?.past.length}
          >
            {t('history.undo')}
          </button>
          <button
            className={styles.toolbarButton}
            type="button"
            onClick={(event) => dispatchWorkbenchCommand({ id: 'history.redo' }, 'visible', event.currentTarget)}
            disabled={busy || Boolean(history?.gestureStart) || !history?.future.length}
          >
            {t('history.redo')}
          </button>
          <div className={styles.commandSeg} role="group" aria-label={wt('appearance.control.label')}>
            {(['system', 'light', 'dark'] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={appearancePreference === option}
                onClick={() => {
                  if (option === 'system') {
                    setSystemAppearance(readSystemAppearance())
                  }
                  setAppearancePreference(option)
                }}
              >
                {wt(option === 'system' ? 'appearance.system' : option === 'light' ? 'appearance.light' : 'appearance.dark')}
              </button>
            ))}
          </div>
          <div className={styles.commandSeg} role="group" aria-label={t('locale.control.label')}>
            {displayLocaleOptions.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={displayLocale === option.id}
                onClick={() => setDisplayLocale(option.id)}
              >
                {option.id === 'en' ? 'EN' : '中文'}
              </button>
            ))}
          </div>
          {singleColumnLayout ? null : downloadButton}
          <button
            ref={helpButtonRef}
            className={styles.toolbarButton}
            type="button"
            aria-label={wt('commands.help.title')}
            disabled={helpOpen || downloadScopeOpen || Boolean(activeDownloadReview)}
            onClick={(event) => dispatchWorkbenchCommand({ id: 'help.open' }, 'visible', event.currentTarget)}
          >
            ?
          </button>
        </div>
      </header>

      {systemNotice}

      <main className={styles.workspace}>
        {singleColumnLayout ? (
          <section className={styles.mobileWorkbench} aria-labelledby="workbench-title">
            {readOnlyNotice}
            <section className={styles.previewRail} aria-label={t('preview.heading')}>
              {previewPanel}
              {livePreflightPanel}
              {doctorPanel}
              {artifactGalleryPanel}
            </section>
            <aside className={styles.scenarioRail} aria-label={wt('workbench.scenarioRegion')}>
              {scenarioGalleryPanel}
            </aside>
            <details
              className={styles.mobileSettingsDrawer}
              open={mobileSettingsOpen}
              onToggle={(event) => setMobileSettingsOpen(event.currentTarget.open)}
            >
              <summary
                onClick={(event) => {
                  // Controlled drawer: commit the toggle synchronously in the click task.
                  // The native summary toggle dispatches its toggle event asynchronously,
                  // which a recovery remount can outrun on slower engines, losing the open.
                  event.preventDefault()
                  setMobileSettingsOpen((open) => !open)
                }}
              >{wt('workbench.settingsRegion')}</summary>
              <aside className={styles.settingsRail} aria-label={wt('workbench.settingsRegion')}>
                {sourcePanel}
                {foregroundPanel}
                {backgroundPanel}
                {targetPanel}
                {extrasPanel}
                {publicInformation}
              </aside>
            </details>
            <div className={styles.mobileDownloadRail} aria-label={t('workbench.exportActions')}>
              {downloadButton}
            </div>
          </section>
        ) : (
          <>
            <aside className={styles.settingsRail} aria-label={wt('workbench.settingsRegion')}>
              {readOnlyNotice}
              {sourcePanel}
              {foregroundPanel}
              {backgroundPanel}
              {targetPanel}
              {extrasPanel}
              {publicInformation}
            </aside>
            <section className={styles.previewRail} aria-label={t('preview.heading')}>
              {previewPanel}
              {scenarioGalleryPanel}
            </section>
            <aside
              className={`${styles.inspectorDrawer} ${inspectorOpen ? '' : styles.inspectorCollapsed}`}
              aria-label={wt('workbench.inspectorRegion')}
            >
              {inspectorOpen ? (
                <>
                  <div className={styles.inspectorHead}>
                    <h2>{wt('workbench.inspector')}</h2>
                    <button
                      type="button"
                      className={styles.inspectorToggle}
                      aria-label={wt('workbench.collapse')}
                      onClick={() => setInspectorOpen(false)}
                    >
                      »
                    </button>
                  </div>
                  {livePreflightPanel}
                  {doctorPanel}
                  {artifactGalleryPanel}
                </>
              ) : (
                <div className={styles.inspectorMini}>
                  {[
                    { key: 'preflight', label: wt('livePreflight.heading'), dot: livePreflightDotClass },
                    { key: 'doctor', label: t('doctor.heading'), dot: doctorPresentation.indicator },
                    { key: 'artifacts', label: wt('gallery.heading'), dot: styles.doctorIdle },
                  ].map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      className={styles.inspectorMiniTab}
                      aria-label={tab.label}
                      title={tab.label}
                      onClick={() => setInspectorOpen(true)}
                    >
                      <span className={`${styles.inspectorMiniDot} ${tab.dot}`} aria-hidden="true" />
                      <span className={styles.inspectorMiniLabel}>{tab.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </aside>
          </>
        )}
      </main>
      {downloadScopePanel}
      {downloadReviewPanel}
      {helpPanel}
    </div>
  )
}
