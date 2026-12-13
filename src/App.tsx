import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import styles from './App.module.css'
import { exportService } from './export/export-project'
import { createExtrasService } from './export/extras-service'
import { createLivePreflightSnapshot } from './diagnostics/live-preflight'
import type { Color, ForegroundRecipe, ProjectDocument, Target } from './model/types'
import {
  type ReadOnlyProjectOpenResult,
} from './project-file/icon-project'
import { browserProjectShareAdapter } from './project-file/browser-project-share'
import { type ProjectShareAdapter } from './project-file/project-share'
import { recoveryService } from './recovery/recovery'
import {
  endProjectGesture,
  sameProjectDocument,
  type ProjectHistory,
} from './history/project-history'
import { type RecipePreset } from './recipe-presets/catalog'
import { diffRecipePreset } from './recipe-presets/recipe-presets'
import { sourceTextCompiler } from './source-text/compiler'
import { useTextDraft } from './source-text/use-text-draft'
import { usePwaRuntime, type PwaRuntime } from './pwa/runtime'
import {
  performanceMetricNames,
  recordPerformanceMeasure,
} from './performance/metrics'
import {
  createSourceIconsService,
  sourceIconResultFromCatalogSource,
  type SourceIconResult,
} from './source-icons/service'
import { offlineSourceIconRegistry } from './source-icons/registry'
import { openSourceIconRegistry } from './source-icons/open-source-registry'
import { createCompositeSourceIconRegistry } from './source-icons/composite-registry'
import { iconifySourceIconRegistry } from './source-icons/iconify-registry'
import { compileCatalogSource } from './source-icons/compiler'
import {
  createTranslator,
  localizedMessage,
} from './presentation/display-locale'
import {
  createWorkbenchTranslator,
  workbenchMessage,
} from './presentation/workbench-messages'
import { projectDownloadReview } from './presentation/download-review'
import { isBrowserDisplayableArtifact, projectArtifactGallery, type ArtifactGalleryProjection } from './presentation/artifact-gallery'
import { useArtifactPreview } from './presentation/use-artifact-preview'
import { reconcileDownloadReviewTreeItemId, type DoctorState } from './presentation/delivery-lifecycle'
import type { ScenarioGalleryId } from './presentation/scenario-gallery'
import {
  type WorkbenchCommand,
  resolveWorkbenchShortcut,
} from './workbench/command-registry'
import { isEditableControl } from './import/source-transfer'
import type { TargetScope } from './workbench/target-recipe-editor'
import {
  type ResponsiveFocusTarget,
  revealInClosedDetails,
  revealInClosedSheet,
  workbenchSheetRevealEvent,
  captureResponsiveFocusTarget,
  restoreResponsiveFocusTarget,
  useSingleColumnLayout,
  useCompareLayout,
} from './workbench/app/responsive-layout'
import {
  colorHex,
  alphaPercentage,
} from './workbench/app/format'
import type { RecipeNumericSharedProps } from './workbench/app/RecipeNumericInput'
import {
  type RecipeNumericDraft,
} from './workbench/app/recipe-numeric'
import { targetRecipeEditor } from './workbench/app/platform-fixtures'
import { scenarioGalleryScenarios } from './workbench/app/scenario-catalog'
import type { BackgroundColorField, BackgroundDraft, BackgroundFieldError, WorkbenchActivity, WorkbenchCopy, WorkbenchError, WorkbenchStatus } from './workbench/app/workbench-types'
import { PublicFooter } from './workbench/app/PublicFooter'
import { LivePreflightPanel } from './workbench/app/LivePreflightPanel'
import { DownloadReviewPanel } from './workbench/app/DownloadReviewPanel'
import { ScenarioGalleryPanel } from './workbench/app/ScenarioGalleryPanel'
import { ArtifactGalleryPanel } from './workbench/app/ArtifactGalleryPanel'
import { WorkbenchHelpDialog } from './workbench/app/WorkbenchHelpDialog'
import { ProjectFileMenu } from './workbench/app/ProjectFileMenu'
import { ReadOnlyProjectNotice } from './workbench/app/ReadOnlyProjectNotice'
import { ExtrasPanel } from './workbench/app/ExtrasPanel'
import type { DoctorFixControl } from './workbench/app/doctor-fix'
import { DoctorPanel } from './workbench/app/DoctorPanel'
import { TargetPanel } from './workbench/app/TargetPanel'
import { ForegroundPanel } from './workbench/app/ForegroundPanel'
import { BackgroundPanel } from './workbench/app/BackgroundPanel'
import {
  type SourceView,
  type CatalogCategory,
  type CatalogSearchState,
} from './workbench/app/source-catalog'
import { SourceIconsTab } from './workbench/app/SourceIconsTab'
import { SourceImageTab } from './workbench/app/SourceImageTab'
import { SourceTextTab } from './workbench/app/SourceTextTab'
import { previewScenes, type PreviewScene } from './workbench/app/preview-scenes'
import { PreviewHeading } from './workbench/app/PreviewHeading'
import { LayersPanel } from './workbench/app/LayersPanel'
import { PreviewStage } from './workbench/app/PreviewStage'
import type { PendingDoctorFix, PendingArtifactGallerySelection } from './workbench/app/pending-state'
import { useDoctorFix } from './workbench/app/use-doctor-fix'
import { useSourceImport } from './workbench/app/use-source-import'
import { useDownloadActions } from './workbench/app/use-download-actions'
import {
  targets,
  currentWorkbenchPlatform,
  enabledSupportedTargetsFor,
  createTargetRefRecord,
  defaultSourceFontId,
  defaultSourceTextSpacing,
  defaultTargetScopes,
  hasProjectGestureChange,
} from './workbench/app/app-defaults'
import { useProjectFileActions } from './workbench/app/use-project-file-actions'
import { useRecipeEditing } from './workbench/app/use-recipe-editing'
import { useBackgroundEditing } from './workbench/app/use-background-editing'
import { useTargetControls } from './workbench/app/use-target-controls'
import { useWorkbenchCommands } from './workbench/app/use-workbench-commands'
import { useWorkbenchNavigation } from './workbench/app/use-workbench-navigation'
import { SystemNotice } from './workbench/app/SystemNotice'
import { SourcePanel } from './workbench/app/SourcePanel'
import { useFontCache } from './workbench/app/use-font-cache'
import { useDisplayPreferences } from './workbench/app/use-display-preferences'
import { useExtrasState } from './workbench/app/use-extras-state'
import { useRecoveryPersistence } from './workbench/app/use-recovery-persistence'
import { usePreviewCanvasRender } from './workbench/app/use-preview-canvas-render'
import { useDoctorFixProgress } from './workbench/app/use-doctor-fix-progress'
import { useArtifactGallerySelectionTiming } from './workbench/app/use-artifact-gallery-selection-timing'
import { useCatalogBrowsing } from './workbench/app/use-catalog-browsing'
import { WorkbenchHeader } from './workbench/app/WorkbenchHeader'
import { CommandPalette, type CommandPaletteItem } from './workbench/app/CommandPalette'
import { useCanvasManipulation } from './workbench/app/use-canvas-manipulation'
import { WorkbenchStatusLine } from './workbench/app/DoctorPanel'
import { SceneFrame } from './workbench/app/SceneFrame'
import { CalibrationLegend } from './workbench/app/CalibrationLegend'
import { deriveDoctorPresentation } from './workbench/app/doctor-presentation'
import { useLivePreflight } from './workbench/app/use-live-preflight'
import { createWorkbenchDisplay } from './workbench/app/workbench-display'
import { useWorkbenchDelivery } from './workbench/app/use-workbench-delivery'

const defaultSourceIconRegistry = createCompositeSourceIconRegistry({
  offlineCore: offlineSourceIconRegistry,
  openSource: openSourceIconRegistry,
  iconify: iconifySourceIconRegistry,
})
const defaultSourceIconsService = createSourceIconsService({
  registry: defaultSourceIconRegistry,
  resolver: compileCatalogSource,
})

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

