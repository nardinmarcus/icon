import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer, get } from 'node:http'
import { createServer as createTcpServer } from 'node:net'
import test from 'node:test'
import { warmDeploymentEdgeCache, waitForControlledServiceWorker } from '../e2e/helpers/service-worker-readiness.ts'

function fakePage({
  initiallyControlled = false,
  activationFails = false,
  activationDelayMs = null,
  activationNeverResolves = false,
  navigationFails = false,
  controlsAfterNavigation = true,
  serviceWorkerAvailable = true,
  diagnosticsFail = false,
} = {}) {
  let controlled = initiallyControlled
  const navigations = []
  const reloads = []
  const registration = {
    scope: 'http://127.0.0.1:4173/',
    installing: null,
    waiting: null,
    active: { scriptURL: 'http://127.0.0.1:4173/sw.js', state: 'activated' },
  }
  const scheduledTimers = new Map()
  const timeoutDelays = []
  let nextTimerId = 1
  let timerFlushQueued = false
  const virtualSetTimeout = (callback, delay = 0) => {
    timeoutDelays.push(delay)
    const timerId = nextTimerId++
    scheduledTimers.set(timerId, { callback, delay })
    if (!timerFlushQueued) {
      timerFlushQueued = true
      queueMicrotask(() => {
        timerFlushQueued = false
        const orderedTimers = [...scheduledTimers.entries()]
          .toSorted(([, left], [, right]) => left.delay - right.delay)
        for (const [scheduledId, timer] of orderedTimers) {
          if (scheduledTimers.delete(scheduledId)) timer.callback()
        }
      })
    }
    return timerId
  }
  const virtualClearTimeout = (timerId) => scheduledTimers.delete(timerId)
  const withBrowserGlobals = async (callback, argument) => {
    const descriptors = Object.fromEntries(['navigator', 'location', 'window'].map((name) => [
      name,
      Object.getOwnPropertyDescriptor(globalThis, name),
    ]))
    const serviceWorker = {
      get controller() {
        return controlled ? registration.active : null
      },
      get ready() {
        if (activationFails) return Promise.reject(new Error('activation failed'))
        if (activationNeverResolves) return new Promise(() => {})
        if (activationDelayMs === null) return Promise.resolve(registration)
        return new Promise((resolve) => virtualSetTimeout(() => resolve(registration), activationDelayMs))
      },
      async getRegistrations() {
        if (diagnosticsFail) throw new Error('diagnostics failed')
        return [registration]
      },
    }
    Object.defineProperties(globalThis, {
      navigator: { configurable: true, value: serviceWorkerAvailable ? { serviceWorker } : {} },
      location: { configurable: true, value: { href: 'http://127.0.0.1:4173/' } },
      window: {
        configurable: true,
        value: activationDelayMs === null && !activationNeverResolves
          ? { clearTimeout, setTimeout }
          : { clearTimeout: virtualClearTimeout, setTimeout: virtualSetTimeout },
      },
    })
    try {
      return await callback(argument)
    } finally {
      for (const [name, descriptor] of Object.entries(descriptors)) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor)
        else delete globalThis[name]
      }
    }
  }
  const page = {
    async evaluate(callback, argument) {
      return withBrowserGlobals(callback, argument)
    },
    async goto(url) {
      navigations.push(url)
      if (navigationFails) throw new Error('normal navigation failed')
      if (controlsAfterNavigation) controlled = true
    },
    url() {
      return 'http://127.0.0.1:4173/'
    },
    async reload() {
      reloads.push('refresh')
      throw new Error('Firefox Refresh did not complete.')
    },
    async waitForFunction(callback) {
      assert.equal(await withBrowserGlobals(callback), true)
    },
  }
  return { page, navigations, reloads, timeoutDelays }
}

test('acquires first Service Worker controller through one normal same-URL navigation', async () => {
  const { page, navigations, reloads } = fakePage()

  const events = await waitForControlledServiceWorker(page, { now: () => 0 })

  assert.deepEqual(navigations, ['http://127.0.0.1:4173/'])
  assert.deepEqual(reloads, [])
  assert.deepEqual(events.map(({ phase }) => phase), [
    'before-ready',
    'ready',
    'before-navigation',
    'controlled',
  ])
})

