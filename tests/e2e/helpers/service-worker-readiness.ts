import { randomUUID } from 'node:crypto'
import { createServer as createSentinelServer } from 'node:http'
import type { APIRequestContext, BrowserContext, Page, Route } from '@playwright/test'

type WorkerState = Readonly<{ scriptURL: string; state: string }>

export type ServiceWorkerState = Readonly<{
  available: boolean
  href: string
  controller: string | null
  registrations: readonly Readonly<{
    scope: string
    installing: WorkerState | null
    waiting: WorkerState | null
    active: WorkerState | null
  }>[]
}>

export type ServiceWorkerReadinessEvent = Readonly<{
  phase:
    | 'before-ready'
    | 'ready'
    | 'activation-failed'
    | 'before-navigation'
    | 'navigation-failed'
    | 'controlled'
    | 'control-failed'
  elapsedMs: number
  state: ServiceWorkerState | null
  diagnosticError?: string
}>

type ReadinessOptions = Readonly<{
  now?: () => number
  onEvent?: (event: ServiceWorkerReadinessEvent) => void
  activationTimeoutMs?: number
}>

const SERVICE_WORKER_FIRST_INSTALL_TIMEOUT_MS = 60_000
// Gate 0 r12: a fresh Pages deployment served ~117 cold edge-cache precache URLs (~28.5 MB),
// stalling first activation past the 60s window; the warmed-edge re-run passed in 51s.
export const FRESH_DEPLOYMENT_EDGE_WARMUP_TIMEOUT_MS = 30_000
export const FRESH_DEPLOYMENT_FIRST_ACTIVATION_TIMEOUT_MS = 180_000
const EDGE_WARMUP_RETRY_DELAY_MS = 1_000
const EDGE_WARMUP_PROBE_PATHS = ['/index.html', '/sw.js'] as const

export type EdgeWarmUpResult = Readonly<{ rounds: number; stable: boolean; elapsedMs: number }>

// Bounded best-effort fresh-deployment edge warm-up; never throws (the readiness contract is unchanged).
export async function warmDeploymentEdgeCache(
  request: APIRequestContext,
  origin: string,
  options: Readonly<{ timeoutMs: number; now?: () => number; sleep?: (ms: number) => Promise<void> }>,
): Promise<EdgeWarmUpResult> {
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) }))
  const startedAt = now()
  const deadline = startedAt + options.timeoutMs
  let rounds = 0
  let stable = false
  while (!stable) {
    const remainingMs = deadline - now()
    if (remainingMs <= 0) break
    rounds += 1
    try {
      const probes = await Promise.all(EDGE_WARMUP_PROBE_PATHS.map(async (probePath) => {
        // First round warms the edge with HEAD; later rounds confirm stability over GET.
        const response = await request.fetch(`${origin}${probePath}`, {
          method: rounds === 1 ? 'HEAD' : 'GET',
          timeout: remainingMs,
        })
        const ok = response.ok()
        await response.dispose()
        return ok
      }))
      stable = probes.every((probeOk) => probeOk)
    } catch {
      stable = false
    }
    if (!stable) {
      const retryBudgetMs = deadline - now()
      if (retryBudgetMs > 0) await sleep(Math.min(EDGE_WARMUP_RETRY_DELAY_MS, retryBudgetMs))
    }
  }
  return { rounds, stable, elapsedMs: now() - startedAt }
}

export type OfflineReloadEvent = Readonly<{
  phase:
    | 'strategy-selected'
    | 'route-installed'
    | 'protocol-offline-enabled'
    | 'origin-sentinel-started'
    | 'simulation-enabled'
    | 'origin-route-isolated'
    | 'server-stopped'
    | 'reload-started'
    | 'origin-fallback-blocked'
    | 'origin-background-blocked'
    | 'reload-document-observed'
    | 'app-shell-interactive'
    | 'reload-completed'
    | 'reload-failed'
  elapsedMs: number
  strategy: OfflineReloadStrategy
  fallback?: Readonly<{
    transport: 'playwright-route' | 'http-sentinel'
    method?: string
    url?: string
    resourceType?: string
    navigation?: boolean
    connections?: number
    bytesWritten?: number
  }>
}>

type OfflineReloadOptions = Readonly<{
  browserName: string
  originIsolation?: 'stopped-server' | 'remote-exact-route'
  now?: () => number
  onEvent?: (event: OfflineReloadEvent) => void
}>

