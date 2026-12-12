import { triggerDownload } from './trigger-download'
import type { BackgroundDraft, BackgroundFieldError, WorkbenchCopy, WorkbenchError, WorkbenchStatus } from './workbench-types'
import type { ChangeEvent, Dispatch, RefObject, SetStateAction } from 'react'
import type { ForegroundEffect, ProjectDocument, SharedRecipe, Target } from '../../model/types'
import type { SourceView } from './source-catalog'
import type { TargetScope } from '../target-recipe-editor'
import type { WorkbenchTranslator } from './translators'
import type { useSourceImport } from './use-source-import'
import type { useTextDraft } from '../../source-text/use-text-draft'
import { firstEnabledSupportedTarget, hasProjectGestureChange, sourceViewForProject } from './app-defaults'
import { foregroundEffectDefinition } from './recipe-catalog'
import { percentage } from './format'
import { readArtifactGalleryQualificationContext } from '../../performance/metrics'
import { sourceIdentityKey } from '../../model/source-identity'
import { targetRecipeEditor } from './platform-fixtures'
import { type ForegroundNumericField, type RecipeNumericDraft, type RecipeNumericField, recipeNumericFieldLabels } from './recipe-numeric'
import { type ProjectHistory, beginProjectGesture, cancelProjectGesture, commitProject, endProjectGesture, redoProject, undoProject, updateProjectGesture } from '../../history/project-history'
import { type ReadOnlyProjectOpenResult, saveReadOnlyAssets } from '../../project-file/icon-project'
import { type RecipePreset, recipePresetCatalog } from '../../recipe-presets/catalog'
import { type RecipePresetDiffValue, applyRecipePresetToHistory } from '../../recipe-presets/recipe-presets'
import { workbenchMessage } from '../../presentation/workbench-messages'

type UseRecipeEditingDeps = Readonly<{
  activeTarget: Target
  busy: boolean
  clearSupersededSourceImport: ReturnType<typeof useSourceImport>['clearSupersededSourceImport']
  discardCompareBaseline: () => void
  editingScope: { target: Target; scope: TargetScope } | undefined
  foregroundEffect: ForegroundEffect
  history: ProjectHistory | undefined
  historyRef: RefObject<ProjectHistory | undefined>
  pendingArtifactGalleryQualificationEditRef: RefObject<Readonly<{
    startedAt: number
  }> | undefined>
  pendingPreviewPerformanceRef: RefObject<number | undefined>
  project: ProjectDocument | undefined
  readOnlyProject: ReadOnlyProjectOpenResult | undefined
  recipeNumericDraft: RecipeNumericDraft | undefined
  recipeNumericEditingRef: RefObject<boolean>
  recoverySaveEpochRef: RefObject<number>
  selectedRecipePreset: RecipePreset | undefined
  setActiveTarget: Dispatch<SetStateAction<Target>>
  setBackgroundDraft: Dispatch<SetStateAction<BackgroundDraft | undefined>>
  setBackgroundError: Dispatch<SetStateAction<BackgroundFieldError | undefined>>
  setBackgroundImageError: Dispatch<SetStateAction<WorkbenchCopy | undefined>>
  setCustomizeOpen: Dispatch<SetStateAction<boolean>>
  setError: Dispatch<SetStateAction<WorkbenchError | undefined>>
  setHistory: Dispatch<SetStateAction<ProjectHistory | undefined>>
  setRecipeNumericDraft: Dispatch<SetStateAction<RecipeNumericDraft | undefined>>
  setRecipePresetLoading: Dispatch<SetStateAction<boolean>>
  setRecoverySaveRevision: Dispatch<SetStateAction<number>>
  setSelectedRecipePreset: Dispatch<SetStateAction<RecipePreset | undefined>>
  setSelectingExampleId: Dispatch<SetStateAction<string | undefined>>
  setSourceView: Dispatch<SetStateAction<SourceView>>
  skipRecipeRecoveryProjectRef: RefObject<ProjectDocument | undefined>
  textDraftLifecycle: ReturnType<typeof useTextDraft>[0]
  updateStatus: (value: WorkbenchStatus) => void
  userActionGenerationRef: RefObject<number>
  wt: WorkbenchTranslator
}>