test('allows measured production first-install activation beyond the legacy ten-second budget', async () => {
  const { page, navigations, reloads } = fakePage({ activationDelayMs: 25_850 })

  const events = await waitForControlledServiceWorker(page, { now: () => 0 })

  assert.deepEqual(navigations, ['http://127.0.0.1:4173/'])
  assert.deepEqual(reloads, [])
  assert.deepEqual(events.map(({ phase }) => phase), [
    'before-ready',
    'ready',
    'before-navigation',
    'controlled',
  ])
})

test('keeps the shared 60s first-activation default and honors an explicit fresh-deployment window', async () => {
  const shared = fakePage({ activationNeverResolves: true })
  await assert.rejects(
    waitForControlledServiceWorker(shared.page, { now: () => 0 }),
    /Service Worker activation failed/,
  )
  assert.ok(shared.timeoutDelays.includes(60_000))

  const fresh = fakePage({ activationNeverResolves: true })
  await assert.rejects(
    waitForControlledServiceWorker(fresh.page, { now: () => 0, activationTimeoutMs: 180_000 }),
    /Service Worker activation failed/,
  )
  assert.ok(fresh.timeoutDelays.includes(180_000))
})

test('warms a fresh deployment edge with one stable HEAD probe round', async () => {
  const probes = []
  const result = await warmDeploymentEdgeCache(
    {
      async fetch(url, options) {
        assert.ok(options.timeout > 0 && options.timeout <= 30_000)
        probes.push(`${options.method} ${url}`)
        return { ok: () => true, dispose: async () => {} }
      },
    },
    'https://deploy.example',
    { timeoutMs: 30_000, now: () => 0, sleep: async () => {} },
  )

  assert.equal(result.stable, true)
  assert.equal(result.rounds, 1)
  assert.equal(result.elapsedMs, 0)
  assert.deepEqual(probes, [
    'HEAD https://deploy.example/index.html',
    'HEAD https://deploy.example/sw.js',
  ])
})

test('retries cold edge probes with GET until the origin stabilizes', async () => {
  const probes = []
  let clock = 0
  const result = await warmDeploymentEdgeCache(
    {
      async fetch(url, options) {
        assert.ok(options.timeout > 0 && options.timeout <= 30_000)
        probes.push(`${options.method} ${url}`)
        clock += 500
        if (probes.length <= 2) return { ok: () => false, dispose: async () => {} }
        return { ok: () => true, dispose: async () => {} }
      },
    },
    'https://deploy.example',
    { timeoutMs: 30_000, now: () => clock, sleep: async () => {} },
  )

  assert.equal(result.stable, true)
  assert.equal(result.rounds, 2)
  assert.ok(result.elapsedMs > 0)
  assert.deepEqual(probes, [
    'HEAD https://deploy.example/index.html',
    'HEAD https://deploy.example/sw.js',
    'GET https://deploy.example/index.html',
    'GET https://deploy.example/sw.js',
  ])
})

test('stops bounded warm-up probes when the cold edge never stabilizes', async () => {
  const methods = []
  let clock = 0
  const result = await warmDeploymentEdgeCache(
    {
      async fetch(_url, options) {
        assert.ok(options.timeout > 0 && options.timeout <= 30_000)
        methods.push(options.method)
        clock += 5_000
        throw new Error('cold edge did not answer')
      },
    },
    'https://deploy.example',
    { timeoutMs: 30_000, now: () => clock, sleep: async () => {} },
  )

  assert.equal(result.stable, false)
  assert.equal(result.rounds, 3)
  assert.equal(result.elapsedMs, 30_000)
  assert.deepEqual(methods, ['HEAD', 'HEAD', 'GET', 'GET', 'GET', 'GET'])
})