export type OfflineReloadStrategy = 'exact-route' | 'protocol-offline' | 'zero-body-http'

type ReloadDocumentMarker = Readonly<{
  property: string
  token: string
}>

const FIREFOX_OFFLINE_RELOAD_TIMEOUT_MS = 5_000

function remainingFirefoxReloadMs(deadline: number): number {
  const remainingMs = Math.floor(deadline - performance.now())
  if (remainingMs <= 0) throw new Error('Firefox offline reload exceeded its shared 5000ms deadline.')
  return remainingMs
}

export function offlineReloadStrategy(browserName: string): OfflineReloadStrategy {
  switch (browserName) {
    case 'firefox': return 'exact-route'
    case 'chromium': return 'protocol-offline'
    case 'webkit': return 'zero-body-http'
    default: throw new Error(`Unsupported browser engine: ${browserName}`)
  }
}

type ZeroBodyHttpSentinel = Readonly<{
  close: () => Promise<void>
}>

async function startZeroBodyHttpSentinel(
  reloadUrl: string,
  onRequest: (request: Readonly<{
    method: string
    url: string
    resourceType: string
    navigation: boolean
  }>) => void,
): Promise<ZeroBodyHttpSentinel> {
  const url = new URL(reloadUrl)
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port) {
    throw new Error(`WebKit stopped-origin sentinel requires an explicit loopback HTTP port: ${reloadUrl}`)
  }
  const port = Number(url.port)
  const reloadPath = `${url.pathname}${url.search}`
  const server = createSentinelServer((request, response) => {
    const method = request.method ?? 'UNKNOWN'
    const requestPath = request.url ?? '/'
    const resourceType = String(request.headers['sec-fetch-dest'] ?? 'unknown')
    const navigation = method === 'GET'
      && requestPath === reloadPath
      && resourceType === 'document'
      && request.headers['sec-fetch-mode'] === 'navigate'
    onRequest({
      method,
      url: new URL(requestPath, reloadUrl).href,
      resourceType,
      navigation,
    })
    response.writeHead(503, {
      'Cache-Control': 'no-store',
      'Connection': 'close',
      'Content-Length': '0',
      'X-Issue-87-Origin-Sentinel': 'zero-application-body',
    })
    response.end()
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  let closed = false
  return {
    async close() {
      if (closed) return
      closed = true
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve())
      })
    },
  }
}

async function serviceWorkerState(page: Page): Promise<ServiceWorkerState> {
  return bounded(page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) {
      return { available: false, href: location.href, controller: null, registrations: [] }
    }
    const registrations = await navigator.serviceWorker.getRegistrations()
    const workerState = (worker: ServiceWorker | null): WorkerState | null => worker && ({
      scriptURL: worker.scriptURL,
      state: worker.state,
    })
    return {
      available: true,
      href: location.href,
      controller: navigator.serviceWorker.controller?.scriptURL ?? null,
      registrations: registrations.map((registration) => ({
        scope: registration.scope,
        installing: workerState(registration.installing),
        waiting: workerState(registration.waiting),
        active: workerState(registration.active),
      })),
    }
  }), 2_000, 'Service Worker diagnostics timed out.')
}

async function bounded<T>(pending: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      pending,
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new Error(message)), timeoutMs)
      }),
    ])
  } finally {
    if (timeout) clearTimeout(timeout)
  }
}

