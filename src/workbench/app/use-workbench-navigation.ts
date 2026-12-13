import type { Dispatch, KeyboardEvent, RefObject, SetStateAction } from 'react'
import type { ProjectDocument, Target } from '../../model/types'
import type { RecipeIntentState, TargetScope } from '../target-recipe-editor'
import type { ScenarioGalleryId, ScenarioGalleryItem } from '../../presentation/scenario-gallery'
import type { WorkbenchCommand } from '../command-registry'
import type { WorkbenchStatus } from './workbench-types'
import type { useSourceImport } from './use-source-import'
import { isolateProject } from '../../model/project'
import { scenarioGalleryScenarios } from './scenario-catalog'
import { sourceViewForProject } from './app-defaults'
import { type PreviewScene, previewScenes } from './preview-scenes'
import { type SourceView, sourceTabs } from './source-catalog'
import { workbenchMessage } from '../../presentation/workbench-messages'
import { revealInClosedSheet } from './responsive-layout'
import { targetRecipeEditor } from './platform-fixtures'

type UseWorkbenchNavigationDeps = Readonly<{
  focusLayersDestination: (destination: 'foreground' | 'background') => void
  activeScope: TargetScope
  activeTarget: Target
  busy: boolean
  clearSourceDragState: ReturnType<typeof useSourceImport>['clearSourceDragState']
  compareAvailable: boolean
  compareBaseline: ProjectDocument | undefined
  compareMatchesCurrent: boolean
  customizeOpen: boolean
  dispatchWorkbenchCommandRef: RefObject<(
    command: WorkbenchCommand,
    invocation: 'visible' | 'shortcut',
    eventTarget: EventTarget | null,
  ) => boolean>
  layersBackgroundOwnerScope: TargetScope | undefined
  layersBackgroundState: RecipeIntentState
  layersForegroundOwnerScope: TargetScope | undefined
  layersForegroundState: RecipeIntentState
  pendingCompareEntryFocusRef: RefObject<boolean>
  pendingCompareFocusRef: RefObject<boolean>
  pendingLayersFocusRef: RefObject<'foreground' | 'background' | undefined>
  previewSceneRefsRef: RefObject<Record<PreviewScene, HTMLButtonElement | null>>
  project: ProjectDocument | undefined
  scenarioGalleryRefsRef: RefObject<Partial<Record<ScenarioGalleryId, HTMLButtonElement | null>>>
  setActiveTarget: Dispatch<SetStateAction<Target>>
  setCompareBaseline: Dispatch<SetStateAction<ProjectDocument | undefined>>
  setCustomizeOpen: Dispatch<SetStateAction<boolean>>
  setPreviewScene: Dispatch<SetStateAction<PreviewScene>>
  setSelectedScenarioId: Dispatch<SetStateAction<ScenarioGalleryId>>
  setSourceView: Dispatch<SetStateAction<SourceView>>
  setTargetScopes: Dispatch<SetStateAction<Readonly<Record<Target, TargetScope>>>>
  sourceTabRefsRef: RefObject<Record<SourceView, HTMLButtonElement | null>>
  sourceViewGenerationRef: RefObject<number>
  updateStatus: (value: WorkbenchStatus) => void
}>

export function useWorkbenchNavigation({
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
  pendingCompareEntryFocusRef,
  pendingCompareFocusRef,
  pendingLayersFocusRef,
  previewSceneRefsRef,
  project,
  scenarioGalleryRefsRef,
  setActiveTarget,
  setCompareBaseline,
  setCustomizeOpen,
  setPreviewScene,
  setSelectedScenarioId,
  setSourceView,
  setTargetScopes,
  sourceTabRefsRef,
  sourceViewGenerationRef,
  updateStatus,
}: UseWorkbenchNavigationDeps) {
  function activateSourceView(view: SourceView, focus = false) {
    clearSourceDragState()
    sourceViewGenerationRef.current += 1
    setSourceView(view)
    const tab = sourceTabRefsRef.current[view]
    if (focus && tab) {
      revealInClosedSheet(tab)
      tab.focus()
    }
  }

  function handleBrowseIcons() {
    const tab = sourceTabRefsRef.current.icons
    if (tab) revealInClosedSheet(tab)
    activateSourceView('icons')
    window.setTimeout(() => document.getElementById('source-icon-search')?.focus({ preventScroll: true }), 0)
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
    if (focus) previewSceneRefsRef.current[scene]?.focus()
  }

  function activateGalleryScenario(scenario: ScenarioGalleryItem, focus = false) {
    if (!project?.enabledTargets.includes(scenario.target)) return
    setSelectedScenarioId(scenario.id)
    setActiveTarget(scenario.target)
    setTargetScopes((current) => ({ ...current, [scenario.target]: scenario.scope }))
    // Customize follows the user to another platform's root scene, but never silently into a
    // non-default variant: editing iOS Dark, for example, makes that appearance part of delivery.
    if (scenario.scope !== targetRecipeEditor.scopeCatalogFor(scenario.target).defaultScope) setCustomizeOpen(false)
    if (focus) scenarioGalleryRefsRef.current[scenario.id]?.focus()
  }

  function handleStartCompare() {
    if (!project || !compareAvailable) return
    pendingCompareEntryFocusRef.current = true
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
    pendingCompareFocusRef.current = true
    setCompareBaseline(undefined)
    updateStatus(workbenchMessage('status.compareExited'))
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
      pendingLayersFocusRef.current = destination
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
    const accepted = dispatchWorkbenchCommandRef.current(
      { id: 'preview.scenario.select', payload: { scenarioId: nextScenario.id } },
      'visible',
      event.currentTarget,
    )
    if (accepted) scenarioGalleryRefsRef.current[nextScenario.id]?.focus()
  }

  return {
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
  }
}