test('deployment readback wires the bounded warm-up and fresh-deployment activation window', () => {
  const helper = readFileSync('tests/e2e/helpers/service-worker-readiness.ts', 'utf8')
  assert.match(helper, /const SERVICE_WORKER_FIRST_INSTALL_TIMEOUT_MS = 60_000/)
  assert.match(helper, /export const FRESH_DEPLOYMENT_EDGE_WARMUP_TIMEOUT_MS = 30_000/)
  assert.match(helper, /export const FRESH_DEPLOYMENT_FIRST_ACTIVATION_TIMEOUT_MS = 180_000/)

  const spec = readFileSync('tests/deployment/deployed-browser.spec.ts', 'utf8')
  assert.match(spec, /warmDeploymentEdgeCache\(page\.request, origin\.origin/)
  assert.match(spec, /activationTimeoutMs: FRESH_DEPLOYMENT_FIRST_ACTIVATION_TIMEOUT_MS/)
  assert.match(readFileSync('playwright.deployment.config.ts', 'utf8'), /timeout: 270_000/)

  for (const otherSuite of ['tests/e2e/delivery.spec.ts', 'tests/e2e/project-share.spec.ts']) {
    assert.doesNotMatch(
      readFileSync(otherSuite, 'utf8'),
      /FRESH_DEPLOYMENT|warmDeploymentEdgeCache|activationTimeoutMs/,
      `${otherSuite} must keep the shared 60s first-activation window`,
    )
  }
})

test('does not navigate when the current document already has a controller', async () => {
  const { page, navigations, reloads } = fakePage({ initiallyControlled: true })

  const events = await waitForControlledServiceWorker(page, { now: () => 0 })

  assert.deepEqual(navigations, [])
  assert.deepEqual(reloads, [])
  assert.deepEqual(events.map(({ phase }) => phase), ['before-ready', 'ready', 'controlled'])
})

test('records activation failure without claiming the worker became ready', async () => {
  const { page } = fakePage({ activationFails: true })
  const events = []

  await assert.rejects(
    waitForControlledServiceWorker(page, { now: () => 0, onEvent: (event) => events.push(event) }),
    /Service Worker activation failed/,
  )

  assert.deepEqual(events.map(({ phase }) => phase), ['before-ready', 'activation-failed'])
})

test('captures post-navigation state without claiming controller acquisition', async () => {
  const { page } = fakePage({ navigationFails: true })
  const events = []

  await assert.rejects(
    waitForControlledServiceWorker(page, { now: () => 0, onEvent: (event) => events.push(event) }),
    /Service Worker control navigation failed/,
  )

  assert.deepEqual(events.map(({ phase }) => phase), [
    'before-ready',
    'ready',
    'before-navigation',
    'navigation-failed',
  ])
})

test('records controller acquisition failure after a successful normal navigation', async () => {
  const { page } = fakePage({ controlsAfterNavigation: false })
  const events = []

  await assert.rejects(
    waitForControlledServiceWorker(page, { now: () => 0, onEvent: (event) => events.push(event) }),
    /Service Worker controller acquisition failed/,
  )

  assert.deepEqual(events.map(({ phase }) => phase), [
    'before-ready',
    'ready',
    'before-navigation',
    'control-failed',
  ])
})

test('fails closed when Service Workers are unavailable', async () => {
  const { page } = fakePage({ serviceWorkerAvailable: false })

  await assert.rejects(waitForControlledServiceWorker(page), /Service Worker is unavailable/)
})

test('captures diagnostic failure without inventing a readiness state', async () => {
  const { page } = fakePage({ diagnosticsFail: true })
  const events = []

  await assert.rejects(
    waitForControlledServiceWorker(page, { onEvent: (event) => events.push(event) }),
    /Service Worker diagnostics failed/,
  )
  assert.equal(events.length, 1)
  assert.equal(events[0].phase, 'before-ready')
  assert.equal(events[0].state, null)
  assert.equal(events[0].diagnosticError, 'diagnostics failed')
})

test('graceful HTTP shutdown drains an active response before closing', async (context) => {
  const responseStarted = Promise.withResolvers()
  const releaseResponse = Promise.withResolvers()
  const server = createServer(async (_request, response) => {
    responseStarted.resolve()
    await releaseResponse.promise
    response.end('complete')
  })
  context.after(async () => {
    releaseResponse.resolve()
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  assert.notEqual(address, null)
  assert.equal(typeof address, 'object')
  const body = new Promise((resolve, reject) => {
    const request = get(`http://127.0.0.1:${address.port}`, (response) => {
      response.setEncoding('utf8')
      let content = ''
      response.on('data', (chunk) => { content += chunk })
      response.on('end', () => resolve(content))
    })
    request.on('error', reject)
  })
  await responseStarted.promise

  let closed = false
  const close = new Promise((resolve, reject) => {
    server.close((error) => {
      closed = true
      if (error) reject(error)
      else resolve()
    })
  })
  assert.equal(closed, false)
  releaseResponse.resolve()

  assert.equal(await body, 'complete')
  await close
  await assert.rejects(new Promise((resolve, reject) => {
    const request = get(`http://127.0.0.1:${address.port}`, resolve)
    request.on('error', reject)
  }))
})

test('stops Service Worker test servers gracefully without forcing response sockets closed', () => {
  for (const file of [
    'tests/e2e/delivery.spec.ts',
    'scripts/run-w3c-browser.mjs',
  ]) {
    const source = readFileSync(file, 'utf8')
    assert.match(source, /server\.close\(/, `${file} must stop accepting connections during teardown`)
    assert.doesNotMatch(
      source,
      /server\.closeAllConnections\(\)/,
      `${file} must let active responses drain during teardown`,
    )
    assert.doesNotMatch(
      source,
      /(?:['"]Connection['"]|Connection)\s*:\s*['"]close['"]/,
      `${file} must not force one TCP connection per precache response`,
    )
  }
})

test('offline recovery waits for stable exportability instead of a transient status message', () => {
  const source = readFileSync('tests/e2e/delivery.spec.ts', 'utf8')
  const start = source.indexOf("test('reloads the recovered workbench offline and exports the default three targets'")
  const end = source.indexOf("test('keeps a known critical update blocked after an offline reload and project clear'")
  const recoveryTest = source.slice(start, end)

  assert.notEqual(start, -1)
  assert.notEqual(end, -1)
  assert.doesNotMatch(recoveryTest, /toContainText\('Ready to export'\)/)
  assert.match(recoveryTest, /getByRole\('button', \{ name: 'Download ZIP' \}\)\)\.toBeEnabled\(\)/)
})

test('Iconify offline recovery uses stable product state instead of transient live-region copy', () => {
  const source = readFileSync('tests/e2e/delivery.spec.ts', 'utf8')
  const journeys = [
    [
      "test('selects, saves, reopens, recovers, and exports the verified offline icon catalog'",
      "test('fetches a pinned open-source icon from an empty verified cache and repeats the complete flow offline'",
    ],
    [
      "test('fetches a pinned open-source icon from an empty verified cache and repeats the complete flow offline'",
      "test('isolates one exact sparse scale edit through project, recovery, Preview, Doctor, and ZIP outputs'",
    ],
  ]

  for (const [startMarker, endMarker] of journeys) {
    const start = source.indexOf(startMarker)
    const end = source.indexOf(endMarker)
    const recoveryFlow = source.slice(start, end)

    assert.notEqual(start, -1)
    assert.ok(end > start)
    assert.doesNotMatch(recoveryFlow, /getByRole\('status'\)\)\.toContainText\('Restored recovery snapshot'\)/)
    assert.match(recoveryFlow, /getByRole\('region', \{ name: 'Network status' \}\)\)\.toContainText\('Offline'\)/)
    assert.match(recoveryFlow, /expectCurrentSource\(page,/)
    assert.match(recoveryFlow, /getByLabel\('Rendered icon preview'\)\)\.toBeVisible\(\)/)
    assert.match(recoveryFlow, /recoverySnapshot\(page\)/)
    assert.match(recoveryFlow, /clickProjectAction\(page, 'Save Project'\)/)
    assert.match(recoveryFlow, /getByLabel\('Open Project'\)\.setInputFiles/)
    assert.match(recoveryFlow, /icon-doctor\.json/)
    assert.match(recoveryFlow, /compileEnabledTargets\(page\)/)
  }
})

test('production Firefox accepts an interactive future document without waiting for DOMContentLoaded', async () => {
  const { reloadDeployedFirefoxOffline } = await import('../e2e/helpers/service-worker-readiness.ts')
  assert.equal(typeof reloadDeployedFirefoxOffline, 'function')
  const sequence = []
  let installedRoute
  let futureDocumentMarker
  let evaluateCalls = 0

  const events = await reloadDeployedFirefoxOffline(
    {
      url: () => 'http://127.0.0.1:4173/',
      async evaluate(_callback, argument) {
        evaluateCalls += 1
        if (evaluateCalls === 1) {
          sequence.push('browser-online')
          return true
        }
        if (evaluateCalls === 2) {
          assert.equal(typeof argument, 'string')
          sequence.push('current-document-unmarked')
          return false
        }
        sequence.push('native-location-reload')
      },
      async reload() {
        assert.fail('Firefox must not use Playwright page.reload().')
      },
      async waitForFunction(callback, argument, options) {
        assert.deepEqual(argument, futureDocumentMarker)
        assert(options.timeout > 0 && options.timeout <= 5_000)
        const performanceDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'performance')
        Object.defineProperty(globalThis, 'performance', {
          configurable: true,
          value: { getEntriesByType: () => [] },
        })
        globalThis[argument.property] = argument.token
        try {
          assert.deepEqual(performance.getEntriesByType('navigation'), [])
          assert.equal(await callback(argument), true)
        } finally {
          delete globalThis[argument.property]
          if (performanceDescriptor) Object.defineProperty(globalThis, 'performance', performanceDescriptor)
          else delete globalThis.performance
        }
        sequence.push('future-document-token-observed')
      },
      locator(selector) {
        assert.equal(selector, '[role="tab"]:not([disabled])')
        return {
          first() { return this },
          async click(options) {
            assert.equal(options.trial, true)
            assert(options.timeout > 0 && options.timeout <= 5_000)
            sequence.push('interactive-offline-shell')
          },
        }
      },
    },
    {
      async route(url, handler) {
        sequence.push(`route:${url}`)
        installedRoute = handler
      },
      async addInitScript(_callback, argument) {
        futureDocumentMarker = argument
        assert.match(argument.property, /^__issue87OfflineReload_/)
        assert.equal(typeof argument.token, 'string')
        assert.notEqual(argument.token, '')
        sequence.push('offline-status-installed')
      },
      async unroute(url, handler) {
        assert.equal(url, 'http://127.0.0.1:4173/')
        assert.equal(handler, installedRoute)
        sequence.push('route-removed')
      },
    },
    {
      browserName: 'firefox',
      now: () => sequence.length,
      onEvent: ({ phase }) => sequence.push(`event:${phase}`),
    },
  )

  assert.deepEqual(sequence, [
    'browser-online',
    'event:strategy-selected',
    'current-document-unmarked',
    'route:http://127.0.0.1:4173/',
    'event:route-installed',
    'offline-status-installed',
    'event:simulation-enabled',
    'event:origin-route-isolated',
    'event:reload-started',
    'native-location-reload',
    'future-document-token-observed',
    'event:reload-document-observed',
    'interactive-offline-shell',
    'event:app-shell-interactive',
    'event:reload-completed',
    'route-removed',
  ])
  assert.deepEqual(events.map(({ phase }) => phase), [
    'strategy-selected',
    'route-installed',
    'simulation-enabled',
    'origin-route-isolated',
    'reload-started',
    'reload-document-observed',
    'app-shell-interactive',
    'reload-completed',
  ])

  const productionVerifier = readFileSync('tests/deployment/deployed-browser.spec.ts', 'utf8')
  const reloadStart = productionVerifier.indexOf("recordPhase('offline-reload-started')")
  const reloadEnd = productionVerifier.indexOf("recordPhase('offline-reload-completed')")
  const productionReload = productionVerifier.slice(reloadStart, reloadEnd)
  assert.notEqual(reloadStart, -1)
  assert.notEqual(reloadEnd, -1)
  assert.match(
    productionReload,
    /browserName === 'firefox'[\s\S]*reloadDeployedFirefoxOffline\([\s\S]*browserName/,
  )
  assert.match(
    productionVerifier,
    /if \(offlineEnabled && !contextClosed\) await context\.setOffline\(false\)/,
  )
  assert.match(
    productionVerifier,
    /if \(primaryFailed\) throw primaryFailure\s+if \(cleanupFailed\) throw cleanupFailure/,
  )
})

test('fails closed when an uncontrolled document reaches the stopped-origin sentinel', async () => {
  const { reloadFromStoppedServerOffline } = await import('../e2e/helpers/service-worker-readiness.ts')
  const events = []
  let routeHandler
  let futureDocumentMarker
  let aborts = 0
  let unroutes = 0
  let evaluateCalls = 0

  await assert.rejects(
    reloadFromStoppedServerOffline(
      {
        url: () => 'http://127.0.0.1:4173/',
        async evaluate() {
          evaluateCalls += 1
          if (evaluateCalls === 1) return true
          if (evaluateCalls === 2) return false
          assert.equal(Object.prototype.hasOwnProperty.call(globalThis, futureDocumentMarker.property), false)
          await routeHandler({
            request: () => ({
              url: () => 'http://127.0.0.1:4173/',
              resourceType: () => 'document',
              isNavigationRequest: () => true,
            }),
            async abort(errorCode) {
              assert.equal(errorCode, 'internetdisconnected')
              aborts += 1
            },
          })
        },
        async reload() {
          assert.fail('Firefox must not use Playwright page.reload().')
        },
        async waitForFunction() {
          assert.fail('An observed origin fallback must fail before accepting a future document token.')
        },
      },
      {
        async route(_url, handler) { routeHandler = handler },
        async addInitScript(_callback, argument) { futureDocumentMarker = argument },
        async unroute() {
          unroutes += 1
          throw new Error('route cleanup failed')
        },
      },
      async () => {},
      { browserName: 'firefox', now: () => 0, onEvent: (event) => events.push(event) },
    ),
    /Stopped origin received an uncontrolled navigation/,
  )

  assert.equal(aborts, 1)
  assert.equal(unroutes, 1)
  assert.deepEqual(events.map(({ phase }) => phase), [
    'strategy-selected',
    'route-installed',
    'simulation-enabled',
    'server-stopped',
    'reload-started',
    'origin-fallback-blocked',
    'reload-failed',
  ])
})

test('selects one explicit stopped-origin strategy per supported browser and rejects unknown engines', async () => {
  const { offlineReloadStrategy } = await import('../e2e/helpers/service-worker-readiness.ts')

  assert.equal(offlineReloadStrategy('firefox'), 'exact-route')
  assert.equal(offlineReloadStrategy('chromium'), 'protocol-offline')
  assert.equal(offlineReloadStrategy('webkit'), 'zero-body-http')
  assert.throws(() => offlineReloadStrategy('electron'), /Unsupported browser engine: electron/)
})

test('uses protocol offline for Chromium only after the application server stops', async () => {
  const { reloadFromStoppedServerOffline } = await import('../e2e/helpers/service-worker-readiness.ts')
  const sequence = []

  const events = await reloadFromStoppedServerOffline(
    {
      url: () => 'http://127.0.0.1:4173/',
      async evaluate() {
        sequence.push('browser-online')
        return true
      },
      async reload(options) {
        sequence.push(`reload:${options.waitUntil}:${options.timeout}`)
      },
    },
    {
      async setOffline(offline) {
        sequence.push(`protocol-offline:${offline}`)
      },
    },
    async () => {
      sequence.push('server-stopped')
    },
    {
      browserName: 'chromium',
      now: () => sequence.length,
      onEvent: ({ phase }) => sequence.push(`event:${phase}`),
    },
  )

  assert.deepEqual(sequence, [
    'browser-online',
    'event:strategy-selected',
    'server-stopped',
    'event:server-stopped',
    'protocol-offline:true',
    'event:protocol-offline-enabled',
    'event:reload-started',
    'reload:domcontentloaded:5000',
    'event:reload-completed',
  ])
  assert.deepEqual(events.map(({ phase }) => phase), [
    'strategy-selected',
    'server-stopped',
    'protocol-offline-enabled',
    'reload-started',
    'reload-completed',
  ])
})

async function startWebKitContractServer() {
  const server = createTcpServer((socket) => socket.destroy())
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  assert(address && typeof address === 'object')
  let closed = false
  return {
    port: address.port,
    async close() {
      if (closed) return
      closed = true
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve())
      })
    },
  }
}

