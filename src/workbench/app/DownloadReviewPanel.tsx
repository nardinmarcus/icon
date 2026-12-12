import type { RefObject } from 'react'
import styles from './DownloadReviewPanel.module.css'
import type { DownloadReviewState } from '../../presentation/delivery-lifecycle'
import type { DownloadReviewProjection } from '../../presentation/download-review'
import type { WorkbenchTranslator } from './translators'

type DownloadReviewPanelProps = Readonly<{
  activeDownloadReview: DownloadReviewState
  downloadReviewHeadingRef: RefObject<HTMLHeadingElement | null>
  downloadReviewProjection: DownloadReviewProjection
  downloadReviewTreeFocusId: string | undefined
  downloadReviewTreeRef: RefObject<HTMLDivElement | null>
  handleCloseDownloadReview: () => void
  handleConfirmDownloadReview: () => void
  handleDownloadReviewTreeFocus: (treeItemId: string, artifactIdentity?: string) => void
  wt: WorkbenchTranslator
}>

export function DownloadReviewPanel({
  activeDownloadReview,
  downloadReviewHeadingRef,
  downloadReviewProjection,
  downloadReviewTreeFocusId,
  downloadReviewTreeRef,
  handleCloseDownloadReview,
  handleConfirmDownloadReview,
  handleDownloadReviewTreeFocus,
  wt,
}: DownloadReviewPanelProps) {
  return (
    <aside
      className={styles.downloadReview}
      role="dialog"
      aria-labelledby="download-review-title"
      data-attempt-id={activeDownloadReview.manifest.attemptId}
      data-manifest-identity={activeDownloadReview.manifest.identity}
      data-manifest-revision={activeDownloadReview.manifest.revision}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        handleCloseDownloadReview()
      }}
    >
      <header className={styles.downloadReviewHeader}>
        <div>
          <span>{wt('downloadReview.eyebrow')}</span>
          <h2 id="download-review-title" ref={downloadReviewHeadingRef} tabIndex={-1}>
            {wt('downloadReview.title')}
          </h2>
        </div>
        <button type="button" onClick={handleCloseDownloadReview} aria-label={wt('downloadReview.close')}>×</button>
      </header>
      <div className={styles.downloadReviewSummary}>
        <span>{wt('downloadReview.summary', { count: downloadReviewProjection.totalEntryCount })}</span>
        <strong aria-live="polite" data-review-phase={activeDownloadReview.phase}>
          {activeDownloadReview.phase === 'preparing'
            ? wt('downloadReview.preparing')
            : activeDownloadReview.phase === 'reviewing'
              ? wt('downloadReview.reviewing')
              : activeDownloadReview.phase === 'finalizing'
                ? wt('downloadReview.finalizing')
              : activeDownloadReview.phase === 'complete'
                ? wt('downloadReview.complete')
                : wt('downloadReview.failed')}
        </strong>
      </div>
      <div className={styles.downloadReviewBody}>
        <div
          ref={downloadReviewTreeRef}
          className={styles.downloadReviewTree}
          role="tree"
          aria-label={wt('downloadReview.files')}
          onKeyDown={(event) => {
            if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return
            const treeItems = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-review-tree-item]')]
            if (treeItems.length === 0) return
            const current = document.activeElement as HTMLElement
            const currentIndex = treeItems.indexOf(current)
            let next: HTMLElement | undefined
            if (event.key === 'ArrowRight') {
              next = treeItems.find((treeItem) => (
                treeItem.dataset.reviewTreeParent === current.dataset.reviewTreeItem
              ))
            } else if (event.key === 'ArrowLeft') {
              const parentId = current.dataset.reviewTreeParent
              next = parentId
                ? treeItems.find((treeItem) => treeItem.dataset.reviewTreeItem === parentId)
                : undefined
            } else {
              const nextIndex = event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? treeItems.length - 1
                  : event.key === 'ArrowDown'
                    ? Math.min(treeItems.length - 1, Math.max(0, currentIndex + 1))
                    : Math.max(0, currentIndex < 0 ? 0 : currentIndex - 1)
              next = treeItems[nextIndex]
            }
            if (!next) return
            event.preventDefault()
            handleDownloadReviewTreeFocus(
              next.dataset.reviewTreeItem ?? '',
              next.dataset.artifactIdentity,
            )
            next.focus()
          }}
        >
          {downloadReviewProjection.groups.map((group) => {
            const treeItemId = `group:${group.target}`
            const statusLabel = group.status === 'pending'
              ? wt('downloadReview.status.pending')
              : group.status === 'ready'
                ? wt('downloadReview.status.ready')
                : group.status === 'failed'
                  ? wt('downloadReview.status.failed')
                  : wt('downloadReview.status.manifest')
            return (
              <div
                className={styles.downloadReviewGroup}
                key={group.target}
                role="treeitem"
                aria-label={`${group.target} · ${statusLabel} · ${wt('downloadReview.targetCount', { count: group.entries.length })}`}
                aria-expanded={group.entries.length > 0 ? true : undefined}
                aria-level={1}
                tabIndex={downloadReviewTreeFocusId === treeItemId ? 0 : -1}
                data-review-tree-item={treeItemId}
                onFocus={(event) => {
                  if (event.target === event.currentTarget) handleDownloadReviewTreeFocus(treeItemId)
                }}
              >
                <div className={styles.downloadReviewGroupHeading}>
                  <code>{group.target}</code>
                  <span>{wt('downloadReview.targetCount', { count: group.entries.length })}</span>
                  <span data-target-status={group.status ?? 'manifest'}>{statusLabel}</span>
                </div>
                {group.failure ? (
                  <p>{wt('downloadReview.failure', group.failure)}</p>
                ) : null}
                <div role="group">
                  {group.entries.length === 0 ? (
                    <span className={styles.downloadReviewEmpty}>{wt('downloadReview.noFiles')}</span>
                  ) : group.entries.map(({ entry, archivePath }) => {
                    const selected = downloadReviewProjection.selected?.entry.artifactIdentity === entry.artifactIdentity
                    const entryTreeItemId = `entry:${entry.artifactIdentity}`
                    return (
                      <button
                        className={styles.downloadReviewEntry}
                        type="button"
                        role="treeitem"
                        aria-level={2}
                        aria-selected={selected}
                        tabIndex={downloadReviewTreeFocusId === entryTreeItemId ? 0 : -1}
                        key={entry.artifactIdentity}
                        data-review-tree-item={entryTreeItemId}
                        data-review-tree-parent={treeItemId}
                        data-download-entry=""
                        data-artifact-identity={entry.artifactIdentity}
                        data-archive-path={archivePath}
                        data-media-type={entry.mediaType}
                        data-byte-length={entry.byteLength}
                        data-sha256={entry.sha256}
                        onFocus={() => handleDownloadReviewTreeFocus(entryTreeItemId, entry.artifactIdentity)}
                        onClick={() => handleDownloadReviewTreeFocus(entryTreeItemId, entry.artifactIdentity)}
                      >
                        {archivePath}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
          {activeDownloadReview.phase === 'complete' ? (
            <div
              className={styles.downloadReviewDoctor}
              role="treeitem"
              aria-level={1}
              aria-disabled="true"
              tabIndex={downloadReviewTreeFocusId === 'doctor' ? 0 : -1}
              data-review-tree-item="doctor"
              data-doctor-envelope=""
              onFocus={() => handleDownloadReviewTreeFocus('doctor')}
            >
              {wt('downloadReview.doctorEnvelope')}
            </div>
          ) : null}
        </div>
        <section className={styles.downloadReviewDetails} aria-labelledby="download-review-details-title">
          <h3 id="download-review-details-title">{wt('downloadReview.details')}</h3>
          {downloadReviewProjection.selected ? (
            <dl>
              <div>
                <dt>{wt('downloadReview.path')}</dt>
                <dd><code>{downloadReviewProjection.selected.archivePath}</code></dd>
              </div>
              <div>
                <dt>{wt('downloadReview.mediaType')}</dt>
                <dd><code>{downloadReviewProjection.selected.entry.mediaType}</code></dd>
              </div>
              <div>
                <dt>{wt('downloadReview.byteCount')}</dt>
                <dd>{wt('downloadReview.bytes', { count: downloadReviewProjection.selected.entry.byteLength })}</dd>
              </div>
              <div>
                <dt>{wt('downloadReview.sha256')}</dt>
                <dd><code>{downloadReviewProjection.selected.entry.sha256}</code></dd>
              </div>
              <div>
                <dt>{wt('downloadReview.provenance')}</dt>
                <dd>
                  {downloadReviewProjection.selected.entry.provenanceRefs.length === 0
                    ? wt('downloadReview.none')
                    : (
                        <ul>
                          {downloadReviewProjection.selected.entry.provenanceRefs.map((reference, index) => (
                            <li key={`${reference.kind}:${reference.id}:${index}`}>
                              <code>{reference.kind} · {reference.id}{reference.version ? ` · ${reference.version}` : ''} · {reference.hash}{reference.sourceUrl ? ` · ${reference.sourceUrl}` : ''}</code>
                            </li>
                          ))}
                        </ul>
                      )}
                </dd>
              </div>
              <div>
                <dt>{wt('downloadReview.licenses')}</dt>
                <dd>
                  {downloadReviewProjection.selected.entry.licenseRefs.length === 0
                    ? wt('downloadReview.none')
                    : (
                        <ul>
                          {downloadReviewProjection.selected.entry.licenseRefs.map((reference, index) => (
                            <li key={`${reference.status}:${index}`}>
                              {reference.status === 'unavailable'
                                ? wt('downloadReview.licenseUnavailable')
                                : reference.status === 'declared'
                                  ? <code>{reference.name}</code>
                                  : (
                                      <>
                                        <code>{[reference.spdxId, reference.name, reference.url].filter(Boolean).join(' · ')}</code>
                                        {reference.text.status === 'included' ? (
                                          <>
                                            <br />
                                            <span>{wt('downloadReview.licenseText')} · </span>
                                            <code>{[
                                              reference.text.corpusId,
                                              reference.text.corpusVersion,
                                              reference.text.corpusHash,
                                              reference.text.textId,
                                              reference.text.archivePath,
                                              reference.text.textSha256,
                                            ].join(' · ')}</code>
                                          </>
                                        ) : null}
                                      </>
                                    )}
                            </li>
                          ))}
                        </ul>
                      )}
                </dd>
              </div>
            </dl>
          ) : <p>{wt('downloadReview.select')}</p>}
        </section>
      </div>
      {activeDownloadReview.phase === 'reviewing' && downloadReviewProjection.isComplete ? (
        <div className={styles.downloadReviewActions}>
          <p>{wt('downloadReview.confirmHelp')}</p>
          <button type="button" onClick={handleConfirmDownloadReview}>
            {wt('downloadReview.confirm')}
          </button>
        </div>
      ) : null}
      <p className={styles.downloadReviewNote}>{wt('downloadReview.immutable')}</p>
    </aside>
  )
}
