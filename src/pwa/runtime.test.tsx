import { act, render, waitFor } from '@testing-library/react'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RegisterSWOptions } from 'virtual:pwa-register/react'
import { PwaRuntimeProvider, usePwaRuntime, type PwaRuntime } from './runtime'
import { allowsUpdateAvailableTestSeam } from './test-seam'
import {
  createMemoryUpdatePolicyStore,
  type CriticalUpdateRecord,
  type UpdatePolicyStore,
} from './update-policy'

const registerMock = vi.hoisted(() => ({
  options: undefined as RegisterSWOptions | undefined,
  setNeedRefresh: undefined as Dispatch<SetStateAction<boolean>> | undefined,
  setOfflineReady: undefined as Dispatch<SetStateAction<boolean>> | undefined,
  updateServiceWorker: vi.fn<() => Promise<void>>(),
}))

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW(options?: RegisterSWOptions) {
    registerMock.options = options
    const [needRefresh, setNeedRefresh] = useState(false)
    const [offlineReady, setOfflineReady] = useState(false)
    registerMock.setNeedRefresh = setNeedRefresh
    registerMock.setOfflineReady = setOfflineReady
    return {
      needRefresh: [needRefresh, setNeedRefresh],
      offlineReady: [offlineReady, setOfflineReady],
      updateServiceWorker: registerMock.updateServiceWorker,
    }
  },
}))

function RuntimeCapture({ capture }: Readonly<{ capture: (runtime: PwaRuntime) => void }>) {
  const runtime = usePwaRuntime()
  capture(runtime)
  return null
}

type TestUpdateChannel = Readonly<{
  channel: {
    postMessage: (message: unknown) => void
    close: () => void
    addEventListener: (type: 'message', listener: (event: MessageEvent<unknown>) => void) => void
    removeEventListener: (type: 'message', listener: (event: MessageEvent<unknown>) => void) => void
  }
  emit: (data: unknown) => void
}>

function testUpdateChannel(): TestUpdateChannel {
  let listener: ((event: MessageEvent<unknown>) => void) | undefined
  return {
    channel: {
      postMessage: vi.fn<(message: unknown) => void>(),
      close: vi.fn<() => void>(),
      addEventListener(_type, next) { listener = next },
      removeEventListener(_type, next) { if (listener === next) listener = undefined },
    },
    emit(data) { listener?.(new MessageEvent('message', { data })) },
  }
}

function renderRuntime(
  reloadPage = vi.fn(),
  activationTimeoutMs = 8_000,
  options: Readonly<{
    currentVersion?: string
    updatePolicyStore?: UpdatePolicyStore
    fetchUpdateMetadata?: () => Promise<unknown>
    channel?: TestUpdateChannel
    useDefaultFetch?: boolean
  }> = {},
) {
  let runtime: PwaRuntime | undefined
  const updatePolicyStore = options.updatePolicyStore ?? createMemoryUpdatePolicyStore()
  const fetchUpdateMetadata = options.fetchUpdateMetadata ?? (async () => ({ version: '0.1.0', severity: 'normal' }))
  const view = render(
    <PwaRuntimeProvider
      activationTimeoutMs={activationTimeoutMs}
      reloadPage={reloadPage}
      currentVersion={options.currentVersion ?? '0.1.0'}
      updatePolicyStore={updatePolicyStore}
      {...(!options.useDefaultFetch ? { fetchUpdateMetadata } : {})}
      createUpdatePolicyChannel={() => options.channel?.channel}
    >
      <RuntimeCapture capture={(value) => { runtime = value }} />
    </PwaRuntimeProvider>,
  )
  return {
    view,
    reloadPage,
    updatePolicyStore,
    runtime: () => {
      if (!runtime) throw new Error('PWA runtime was not captured.')
      return runtime
    },
  }
}

async function waitForPolicy(view: ReturnType<typeof renderRuntime>, state: PwaRuntime['updatePolicy']['state']) {
  await waitFor(() => expect(view.runtime().updatePolicy.state).toBe(state))
}

