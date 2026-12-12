import type { BackgroundDraft, BackgroundFieldError, WorkbenchCopy, WorkbenchError, WorkbenchStatus } from './workbench-types'
import type { ChangeEvent, ClipboardEvent as ReactClipboardEvent, Dispatch, DragEvent as ReactDragEvent, FormEvent, RefObject, SetStateAction } from 'react'
import type { ImportedCatalog, ImportedSource, ProjectDocument, SourceOrigin } from '../../model/types'
import type { ReadOnlyProjectOpenResult } from '../../project-file/icon-project'
import type { SourceView } from './source-catalog'
import type { WorkbenchTranslator } from './translators'
import type { useTextDraft } from '../../source-text/use-text-draft'
import { IconError } from '../../core/IconError'
import { colorFromHex } from './format'
import { createDefaultProject, replaceProjectSource } from '../../model/project'
import { importSvgSource } from '../../import/svg-source'
import { localizedMessage } from '../../presentation/display-locale'
import { rasterImporter } from '../../import/raster'
import { sourceExampleCatalog } from '../../source-examples/catalog'
import { sourceFontName } from './recipe-catalog'
import { sourceIdentityKey } from '../../model/source-identity'
import { type ProjectHistory, commitProject, createProjectHistory } from '../../history/project-history'
import { type SourceIconActionOutcome, type SourceIconResult, type createSourceIconsService, sourceIconResultIdentity } from '../../source-icons/service'
import { type SourceTransferKind, isEditableControl, parseSourceTransfer } from '../../import/source-transfer'
import { workbenchMessage } from '../../presentation/workbench-messages'

function replaceSourceHistory(
  history: ProjectHistory | undefined,
  source: ImportedSource,
  origin: SourceOrigin,
): ProjectHistory {
  if (!history) return createProjectHistory(createDefaultProject(source, origin))
  return commitProject(history, replaceProjectSource(history.present, source, origin))
}

type UseSourceImportDeps = Readonly<{
  activeSampleId: string | undefined
  busy: boolean
  currentCatalogResult: SourceIconResult | undefined
  discardCompareBaseline: () => void
  history: ProjectHistory | undefined
  historyRef: RefObject<ProjectHistory | undefined>
  pendingImportPerformanceRef: RefObject<number | undefined>
  project: ProjectDocument | undefined
  rawSvgDraft: string
  setActiveCatalogResult: Dispatch<SetStateAction<SourceIconResult | undefined>>
  setBackgroundDraft: Dispatch<SetStateAction<BackgroundDraft | undefined>>
  setBackgroundError: Dispatch<SetStateAction<BackgroundFieldError | undefined>>
  setBackgroundImageError: Dispatch<SetStateAction<WorkbenchCopy | undefined>>
  setCatalogAction: Dispatch<SetStateAction<'select' | 'style' | 'color' | undefined>>
  setError: Dispatch<SetStateAction<WorkbenchError | undefined>>
  setHistory: Dispatch<SetStateAction<ProjectHistory | undefined>>
  setRawSvgError: Dispatch<SetStateAction<string | undefined>>
  setReadOnlyProject: Dispatch<SetStateAction<ReadOnlyProjectOpenResult | undefined>>
  setSelectingExampleId: Dispatch<SetStateAction<string | undefined>>
  setSourceDragActive: Dispatch<SetStateAction<boolean>>
  setSourceImporting: Dispatch<SetStateAction<boolean>>
  setSourceView: Dispatch<SetStateAction<SourceView>>
  sourceDragDepthRef: RefObject<number>
  sourceIcons: ReturnType<typeof createSourceIconsService>
  sourceImporting: boolean
  sourceImportingRef: RefObject<boolean>
  textDraft: ReturnType<typeof useTextDraft>[1]['text']
  textDraftLifecycle: ReturnType<typeof useTextDraft>[0]
  textFontId: ReturnType<typeof useTextDraft>[1]['fontId']
  updateStatus: (value: WorkbenchStatus) => void
  userActionGenerationRef: RefObject<number>
  wt: WorkbenchTranslator
}>

