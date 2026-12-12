import sharedStyles from '../../App.module.css'
import styles from './SourcePanel.module.css'
import type { CatalogLicense, ImportedSource, ProjectDocument } from '../../model/types'
import type { ReactElement, RefObject } from 'react'
import type { Translator, WorkbenchTranslator } from './translators'
import type { WorkbenchCopy, WorkbenchError } from './workbench-types'
import type { useTextDraft } from '../../source-text/use-text-draft'
import type { useWorkbenchNavigation } from './use-workbench-navigation'
import { readArtifactGalleryQualificationContext } from '../../performance/metrics'
import { sourceFontName } from './recipe-catalog'
import { type SourceView, sourceTabs } from './source-catalog'

type SourcePanelProps = Readonly<{
  activateSourceView: ReturnType<typeof useWorkbenchNavigation>['activateSourceView']
  displayCatalogLicenseLabel: (license: CatalogLicense) => string
  displaySourceAssetDetail: (source: ImportedSource) => string
  displayWorkbenchCopy: (copy: WorkbenchCopy) => string
  error: WorkbenchError | undefined
  handleSourceTabKeyDown: ReturnType<typeof useWorkbenchNavigation>['handleSourceTabKeyDown']
  project: ProjectDocument | undefined
  sourceIconsTab: ReactElement
  sourceImageTab: ReactElement
  sourceTabRefsRef: RefObject<Record<SourceView, HTMLButtonElement | null>>
  sourceTextTab: ReactElement
  sourceView: SourceView
  t: Translator
  textDraftDirty: ReturnType<typeof useTextDraft>[1]['dirty']
  wt: WorkbenchTranslator
}>

export function SourcePanel({
  activateSourceView,
  displayCatalogLicenseLabel,
  displaySourceAssetDetail,
  displayWorkbenchCopy,
  error,
  handleSourceTabKeyDown,
  project,
  sourceIconsTab,
  sourceImageTab,
  sourceTabRefsRef,
  sourceTextTab,
  sourceView,
  t,
  textDraftDirty,
  wt,
}: SourcePanelProps) {
  return (
    <div className={sharedStyles.panel} data-workbench-section="source">
      <div className={sharedStyles.panelHeading}>
        <div>
          <h2>{t('source.heading')}</h2>
        </div>
        <span className={sharedStyles.fileState}>
          {project?.source.kind === 'catalog'
            ? wt('source.state.catalog')
            : project?.source.kind === 'text'
              ? wt('source.state.text')
            : project?.sourceOrigin.kind === 'sample'
              ? t('source.state.sample')
              : project
                ? wt('source.state.uploaded')
                : t('source.state.required')}
        </span>
      </div>
      <div
        className={styles.sourceSummary}
        role="group"
        aria-label={t('source.current')}
        data-source-alpha-bounds={
          readArtifactGalleryQualificationContext()
          && project?.source.kind === 'raster'
          && project.source.alphaBounds
            ? [
                project.source.alphaBounds.minX,
                project.source.alphaBounds.minY,
                project.source.alphaBounds.width,
                project.source.alphaBounds.height,
              ].join(',')
            : undefined
        }
      >
        <span className={project?.source.kind === 'catalog'
          ? styles.catalogBadge
          : project?.source.kind === 'text'
            ? styles.textBadge
          : project?.sourceOrigin.kind === 'sample'
            ? styles.sampleBadge
            : styles.uploadBadge}
        >
          {project?.source.kind === 'catalog'
            ? wt('source.badge.icon')
            : project?.source.kind === 'text'
              ? wt('source.badge.text')
            : project?.sourceOrigin.kind === 'sample'
              ? t('source.badge.sample')
              : project
                ? wt('source.badge.upload')
                : t('source.badge.none')}
        </span>
        <span className={styles.sourceSummaryCopy}>
          <strong>
            {project?.source.kind === 'catalog'
              ? project.source.name
              : project?.source.kind === 'text'
                ? `“${project.source.intent.text}”`
              : project?.sourceOrigin.kind === 'sample'
              ? project.sourceOrigin.sampleName
              : project?.source.name ?? t('source.none.title')}
          </strong>
          <small>
            {project
              ? project.source.kind === 'catalog'
                ? `${project.source.provenance.collectionName} · ${project.source.intent.variant} · ${displayCatalogLicenseLabel(project.source.provenance.license)}${project.source.provenance.brand ? ` · ${wt('source.selected.brand')}` : ''} · ${displaySourceAssetDetail(project.source)}`
                : project.source.kind === 'text'
                  ? `${sourceFontName(project.source.intent.font.id)} · ${displaySourceAssetDetail(project.source)}${textDraftDirty ? ` · ${wt('source.text.draftPending')}` : ''}`
                  : `${displaySourceAssetDetail(project.source)}${project.sourceOrigin.kind === 'sample' ? ` · ${project.sourceOrigin.license}` : ''}${textDraftDirty ? ` · ${wt('source.text.draftPending')}` : ''}`
              : textDraftDirty
                ? wt('source.text.draft')
                : t('source.none.help')}
          </small>
        </span>
      </div>
      <div className={styles.sourceTabs} role="tablist" aria-label={t('source.type')}>
        {sourceTabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(element) => { sourceTabRefsRef.current[tab.id] = element }}
            id={`source-tab-${tab.id}`}
            className={styles.sourceTab}
            type="button"
            role="tab"
            aria-selected={sourceView === tab.id}
            aria-controls={`source-panel-${tab.id}`}
            tabIndex={sourceView === tab.id ? 0 : -1}
            onClick={() => activateSourceView(tab.id)}
            onKeyDown={(event) => handleSourceTabKeyDown(event, index)}
          >
            {t(tab.messageId)}
          </button>
        ))}
      </div>
      {sourceIconsTab}
      {sourceImageTab}
      {sourceTextTab}
      {error?.surface === 'source' ? <p id="source-error" className={sharedStyles.error} role="alert">{displayWorkbenchCopy(error.message)}</p> : null}
    </div>
  )
}