export async function waitForControlledServiceWorker(
  page: Page,
  options: ReadinessOptions = {},
): Promise<readonly ServiceWorkerReadinessEvent[]> {
  const now = options.now ?? Date.now
  const startedAt = now()
  const activationTimeoutMs = options.activationTimeoutMs ?? SERVICE_WORKER_FIRST_INSTALL_TIMEOUT_MS
  const events: ServiceWorkerReadinessEvent[] = []
  const record = async (phase: ServiceWorkerReadinessEvent['phase']) => {
    const event = { phase, elapsedMs: now() - startedAt, state: await serviceWorkerState(page) }
    events.push(event)
    options.onEvent?.(event)
    return event
  }
  const recordFailure = async (phase: ServiceWorkerReadinessEvent['phase']) => {
    try {
      return await record(phase)
    } catch (error) {
      const event = {
        phase,
        elapsedMs: now() - startedAt,
        state: null,
        diagnosticError: error instanceof Error ? error.message : 'Service Worker diagnostics failed.',
      }
      events.push(event)
      options.onEvent?.(event)
      return event
    }
  }

  const beforeReady = await recordFailure('before-ready')
  if (!beforeReady.state) throw new Error(`Service Worker diagnostics failed: ${JSON.stringify(events)}`)
  if (!beforeReady.state.available) throw new Error(`Service Worker is unavailable: ${JSON.stringify(events)}`)
  try {
    await page.evaluate(async (timeoutMs) => {
      if (!('serviceWorker' in navigator)) throw new Error('Service Worker is unavailable.')
      let timeout: number | undefined
      try {
        await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<never>((_resolve, reject) => {
            timeout = window.setTimeout(() => reject(new Error('Service Worker activation timed out.')), timeoutMs)
          }),
        ])
      } finally {
        if (timeout !== undefined) window.clearTimeout(timeout)
      }
    }, activationTimeoutMs)
  } catch (error) {
    await recordFailure('activation-failed')
    throw new Error(`Service Worker activation failed: ${JSON.stringify(events)}`, { cause: error })
  }

  const ready = await record('ready')
  if (!ready.state?.controller) {
    const beforeNavigation = await record('before-navigation')
    try {
      await page.goto(beforeNavigation.state?.href ?? page.url(), { waitUntil: 'domcontentloaded', timeout: 5_000 })
    } catch (error) {
      await recordFailure('navigation-failed')
      throw new Error(`Service Worker control navigation failed: ${JSON.stringify(events)}`, { cause: error })
    }
  }

  try {
    await page.waitForFunction(
      () => Boolean(navigator.serviceWorker.controller),
      undefined,
      { timeout: 5_000 },
    )
  } catch (error) {
    await recordFailure('control-failed')
    throw new Error(`Service Worker controller acquisition failed: ${JSON.stringify(events)}`, { cause: error })
  }
  await record('controlled')
  return events
}

export async function waitForControlledOfflineShell(
  page: Page,
  onEvent?: (event: ServiceWorkerReadinessEvent) => void,
): Promise<readonly ServiceWorkerReadinessEvent[]> {
  return waitForControlledServiceWorker(page, {
    onEvent: (event) => {
      console.info(`[service-worker-readiness] ${JSON.stringify(event)}`)
      onEvent?.(event)
    },
  })
}

