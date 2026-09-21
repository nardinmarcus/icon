import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { createDeliveryLifecycle, type DeliveryInput } from './delivery-lifecycle'

type Dependencies = Parameters<typeof createDeliveryLifecycle>[0]

function createAdapter(exporter: Dependencies['exporter']) {
  let dependencies: Dependencies | undefined
  let input: DeliveryInput | undefined
  const lifecycle = createDeliveryLifecycle({
    exporter,
    handoff: (result) => dependencies?.handoff(result),
    onEvent: (event) => dependencies?.onEvent?.(event),
    isProjectCurrent: (project) => input?.project === project && !input.editing
      && (dependencies?.isProjectCurrent?.(project) ?? true),
  })
  return {
    lifecycle,
    update(nextInput: DeliveryInput, nextDependencies: Dependencies) {
      if (input && (input.project !== nextInput.project || input.editing !== nextInput.editing)) {
        lifecycle.dispose('delivery-revision-superseded')
      }
      input = nextInput
      dependencies = nextDependencies
    },
    sync() {
      if (input) lifecycle.sync({ ...input, canExport: () => input?.canExport() ?? false })
    },
  }
}

/** Invalidate in layout; start compilation in the passive external-work lifecycle. */
export function useDeliveryLifecycle(input: DeliveryInput, dependencies: Dependencies) {
  const adapter = useMemo(() => createAdapter(dependencies.exporter), [dependencies.exporter])
  const { lifecycle } = adapter
  // Preserve Workbench batching for projections and focus events. Currentness is
  // guarded in layout independently of when React paints this snapshot.
  const [snapshot, setSnapshot] = useState(lifecycle.getSnapshot)
  useLayoutEffect(() => lifecycle.subscribe(() => setSnapshot(lifecycle.getSnapshot())), [lifecycle])
  useLayoutEffect(() => { adapter.update(input, dependencies) })
  useLayoutEffect(() => () => lifecycle.dispose(), [lifecycle])
  useEffect(() => { adapter.sync() })
  return [lifecycle, snapshot] as const
}
