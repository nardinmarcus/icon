import type { ExtrasBundleState, ExtrasProgressFacts } from './workbench-types'
import type { ProjectDocument } from '../../model/types'
import type { createExtrasService } from '../../export/extras-service'
import { useEffect, useState } from 'react'

type UseExtrasStateDeps = Readonly<{
  extrasService: ReturnType<typeof createExtrasService>
  project: ProjectDocument | undefined
}>

export function useExtrasState({
  extrasService,
  project,
}: UseExtrasStateDeps) {
  const [extrasSizeDraft, setExtrasSizeDraft] = useState('64, 128, 256, 512')
  const [extrasPngEnabled, setExtrasPngEnabled] = useState(true)
  const [extrasWebpEnabled, setExtrasWebpEnabled] = useState(false)
  const [extrasSvgEnabled, setExtrasSvgEnabled] = useState(false)
  const [extrasBundleState, setExtrasBundleState] = useState<ExtrasBundleState>()
  const [extrasProgress, setExtrasProgress] = useState<ExtrasProgressFacts>()
  const [extrasHeartbeat, setExtrasHeartbeat] = useState(0)
  const activeExtrasBundleState = extrasBundleState?.project === project
    ? extrasBundleState
    : undefined
  const extrasPending = activeExtrasBundleState?.state === 'pending'
  useEffect(() => {
    if (!extrasPending) return undefined
    const interval = window.setInterval(() => {
      setExtrasHeartbeat((value) => value + 1)
    }, 200)
    return () => {
      window.clearInterval(interval)
    }
  }, [extrasPending])
  useEffect(() => () => {
    extrasService.cancel('extras-project-superseded')
  }, [extrasService, project])

  return {
    activeExtrasBundleState,
    extrasHeartbeat,
    extrasPngEnabled,
    extrasProgress,
    extrasSizeDraft,
    extrasSvgEnabled,
    extrasWebpEnabled,
    setExtrasBundleState,
    setExtrasHeartbeat,
    setExtrasPngEnabled,
    setExtrasProgress,
    setExtrasSizeDraft,
    setExtrasSvgEnabled,
    setExtrasWebpEnabled,
  }
}
