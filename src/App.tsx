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
import { type DoctorIssue } from './diagnostics/issues'
import { createLivePreflightSnapshot } from './diagnostics/live-preflight'
import type { BackgroundRecipe, CatalogLicense, Color, ForegroundRecipe, ImportedSource, ProjectDocument, Target } from './model/types'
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
  displayLocaleOptions,
  localizedMessage,
  translateLocalizedMessage,
} from './presentation/display-locale'
import {
  readSystemAppearance,
} from './presentation/appearance-preference'
import {
  createWorkbenchTranslator,
  translateStoredWorkbenchMessage,
  workbenchMessage,
} from './presentation/workbench-messages'
import { projectDownloadReview } from './presentation/download-review'
import { isBrowserDisplayableArtifact, projectArtifactGallery, type ArtifactGalleryProjection } from './presentation/artifact-gallery'
import { useArtifactPreview } from './presentation/use-artifact-preview'
import { useDeliveryLifecycle } from './presentation/use-delivery-lifecycle'
import { reconcileDownloadReviewTreeItemId, type DoctorState, type DeliveryEvent } from './presentation/delivery-lifecycle'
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
import { targetRecipeEditor, androidAdaptiveSpec, webMaskableSafeZone } from './workbench/app/platform-fixtures'
import type { LivePreflightState } from './workbench/app/live-preflight-state'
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
import { triggerDownload } from './workbench/app/trigger-download'
import { useDownloadActions } from './workbench/app/use-download-actions'
import {
  targets,
  currentWorkbenchPlatform,
  enabledSupportedTargetsFor,
  createTargetRefRecord,
  defaultSourceFontId,
  defaultSourceTextSpacing,
  defaultTargetScopes,
  targetScopeMessageIds,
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
  const [livePreflightState, setLivePreflightState] = useState<LivePreflightState>()
  const [doctorExpanded, setDoctorExpanded] = useState(false)
  const [shareReturnFocusRevision, setShareReturnFocusRevision] = useState(0)
  const [selectedArtifactIdentity, setSelectedArtifactIdentity] = useState<string>()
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
  function receiveDeliveryEvent(event: DeliveryEvent) {
    switch (event.kind) {
      case 'reset':
      case 'inspection-changed':
        setSelectedArtifactIdentity(undefined)
        break
      case 'preparing':
        pendingArtifactGalleryQualificationEdit.current = undefined
        setError((current) => current?.surface === 'doctor' ? undefined : current)
        break
      case 'download-started':
        pendingDownloadReviewFocus.current = true
        setError(undefined)
        break
      case 'review-dismissed':
        pendingDownloadReviewFocus.current = false
        if (event.destination) window.setTimeout(() => {
          const destination = event.destination === 'critical-update' ? criticalUpdateNoticeRef : downloadButtonRef
          destination.current?.focus({ preventScroll: true })
        }, 0)
        break
      case 'failed':
        if (event.downloading) pendingDoctorFocus.current = true
        setError({ surface: 'doctor', message: event.error instanceof Error ? event.error.message : workbenchMessage('error.export') })
        updateStatus(workbenchMessage('status.exportStopped'))
        break
      case 'downloaded':
        pendingDoctorFocus.current = true
        updateStatus(localizedMessage('status.downloaded', { filename: event.filename, artifactCount: event.artifactCount }))
        break
      case 'warning-review':
        updateStatus(workbenchMessage('status.warningReview', { count: event.count }))
        break
      default: {
        const messages = {
          'review-ready': 'status.downloadReviewReady',
          'review-confirmed': 'status.downloadReviewConfirmed',
          'warning-continued': 'status.warningContinued',
          cancelled: 'status.exportCancelled',
          blocked: 'status.exportBlocked',
        } as const
        updateStatus(workbenchMessage(messages[event.kind]))
      }
    }
  }
  useLayoutEffect(() => {
    historyRef.current = history
  }, [history])
  // The lifecycle reads these refs when it syncs, not to render output; kept as-is from the pre-split App.
  // eslint-disable-next-line react-hooks/refs
  const [delivery, deliverySnapshot] = useDeliveryLifecycle({
    project: history?.present,
    target: activeTarget,
    editing: hasProjectGestureChange(history),
    canExport: () => pwa.updatePolicy.state !== 'blocked' && pwa.canExport(),
    // eslint-disable-next-line react-hooks/refs
    qualificationStartedAt: pendingArtifactGalleryQualificationEdit.current?.startedAt,
  }, {
    exporter,
    handoff: (result) => triggerDownload(result.bytes, result.filename, 'application/zip'),
    onEvent: receiveDeliveryEvent,
    isProjectCurrent: (candidate) => historyRef.current?.present === candidate,
  })
  const { doctor: doctorResult, gallery: artifactGallery, downloadReview, warningReview } = deliverySnapshot
  const activity = deliverySnapshot.downloading ? 'export' : otherActivity

  const t = createTranslator(displayLocale)
  const wt = createWorkbenchTranslator(displayLocale)
  const workbenchPlatform = currentWorkbenchPlatform()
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
      t={t}
      textDraftDirty={textDraftDirty}
      warningReviewReady={warningReviewReady}
      wt={wt}
    />
  )

  const publicInformation = <PublicFooter wt={wt} />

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
            disabled={helpOpen || Boolean(activeDownloadReview)}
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
      {downloadReviewPanel}
      {helpPanel}
    </div>
  )
}