test('allows zero-body WebKit background requests while blocking no document navigation', async (context) => {
  const { reloadFromStoppedServerOffline } = await import('../e2e/helpers/service-worker-readiness.ts')
  const appServer = await startWebKitContractServer()
  context.after(() => appServer.close())
  const sequence = []
  let bodyBytesRead = 0

  const events = await reloadFromStoppedServerOffline(
    {
      url: () => `http://127.0.0.1:${appServer.port}/`,
      async evaluate() {
        sequence.push('browser-online')
        return true
      },
      async reload(options) {
        sequence.push(`reload:${options.waitUntil}:${options.timeout}`)
        await new Promise((resolve, reject) => {
          const request = get(
            `http://127.0.0.1:${appServer.port}/catalog/background.json`,
            { headers: { 'Sec-Fetch-Dest': 'empty', 'Sec-Fetch-Mode': 'cors' } },
            (response) => {
              assert.equal(response.statusCode, 503)
              assert.equal(response.headers['x-issue-87-origin-sentinel'], 'zero-application-body')
              response.on('data', (bytes) => { bodyBytesRead += bytes.byteLength })
              response.once('end', resolve)
            },
          )
          request.once('error', reject)
        })
      },
    },
    {
      async addInitScript() {
        sequence.push('offline-status-installed')
      },
    },
    async () => {
      sequence.push('server-stopped')
      await appServer.close()
    },
    {
      browserName: 'webkit',
      now: () => sequence.length,
      onEvent: ({ phase }) => sequence.push(`event:${phase}`),
    },
  )

  assert.deepEqual(events.map(({ phase }) => phase), [
    'strategy-selected',
    'simulation-enabled',
    'server-stopped',
    'origin-sentinel-started',
    'reload-started',
    'origin-background-blocked',
    'reload-completed',
  ])
  assert.equal(bodyBytesRead, 0)
  const released = createTcpServer()
  await new Promise((resolve, reject) => {
    released.once('error', reject)
    released.listen(appServer.port, '127.0.0.1', resolve)
  })
  await new Promise((resolve, reject) => {
    released.close((error) => error ? reject(error) : resolve())
  })
})

