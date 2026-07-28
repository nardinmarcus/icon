import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { APP_VERSION } from '../version'
import { PwaRuntimeContext, type PwaRuntime } from './runtime-context'
import { allowsUpdateAvailableTestSeam } from './test-seam'
import {
  applyUpdateMetadata,
  compareStableSemver,
  createIndexedDbUpdatePolicyStore,
  hydrateUpdatePolicy,
  parseCriticalUpdateRecord,
  parseUpdateMetadata,
  type UpdatePolicy,
  type UpdatePolicyStore,
} from './update-policy'

type UpdatePolicyChannel = Readonly<{
  postMessage: (message: unknown) => void
  close: () => void
  addEventListener: (type: 'message', listener: (event: MessageEvent<unknown>) => void) => void
  removeEventListener: (type: 'message', listener: (event: MessageEvent<unknown>) => void) => void
}>

type PwaRuntimeProviderProps = Readonly<{
  children: ReactNode
  reloadPage?: () => void
  activationTimeoutMs?: number
  currentVersion?: string
  updatePolicyStore?: UpdatePolicyStore
  fetchUpdateMetadata?: () => Promise<unknown>
  createUpdatePolicyChannel?: () => UpdatePolicyChannel | undefined
}>

type ReloadWaiter = Readonly<{
  resolve: () => void
}>

const reloadWindow = () => window.location.reload()
const defaultActivationTimeoutMs = 8_000
const defaultFetchUpdateMetadata = async () => {
  const response = await fetch('/update.json', { cache: 'no-store' })
  if (!response.ok) throw new Error(`Update metadata request failed with ${response.status}.`)
  return response.json() as Promise<unknown>
}
const defaultCreateUpdatePolicyChannel = (): UpdatePolicyChannel | undefined => (
  typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('icon-update-policy')
)
const loopbackUpdateAvailableTestSeam = () => (
  typeof window !== 'undefined' && allowsUpdateAvailableTestSeam(
    window.__ICON_E2E_PWA_UPDATE_AVAILABLE__ === true,
    window.location.hostname,
  )
)