export function useRecipeEditing({
  activeTarget,
  busy,
  clearSupersededSourceImport,
  discardCompareBaseline,
  editingScope,
  foregroundEffect,
  history,
  historyRef,
  pendingArtifactGalleryQualificationEditRef,
  pendingPreviewPerformanceRef,
  project,
  readOnlyProject,
  recipeNumericDraft,
  recipeNumericEditingRef,
  recoverySaveEpochRef,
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
  skipRecipeRecoveryProjectRef,
  textDraftLifecycle,
  updateStatus,
  userActionGenerationRef,
  wt,
}: UseRecipeEditingDeps) {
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
    const recipe = activeRecipeFor(current)
    const nextRecipe = edit(recipe)
    return editingScope
      ? targetRecipeEditor.update(current, {
          type: 'apply-recipe',
          target: editingScope.target,
          scope: editingScope.scope,
          recipe: nextRecipe,
        })
      : { ...current, recipe: nextRecipe }
  }

  function activeRecipeFor(current: ProjectDocument): SharedRecipe {
    return editingScope
      ? targetRecipeEditor.inspect(current, editingScope.target, editingScope.scope).recipe
      : current.recipe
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
    pendingPreviewPerformanceRef.current = startedAt
    setHistory((current) => {
      if (!current) return current
      const next = editedForegroundProject(current.present, field, value)
      return current.gestureStart ? updateProjectGesture(current, next) : commitProject(current, next)
    })
    updateStatus(workbenchMessage('status.recipeValue', { label, value: percentage(value, signed) }))
  }

  function finishRecipeNumericEdit(field: RecipeNumericField) {
    if (!recipeNumericEditingRef.current) return
    const activeHistory = historyRef.current
    const changed = hasProjectGestureChange(activeHistory)
    recipeNumericEditingRef.current = false
    if (recipeNumericDraft?.error) {
      updateStatus(workbenchMessage('status.recipeInvalid', { label: recipeNumericFieldLabels[field] }))
    }
    setRecipeNumericDraft(undefined)
    handleForegroundPointerEnd()
    if (changed) {
      recoverySaveEpochRef.current += 1
      setRecoverySaveRevision(recoverySaveEpochRef.current)
    }
  }

  function cancelRecipeNumericEdit(field: RecipeNumericField) {
    if (!recipeNumericEditingRef.current) return
    const activeHistory = historyRef.current
    if (activeHistory?.gestureStart) skipRecipeRecoveryProjectRef.current = activeHistory.gestureStart
    recipeNumericEditingRef.current = false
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
    recipeNumericEditingRef.current = true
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
      pendingArtifactGalleryQualificationEditRef.current = Object.freeze({ startedAt })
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
    userActionGenerationRef.current += 1
    clearSupersededSourceImport()
    setSelectingExampleId(undefined)
    const next = undoProject(history)
    textDraftLifecycle.reconcile(next.present)
    if (sourceIdentityKey(next.present) !== sourceIdentityKey(history.present)) discardCompareBaseline()
    setHistory(next)
    if (!next.present.enabledTargets.includes(activeTarget)) {
      setActiveTarget(firstEnabledSupportedTarget(next.present))
      setCustomizeOpen(false)
    }
    if (sourceIdentityKey(next.present) !== sourceIdentityKey(history.present)) {
      setSourceView(sourceViewForProject(next.present))
    }
    setBackgroundDraft(undefined)
    setBackgroundError(undefined)
    setBackgroundImageError(undefined)
    updateStatus(workbenchMessage('status.undo'))
  }

  function handleRedo() {
    if (!history) return
    userActionGenerationRef.current += 1
    clearSupersededSourceImport()
    setSelectingExampleId(undefined)
    const next = redoProject(history)
    textDraftLifecycle.reconcile(next.present)
    if (sourceIdentityKey(next.present) !== sourceIdentityKey(history.present)) discardCompareBaseline()
    setHistory(next)
    if (!next.present.enabledTargets.includes(activeTarget)) {
      setActiveTarget(firstEnabledSupportedTarget(next.present))
      setCustomizeOpen(false)
    }
    if (sourceIdentityKey(next.present) !== sourceIdentityKey(history.present)) {
      setSourceView(sourceViewForProject(next.present))
    }
    setBackgroundDraft(undefined)
    setBackgroundError(undefined)
    setBackgroundImageError(undefined)
    updateStatus(workbenchMessage('status.redo'))
  }

  return {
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
  }
}
