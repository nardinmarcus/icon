import type { ProjectDocument } from './types'
import { sourceIconReplacementIdentity } from '../source-icons/service'

export function sourceIdentityKey(project: ProjectDocument): string {
  const source = project.source
  if (source.kind === 'catalog') {
    return `catalog:${sourceIconReplacementIdentity(source.intent)}`
  }
  const intent = source.kind === 'text'
    ? `${source.intent.text}:${source.intent.font.id}:${source.intent.font.version}:${source.intent.font.fingerprint}`
    : ''
  const sample = project.sourceOrigin.kind === 'sample' ? project.sourceOrigin.sampleId : ''
  return `${source.kind}:${source.sha256}:${intent}:${project.sourceOrigin.kind}:${sample}`
}