beforeEach(() => {
  registerMock.options = undefined
  registerMock.setNeedRefresh = undefined
  registerMock.setOfflineReady = undefined
  registerMock.updateServiceWorker.mockReset().mockResolvedValue()
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
})

afterEach(() => {
  delete window.__ICON_E2E_PWA_UPDATE_AVAILABLE__
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('PwaRuntimeProvider', () => {
  it('keeps direct consumers inert when no provider is present', async () => {
    let runtime: PwaRuntime | undefined
    render(<RuntimeCapture capture={(value) => { runtime = value }} />)

    expect(runtime).toMatchObject({
      online: true,
      offline: false,
      offlineReady: false,
      updateAvailable: false,
      reloadRequired: false,
      registrationFailed: false,
      updatePolicy: { state: 'clear' },
    })
    await expect(runtime?.activateUpdate()).resolves.toBeUndefined()
  })

  it('exposes a deterministic update-available seam only on the loopback browser origin', async () => {
    expect(allowsUpdateAvailableTestSeam(true, '127.0.0.1')).toBe(true)
    expect(allowsUpdateAvailableTestSeam(true, 'localhost')).toBe(true)
    expect(allowsUpdateAvailableTestSeam(true, 'icon.namooca.com')).toBe(false)
    expect(allowsUpdateAvailableTestSeam(false, 'localhost')).toBe(false)
    window.__ICON_E2E_PWA_UPDATE_AVAILABLE__ = true
    const view = renderRuntime()

    await waitFor(() => expect(view.runtime().updateAvailable).toBe(true))
    expect(window.location.hostname).toBe('localhost')
  })

  it('reports connectivity, offline readiness, update availability, dismissal, and registration failure', async () => {
    const view = renderRuntime()
    await waitForPolicy(view, 'clear')

    act(() => window.dispatchEvent(new Event('offline')))
    expect(view.runtime()).toMatchObject({ online: false, offline: true })

    act(() => window.dispatchEvent(new Event('online')))
    expect(view.runtime()).toMatchObject({ online: true, offline: false })

    act(() => registerMock.setOfflineReady?.(true))
    act(() => registerMock.setNeedRefresh?.(true))
    expect(view.runtime()).toMatchObject({ offlineReady: true, updateAvailable: true })

    act(() => view.runtime().dismissUpdate())
    expect(view.runtime().updateAvailable).toBe(false)

    act(() => registerMock.options?.onRegisterError?.(new Error('registration failed')))
    expect(view.runtime().registrationFailed).toBe(true)
  })

  it('sends activation only on request and reloads after the worker takes control', async () => {
    const view = renderRuntime()
    await waitForPolicy(view, 'clear')
    act(() => registerMock.setNeedRefresh?.(true))

    const activation = view.runtime().activateUpdate()
    await vi.waitFor(() => expect(registerMock.updateServiceWorker).toHaveBeenCalledWith(false))
    expect(view.reloadPage).not.toHaveBeenCalled()

    act(() => registerMock.options?.onNeedReload?.())
    await act(async () => activation)

    expect(view.runtime().reloadRequired).toBe(true)
    expect(view.reloadPage).toHaveBeenCalledOnce()
  })

  it('reloads an already-controlled update without sending another activation message', async () => {
    const view = renderRuntime()
    await waitForPolicy(view, 'clear')
    act(() => registerMock.options?.onNeedReload?.())

    await act(async () => view.runtime().activateUpdate())

    expect(registerMock.updateServiceWorker).not.toHaveBeenCalled()
    expect(view.reloadPage).toHaveBeenCalledOnce()
  })

  it('rejects instead of waiting forever when the worker does not take control', async () => {
    const view = renderRuntime(vi.fn(), 8_000)
    await waitForPolicy(view, 'clear')
    vi.useFakeTimers()
    const activation = view.runtime().activateUpdate()
    const rejected = expect(activation).rejects.toThrow('Service worker activation timed out.')

    await act(async () => Promise.resolve())
    await act(async () => vi.advanceTimersByTimeAsync(8_000))

    await rejected
    expect(view.runtime().reloadRequired).toBe(false)
    expect(view.reloadPage).not.toHaveBeenCalled()
  })

  it('does not attempt activation after registration has failed', async () => {
    const view = renderRuntime()
    await waitForPolicy(view, 'clear')
    act(() => registerMock.options?.onRegisterError?.(new Error('registration failed')))

    await expect(view.runtime().activateUpdate()).rejects.toThrow('Service worker registration failed.')
    expect(registerMock.updateServiceWorker).not.toHaveBeenCalled()
    expect(view.reloadPage).not.toHaveBeenCalled()
  })

  it('requests update metadata with no-store and keeps a same-version normal response clear', async () => {
    const fetchUpdate = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ version: '0.1.0', severity: 'normal' }),
    }))
    vi.stubGlobal('fetch', fetchUpdate)
    const view = renderRuntime(vi.fn(), 8_000, { useDefaultFetch: true })

    await waitForPolicy(view, 'clear')
    await waitFor(() => expect(fetchUpdate).toHaveBeenCalledWith('/update.json', { cache: 'no-store' }))
  })

  it('persists a remote critical target and restores it when the next metadata request is unavailable', async () => {
    const store = createMemoryUpdatePolicyStore()
    const first = renderRuntime(vi.fn(), 8_000, {
      updatePolicyStore: store,
      fetchUpdateMetadata: async () => ({ version: '9.0.0', severity: 'critical' }),
    })
    await waitForPolicy(first, 'blocked')
    expect(first.runtime().updatePolicy).toMatchObject({
      reason: 'critical',
      persistence: 'stored',
      record: { blockedAppVersion: '0.1.0', targetVersion: '9.0.0' },
    })
    await expect(store.read()).resolves.toMatchObject({ targetVersion: '9.0.0' })
    first.view.unmount()

    const restored = renderRuntime(vi.fn(), 8_000, {
      updatePolicyStore: store,
      fetchUpdateMetadata: async () => { throw new Error('offline') },
    })
    await waitForPolicy(restored, 'blocked')
    expect(restored.runtime().updatePolicy).toMatchObject({
      reason: 'critical',
      record: { targetVersion: '9.0.0' },
    })
  })

  it('closes an already-captured export gate as soon as critical persistence completes', async () => {
    let resolveMetadata: ((value: unknown) => void) | undefined
    const metadata = new Promise<unknown>((resolve) => { resolveMetadata = resolve })
    const view = renderRuntime(vi.fn(), 8_000, {
      fetchUpdateMetadata: () => metadata,
    })
    await waitForPolicy(view, 'clear')
    const canExport = view.runtime().canExport
    expect(canExport()).toBe(true)

    act(() => resolveMetadata?.({ version: '9.0.0', severity: 'critical' }))
    await waitFor(() => expect(canExport()).toBe(false))
    expect(view.runtime().updatePolicy).toMatchObject({ state: 'blocked', reason: 'critical' })
  })

  it('accepts a strict cross-tab critical message and ignores invalid or already-satisfied records', async () => {
    const channel = testUpdateChannel()
    const view = renderRuntime(vi.fn(), 8_000, { channel })
    await waitForPolicy(view, 'clear')
    const record: CriticalUpdateRecord = {
      schemaVersion: 1,
      blockedAppVersion: '0.1.0',
      targetVersion: '9.0.0',
      severity: 'critical',
      discoveredAt: 1,
    }

    act(() => channel.emit({
      type: 'critical-update',
      persistence: 'stored',
      record: { ...record, targetVersion: '0.1.0' },
    }))
    expect(view.runtime().updatePolicy.state).toBe('clear')
    act(() => channel.emit({ type: 'critical-update', persistence: 'unknown', record }))
    expect(view.runtime().updatePolicy.state).toBe('clear')
    act(() => channel.emit({ type: 'critical-update', persistence: 'stored', record }))
    expect(view.runtime().updatePolicy).toMatchObject({ state: 'blocked', reason: 'critical', record })
  })
})
