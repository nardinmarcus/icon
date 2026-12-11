import type { LivePreflightSnapshot } from '../../diagnostics/live-preflight'
import type { ProjectDocument } from '../../model/types'

export type LivePreflightState = Readonly<
  | { state: 'pending'; project: ProjectDocument }
  | { state: 'ready'; project: ProjectDocument; snapshot: LivePreflightSnapshot }
  | { state: 'rejected'; project: ProjectDocument }
>