export function PwaRuntimeProvider({
  children,
  reloadPage = reloadWindow,
  activationTimeoutMs = defaultActivationTimeoutMs,
  currentVersion = APP_VERSION,
  updatePolicyStore,
  fetchUpdateMetadata = defaultFetchUpdateMetadata,
  createUpdatePolicyChannel = defaultCreateUpdatePolicyChannel,
}: PwaRuntimeProviderProps) {
  const [defaultPolicyStore] = useState(() => createIndexedDbUpdatePolicyStore(globalThis.indexedDB))
  const policyStore = updatePolicyStore ?? defaultPolicyStore
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine)
  const [updatePolicy, setUpdatePolicy] = useState<UpdatePolicy>({ state: 'hydrating' })
  const [reloadRequired, setReloadRequired] = useState(false)
  const [registrationFailed, setRegistrationFailed] = useState(false)
  const reloadRequiredRef = useRef(false)
  const registrationFailedRef = useRef(false)
  const reloadWaitersRef = useRef(new Set<ReloadWaiter>())
  const activationRef = useRef<Promise<void> | null>(null)
  const updatePolicyRef = useRef<UpdatePolicy>(updatePolicy)
  const updatePolicyChannelRef = useRef<UpdatePolicyChannel | undefined>(undefined)

  const commitUpdatePolicy = useCallback((policy: UpdatePolicy) => {
    updatePolicyRef.current = policy
    setUpdatePolicy(policy)
  }, [])
  const canExport = useCallback(() => updatePolicyRef.current.state === 'clear', [])

  useEffect(() => {
    let active = true
    let blockedByChannel = false
    const channel = createUpdatePolicyChannel()
    updatePolicyChannelRef.current = channel
    const receiveCriticalUpdate = (event: MessageEvent<unknown>) => {
      if (!active || !event.data || typeof event.data !== 'object') return
      const message = event.data as Readonly<Record<string, unknown>>
      if (message.type !== 'critical-update') return
      if (message.persistence !== 'stored' && message.persistence !== 'failed') return
      try {
        const record = parseCriticalUpdateRecord(message.record)
        if (compareStableSemver(currentVersion, record.targetVersion) >= 0) return
        blockedByChannel = true
        commitUpdatePolicy({
          state: 'blocked',
          reason: 'critical',
          persistence: message.persistence,
          record,
        })
      } catch {
        // Unknown cross-tab messages cannot modify the local export policy.
      }
    }
    channel?.addEventListener('message', receiveCriticalUpdate)
    void hydrateUpdatePolicy(currentVersion, policyStore).then((policy) => {
      if (active && !blockedByChannel) commitUpdatePolicy(policy)
    })
    return () => {
      active = false
      channel?.removeEventListener('message', receiveCriticalUpdate)
      channel?.close()
      if (updatePolicyChannelRef.current === channel) updatePolicyChannelRef.current = undefined
    }
  }, [commitUpdatePolicy, createUpdatePolicyChannel, currentVersion, policyStore])

  const policyHydrated = updatePolicy.state !== 'hydrating'
  useEffect(() => {
    if (!online || !policyHydrated) return
    let active = true
    void fetchUpdateMetadata().then(parseUpdateMetadata).then((metadata) => (
      applyUpdateMetadata(updatePolicyRef.current, currentVersion, metadata, policyStore)
    )).then((policy) => {
      if (!active) return
      const previous = updatePolicyRef.current
      commitUpdatePolicy(policy)
      if (
        policy.state === 'blocked'
        && policy.reason === 'critical'
        && (
          previous.state !== 'blocked'
          || previous.reason !== 'critical'
          || previous.record.targetVersion !== policy.record.targetVersion
          || previous.persistence !== policy.persistence
        )
      ) {
        updatePolicyChannelRef.current?.postMessage({
          type: 'critical-update',
          persistence: policy.persistence,
          record: policy.record,
        })
      }
    }).catch(() => {
      // Offline, unavailable, or invalid metadata cannot clear an existing policy.
    })
    return () => { active = false }
  }, [commitUpdatePolicy, currentVersion, fetchUpdateMetadata, online, policyHydrated, policyStore])

  const markReloadRequired = useCallback(() => {
    reloadRequiredRef.current = true
    setReloadRequired(true)
    for (const waiter of reloadWaitersRef.current) waiter.resolve()
    reloadWaitersRef.current.clear()
  }, [])

  const markRegistrationFailed = useCallback(() => {
    registrationFailedRef.current = true
    setRegistrationFailed(true)
    for (const waiter of reloadWaitersRef.current) waiter.resolve()
    reloadWaitersRef.current.clear()
  }, [])

  const {
    needRefresh: [updateAvailable, setUpdateAvailable],
    offlineReady: [offlineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onNeedReload: markReloadRequired,
    onRegisteredSW: () => {
      registrationFailedRef.current = false
      setRegistrationFailed(false)
    },
    onRegisterError: markRegistrationFailed,
  })

  useEffect(() => {
    if (loopbackUpdateAvailableTestSeam()) setUpdateAvailable(true)
  }, [setUpdateAvailable])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const markOnline = () => setOnline(true)
    const markOffline = () => setOnline(false)
    window.addEventListener('online', markOnline)
    window.addEventListener('offline', markOffline)
    return () => {
      window.removeEventListener('online', markOnline)
      window.removeEventListener('offline', markOffline)
    }
  }, [])

  const dismissUpdate = useCallback(() => setUpdateAvailable(false), [setUpdateAvailable])

  const activateUpdate = useCallback(async () => {
    if (activationRef.current) return activationRef.current

    const activation = (async () => {
      if (registrationFailedRef.current) throw new Error('Service worker registration failed.')

      if (!reloadRequiredRef.current) {
        await updateServiceWorker(false)
        if (!reloadRequiredRef.current && !registrationFailedRef.current) {
          let waiter: ReloadWaiter | undefined
          let timeout: ReturnType<typeof setTimeout> | undefined
          try {
            await new Promise<void>((resolve, reject) => {
              waiter = { resolve }
              reloadWaitersRef.current.add(waiter)
              timeout = setTimeout(() => {
                if (waiter) reloadWaitersRef.current.delete(waiter)
                reject(new Error('Service worker activation timed out.'))
              }, activationTimeoutMs)
            })
          } finally {
            if (timeout) clearTimeout(timeout)
            if (waiter) reloadWaitersRef.current.delete(waiter)
          }
        }
        if (registrationFailedRef.current) throw new Error('Service worker registration failed.')
      }

      reloadPage()
    })()

    activationRef.current = activation
    try {
      await activation
    } finally {
      activationRef.current = null
    }
  }, [activationTimeoutMs, reloadPage, updateServiceWorker])

  const runtime = useMemo<PwaRuntime>(() => ({
    online,
    offline: !online,
    offlineReady,
    updateAvailable,
    reloadRequired,
    registrationFailed,
    updatePolicy,
    canExport,
    activateUpdate,
    dismissUpdate,
  }), [
    activateUpdate,
    canExport,
    dismissUpdate,
    offlineReady,
    online,
    registrationFailed,
    reloadRequired,
    updatePolicy,
    updateAvailable,
  ])

  return <PwaRuntimeContext.Provider value={runtime}>{children}</PwaRuntimeContext.Provider>
}
