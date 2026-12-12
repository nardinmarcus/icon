import type { BackgroundColorField, BackgroundDraft, BackgroundFieldError, WorkbenchActivity, WorkbenchCopy, WorkbenchStatus } from './workbench-types'
import type { BackgroundRecipe, Color, ProjectDocument } from '../../model/types'
import type { ChangeEvent, Dispatch, RefObject, SetStateAction } from 'react'
import type { useRecipeEditing } from './use-recipe-editing'
import type { useSourceImport } from './use-source-import'
import { colorFromHex, colorHex, percentage } from './format'
import { defaultBackgroundColor } from './app-defaults'
import { rasterImporter } from '../../import/raster'
import { type ProjectHistory, commitProject, updateProjectGesture } from '../../history/project-history'
import { workbenchMessage } from '../../presentation/workbench-messages'

type UseBackgroundEditingDeps = Readonly<{
  activeRecipeFor: ReturnType<typeof useRecipeEditing>['activeRecipeFor']
  background: BackgroundRecipe | undefined
  backgroundDraft: BackgroundDraft | undefined
  backgroundImageInputRef: RefObject<HTMLInputElement | null>
  busy: boolean
  clearSupersededSourceImport: ReturnType<typeof useSourceImport>['clearSupersededSourceImport']
  editProjectRecipe: ReturnType<typeof useRecipeEditing>['editProjectRecipe']
  project: ProjectDocument | undefined
  setActivity: Dispatch<SetStateAction<WorkbenchActivity | undefined>>
  setBackgroundDraft: Dispatch<SetStateAction<BackgroundDraft | undefined>>
  setBackgroundError: Dispatch<SetStateAction<BackgroundFieldError | undefined>>
  setBackgroundImageError: Dispatch<SetStateAction<WorkbenchCopy | undefined>>
  setHistory: Dispatch<SetStateAction<ProjectHistory | undefined>>
  setSelectingExampleId: Dispatch<SetStateAction<string | undefined>>
  updateStatus: (value: WorkbenchStatus) => void
  userActionGenerationRef: RefObject<number>
}>

export function useBackgroundEditing({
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
  userActionGenerationRef,
}: UseBackgroundEditingDeps) {
  function commitBackgroundKind(kind: ProjectDocument['recipe']['background']['kind']) {
    if (kind === 'image') {
      if (background?.kind !== 'image') backgroundImageInputRef.current?.click()
      return
    }
    setHistory((current) => {
      if (!current) return current
      const activeRecipe = activeRecipeFor(current.present)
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
    const generation = userActionGenerationRef.current + 1
    userActionGenerationRef.current = generation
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
      if (userActionGenerationRef.current !== generation) return
      setHistory((current) => {
        if (!current) return current
        const activeRecipe = activeRecipeFor(current.present)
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
      if (userActionGenerationRef.current !== generation) return
      setBackgroundImageError(caught instanceof Error ? caught.message : workbenchMessage('error.backgroundImport'))
      updateStatus(workbenchMessage('status.backgroundImportFailed'))
    } finally {
      if (userActionGenerationRef.current === generation) setActivity(undefined)
    }
  }

  function commitBackgroundFit(fit: 'cover' | 'contain') {
    setHistory((current) => {
      if (!current) return current
      const activeRecipe = activeRecipeFor(current.present)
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
      const activeRecipe = activeRecipeFor(current.present)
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
      const activeRecipe = activeRecipeFor(current.present)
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
      const activeRecipe = activeRecipeFor(current.present)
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

  return {
    commitBackgroundColor,
    commitBackgroundFit,
    commitBackgroundKind,
    displayedBackgroundColor,
    handleBackgroundAngleChange,
    handleBackgroundImage,
    handleBackgroundPositionChange,
  }
}
