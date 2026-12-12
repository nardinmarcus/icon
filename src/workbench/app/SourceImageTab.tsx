import type {
  ChangeEvent,
  ClipboardEvent,
  Dispatch,
  DragEvent,
  FormEvent,
  RefObject,
  SetStateAction,
} from 'react'
import sharedStyles from '../../App.module.css'
import styles from './SourceImageTab.module.css'
import type { ProjectDocument } from '../../model/types'
import type { SourceView } from './source-catalog'
import type { WorkbenchTranslator } from './translators'
import type { WorkbenchError } from './workbench-types'

type SourceImageTabProps = Readonly<{
  busy: boolean
  clearSourceDragState: () => void
  error: WorkbenchError | undefined
  handleFile: (event: ChangeEvent<HTMLInputElement>) => void
  handleRawSvgSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>
  handleSourceDragEnter: (event: DragEvent<HTMLDivElement>) => void
  handleSourceDragLeave: (event: DragEvent<HTMLDivElement>) => void
  handleSourceDragOver: (event: DragEvent<HTMLDivElement>) => void
  handleSourceDrop: (event: DragEvent<HTMLDivElement>) => void
  handleSourcePaste: (event: ClipboardEvent<HTMLDivElement>) => void
  project: ProjectDocument | undefined
  rawSvgDraft: string
  rawSvgError: string | undefined
  setRawSvgDraft: Dispatch<SetStateAction<string>>
  setRawSvgError: Dispatch<SetStateAction<string | undefined>>
  sourceDragActive: boolean
  sourceFileInputRef: RefObject<HTMLInputElement | null>
  sourceImporting: boolean
  sourceView: SourceView
  wt: WorkbenchTranslator
}>

export function SourceImageTab({
  busy,
  clearSourceDragState,
  error,
  handleFile,
  handleRawSvgSubmit,
  handleSourceDragEnter,
  handleSourceDragLeave,
  handleSourceDragOver,
  handleSourceDrop,
  handleSourcePaste,
  project,
  rawSvgDraft,
  rawSvgError,
  setRawSvgDraft,
  setRawSvgError,
  sourceDragActive,
  sourceFileInputRef,
  sourceImporting,
  sourceView,
  wt,
}: SourceImageTabProps) {
  return (
    <div
      id="source-panel-image"
      className={sharedStyles.sourceTabPanel}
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
            ref={sourceFileInputRef}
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
    </div>
  )
}
