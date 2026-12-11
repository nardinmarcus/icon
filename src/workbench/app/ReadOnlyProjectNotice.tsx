import styles from '../../App.module.css'
import type { ReadOnlyProjectOpenResult } from '../../project-file/icon-project'
import type { WorkbenchTranslator } from './translators'
import type { WorkbenchError } from './workbench-types'

type ReadOnlyProjectNoticeProps = Readonly<{
  busy: boolean
  error: WorkbenchError | undefined
  handleExtractAssets: () => void
  readOnlyProject: ReadOnlyProjectOpenResult
  wt: WorkbenchTranslator
}>

export function ReadOnlyProjectNotice({
  busy,
  error,
  handleExtractAssets,
  readOnlyProject,
  wt,
}: ReadOnlyProjectNoticeProps) {
  return (
    <div className={styles.readOnly} role="region" aria-label={wt('project.readOnly.label')}>
      <span>{wt('project.readOnly.summary', { name: readOnlyProject.name, schema: readOnlyProject.schemaVersion })}</span>
      <button
        type="button"
        onClick={handleExtractAssets}
        disabled={busy || Object.keys(readOnlyProject.assets).length === 0}
        aria-describedby={error?.surface === 'project' && error.projectControl === 'extract' ? 'project-action-error' : undefined}
      >
        {wt('project.readOnly.extract')}
      </button>
    </div>
  )
}