export function useSourceImport({
  activeSampleId,
  busy,
  currentCatalogResult,
  discardCompareBaseline,
  history,
  historyRef,
  pendingImportPerformanceRef,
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
  sourceDragDepthRef,
  sourceIcons,
  sourceImporting,
  sourceImportingRef,
  textDraft,
  textDraftLifecycle,
  textFontId,
  updateStatus,
  userActionGenerationRef,
  wt,
}: UseSourceImportDeps) {
  async function applyCatalogAction(
    action: 'select' | 'style' | 'color',
    result: SourceIconResult,
    operation: () => Promise<SourceIconActionOutcome<ImportedCatalog>>,
  ) {
    if (!sourceIcons || busy) return
    const generation = userActionGenerationRef.current + 1
    userActionGenerationRef.current = generation
    clearSupersededSourceImport()
    setSelectingExampleId(undefined)
    setCatalogAction(action)
    setError(undefined)
    setBackgroundImageError(undefined)
    try {
      const outcome = await operation()
      if (userActionGenerationRef.current !== generation || outcome.status === 'superseded') return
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
      textDraftLifecycle.reset(undefined)
      setActiveCatalogResult(result)
      setBackgroundDraft(undefined)
      setBackgroundError(undefined)
      setBackgroundImageError(undefined)
      updateStatus(workbenchMessage('status.iconSelected', { name: outcome.value.name }))
    } finally {
      if (userActionGenerationRef.current === generation) setCatalogAction(undefined)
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

  function clearSupersededSourceImport() {
    clearSourceDragState()
    if (!sourceImportingRef.current) return
    sourceImportingRef.current = false
    pendingImportPerformanceRef.current = undefined
    setSourceImporting(false)
  }

  function clearSourceDragState() {
    sourceDragDepthRef.current = 0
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
    pendingImportPerformanceRef.current = startedAt
    const generation = userActionGenerationRef.current + 1
    userActionGenerationRef.current = generation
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
      if (userActionGenerationRef.current !== generation) return
      const nextHistory = replaceSourceHistory(historyRef.current, source, { kind: 'upload' })
      historyRef.current = nextHistory
      setHistory(nextHistory)
      setReadOnlyProject(undefined)
      setSourceView('image')
      textDraftLifecycle.reset(undefined)
      setBackgroundDraft(undefined)
      setBackgroundError(undefined)
      setBackgroundImageError(undefined)
      updateStatus(workbenchMessage(source.kind === 'raster'
        ? 'status.sourceRasterReady'
        : source.kind === 'safe-svg'
          ? 'status.sourceSafeSvgReady'
          : 'status.sourceVectorReady'))
    } catch (caught) {
      if (userActionGenerationRef.current !== generation) return
      pendingImportPerformanceRef.current = undefined
      setError({
        surface: 'source',
        sourceControl: 'image',
        message: caught instanceof Error ? caught.message : workbenchMessage('error.importSource'),
      })
    } finally {
      if (userActionGenerationRef.current === generation) {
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
    const generation = userActionGenerationRef.current + 1
    userActionGenerationRef.current = generation
    clearSupersededSourceImport()
    sourceImportingRef.current = true
    setSourceImporting(true)
    setSelectingExampleId(undefined)
    setError(undefined)
    setRawSvgError(undefined)
    setBackgroundImageError(undefined)
    try {
      const source = await importSvgSource({ name: 'Pasted SVG.svg', text: rawSvgDraft })
      if (userActionGenerationRef.current !== generation) return
      const nextHistory = replaceSourceHistory(historyRef.current, source, { kind: 'upload' })
      historyRef.current = nextHistory
      setHistory(nextHistory)
      setReadOnlyProject(undefined)
      setSourceView('image')
      textDraftLifecycle.reset(undefined)
      setBackgroundDraft(undefined)
      setBackgroundError(undefined)
      setBackgroundImageError(undefined)
      updateStatus(workbenchMessage(source.kind === 'safe-svg'
        ? 'status.sourceSafeSvgReady'
        : 'status.sourceVectorReady'))
    } catch (caught) {
      if (userActionGenerationRef.current !== generation) return
      setRawSvgError(caught instanceof Error ? caught.message : wt('error.importSource'))
      updateStatus(workbenchMessage('status.imageRejected'))
    } finally {
      if (userActionGenerationRef.current === generation) {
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
    sourceDragDepthRef.current += 1
    setSourceDragActive(true)
  }

  function handleSourceDragOver(event: ReactDragEvent<HTMLDivElement>) {
    if (busy) return
    event.preventDefault()
  }

  function handleSourceDragLeave(event: ReactDragEvent<HTMLDivElement>) {
    event.preventDefault()
    sourceDragDepthRef.current = Math.max(0, sourceDragDepthRef.current - 1)
    if (sourceDragDepthRef.current === 0) setSourceDragActive(false)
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
    userActionGenerationRef.current += 1
    clearSupersededSourceImport()
    setSelectingExampleId(undefined)
    pendingImportPerformanceRef.current = undefined
    setError({ surface: 'source', sourceControl: 'image', message })
    updateStatus(workbenchMessage('status.imageRejected'))
  }

  async function handleExampleChange(id: string) {
    if (busy || activeSampleId === id) return
    discardCompareBaseline()
    const generation = userActionGenerationRef.current + 1
    userActionGenerationRef.current = generation
    clearSupersededSourceImport()
    setSelectingExampleId(id)
    setError(undefined)
    setBackgroundImageError(undefined)
    try {
      const selected = await sourceExampleCatalog.select(id)
      if (userActionGenerationRef.current !== generation) return
      setHistory((current) => replaceSourceHistory(current, selected.source, selected.origin))
      setReadOnlyProject(undefined)
      setSourceView('image')
      textDraftLifecycle.reset(undefined)
      setBackgroundDraft(undefined)
      setBackgroundError(undefined)
      setBackgroundImageError(undefined)
      updateStatus(localizedMessage('status.sampleSelected', { sampleName: selected.origin.sampleName }))
    } catch (caught) {
      if (userActionGenerationRef.current !== generation) return
      setError({
        surface: 'source',
        sourceControl: 'image',
        message: caught instanceof Error ? caught.message : workbenchMessage('error.importSample'),
      })
      updateStatus(workbenchMessage('status.sampleFailed'))
    } finally {
      if (userActionGenerationRef.current === generation) setSelectingExampleId(undefined)
    }
  }

  function handleTextSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const source = textDraftLifecycle.sourceForApply(busy)
    if (!source) return
    discardCompareBaseline()
    userActionGenerationRef.current += 1
    clearSupersededSourceImport()
    setSelectingExampleId(undefined)
    setError(undefined)
    try {
      const next = replaceSourceHistory(history, source, { kind: 'text' })
      textDraftLifecycle.acceptApplied(next.present)
      setHistory(next)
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

  return {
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
  }
}