type WorkbenchSheet = 'source' | 'foreground' | 'background' | 'targets' | 'extras'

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

  const {
    appearancePreference,
    displayLocale,
    setAppearancePreference,
    setDisplayLocale,
    setSystemAppearance,
  } = useDisplayPreferences()

  const historyRef = useRef<ProjectHistory | undefined>(undefined)
  const [savedProject, setSavedProject] = useState<ProjectDocument>()
  const [readOnlyProject, setReadOnlyProject] = useState<ReadOnlyProjectOpenResult>()
  const [sourceView, setSourceView] = useState<SourceView>('image')
  const [catalogCategory, setCatalogCategory] = useState<CatalogCategory>('all')
  const [catalogQuery, setCatalogQuery] = useState('')
  const [catalogSearch, setCatalogSearch] = useState<CatalogSearchState>({ state: 'idle' })
  const sourceFileInputRef = useRef<HTMLInputElement>(null)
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
  const { cachedFontIds, fontCacheChecked, refreshFontCacheState } = useFontCache({ pwa })
  const [textDraftLifecycle, textDraftSnapshot] = useTextDraft(history?.present, {
    compiler: textCompiler,
    defaults: { fontId: defaultSourceFontId, letterSpacing: defaultSourceTextSpacing },
    onCompiled: () => { if (pwa.offline) void refreshFontCacheState() },
  })
  const { text: textDraft, fontId: textFontId, letterSpacing: textSpacingDraft,
    composing: textCompositionActive, compilation: textCompilation, dirty: textDraftDirty } = textDraftSnapshot
  const [sourceImporting, setSourceImporting] = useState(false)
  const [sourceDragActive, setSourceDragActive] = useState(false)

  const [recoverySaveRevision, setRecoverySaveRevision] = useState(0)
  const [error, setError] = useState<WorkbenchError>()
  const [updateError, setUpdateError] = useState<WorkbenchCopy>()
  const [backgroundDraft, setBackgroundDraft] = useState<BackgroundDraft>()
  const [backgroundError, setBackgroundError] = useState<BackgroundFieldError>()
  const [backgroundImageError, setBackgroundImageError] = useState<WorkbenchCopy>()
  const [recipeNumericDraft, setRecipeNumericDraft] = useState<RecipeNumericDraft>()
  const [selectedRecipePreset, setSelectedRecipePreset] = useState<RecipePreset>()
  const [recipePresetLoading, setRecipePresetLoading] = useState(false)
  const [status, setStatus] = useState<WorkbenchStatus>(() => localizedMessage('status.chooseSource'))
  const [otherActivity, setActivity] = useState<WorkbenchActivity>()
  const [doctorExpanded, setDoctorExpanded] = useState(false)
  const [shareReturnFocusRevision, setShareReturnFocusRevision] = useState(0)
  const [selectedArtifactIdentity, setSelectedArtifactIdentity] = useState<string>()
  const [doctorFixRevision, setDoctorFixRevision] = useState(0)
  const [activeTarget, setActiveTarget] = useState<Target>('android')
  const [targetScopes, setTargetScopes] = useState<Readonly<Record<Target, TargetScope>>>(defaultTargetScopes)
  const [customizeOpen, setCustomizeOpen] = useState(false)
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [settingsSheet, setSettingsSheetState] = useState<WorkbenchSheet | undefined>(undefined)
  const dockButtonRefs = useRef<Partial<Record<WorkbenchSheet | 'inspector', HTMLButtonElement | null>>>({})
  const pendingSheetFocus = useRef<WorkbenchSheet | 'inspector' | undefined>(undefined)
  const [inspectorExportSeen, setInspectorExportSeen] = useState(false)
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
  const downloadReviewHeadingRef = useRef<HTMLHeadingElement>(null)
  const downloadReviewTreeRef = useRef<HTMLDivElement>(null)
  const previousDownloadReviewTreeFocusId = useRef<string | undefined>(undefined)
  const criticalUpdateNoticeRef = useRef<HTMLElement>(null)
  const extrasGenerateButtonRef = useRef<HTMLButtonElement>(null)
  const pendingTargetFocus = useRef<Target | undefined>(undefined)
  const userActionGeneration = useRef(0)
  const sourceImportingRef = useRef(false)
  const sourceDragDepth = useRef(0)
  const pendingArtifactGallerySelection = useRef<PendingArtifactGallerySelection | undefined>(undefined)
  const artifactGallerySelectionFrames = useRef<Readonly<{
    first: number
    second?: number
  }> | undefined>(undefined)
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
  const updateStatus = useCallback((value: WorkbenchStatus) => {
    statusGeneration.current += 1
    setStatus(value)
  }, [])

  const {
    activity,
    artifactGallery,
    delivery,
    deliverySnapshot,
    doctorResult,
    downloadReview,
    warningReview,
  } = useWorkbenchDelivery({
    activeTarget,
    criticalUpdateNoticeRef,
    downloadButtonRef,
    exporter,
    history,
    historyRef,
    otherActivity,
    pendingArtifactGalleryQualificationEditRef: pendingArtifactGalleryQualificationEdit,
    pendingDoctorFocusRef: pendingDoctorFocus,
    pendingDownloadReviewFocusRef: pendingDownloadReviewFocus,
    pwa,
    setError,
    setSelectedArtifactIdentity,
    updateStatus,
  })


  const t = createTranslator(displayLocale)
  const wt = createWorkbenchTranslator(displayLocale)
  const workbenchPlatform = currentWorkbenchPlatform()

  const {
    displayBackgroundAlphaSummary,
    displayCatalogLicenseLabel,
    displaySourceAssetDetail,
    displayTargetScopeLabel,
    displayTargetScopeParentLabel,
    displayWorkbenchCopy,
  } = createWorkbenchDisplay({
    displayLocale,
    wt,
  })


  useCatalogBrowsing({
    catalogCategory,
    catalogPerformanceMeasureRef: catalogPerformanceMeasure,
    catalogQuery,
    catalogSearch,
    pwa,
    setCatalogSearch,
    sourceIcons,
  })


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



  const {
    activeExtrasBundleState,
    extrasHeartbeat,
    extrasPngEnabled,
    extrasProgress,
    extrasSizeDraft,
    extrasSvgEnabled,
    extrasWebpEnabled,
    setExtrasBundleState,
    setExtrasHeartbeat,
    setExtrasPngEnabled,
    setExtrasProgress,
    setExtrasSizeDraft,
    setExtrasSvgEnabled,
    setExtrasWebpEnabled,
  } = useExtrasState({
    extrasService,
    project,
  })

  const {
    currentLivePreflight,
    preflightDetailsVisible,
    setPreflightDetailsVisible,
  } = useLivePreflight({
    createLivePreflight,
    project,
  })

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
  const activeRecipeInspection = project
    ? targetRecipeEditor.inspect(project, activeTarget, activeScope)
    : undefined
  function focusLayersDestination(destination: 'foreground' | 'background') {
    const control = destination === 'foreground'
      ? authoritativeControlRefs.current['foreground-scale']
      : authoritativeControlRefs.current.background
    if (control) revealInClosedSheet(control)
    control?.focus({ preventScroll: true })
    control?.scrollIntoView?.({ block: 'center' })
  }
  useLayoutEffect(() => {
    const destination = pendingLayersFocus.current
    if (!destination) return
    pendingLayersFocus.current = undefined
    focusLayersDestination(destination)
  }, [activeScope, activeTarget, customizeOpen])
  const editingScope = customizeOpen && !compactEditing
    ? { target: activeTarget, scope: activeScope }
    : undefined
  // Settings sheets and the Inspector share one slot above the dock: opening one closes the other.
  const setSettingsSheet = (next: WorkbenchSheet | undefined, focusInside = false) => {
    setSettingsSheetState(next)
    if (next) setInspectorOpen(false)
    pendingSheetFocus.current = focusInside ? next : undefined
  }
  const setInspectorVisible = (open: boolean, focusInside = false) => {
    setInspectorOpen(open)
    if (open) setSettingsSheetState(undefined)
    pendingSheetFocus.current = open && focusInside ? 'inspector' : undefined
  }
  useLayoutEffect(() => {
    const target = pendingSheetFocus.current
    if (!target) return
    pendingSheetFocus.current = undefined
    const container = target === 'inspector'
      ? document.querySelector<HTMLElement>('[data-sheet-host="inspector"]')
      : document.getElementById(`workbench-sheet-${target}`)
    container?.querySelector<HTMLElement>('h2, h3')?.setAttribute('tabindex', '-1')
    container?.querySelector<HTMLElement>('h2, h3')?.focus({ preventScroll: true })
  }, [settingsSheet, inspectorOpen])
  useEffect(() => {
    const handleReveal = (event: Event) => {
      const detail = (event as CustomEvent<{ host?: string; sheet?: string }>).detail
      if (detail.host === 'inspector') {
        setInspectorOpen(true)
        setSettingsSheetState(undefined)
      } else if (detail.host === 'settings' && detail.sheet) {
        setSettingsSheetState(detail.sheet as WorkbenchSheet)
        setInspectorOpen(false)
      }
    }
    window.addEventListener(workbenchSheetRevealEvent, handleReveal)
    return () => window.removeEventListener(workbenchSheetRevealEvent, handleReveal)
  }, [])
  const sheetOpen = settingsSheet ?? (inspectorOpen ? 'inspector' : undefined)
  useEffect(() => {
    if (!sheetOpen || singleColumnLayout) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (document.querySelector('[role="dialog"]')) return
      event.preventDefault()
      setSettingsSheetState(undefined)
      setInspectorOpen(false)
      dockButtonRefs.current[sheetOpen]?.focus({ preventScroll: true })
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [sheetOpen, singleColumnLayout])
  const exportActive = activity === 'export'
  if (inspectorExportSeen !== exportActive) {
    setInspectorExportSeen(exportActive)
    if (exportActive) {
      setInspectorOpen(true)
      setSettingsSheetState(undefined)
    }
  }
  const editingRecipe = project
    ? editingScope ? activeRecipeInspection?.recipe : project.recipe
    : undefined
  const editingCustomization = editingScope ? activeRecipeInspection?.customized : undefined
  const recipePresetDiff = project && selectedRecipePreset
    ? diffRecipePreset(project.recipe, selectedRecipePreset)
    : []
  const selectedRecipePresetProvenanceMatches = Boolean(
    selectedRecipePreset
    && project?.appliedRecipePreset?.presetId === selectedRecipePreset.id
    && project.appliedRecipePreset.presetVersion === selectedRecipePreset.version
    && project.appliedRecipePreset.presetFingerprint === selectedRecipePreset.fingerprint,
  )
  const targetRecipeSummary = targetRecipeEditor.summarize(project)
  const totalOverrideFields = targetRecipeSummary.totalOverrideFields
  const totalOverrideScopes = targetRecipeSummary.customScopeCount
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

  useArtifactGallerySelectionTiming({
    activeArtifactGallery,
    activeTarget,
    artifactGallerySelectionFramesRef: artifactGallerySelectionFrames,
    delivery,
    pendingArtifactGallerySelectionRef: pendingArtifactGallerySelection,
    selectedArtifact,
  })


  const previewRun = delivery.observe()
  const previewPreparedAt = previewRun?.attempt?.attemptId === artifactPreviewAttempt?.attemptId
    && previewRun?.attempt?.generation === artifactPreviewAttempt?.generation
    && previewRun?.attempt?.projectIdentity === artifactPreviewAttempt?.projectIdentity
    && previewRun?.target === activeTarget
    ? previewRun?.qualificationTiming?.activeTargetPreparedAt
    : undefined
  const { preview: artifactPreview, imageLoaded: handleArtifactPreviewLoad } = useArtifactPreview(
    artifactPreviewPhase === 'prepared' && artifactPreviewAttempt && artifactPreviewIdentity
      && artifactPreviewMediaType && artifactPreviewByteLength !== undefined && artifactPreviewIsDisplayable
      ? {
          reader: artifactPreviewAttempt,
          target: activeTarget,
          artifactIdentity: artifactPreviewIdentity,
          mediaType: artifactPreviewMediaType,
          byteLength: artifactPreviewByteLength,
          visibleStartedAt: previewPreparedAt,
        }
      : undefined,
    delivery,
  )

  const activeDownloadReview = downloadReview && downloadReview.project === project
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
    && delivery.observe()?.attempt === warningReview.attempt
    ? warningReview
    : undefined
  const warningReviewReady = Boolean(activeWarningReview && deliverySnapshot.canContinueWarnings)
  const warningReviewOpen = Boolean(activeWarningReview)
  useEffect(() => {
    if (!warningReviewOpen || singleColumnLayout) return
    // Download paused on warnings: bring the first review action into view inside the Inspector sheet.
    const frame = window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`[data-sheet-host="inspector"] .${styles.reviewWarning}`)
        ?.scrollIntoView({ block: 'center' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [warningReviewOpen, singleColumnLayout])
  const background = editingRecipe?.background
  const editingDarkAppearance = editingScope?.target === 'ios' && editingScope.scope === 'dark'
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
  const layersRecipe = activeRecipeInspection?.recipe
  const layersForegroundState = activeRecipeInspection?.intents.foreground.state ?? 'Shared'
  const layersBackgroundState = activeRecipeInspection?.intents.background.state ?? 'Shared'
  const layersForegroundOwnerScope = activeRecipeInspection?.intents.foreground.ownerScope
  const layersBackgroundOwnerScope = activeRecipeInspection?.intents.background.ownerScope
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

  useDoctorFixProgress({
    activeScope,
    activeTarget,
    activity,
    authoritativeControlRefs,
    compactEditing,
    customizeOpen,
    delivery,
    doctorFixRevision,
    doctorHeadingRef,
    doctorIssueRefs,
    pendingDoctorFixRef: pendingDoctorFix,
    previewContextRef,
    project,
    setActiveTarget,
    setCustomizeOpen,
    setDoctorFixRevision,
    setTargetScopes,
    targetScopes,
    updateStatus,
  })

  useLayoutEffect(() => {
    if (!compareBaseline || !pendingCompareEntryFocus.current) return
    pendingCompareEntryFocus.current = false
    compareExitButtonRef.current?.focus({ preventScroll: true })
  }, [compareBaseline])

  const {
    suppressRecoverySave,
  } = useRecoveryPersistence({
    hasUnsavedWork,
    project,
    recipeNumericEditing,
    recovery,
    recoverySaveEpochRef: recoverySaveEpoch,
    recoverySaveRevision,
    recoverySaveSuppressedRef: recoverySaveSuppressed,
    setActiveTarget,
    setCustomizeOpen,
    setHistory,
    setReadOnlyProject,
    setRecoverySaveRevision,
    setSavedProject,
    setSourceView,
    skipRecipeRecoveryProjectRef: skipRecipeRecoveryProject,
    sourceViewGeneration,
    statusGeneration,
    textDraftLifecycle,
    updateStatus,
    userActionGeneration,
  })


  useEffect(() => {
    const target = pendingTargetFocus.current
    if (!target || target !== activeTarget) return
    pendingTargetFocus.current = undefined
    targetButtonRefs.current[target]?.focus()
  }, [activeTarget, project?.enabledTargets])

  usePreviewCanvasRender({
    activeScope,
    activeTarget,
    baselineCanvasRef,
    canvasRef,
    compareBaseline,
    ladderRefs,
    pendingImportPerformanceRef: pendingImportPerformance,
    pendingPreviewPerformanceRef: pendingPreviewPerformance,
    project,
    setError,
    singleColumnLayout,
  })


  function discardCompareBaseline() {
    setCompareBaseline(undefined)
  }

  const {
    clearSourceDragState,
    clearSupersededSourceImport,
    handleCatalogColor,
    handleCatalogSelect,
    handleCatalogStyle,
    handleExampleChange,
    handleFile,
    handleRawSvgSubmit,
    handleSourceDragEnter,
    handleSourceDragLeave,
    handleSourceDragOver,
    handleSourceDrop,
    handleSourcePaste,
    handleTextSubmit,
  } = useSourceImport({
    activeSampleId,
    busy,
    currentCatalogResult,
    discardCompareBaseline,
    history,
    historyRef,
    pendingImportPerformanceRef: pendingImportPerformance,
    project,
    rawSvgDraft,
    setActiveCatalogResult,
    setBackgroundDraft,
    setBackgroundError,
    setBackgroundImageError,
    setCatalogAction,
    setError,
    setHistory,
    setRawSvgError,
    setReadOnlyProject,
    setSelectingExampleId,
    setSourceDragActive,
    setSourceImporting,
    setSourceView,
    sourceDragDepthRef: sourceDragDepth,
    sourceIcons,
    sourceImporting,
    sourceImportingRef,
    textDraft,
    textDraftLifecycle,
    textFontId,
    updateStatus,
    userActionGenerationRef: userActionGeneration,
    wt,
  })

  const {
    activateGalleryScenario,
    activatePreviewScene,
    activateSourceView,
    handleBrowseIcons,
    handleExitCompare,
    handleGalleryScenarioKeyDown,
    handleLayersNavigation,
    handlePreviewSceneKeyDown,
    handleSourceTabKeyDown,
    handleStartCompare,
    handleUpdateCompareBaseline,
  } = useWorkbenchNavigation({
    focusLayersDestination,
    activeScope,
    activeTarget,
    busy,
    clearSourceDragState,
    compareAvailable,
    compareBaseline,
    compareMatchesCurrent,
    customizeOpen,
    dispatchWorkbenchCommandRef,
    layersBackgroundOwnerScope,
    layersBackgroundState,
    layersForegroundOwnerScope,
    layersForegroundState,
    pendingCompareEntryFocusRef: pendingCompareEntryFocus,
    pendingCompareFocusRef: pendingCompareFocus,
    pendingLayersFocusRef: pendingLayersFocus,
    previewSceneRefsRef: previewSceneRefs,
    project,
    scenarioGalleryRefsRef: scenarioGalleryRefs,
    setActiveTarget,
    setCompareBaseline,
    setCustomizeOpen,
    setPreviewScene,
    setSelectedScenarioId,
    setSourceView,
    setTargetScopes,
    sourceTabRefsRef: sourceTabRefs,
    sourceViewGenerationRef: sourceViewGeneration,
    updateStatus,
  })


  const {
    handleCancelExport,
    handleCancelExtras,
    handleCloseDownloadReview,
    handleConfirmDownloadReview,
    handleContinueWarningReview,
    handleDownload,
    handleDownloadExtras,
    handleDownloadReviewTreeFocus,
    handleGenerateExtras,
    handlePrepareAgain,
    handleReviewDownload,
    handleReviewWarning,
  } = useDownloadActions({
    activeExtrasBundleState,
    busy,
    delivery,
    extrasGenerateButtonRef,
    extrasPngEnabled,
    extrasService,
    extrasSizeDraft,
    extrasSvgEnabled,
    extrasWebpEnabled,
    historyRef,
    project,
    pwa,
    setError,
    setExtrasBundleState,
    setExtrasHeartbeat,
    setExtrasProgress,
    updateStatus,
  })

  const {
    handleDoctorFix,
  } = useDoctorFix({
    activeTarget,
    activity,
    customizeOpen,
    delivery,
    doctorResult,
    pendingDoctorFixRef: pendingDoctorFix,
    setDoctorFixRevision,
    targetScopes,
  })

  const {
    handleApplyUpdate,
    handleClearProject,
    handleCopyDiagnostics,
    handleOpenProject,
    handleSaveProject,
    handleShareProject,
  } = useProjectFileActions({
    activeTarget,
    busy,
    clearSupersededSourceImport,
    delivery,
    discardCompareBaseline,
    doctorIssues,
    doctorState,
    project,
    projectShareAdapter,
    pwa,
    readOnlyProject,
    recovery,
    setActiveTarget,
    setActivity,
    setBackgroundDraft,
    setBackgroundError,
    setBackgroundImageError,
    setCustomizeOpen,
    setError,
    setHistory,
    setReadOnlyProject,
    setSavedProject,
    setSelectingExampleId,
    setShareReturnFocusRevision,
    setSourceView,
    setTargetScopes,
    setUpdateError,
    shareReturnFocusPendingRef: shareReturnFocusPending,
    sourceImportingRef,
    sourceViewGenerationRef: sourceViewGeneration,
    suppressRecoverySave,
    textDraftDirty,
    textDraftLifecycle,
    updateBlocker,
    updateStatus,
    userActionGenerationRef: userActionGeneration,
    wt,
  })

  const {
    activeRecipeFor,
    beginRecipeNumericEdit,
    cancelRecipeNumericEdit,
    displayRecipePresetDiffValue,
    editProjectRecipe,
    finishRecipeNumericEdit,
    handleApplyRecipePreset,
    handleExtractAssets,
    handleForegroundChange,
    handleForegroundEffectChange,
    handleForegroundPointerDown,
    handleForegroundPointerEnd,
    handleRecipePresetSelection,
    handleRedo,
    handleTrimChange,
    handleUndo,
  } = useRecipeEditing({
    activeTarget,
    busy,
    clearSupersededSourceImport,
    discardCompareBaseline,
    editingScope,
    foregroundEffect,
    history,
    historyRef,
    pendingArtifactGalleryQualificationEditRef: pendingArtifactGalleryQualificationEdit,
    pendingPreviewPerformanceRef: pendingPreviewPerformance,
    project,
    readOnlyProject,
    recipeNumericDraft,
    recipeNumericEditingRef: recipeNumericEditing,
    recoverySaveEpochRef: recoverySaveEpoch,
    selectedRecipePreset,
    setActiveTarget,
    setBackgroundDraft,
    setBackgroundError,
    setBackgroundImageError,
    setCustomizeOpen,
    setError,
    setHistory,
    setRecipeNumericDraft,
    setRecipePresetLoading,
    setRecoverySaveRevision,
    setSelectedRecipePreset,
    setSelectingExampleId,
    setSourceView,
    skipRecipeRecoveryProjectRef: skipRecipeRecoveryProject,
    textDraftLifecycle,
    updateStatus,
    userActionGenerationRef: userActionGeneration,
    wt,
  })

  const {
    commitBackgroundColor,
    commitBackgroundFit,
    commitBackgroundKind,
    displayedBackgroundColor,
    handleBackgroundAngleChange,
    handleBackgroundImage,
    handleBackgroundPositionChange,
  } = useBackgroundEditing({
    activeRecipeFor,
    background,
    backgroundDraft,
    backgroundImageInputRef,
    busy,
    clearSupersededSourceImport,
    editProjectRecipe,
    project,
    setActivity,
    setBackgroundDraft,
    setBackgroundError,
    setBackgroundImageError,
    setHistory,
    setSelectingExampleId,
    updateStatus,
    userActionGenerationRef: userActionGeneration,
  })

  const {
    activateTarget,
    beginArtifactGallerySelection,
    handleCustomizeTarget,
    handleDarkTransparentBackground,
    handleIosAppearanceEnabled,
    handleLegacyShapeChange,
    handleResetTarget,
    handleResetTargetScope,
    handleTargetEnabled,
    handleTargetPreviewKeyDown,
    handleTargetScope,
    targetDiagnosticLabel,
    targetDiagnosticState,
  } = useTargetControls({
    activeScope,
    activeTarget,
    artifactGallerySelectionFramesRef: artifactGallerySelectionFrames,
    busy,
    compactEditing,
    customizeOpen,
    delivery,
    dispatchWorkbenchCommandRef,
    doctorIssues,
    doctorState,
    editProjectRecipe,
    pendingArtifactGallerySelectionRef: pendingArtifactGallerySelection,
    pendingTargetFocusRef: pendingTargetFocus,
    project,
    setActiveTarget,
    setBackgroundDraft,
    setBackgroundError,
    setBackgroundImageError,
    setCustomizeOpen,
    setHistory,
    setTargetScopes,
    targetButtonRefsRef: targetButtonRefs,
    targetCustomizeButtonRefsRef: targetCustomizeButtonRefs,
    targetScopes,
    updateStatus,
    wt,
  })

  const {
    closeWorkbenchHelp,
    dispatchWorkbenchCommand,
  } = useWorkbenchCommands({
    activateGalleryScenario,
    activateTarget,
    activeDownloadReview,
    activeTextUnready,
    busy,
    compareAvailable,
    compareBaseline,
    compareMatchesCurrent,
    doctorHeadingRef,
    downloadReviewHeadingRef,
    handleExitCompare,
    handleRedo,
    handleSaveProject,
    handleStartCompare,
    handleUndo,
    handleUpdateCompareBaseline,
    helpButtonRef,
    helpOpen,
    helpReturnFocusRef,
    history,
    project,
    projectOpenInputRef,
    setDoctorExpanded,
    setHelpOpen,
    textDraftDirty,
    updateStatus,
  })

  // Latest-dispatch ref for the global shortcut listener and target controls; unchanged from the pre-split App.
  // eslint-disable-next-line react-hooks/refs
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


  function overrideFieldMarker(
    section: 'background' | 'foreground',
    field: keyof ForegroundRecipe | 'background',
  ) {
    if (!editingScope) return null
    const custom = section === 'background'
      ? editingCustomization?.background === true
      : editingCustomization?.foreground.includes(field as keyof ForegroundRecipe) === true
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

  const systemNotice = (
    <SystemNotice
      activity={activity}
      busy={busy}
      criticalUpdateNoticeRef={criticalUpdateNoticeRef}
      displayWorkbenchCopy={displayWorkbenchCopy}
      handleApplyUpdate={handleApplyUpdate}
      pwa={pwa}
      setUpdateError={setUpdateError}
      updateBlocker={updateBlocker}
      updateError={updateError}
      updateNoticeVisible={updateNoticeVisible}
      wt={wt}
    />
  )


  const downloadDisabled = !project
    || activeTextUnready
    || activeArtifactGallery?.phase === 'editing'
    || activeArtifactGallery?.phase === 'out-of-scope'
    || activeArtifactGallery?.phase === 'cancelled'
    || activeArtifactGallery?.phase === 'failed'
    || (activity !== 'export' && pwa.updatePolicy.state !== 'clear')
    || (busy && activity !== 'export')

  const projectActions = (
    <ProjectFileMenu
      activeTextUnready={activeTextUnready}
      activity={activity}
      busy={busy}
      dispatchWorkbenchCommand={dispatchWorkbenchCommand}
      displayWorkbenchCopy={displayWorkbenchCopy}
      downloadDisabled={downloadDisabled}
      error={error}
      handleClearProject={handleClearProject}
      handleOpenProject={handleOpenProject}
      handleReviewDownload={handleReviewDownload}
      handleShareProject={handleShareProject}
      project={project}
      projectOpenInputRef={projectOpenInputRef}
      readOnlyProject={readOnlyProject}
      saveButtonRef={saveButtonRef}
      t={t}
      textDraftDirty={textDraftDirty}
      wt={wt}
    />
  )

  const readOnlyNotice = readOnlyProject ? (
    <ReadOnlyProjectNotice
      busy={busy}
      error={error}
      handleExtractAssets={handleExtractAssets}
      readOnlyProject={readOnlyProject}
      wt={wt}
    />
  ) : null

  const sourceIconsTab = (
    <SourceIconsTab
      busy={busy}
      catalogAction={catalogAction}
      catalogCategory={catalogCategory}
      catalogPerformanceMeasureRef={catalogPerformanceMeasure}
      catalogQuery={catalogQuery}
      catalogSearch={catalogSearch}
      currentCatalogResult={currentCatalogResult}
      displayCatalogLicenseLabel={displayCatalogLicenseLabel}
      handleCatalogColor={handleCatalogColor}
      handleCatalogSelect={handleCatalogSelect}
      handleCatalogStyle={handleCatalogStyle}
      project={project}
      pwa={pwa}
      setCatalogCategory={setCatalogCategory}
      setCatalogQuery={setCatalogQuery}
      setCatalogSearch={setCatalogSearch}
      sourceIcons={sourceIcons}
      sourceView={sourceView}
      wt={wt}
    />
  )

  const sourceImageTab = (
    <SourceImageTab
      busy={busy}
      clearSourceDragState={clearSourceDragState}
      error={error}
      handleFile={handleFile}
      handleRawSvgSubmit={handleRawSvgSubmit}
      handleSourceDragEnter={handleSourceDragEnter}
      handleSourceDragLeave={handleSourceDragLeave}
      handleSourceDragOver={handleSourceDragOver}
      handleSourceDrop={handleSourceDrop}
      handleSourcePaste={handleSourcePaste}
      project={project}
      rawSvgDraft={rawSvgDraft}
      rawSvgError={rawSvgError}
      setRawSvgDraft={setRawSvgDraft}
      setRawSvgError={setRawSvgError}
      sourceDragActive={sourceDragActive}
      sourceFileInputRef={sourceFileInputRef}
      sourceImporting={sourceImporting}
      sourceView={sourceView}
      wt={wt}
    />
  )

  const sourceTextTab = (
    <SourceTextTab
      busy={busy}
      cachedFontIds={cachedFontIds}
      displayWorkbenchCopy={displayWorkbenchCopy}
      error={error}
      fontCacheChecked={fontCacheChecked}
      handleTextSubmit={handleTextSubmit}
      offlineFontChecking={offlineFontChecking}
      project={project}
      pwa={pwa}
      selectedFontUnavailableOffline={selectedFontUnavailableOffline}
      sourceView={sourceView}
      textCompilation={textCompilation}
      textDraft={textDraft}
      textDraftDirty={textDraftDirty}
      textDraftLifecycle={textDraftLifecycle}
      textFontId={textFontId}
      textSpacingDraft={textSpacingDraft}
      wt={wt}
    />
  )

  const sourcePanel = (
    <SourcePanel
      activateSourceView={activateSourceView}
      displayCatalogLicenseLabel={displayCatalogLicenseLabel}
      displaySourceAssetDetail={displaySourceAssetDetail}
      displayWorkbenchCopy={displayWorkbenchCopy}
      error={error}
      handleSourceTabKeyDown={handleSourceTabKeyDown}
      project={project}
      sourceIconsTab={sourceIconsTab}
      sourceImageTab={sourceImageTab}
      sourceTabRefsRef={sourceTabRefs}
      sourceTextTab={sourceTextTab}
      sourceView={sourceView}
      t={t}
      textDraftDirty={textDraftDirty}
      wt={wt}
    />
  )


  const registerAuthoritativeControl = (control: DoctorFixControl) => (node: HTMLElement | null) => {
    authoritativeControlRefs.current[control] = node
  }
  const recipeNumericSharedProps = {
    locale: displayLocale,
    draft: recipeNumericDraft,
    disabled: busy,
    onBegin: beginRecipeNumericEdit,
    onDraft: setRecipeNumericDraft,
    onFinish: finishRecipeNumericEdit,
    onCancel: cancelRecipeNumericEdit,
  } satisfies RecipeNumericSharedProps

  const foregroundPanel = project && editingRecipe ? (
    <ForegroundPanel
      activeScope={activeScope}
      activeTarget={activeTarget}
      registerAuthoritativeControl={registerAuthoritativeControl}
      busy={busy}
      displayRecipePresetDiffValue={displayRecipePresetDiffValue}
      displayTargetScopeLabel={displayTargetScopeLabel}
      editingRecipe={editingRecipe}
      editingScope={editingScope}
      foregroundEffect={foregroundEffect}
      handleApplyRecipePreset={handleApplyRecipePreset}
      handleForegroundChange={handleForegroundChange}
      handleForegroundEffectChange={handleForegroundEffectChange}
      handleForegroundPointerDown={handleForegroundPointerDown}
      handleForegroundPointerEnd={handleForegroundPointerEnd}
      handleRecipePresetSelection={handleRecipePresetSelection}
      handleTrimChange={handleTrimChange}
      history={history}
      overrideFieldMarker={overrideFieldMarker}
      project={project}
      recipeNumericSharedProps={recipeNumericSharedProps}
      recipePresetDiff={recipePresetDiff}
      recipePresetLoading={recipePresetLoading}
      selectedRecipePreset={selectedRecipePreset}
      selectedRecipePresetProvenanceMatches={selectedRecipePresetProvenanceMatches}
      wt={wt}
    />
  ) : null

  function backgroundColorControl(field: BackgroundColorField, label: string, color: Color) {
    const value = colorHex(color)
    const error = backgroundError?.field === field ? backgroundError.message : undefined
    const errorId = `background-${field}-error`
    return (
      <div className={styles.backgroundColorControl}>
        {editingScope ? (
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
    <BackgroundPanel
      activeScope={activeScope}
      registerAuthoritativeControl={registerAuthoritativeControl}
      background={background}
      backgroundColorControl={backgroundColorControl}
      backgroundImageError={backgroundImageError}
      backgroundImageInputRef={backgroundImageInputRef}
      busy={busy}
      commitBackgroundFit={commitBackgroundFit}
      commitBackgroundKind={commitBackgroundKind}
      darkBackgroundIsOpaque={darkBackgroundIsOpaque}
      darkBackgroundTransparencyExplicit={darkBackgroundTransparencyExplicit}
      displayBackgroundAlphaSummary={displayBackgroundAlphaSummary}
      displayWorkbenchCopy={displayWorkbenchCopy}
      editingDarkAppearance={editingDarkAppearance}
      editingScope={editingScope}
      handleBackgroundAngleChange={handleBackgroundAngleChange}
      handleBackgroundImage={handleBackgroundImage}
      handleBackgroundPositionChange={handleBackgroundPositionChange}
      handleDarkTransparentBackground={handleDarkTransparentBackground}
      handleForegroundPointerDown={handleForegroundPointerDown}
      handleForegroundPointerEnd={handleForegroundPointerEnd}
      overrideFieldMarker={overrideFieldMarker}
      recipeNumericSharedProps={recipeNumericSharedProps}
      wt={wt}
    />
  ) : null

  const targetPanel = (
    <TargetPanel
      activeRecipeInspection={activeRecipeInspection}
      activeTarget={activeTarget}
      busy={busy}
      compactEditing={compactEditing}
      customizeOpen={customizeOpen}
      dispatchWorkbenchCommand={dispatchWorkbenchCommand}
      displayTargetScopeLabel={displayTargetScopeLabel}
      displayTargetScopeParentLabel={displayTargetScopeParentLabel}
      enabledSupportedTargets={enabledSupportedTargets}
      handleCustomizeTarget={handleCustomizeTarget}
      handleIosAppearanceEnabled={handleIosAppearanceEnabled}
      handleLegacyShapeChange={handleLegacyShapeChange}
      handleResetTarget={handleResetTarget}
      handleResetTargetScope={handleResetTargetScope}
      handleTargetEnabled={handleTargetEnabled}
      handleTargetPreviewKeyDown={handleTargetPreviewKeyDown}
      handleTargetScope={handleTargetScope}
      project={project}
      targetButtonRefs={targetButtonRefs}
      targetCustomizeButtonRefs={targetCustomizeButtonRefs}
      targetDiagnosticLabel={targetDiagnosticLabel}
      targetDiagnosticState={targetDiagnosticState}
      targetRecipeSummary={targetRecipeSummary}
      targetScopes={targetScopes}
      totalOverrideFields={totalOverrideFields}
      totalOverrideScopes={totalOverrideScopes}
      wt={wt}
    />
  )

  const activeTargetName = targets.find((target) => target.id === activeTarget)?.name ?? activeTarget
  const activeScopeName = displayTargetScopeLabel(activeScope)
  // The default scope is the platform root: its edits flow to every variant, so name the platform only.
  const scopeTargetLabel = activeScope === targetRecipeEditor.scopeCatalogFor(activeTarget).defaultScope
    ? activeTargetName
    : `${activeTargetName} / ${activeScopeName}`
  const activeSceneMessageId = previewScenes.find((scene) => scene.id === previewScene)?.messageId
  const activeSceneName = activeSceneMessageId ? t(activeSceneMessageId) : previewScene
  const renderSceneFrame = (
    reference: typeof canvasRef,
    canvasLabel: string,
    testId: string,
    includeGuidance: boolean,
    calibrationLegendNode?: ReactNode,
    surfaceOverlay?: ReactNode,
  ) => (
    <SceneFrame
      activeScenarioId={activeScenarioId}
      surfaceOverlay={surfaceOverlay}
      calibrationGuideContext={calibrationGuideContext}
      calibrationGuidesVisible={calibrationGuidesVisible}
      calibrationLegendNode={calibrationLegendNode}
      canvasLabel={canvasLabel}
      error={error}
      includeGuidance={includeGuidance}
      previewScene={previewScene}
      reference={reference}
      t={t}
      testId={testId}
      wt={wt}
    />
  )

  const calibrationLegend = (
    <CalibrationLegend
      calibrationGuideContext={calibrationGuideContext}
      calibrationGuidesVisible={calibrationGuidesVisible}
      wt={wt}
    />
  )

  const artifactGalleryPanel = project && activeArtifactGallery ? (
    <ArtifactGalleryPanel
      activeArtifactGallery={activeArtifactGallery}
      activeTarget={activeTarget}
      artifactGalleryDoctorResult={artifactGalleryDoctorResult}
      artifactGalleryDoctorState={artifactGalleryDoctorState}
      artifactGalleryProjection={artifactGalleryProjection}
      artifactPreview={artifactPreview}
      beginArtifactGallerySelection={beginArtifactGallerySelection}
      handleArtifactPreviewLoad={handleArtifactPreviewLoad}
      handlePrepareAgain={handlePrepareAgain}
      selectedArtifact={selectedArtifact}
      setSelectedArtifactIdentity={setSelectedArtifactIdentity}
      wt={wt}
    />
  ) : null
  const scenarioGalleryPanel = (
    <ScenarioGalleryPanel
      activeScenario={activeScenario}
      activeScenarioId={activeScenarioId}
      busy={busy}
      dispatchWorkbenchCommand={dispatchWorkbenchCommand}
      displayLocale={displayLocale}
      handleGalleryScenarioKeyDown={handleGalleryScenarioKeyDown}
      handleTargetEnabled={handleTargetEnabled}
      project={project}
      scenarioGalleryRefs={scenarioGalleryRefs}
      targetDiagnosticLabel={targetDiagnosticLabel}
      targetDiagnosticState={targetDiagnosticState}
      targetOverrideCount={(target) => targetRecipeSummary.targetOverrideFields[target] ?? 0}
      wt={wt}
    />
  )
  const previewHeading = (
    <PreviewHeading
      activatePreviewScene={activatePreviewScene}
      activeSceneName={activeSceneName}
      activeScope={activeScope}
      activeTarget={activeTarget}
      busy={busy}
      calibrationGuideContext={calibrationGuideContext}
      calibrationGuidesVisible={calibrationGuidesVisible}
      compareAvailable={compareAvailable}
      compareBaseline={compareBaseline}
      compareButtonRef={compareButtonRef}
      compareExitButtonRef={compareExitButtonRef}
      compareMatchesCurrent={compareMatchesCurrent}
      dispatchWorkbenchCommand={dispatchWorkbenchCommand}
      displayTargetScopeLabel={displayTargetScopeLabel}
      handlePreviewSceneKeyDown={handlePreviewSceneKeyDown}
      layersAvailable={layersAvailable}
      layersOpen={layersOpen}
      previewContextRef={previewContextRef}
      previewScene={previewScene}
      previewSceneRefs={previewSceneRefs}
      project={project}
      selectingExampleId={selectingExampleId}
      setCalibrationGuidesVisible={setCalibrationGuidesVisible}
      setLayersOpen={setLayersOpen}
      sourceImporting={sourceImporting}
      t={t}
      textCompilation={textCompilation}
      wt={wt}
    />
  )

  const layersPanel = layersAvailable && layersOpen && layersRecipe ? (
    <LayersPanel
      activeScopeName={activeScopeName}
      activeTargetName={activeTargetName}
      compareBaseline={compareBaseline}
      handleLayersNavigation={handleLayersNavigation}
      layersBackgroundState={layersBackgroundState}
      layersForegroundState={layersForegroundState}
      layersRecipe={layersRecipe}
      t={t}
      wt={wt}
    />
  ) : null

  const canvasManipulation = useCanvasManipulation({
    enabled: Boolean(project) && !busy && !compareBaseline && previewScene !== 'home-screen',
    foreground: editingRecipe?.foreground,
    hint: wt('canvas.dragHint'),
    onChange: handleForegroundChange,
    onGestureEnd: handleForegroundPointerEnd,
    onGestureStart: handleForegroundPointerDown,
  })

  const previewStage = (
    <PreviewStage
      activeSceneName={activeSceneName}
      activeScope={activeScope}
      activeScopeName={activeScopeName}
      activeTarget={activeTarget}
      activeTargetName={activeTargetName}
      baselineCanvasRef={baselineCanvasRef}
      busy={busy}
      calibrationLegend={calibrationLegend}
      canvasRef={canvasRef}
      clearSourceDragState={clearSourceDragState}
      compareBaseline={compareBaseline}
      compareMatchesCurrent={compareMatchesCurrent}
      handleBrowseIcons={handleBrowseIcons}
      handleExampleChange={handleExampleChange}
      handleSourceDragEnter={handleSourceDragEnter}
      handleSourceDragLeave={handleSourceDragLeave}
      handleSourceDragOver={handleSourceDragOver}
      handleSourceDrop={handleSourceDrop}
      handleSourcePaste={handleSourcePaste}
      ladderRefs={ladderRefs}
      previewScene={previewScene}
      project={project}
      renderSceneFrame={renderSceneFrame}
      selectingExampleId={selectingExampleId}
      sourceDragActive={sourceDragActive}
      sourceFileInputRef={sourceFileInputRef}
      sourceImporting={sourceImporting}
      t={t}
      manipulation={singleColumnLayout ? undefined : canvasManipulation}
      wt={wt}
    />
  )

  const previewPanel = (
    <div
      className={styles.previewPanel}
      data-workbench-section="preview"
      data-layers={layersAvailable && layersOpen ? 'open' : undefined}
      data-artifact-gallery={project ? 'visible' : undefined}
    >
      {previewHeading}
      {layersPanel}
      {previewStage}
      <p className={styles.previewNote}>
        {project ? (
          <>
            {previewScene === 'home-screen'
              ? t('preview.note.home')
              : t('preview.note.canvas')}
            {activeRecipeInspection?.iosAppearance && !activeRecipeInspection.iosAppearance.enabled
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
      disabled={downloadDisabled}
      aria-describedby={pwa.updatePolicy.state === 'clear' ? undefined : 'export-policy-message'}
      onClick={activity === 'export' ? handleCancelExport : handleDownload}
    >
      {activity === 'export' ? t('download.cancel') : t('download.action')}
    </button>
  )

  const extrasPanel = (
    <ExtrasPanel
      activeExtrasBundleState={activeExtrasBundleState}
      displayWorkbenchCopy={displayWorkbenchCopy}
      extrasGenerateButtonRef={extrasGenerateButtonRef}
      extrasHeartbeat={extrasHeartbeat}
      extrasPngEnabled={extrasPngEnabled}
      extrasProgress={extrasProgress}
      extrasSizeDraft={extrasSizeDraft}
      extrasSvgEnabled={extrasSvgEnabled}
      extrasWebpEnabled={extrasWebpEnabled}
      handleCancelExtras={handleCancelExtras}
      handleDownloadExtras={handleDownloadExtras}
      handleGenerateExtras={handleGenerateExtras}
      project={project}
      setExtrasPngEnabled={setExtrasPngEnabled}
      setExtrasSizeDraft={setExtrasSizeDraft}
      setExtrasSvgEnabled={setExtrasSvgEnabled}
      setExtrasWebpEnabled={setExtrasWebpEnabled}
      wt={wt}
    />
  )

  const downloadReviewPanel = activeDownloadReview && !activeWarningReview && downloadReviewProjection ? (
    <DownloadReviewPanel
      activeDownloadReview={activeDownloadReview}
      downloadReviewHeadingRef={downloadReviewHeadingRef}
      downloadReviewProjection={downloadReviewProjection}
      downloadReviewTreeFocusId={downloadReviewTreeFocusId}
      downloadReviewTreeRef={downloadReviewTreeRef}
      handleCloseDownloadReview={handleCloseDownloadReview}
      handleConfirmDownloadReview={handleConfirmDownloadReview}
      handleDownloadReviewTreeFocus={handleDownloadReviewTreeFocus}
      wt={wt}
    />
  ) : null

  const helpPanel = helpOpen ? (
    <WorkbenchHelpDialog
      closeWorkbenchHelp={closeWorkbenchHelp}
      helpCloseButtonRef={helpCloseButtonRef}
      workbenchPlatform={workbenchPlatform}
      wt={wt}
    />
  ) : null

  const {
    doctorDetailsCollapsible,
    doctorDetailsVisible,
    doctorIssueCounts,
    doctorIssueGroups,
    doctorPresentation,
  } = deriveDoctorPresentation({
    activeDoctorResult,
    doctorExpanded,
    doctorIssues,
    doctorState,
    error,
    project,
    singleColumnLayout,
    t,
    wt,
  })
  const livePreflightPanel = project ? (
    <LivePreflightPanel
      currentLivePreflight={currentLivePreflight}
      displayLocale={displayLocale}
      preflightDetailsVisible={preflightDetailsVisible}
      setPreflightDetailsVisible={setPreflightDetailsVisible}
      t={t}
      wt={wt}
    />
  ) : null

  const doctorPanel = (
    <DoctorPanel
      activeWarningReview={activeWarningReview}
      activity={activity}
      dispatchWorkbenchCommand={dispatchWorkbenchCommand}
      displayCatalogLicenseLabel={displayCatalogLicenseLabel}
      displayLocale={displayLocale}
      displayWorkbenchCopy={displayWorkbenchCopy}
      handleCollapseDoctorDetails={() => setDoctorExpanded(false)}
      doctorDetailsCollapsible={doctorDetailsCollapsible}
      doctorDetailsVisible={doctorDetailsVisible}
      doctorHeadingRef={doctorHeadingRef}
      doctorIssueCounts={doctorIssueCounts}
      doctorIssueGroups={doctorIssueGroups}
      doctorIssueRefs={doctorIssueRefs}
      doctorIssues={doctorIssues}
      doctorPresentation={doctorPresentation}
      doctorState={doctorState}
      error={error}
      handleContinueWarningReview={handleContinueWarningReview}
      handleCopyDiagnostics={handleCopyDiagnostics}
      handleDoctorFix={handleDoctorFix}
      handleReviewWarning={handleReviewWarning}
      project={project}
      sharedForegroundEffect={sharedForegroundEffect}
      singleColumnLayout={singleColumnLayout}
      status={status}
      renderStatus={singleColumnLayout}
      t={t}
      textDraftDirty={textDraftDirty}
      warningReviewReady={warningReviewReady}
      wt={wt}
    />
  )

  const publicInformation = <PublicFooter wt={wt} />

  const settingsSections = [
    { id: 'source', label: t('source.heading') },
    { id: 'foreground', label: wt('foreground.heading') },
    { id: 'background', label: wt('background.heading') },
    { id: 'targets', label: wt('targets.heading') },
    { id: 'extras', label: wt('extras.heading') },
  ] as const

  const jumpToSettingsSection = (sectionId: (typeof settingsSections)[number]['id']) => {
    const section = sectionId === 'extras'
      ? document.querySelector<HTMLElement>('[aria-labelledby="extras-bundle-title"]')
      : document.querySelector<HTMLElement>(`[data-workbench-section="${sectionId}"]`)
    if (!section) return
    revealInClosedSheet(section)
    section.scrollIntoView({ block: 'start', behavior: 'smooth' })
    window.setTimeout(() => [...section.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled):not([type="file"]), select:not(:disabled), textarea:not(:disabled)')]
      .find((control) => control.getClientRects().length > 0)
      ?.focus({ preventScroll: true }), 0)
  }

  const openDoctor = (eventTarget: EventTarget | null) => {
    setInspectorVisible(true)
    window.setTimeout(() => dispatchWorkbenchCommand({ id: 'doctor.open' }, 'visible', eventTarget), 0)
  }

  const commandItems: CommandPaletteItem[] = [
    ...settingsSections.map((section) => ({
      id: `go-${section.id}`,
      group: wt('command.group.go'),
      label: wt('command.goTo', { section: section.label }),
      run: () => jumpToSettingsSection(section.id),
    })),
    ...targets.filter((target) => project?.enabledTargets.includes(target.id)).map((target) => ({
      id: `preview-${target.id}`,
      group: wt('command.group.preview'),
      label: wt('command.previewTarget', { target: target.name }),
      run: () => { dispatchWorkbenchCommand({ id: 'preview.target.select', payload: { targetId: target.id } }, 'visible', null) },
    })),
    {
      id: 'compare',
      group: wt('command.group.preview'),
      label: wt(compareBaseline ? 'commands.comparison.exit' : 'commands.comparison.start'),
      disabled: !compareBaseline && !compareAvailable,
      run: () => { dispatchWorkbenchCommand({ id: compareBaseline ? 'comparison.exit' : 'comparison.start' }, 'visible', null) },
    },
    {
      id: 'scope',
      group: wt('command.group.preview'),
      label: editingScope ? wt('scope.all') : wt('scope.only', { target: scopeTargetLabel }),
      disabled: !project || busy || singleColumnLayout,
      run: () => handleCustomizeTarget(activeTarget),
    },
    { id: 'doctor', group: wt('command.group.preview'), label: wt('commands.doctor.open'), disabled: !project, run: () => openDoctor(null) },
    { id: 'download', group: wt('command.group.project'), label: t('download.action'), disabled: downloadDisabled || activity === 'export', run: () => { void handleDownload() } },
    { id: 'save', group: wt('command.group.project'), label: wt('commands.project.save'), disabled: !project || busy, run: () => { dispatchWorkbenchCommand({ id: 'project.save' }, 'visible', null) } },
    { id: 'open', group: wt('command.group.project'), label: wt('commands.project.open'), disabled: busy, run: () => { dispatchWorkbenchCommand({ id: 'project.open' }, 'visible', null) } },
    { id: 'undo', group: wt('command.group.project'), label: wt('commands.history.undo'), disabled: busy || !history?.past.length, run: () => { dispatchWorkbenchCommand({ id: 'history.undo' }, 'visible', null) } },
    { id: 'redo', group: wt('command.group.project'), label: wt('commands.history.redo'), disabled: busy || !history?.future.length, run: () => { dispatchWorkbenchCommand({ id: 'history.redo' }, 'visible', null) } },
    { id: 'help', group: wt('command.group.project'), label: wt('commands.help.open'), run: () => { dispatchWorkbenchCommand({ id: 'help.open' }, 'visible', null) } },
  ]

  const commandBar = (
    <CommandPalette
      items={commandItems}
      label={wt('command.label')}
      placeholder={wt('command.placeholder')}
      emptyLabel={wt('command.empty')}
      blocked={helpOpen || Boolean(activeDownloadReview)}
    />
  )

  const appBar = (
    <WorkbenchHeader
      activeDownloadReview={activeDownloadReview}
      appearancePreference={appearancePreference}
      busy={busy}
      dispatchWorkbenchCommand={dispatchWorkbenchCommand}
      displayLocale={displayLocale}
      commandBar={commandBar}
      helpButtonRef={helpButtonRef}
      helpOpen={helpOpen}
      history={history}
      projectActions={projectActions}
      pwa={pwa}
      setAppearancePreference={setAppearancePreference}
      setDisplayLocale={setDisplayLocale}
      setSystemAppearance={setSystemAppearance}
      singleColumnLayout={singleColumnLayout}
      t={t}
      wt={wt}
    />
  )


  return (
    <div className={styles.shell}>
      {appBar}

      {systemNotice}

      <main className={styles.workspace}>
        {singleColumnLayout ? (
          <section className={styles.mobileWorkbench} aria-labelledby="workbench-title">
            {readOnlyNotice}
            <section className={styles.previewRail} aria-label={t('preview.heading')}>
              {previewPanel}
            </section>
            <aside className={styles.scenarioRail} aria-label={wt('workbench.scenarioRegion')}>
              {scenarioGalleryPanel}
            </aside>
            <section className={styles.mobileReadiness} aria-label={wt('workbench.inspectorRegion')}>
              {livePreflightPanel}
              {doctorPanel}
              {artifactGalleryPanel}
            </section>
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
            <div className={styles.wall} data-sheet-open={sheetOpen ? 'true' : undefined}>
              <section className={styles.previewRail} aria-label={t('preview.heading')}>
                {previewPanel}
                {project ? (
                  <div className={styles.scopeSwitch} role="group" aria-label={wt('scope.label')}>
                    <span aria-hidden="true">{wt('scope.label')}</span>
                    <button
                      type="button"
                      aria-pressed={!editingScope}
                      disabled={busy}
                      onClick={() => { if (editingScope) handleCustomizeTarget(activeTarget) }}
                    >
                      {wt('scope.all')}
                    </button>
                    <button
                      type="button"
                      aria-pressed={Boolean(editingScope)}
                      disabled={busy || !project.enabledTargets.includes(activeTarget)}
                      onClick={() => { if (!editingScope) handleCustomizeTarget(activeTarget) }}
                    >
                      {wt('scope.only', { target: scopeTargetLabel })}
                    </button>
                  </div>
                ) : null}
              </section>
              <div className={styles.wallScroll}>
                {scenarioGalleryPanel}
                {publicInformation}
              </div>
            </div>
            <aside
              className={styles.settingsRail}
              aria-label={wt('workbench.settingsRegion')}
              data-sheet-host="settings"
              data-sheet-open={settingsSheet ? 'true' : undefined}
            >
              {readOnlyNotice}
              {([
                ['source', sourcePanel],
                ['foreground', foregroundPanel],
                ['background', backgroundPanel],
                ['targets', targetPanel],
                ['extras', extrasPanel],
              ] as const).map(([id, panel]) => (
                <div key={id} id={`workbench-sheet-${id}`} className={styles.sheetSection} data-workbench-sheet={id} data-open={settingsSheet === id ? 'true' : undefined}>
                  <button
                    type="button"
                    className={styles.sheetClose}
                    aria-label={wt('sheet.close', { section: settingsSections.find((section) => section.id === id)?.label ?? id })}
                    onClick={() => {
                      setSettingsSheet(undefined)
                      dockButtonRefs.current[id]?.focus({ preventScroll: true })
                    }}
                  >
                    <svg viewBox="0 0 14 14" aria-hidden="true" focusable="false"><path d="M2 2l10 10M12 2 2 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
                  </button>
                  {panel}
                </div>
              ))}
            </aside>
            <aside
              className={styles.inspectorDrawer}
              aria-label={wt('workbench.inspectorRegion')}
              data-sheet-host="inspector"
              data-sheet-open={inspectorOpen ? 'true' : undefined}
            >
              <div className={styles.inspectorHead}>
                <h2>{wt('workbench.inspector')}</h2>
                <button
                  type="button"
                  className={styles.inspectorToggle}
                  aria-label={wt('workbench.collapse')}
                  onClick={() => {
                    setInspectorOpen(false)
                    dockButtonRefs.current.inspector?.focus({ preventScroll: true })
                  }}
                >
                  <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true" focusable="false"><path d="M2 2l10 10M12 2 2 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
                </button>
              </div>
              {livePreflightPanel}
              {doctorPanel}
              {artifactGalleryPanel}
            </aside>
            <WorkbenchStatusLine className={styles.statusLine} displayLocale={displayLocale} status={status} />
            <div className={styles.dock} role="group" aria-label={wt('dock.label')}>
              {settingsSections.map((section) => (
                <button
                  key={section.id}
                  ref={(node) => { dockButtonRefs.current[section.id] = node }}
                  type="button"
                  className={styles.dockButton}
                  aria-expanded={settingsSheet === section.id}
                  aria-controls={`workbench-sheet-${section.id}`}
                  onClick={() => setSettingsSheet(settingsSheet === section.id ? undefined : section.id, settingsSheet !== section.id)}
                >
                  {section.id === 'source' && project ? <span className={styles.dockSourceSwatch} aria-hidden="true" /> : null}
                  <span>{section.label}</span>
                  {section.id === 'foreground' && editingRecipe ? (
                    <small className={styles.dockValue} data-value={`${Math.round(editingRecipe.foreground.scale * 100)}%`} aria-hidden="true" />
                  ) : null}
                  {section.id === 'targets' && project ? (
                    <small className={styles.dockValue} data-value={String(project.enabledTargets.length)} aria-hidden="true" />
                  ) : null}
                </button>
              ))}
              <span className={styles.dockDivider} aria-hidden="true" />
              <div className={styles.statusPill} role="group" aria-label={wt('workbench.statusDock')}>
                <button
                  ref={(node) => { dockButtonRefs.current.inspector = node }}
                  type="button"
                  className={styles.statusDoctor}
                  aria-label={`${t('doctor.heading')} · ${doctorPresentation.label}`}
                  aria-expanded={inspectorOpen}
                  disabled={!project}
                  onClick={(event) => {
                    if (inspectorOpen) setInspectorOpen(false)
                    else openDoctor(event.currentTarget)
                  }}
                >
                  <span className={`${styles.inspectorMiniDot} ${doctorPresentation.indicator}`} aria-hidden="true" />
                  <strong aria-hidden="true">{t('doctor.heading')}</strong>
                  {/* Status text is drawn from the attribute so the Doctor panel stays its only text source. */}
                  <span className={styles.statusDoctorLabel} data-status={doctorPresentation.dockLabel} aria-hidden="true" />
                </button>
                {downloadButton}
              </div>
            </div>
          </>
        )}
      </main>
      {downloadReviewPanel}
      {helpPanel}
    </div>
  )
}
