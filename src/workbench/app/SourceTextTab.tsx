import type { FormEvent } from 'react'
import sharedStyles from '../../App.module.css'
import styles from './SourceTextTab.module.css'
import type { ProjectDocument } from '../../model/types'
import { workbenchMessage } from '../../presentation/workbench-messages'
import type { PwaRuntime } from '../../pwa/runtime'
import { sourceTextRenderer } from '../../source-text/catalog'
import type { TextDraftError, TextDraftSnapshot } from '../../source-text/draft'
import { countGraphemeClusters } from '../../source-text/graphemes'
import type { useTextDraft } from '../../source-text/use-text-draft'
import { sourceFontName, sourceFonts } from './recipe-catalog'
import type { SourceView } from './source-catalog'
import type { WorkbenchTranslator } from './translators'
import type { WorkbenchCopy, WorkbenchError } from './workbench-types'

const sourceTextSpacingValues = sourceTextRenderer.layout.letterSpacing.values

function textSpacingLabel(value: number): string {
  return `${value} em`
}

function textDraftErrorCopy(error: TextDraftError): WorkbenchCopy {
  switch (error.kind) {
    case 'text-rule': return workbenchMessage('error.textRule')
    case 'emoji-sequence': return workbenchMessage('error.textEmojiSequence')
    case 'compile': return error.message ?? workbenchMessage('error.textCompile')
  }
}

type SourceTextTabProps = Readonly<{
  busy: boolean
  cachedFontIds: ReadonlySet<string>
  displayWorkbenchCopy: (copy: WorkbenchCopy) => string
  error: WorkbenchError | undefined
  fontCacheChecked: boolean
  handleTextSubmit: (event: FormEvent<HTMLFormElement>) => void
  offlineFontChecking: boolean
  project: ProjectDocument | undefined
  pwa: PwaRuntime
  selectedFontUnavailableOffline: boolean
  sourceView: SourceView
  textCompilation: TextDraftSnapshot['compilation']
  textDraft: string
  textDraftDirty: boolean
  textDraftLifecycle: ReturnType<typeof useTextDraft>[0]
  textFontId: string
  textSpacingDraft: number
  wt: WorkbenchTranslator
}>

export function SourceTextTab({
  busy,
  cachedFontIds,
  displayWorkbenchCopy,
  error,
  fontCacheChecked,
  handleTextSubmit,
  offlineFontChecking,
  project,
  pwa,
  selectedFontUnavailableOffline,
  sourceView,
  textCompilation,
  textDraft,
  textDraftDirty,
  textDraftLifecycle,
  textFontId,
  textSpacingDraft,
  wt,
}: SourceTextTabProps) {
  return (
    <div
      id="source-panel-text"
      className={sharedStyles.sourceTabPanel}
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
            onChange={(event) => textDraftLifecycle.edit({ text: event.target.value })}
            onCompositionStart={() => textDraftLifecycle.beginComposition()}
            onCompositionEnd={(event) => textDraftLifecycle.endComposition(event.currentTarget.value)}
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
            onChange={(event) => textDraftLifecycle.edit({ fontId: event.target.value })}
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
            onChange={(event) => textDraftLifecycle.edit({ letterSpacing: Number(event.target.value) })}
          >
            {sourceTextSpacingValues.map((value) => (
              <option key={value} value={value}>{textSpacingLabel(value)}</option>
            ))}
          </select>
        </div>
        <div className={styles.textSourceState}>
          {textCompilation.state === 'error' ? (
            <p id="source-text-status" className={styles.textSourceError} role="alert">{displayWorkbenchCopy(textDraftErrorCopy(textCompilation.error))}</p>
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
          disabled={selectedFontUnavailableOffline || !textDraftLifecycle.sourceForApply(busy)}
        >
          {project?.source.kind === 'text' ? wt('source.text.update') : wt('source.text.use')}
        </button>
      </form>
    </div>
  )
}