export async function reloadFromStoppedServerOffline(
  page: Page,
  context: BrowserContext,
  stopServer: () => Promise<void>,
  options: OfflineReloadOptions,
): Promise<readonly OfflineReloadEvent[]> {
  const strategy = offlineReloadStrategy(options.browserName)
  const originIsolation = options.originIsolation ?? 'stopped-server'
  if (originIsolation === 'remote-exact-route' && strategy !== 'exact-route') {
    throw new Error('Remote exact-route isolation is supported only for Firefox.')
  }
  const now = options.now ?? Date.now
  const startedAt = now()
  const events: OfflineReloadEvent[] = []
  const record = (phase: OfflineReloadEvent['phase'], fallback?: OfflineReloadEvent['fallback']) => {
    const event = { phase, elapsedMs: now() - startedAt, strategy, ...(fallback ? { fallback } : {}) }
    events.push(event)
    console.info(`[offline-reload-readiness] ${JSON.stringify(event)}`)
    options.onEvent?.(event)
  }
  if (!(await page.evaluate(() => navigator.onLine))) {
    throw new Error('Stopped-origin reload sentinel requires an online browser context.')
  }
  record('strategy-selected')

  const reloadUrl = page.url()
  let originFallbacks = 0
  let routeInstalled = false
  let httpSentinel: ZeroBodyHttpSentinel | undefined
  let reloadDocumentMarker: ReloadDocumentMarker | undefined
  const blockOriginFallback = async (route: Route) => {
    const request = route.request()
    originFallbacks += 1
    record('origin-fallback-blocked', {
      transport: 'playwright-route',
      url: request.url(),
      resourceType: request.resourceType(),
      navigation: request.isNavigationRequest(),
    })
    await route.abort('internetdisconnected')
  }
  let primaryFailed = false
  let primaryFailure: unknown
  try {
    if (strategy === 'exact-route') {
      const property = `__issue87OfflineReload_${randomUUID().replaceAll('-', '')}`
      const token = randomUUID()
      const tokenPresent = await page.evaluate(
        (key) => Object.prototype.hasOwnProperty.call(globalThis, key),
        property,
      )
      if (tokenPresent) throw new Error('Offline reload marker unexpectedly exists in the current document.')
      reloadDocumentMarker = { property, token }
      await context.route(reloadUrl, blockOriginFallback)
      routeInstalled = true
      record('route-installed')
    }
    if (strategy !== 'protocol-offline') {
      await context.addInitScript((marker?: ReloadDocumentMarker) => {
        Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false })
        if (marker) {
          Object.defineProperty(globalThis, marker.property, {
            configurable: false,
            enumerable: false,
            value: marker.token,
            writable: false,
          })
        }
      }, reloadDocumentMarker)
      record('simulation-enabled')
    }
    await stopServer()
    record(originIsolation === 'remote-exact-route' ? 'origin-route-isolated' : 'server-stopped')
    if (strategy === 'protocol-offline') {
      await context.setOffline(true)
      record('protocol-offline-enabled')
    }
    if (strategy === 'zero-body-http') {
      httpSentinel = await startZeroBodyHttpSentinel(reloadUrl, (request) => {
        if (request.navigation) originFallbacks += 1
        record(request.navigation ? 'origin-fallback-blocked' : 'origin-background-blocked', {
          transport: 'http-sentinel',
          ...request,
          bytesWritten: 0,
        })
      })
      record('origin-sentinel-started')
    }
    record('reload-started')
    try {
      if (strategy === 'exact-route') {
        if (!reloadDocumentMarker) throw new Error('Firefox reload document marker is unavailable.')
        const deadline = performance.now() + FIREFOX_OFFLINE_RELOAD_TIMEOUT_MS
        await bounded(page.evaluate(() => {
          location.reload()
        }), remainingFirefoxReloadMs(deadline), 'Firefox native reload trigger timed out.')
        if (originFallbacks !== 0) throw new Error('Stopped origin received an uncontrolled navigation.')
        await page.waitForFunction(
          ({ property, token }) => (
            Object.prototype.hasOwnProperty.call(globalThis, property)
            && (globalThis as Record<string, unknown>)[property] === token
          ),
          reloadDocumentMarker,
          { timeout: remainingFirefoxReloadMs(deadline) },
        )
        if (originFallbacks !== 0) throw new Error('Stopped origin received an uncontrolled navigation.')
        record('reload-document-observed')
        // Source tabs live in an on-demand sheet now, so probe an always-visible header control instead.
        await page.locator('header button:not([disabled]):visible').first().click({
          trial: true,
          timeout: remainingFirefoxReloadMs(deadline),
        })
        if (originFallbacks !== 0) throw new Error('Stopped origin received an uncontrolled navigation.')
        record('app-shell-interactive')
      } else {
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 5_000 })
      }
      if (originFallbacks !== 0) throw new Error('Stopped origin received an uncontrolled navigation.')
    } catch (error) {
      record('reload-failed')
      const message = originFallbacks === 0
        ? 'Offline reload from stopped server failed.'
        : 'Stopped origin received an uncontrolled navigation.'
      throw new Error(`${message} ${JSON.stringify(events)}`, { cause: error })
    }
    record('reload-completed')
  } catch (error) {
    primaryFailed = true
    primaryFailure = error
  }
  let cleanupFailed = false
  let cleanupFailure: unknown
  try {
    if (routeInstalled) await context.unroute(reloadUrl, blockOriginFallback)
    await httpSentinel?.close()
  } catch (error) {
    cleanupFailed = true
    cleanupFailure = error
  }
  if (primaryFailed) throw primaryFailure
  if (cleanupFailed) {
    throw new Error('Stopped-origin reload sentinel cleanup failed.', { cause: cleanupFailure })
  }
  return events
}

export async function reloadDeployedFirefoxOffline(
  page: Page,
  context: BrowserContext,
  options: Omit<OfflineReloadOptions, 'originIsolation'>,
): Promise<readonly OfflineReloadEvent[]> {
  if (options.browserName !== 'firefox') {
    throw new Error('Deployed exact-route offline reload is supported only for Firefox.')
  }
  return reloadFromStoppedServerOffline(page, context, async () => {}, {
    ...options,
    originIsolation: 'remote-exact-route',
  })
}
