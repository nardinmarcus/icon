import type { Dispatch, SetStateAction } from 'react'
import sharedStyles from '../../App.module.css'
import styles from './ArtifactGalleryPanel.module.css'
import type { Target } from '../../model/types'
import { supportedTargets } from '../../platforms/supported-targets'
import {
  isBrowserDisplayableArtifact,
  type ArtifactGalleryEntry,
  type ArtifactGalleryProjection,
} from '../../presentation/artifact-gallery'
import type { ArtifactPreviewView } from '../../presentation/artifact-preview'
import type { ArtifactGalleryState, DoctorResult } from '../../presentation/delivery-lifecycle'
import type { WorkbenchMessageId } from '../../presentation/workbench-messages'
import type { WorkbenchTranslator } from './translators'
import { targetFileBreakdown } from './format'

const artifactGalleryAppearanceMessageIds = Object.freeze({
  Any: 'gallery.appearance.any',
  Dark: 'gallery.appearance.dark',
  Tinted: 'gallery.appearance.tinted',
  Default: 'gallery.appearance.default',
  'N/A': 'gallery.appearance.na',
} satisfies Record<ArtifactGalleryEntry['appearance'], WorkbenchMessageId>)

type ArtifactGalleryPanelProps = Readonly<{
  activeArtifactGallery: ArtifactGalleryState
  activeTarget: Target
  artifactGalleryDoctorResult: DoctorResult | undefined
  artifactGalleryDoctorState: DoctorResult['state'] | 'pending'
  artifactGalleryProjection: ArtifactGalleryProjection | undefined
  artifactPreview: ArtifactPreviewView | undefined
  beginArtifactGallerySelection: (operation: 'target' | 'artifact', target: Target, startedAt: number | undefined, artifactIdentity?: string) => void
  handleArtifactPreviewLoad: (view: ArtifactPreviewView, image: HTMLImageElement) => void
  handlePrepareAgain: () => void
  selectedArtifact: ArtifactGalleryEntry | undefined
  setSelectedArtifactIdentity: Dispatch<SetStateAction<string | undefined>>
  wt: WorkbenchTranslator
}>

export function ArtifactGalleryPanel({
  activeArtifactGallery,
  activeTarget,
  artifactGalleryDoctorResult,
  artifactGalleryDoctorState,
  artifactGalleryProjection,
  artifactPreview,
  beginArtifactGallerySelection,
  handleArtifactPreviewLoad,
  handlePrepareAgain,
  selectedArtifact,
  setSelectedArtifactIdentity,
  wt,
}: ArtifactGalleryPanelProps) {
  return (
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
      <header className={sharedStyles.artifactGalleryHeading}>
        <div>
          <h3 id="artifact-gallery-title">{wt('gallery.heading')}</h3>
          <p id="artifact-gallery-description">{wt('gallery.description')}</p>
        </div>
        <code>{activeTarget}</code>
      </header>
      {activeArtifactGallery.phase === 'editing' ? (
        <p className={sharedStyles.artifactGalleryState} aria-live="polite">{wt('gallery.editing')}</p>
      ) : activeArtifactGallery.phase === 'out-of-scope' ? (
        <div className={sharedStyles.artifactGalleryState} aria-live="polite">
          <strong>{wt('gallery.outOfScope')}</strong>
          <span>{wt('gallery.outOfScopeHelp')}</span>
        </div>
      ) : activeArtifactGallery.phase === 'cancelled' ? (
        <div className={sharedStyles.artifactGalleryState} aria-live="polite">
          <span>{wt('gallery.cancelled')}</span>
          <button type="button" onClick={handlePrepareAgain}>{wt('gallery.prepareAgain')}</button>
        </div>
      ) : activeArtifactGallery.phase === 'failed' ? (
        <p className={sharedStyles.artifactGalleryState} aria-live="polite">{wt('gallery.failed')}</p>
      ) : artifactGalleryProjection ? (
        <>
          <details className={styles.artifactGalleryDisclosure}>
            <summary className={sharedStyles.artifactGallerySummary}>
              <span className={styles.artifactGallerySummaryCopy}>
                <strong>{wt('gallery.heading')}</strong>
                <span aria-live="polite">
                  {wt('gallery.summary', { target: supportedTargets.find(({ id }) => id === activeTarget)?.name ?? activeTarget, count: artifactGalleryProjection.entries.length })}
                </span>
                {artifactGalleryProjection.manifest.targets.every((state) => state.status === 'ready') ? (
                  <span>
                    {wt('gallery.zipSummary', { breakdown: targetFileBreakdown(artifactGalleryProjection.manifest.entries.map((entry) => entry.target)) })}
                  </span>
                ) : null}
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
            <div className={sharedStyles.artifactGalleryBody}>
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
              <div className={sharedStyles.artifactGalleryDetails}>
                {selectedArtifact ? (
                  <>
                    <div className={styles.artifactGalleryVisual}>
                      {artifactPreview
                        && artifactPreview.attemptId === activeArtifactGallery.attempt?.attemptId
                        && artifactPreview.artifactIdentity === selectedArtifact.entry.artifactIdentity ? (
                          <img
                            key={artifactPreview.leaseId}
                            data-preview-attempt-id={artifactPreview.attemptId}
                            data-preview-generation={artifactPreview.generation}
                            data-preview-artifact-identity={artifactPreview.artifactIdentity}
                            data-preview-lease-id={artifactPreview.leaseId}
                            src={artifactPreview.url}
                            alt={wt('gallery.previewAlt', { path: selectedArtifact.archivePath })}
                            onLoad={(event) => handleArtifactPreviewLoad(artifactPreview, event.currentTarget)}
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
            <p className={sharedStyles.artifactGalleryState}>
              {artifactGalleryProjection.targetState?.status === 'failed'
                ? wt('gallery.failed')
                : wt('gallery.noFiles')}
            </p>
          )}
          <p className={sharedStyles.artifactGalleryDoctor}>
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
        <p className={sharedStyles.artifactGalleryState} aria-live="polite">{wt('gallery.preparing')}</p>
      )}
      <p className={sharedStyles.artifactGalleryNote}>{wt('gallery.inspectionOnly')}</p>
    </section>
  )
}
