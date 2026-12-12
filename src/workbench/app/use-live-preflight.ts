import styles from '../../App.module.css'
import type { LivePreflightState } from './live-preflight-state'
import type { ProjectDocument } from '../../model/types'
import type { createLivePreflightSnapshot } from '../../diagnostics/live-preflight'
import { useEffect, useState } from 'react'

type UseLivePreflightDeps = Readonly<{
  createLivePreflight: typeof createLivePreflightSnapshot
  project: ProjectDocument | undefined
}>

export function useLivePreflight({
  createLivePreflight,
  project,
}: UseLivePreflightDeps) {
  const [livePreflightState, setLivePreflightState] = useState<LivePreflightState>()

  useEffect(() => {
    if (!project) return undefined
    let active = true
    // Live Preflight is an external snapshot request; publish pending at its project boundary.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLivePreflightState({ state: 'pending', project })
    void createLivePreflight(project).then(
      (snapshot) => {
        if (active) setLivePreflightState({ state: 'ready', project, snapshot })
      },
      () => {
        if (active) setLivePreflightState({ state: 'rejected', project })
      },
    )
    return () => { active = false }
  }, [createLivePreflight, project])

  const [preflightDetailsVisible, setPreflightDetailsVisible] = useState(false)

  const currentLivePreflight = livePreflightState?.project === project
    ? livePreflightState
    : undefined
  const livePreflightDotClass = currentLivePreflight?.state === 'rejected'
    ? styles.doctorError
    : currentLivePreflight?.state === 'ready' && currentLivePreflight.snapshot.issues.length > 0
      ? styles.doctorWarning
      : styles.doctorIdle

  return {
    currentLivePreflight,
    livePreflightDotClass,
    preflightDetailsVisible,
    setPreflightDetailsVisible,
  }
}
