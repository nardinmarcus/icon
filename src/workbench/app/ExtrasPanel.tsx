import type { Dispatch, RefObject, SetStateAction } from 'react'
import sharedStyles from '../../App.module.css'
import styles from './ExtrasPanel.module.css'
import type { ProjectDocument } from '../../model/types'
import type { WorkbenchTranslator } from './translators'
import type { ExtrasBundleState, ExtrasProgressFacts, WorkbenchCopy } from './workbench-types'

type ExtrasPanelProps = Readonly<{
  activeExtrasBundleState: ExtrasBundleState | undefined
  displayWorkbenchCopy: (copy: WorkbenchCopy) => string
  extrasGenerateButtonRef: RefObject<HTMLButtonElement | null>
  extrasHeartbeat: number
  extrasPngEnabled: boolean
  extrasProgress: ExtrasProgressFacts | undefined
  extrasSizeDraft: string
  extrasSvgEnabled: boolean
  extrasWebpEnabled: boolean
  handleCancelExtras: () => void
  handleDownloadExtras: () => void
  handleGenerateExtras: () => Promise<void>
  project: ProjectDocument | undefined
  setExtrasPngEnabled: Dispatch<SetStateAction<boolean>>
  setExtrasSizeDraft: Dispatch<SetStateAction<string>>
  setExtrasSvgEnabled: Dispatch<SetStateAction<boolean>>
  setExtrasWebpEnabled: Dispatch<SetStateAction<boolean>>
  wt: WorkbenchTranslator
}>

export function ExtrasPanel({
  activeExtrasBundleState,
  displayWorkbenchCopy,
  extrasGenerateButtonRef,
  extrasHeartbeat,
  extrasPngEnabled,
  extrasProgress,
  extrasSizeDraft,
  extrasSvgEnabled,
  extrasWebpEnabled,
  handleCancelExtras,
  handleDownloadExtras,
  handleGenerateExtras,
  project,
  setExtrasPngEnabled,
  setExtrasSizeDraft,
  setExtrasSvgEnabled,
  setExtrasWebpEnabled,
  wt,
}: ExtrasPanelProps) {
  return (
    <section className={sharedStyles.panel} role="region" aria-labelledby="extras-bundle-title">
      <div className={sharedStyles.panelHeading}>
        <div>
          <span className={sharedStyles.step}>Extras</span>
          <h2 id="extras-bundle-title">{wt('extras.heading')}</h2>
        </div>
        <span className={sharedStyles.fileState}>{wt('extras.separate')}</span>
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
      <p id="extras-size-help" className={sharedStyles.visuallyHidden}>{wt('extras.sizeHelp')}</p>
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
      <p id="extras-svg-help" className={sharedStyles.visuallyHidden}>{wt('extras.svgHelp')}</p>
      <p id="extras-formats-help" className={sharedStyles.visuallyHidden}>{wt('extras.formatsHelp')}</p>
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
          <details>
            <summary>{wt('extras.details')}</summary>
            <p>
              {wt('extras.inventoryIdentity')} · <code>{activeExtrasBundleState.bundle.inventory.identity}</code>
            </p>
            <p>
              {wt('extras.projectIdentity')} · <code>{activeExtrasBundleState.bundle.inventory.projectIdentity}</code>
            </p>
          </details>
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
}