test('fails closed with zero application body when uncontrolled WebKit reaches the HTTP sentinel', async (context) => {
  const { reloadFromStoppedServerOffline } = await import('../e2e/helpers/service-worker-readiness.ts')
  const appServer = await startWebKitContractServer()
  context.after(() => appServer.close())
  const events = []
  let bytesRead = 0

  await assert.rejects(
    reloadFromStoppedServerOffline(
      {
        url: () => `http://127.0.0.1:${appServer.port}/`,
        async evaluate() { return true },
        async reload(options) {
          assert.equal(options.timeout, 5_000)
          await new Promise((resolve, reject) => {
            const request = get(
              `http://127.0.0.1:${appServer.port}/`,
              { headers: { 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate' } },
              (response) => {
                assert.equal(response.statusCode, 503)
                response.on('data', (bytes) => { bytesRead += bytes.byteLength })
                response.once('end', resolve)
              },
            )
            request.once('error', reject)
          })
        },
      },
      { async addInitScript() {} },
      () => appServer.close(),
      { browserName: 'webkit', now: () => 0, onEvent: (event) => events.push(event) },
    ),
    /Stopped origin received an uncontrolled navigation/,
  )

  assert.equal(bytesRead, 0)
  assert.deepEqual(events.map(({ phase }) => phase), [
    'strategy-selected',
    'simulation-enabled',
    'server-stopped',
    'origin-sentinel-started',
    'reload-started',
    'origin-fallback-blocked',
    'reload-failed',
  ])
})

test('routes every stopped-server offline reload through an explicit engine strategy', () => {
  for (const [file, expectedCalls] of [
    ['tests/e2e/delivery.spec.ts', 5],
  ]) {
    const source = readFileSync(file, 'utf8')
    assert.doesNotMatch(
      source,
      /await staticServer\.close\(\)[\s\S]{0,200}?await page\.reload\(\{ waitUntil: 'domcontentloaded' \}\)/,
      `${file} must not rely on an OS TCP timeout after stopping its origin`,
    )
    assert.equal(
      source.match(/await reloadFromStoppedServerOffline\(\s*page,\s*context,\s*\(\) => staticServer\.close\(\),\s*\{\s*browserName\b/g)?.length ?? 0,
      expectedCalls,
      `${file} must pass Playwright browserName to every stopped-server reload strategy`,
    )
  }

  const helper = readFileSync('tests/e2e/helpers/service-worker-readiness.ts', 'utf8')
  assert.match(helper, /context\.route\(reloadUrl, blockOriginFallback\)/)
  assert.match(helper, /context\.setOffline\(true\)/)
  assert.match(helper, /createServer as createSentinelServer/)
  assert.match(helper, /'Content-Length': '0'/)
  assert.match(helper, /'X-Issue-87-Origin-Sentinel': 'zero-application-body'/)
  assert.doesNotMatch(helper, /response\.write\(/)
  assert.match(helper, /location\.reload\(\)/)
  assert.match(helper, /randomUUID\(\)/)
  assert.match(helper, /\[role="tab"\]:not\(\[disabled\]\)/)
  assert.doesNotMatch(helper, /performance\.timeOrigin/)
  assert.doesNotMatch(helper, /getEntriesByType\('navigation'\)/)
  assert.match(helper, /page\.reload\(\{ waitUntil: 'domcontentloaded', timeout: 5_000 \}\)/)
})
