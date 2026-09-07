import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { isIP } from 'node:net'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { devices, expect, test, type BrowserContext, type Download, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { startWebKitConnectProxy, type WebKitConnectProxy } from './helpers/connect-proxy'
import {
  FRESH_DEPLOYMENT_EDGE_WARMUP_TIMEOUT_MS,
  FRESH_DEPLOYMENT_FIRST_ACTIVATION_TIMEOUT_MS,
  reloadDeployedFirefoxOffline,
  warmDeploymentEdgeCache,
  waitForControlledServiceWorker,
  type OfflineReloadEvent,
  type ServiceWorkerReadinessEvent,
} from '../e2e/helpers/service-worker-readiness'

const candidatePattern = /^sha256-[0-9a-f]{64}$/
const candidateId = process.env.ICON_RELEASE_CANDIDATE_ID ?? ''
const configuredOrigin = process.env.ICON_DEPLOYED_ORIGIN ?? ''
const evidencePath = path.join(process.cwd(), '.tmp/deployment/browser-readback.json')
const fixturePath = path.join(process.cwd(), 'tests/e2e/fixtures/path-only.svg')
const webkitDeviceContextOptions = (() => {
  const { defaultBrowserType, ...contextOptions } = devices['Desktop Safari']
  if (defaultBrowserType !== 'webkit') throw new Error('Desktop Safari must resolve to WebKit.')
  return contextOptions
})()

function verifyCandidateIdentity(): void {
  const verification = spawnSync(
    process.execPath,
    ['scripts/release-candidate.mjs', 'verify'],
    { cwd: process.cwd(), encoding: 'utf8' },
  )
  if (verification.status !== 0) {
    throw new Error(`Release candidate verification failed: ${verification.stderr.trim()}`)
  }
  const result = JSON.parse(verification.stdout) as { candidateId?: string }
  if (result.candidateId !== candidateId) {
    throw new Error('Deployment browser candidate ID does not match the current verified release candidate.')
  }
}

function sha256(bytes: Uint8Array): string {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

async function downloadBytes(download: Download): Promise<Buffer> {
  const stream = await download.createReadStream()
  if (!stream) throw new Error('Deployment download stream is unavailable.')
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

function assertDefaultZip(bytes: Buffer): Readonly<{ sha256: string; artifacts: number; entries: number }> {
  const entries = unzipSync(bytes)
  const reportBytes = entries['icon-doctor.json']
  if (!reportBytes) throw new Error('Deployed download is missing icon-doctor.json.')
  const report = JSON.parse(new TextDecoder().decode(reportBytes)) as {
    status?: string
    artifacts?: readonly unknown[]
  }
  if (report.status !== 'passed' || report.artifacts?.length !== 28 || Object.keys(entries).length !== 29) {
    throw new Error('Deployed download does not match the default three-target artifact contract.')
  }
  return { sha256: sha256(bytes), artifacts: report.artifacts.length, entries: Object.keys(entries).length }
}

// Downloads one product ZIP through the current Download Review confirmation
// flow (mirrors tests/e2e/helpers/download-flow.ts): 'Download ZIP' opens the
// Download targets scope dialog, the Compile action opens the immutable
// Download Review, and 'Confirm & Download' delivers the attempt. The default
// fixture produces no Doctor warnings; an unexpected warning review fails
// closed instead of silently accepting a drifted deployment.
async function downloadDefault(page: Page): Promise<Readonly<{ sha256: string; artifacts: number; entries: number }>> {
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download ZIP' }).click()
  const scope = page.getByRole('dialog', { name: 'Download targets' })
  await scope.getByRole('button', { name: /^Compile/ }).click()
  const review = page.getByRole('dialog', { name: 'Download Review' })
  await review.getByRole('button', { name: 'Confirm & Download' }).click()
  const reviewButtons = page.getByRole('button', { name: /^Review warning:/ })
  const outcome = await Promise.race([
    pending.then(() => 'download' as const),
    reviewButtons.first().waitFor().then(() => 'review' as const).catch(() => 'pending' as const),
  ])
  if (outcome === 'review') {
    throw new Error('The deployed download produced an unexpected Doctor warning review.')
  }
  const download = await pending
  const result = assertDefaultZip(await downloadBytes(download))
  await download.delete()
  return result
}

test('production origin survives a controlled offline reload and exports the default three-target ZIP', async ({
  browser,
  browserName,
  context: fixtureContext,
  page: fixturePage,
}) => {
  await mkdir(path.dirname(evidencePath), { recursive: true })
  await writeFile(evidencePath, `${JSON.stringify({
    schemaVersion: 1,
    status: 'running',
    startedAt: new Date().toISOString(),
    candidateId: candidateId || null,
    origin: configuredOrigin || null,
  }, null, 2)}\n`)

  let offlineEnabled = false
  let contextClosed = false
  let primaryFailed = false
  let primaryFailure: unknown
  let cleanupFailed = false
  let cleanupFailure: unknown
  let context = fixtureContext
  let page = fixturePage
  let webkitContext: BrowserContext | undefined
  let webkitProxy: WebKitConnectProxy | undefined
  const startedAt = performance.now()
  const phases: Readonly<{ phase: string; elapsedMs: number }>[] = []
  const offlineReloadReadiness: OfflineReloadEvent[] = []
  const serviceWorkerReadiness: ServiceWorkerReadinessEvent[] = []
  const recordPhase = (phase: string) => phases.push({ phase, elapsedMs: Math.round(performance.now() - startedAt) })
  try {
    if (!candidatePattern.test(candidateId)) throw new Error('ICON_RELEASE_CANDIDATE_ID must identify the exact release candidate.')
    verifyCandidateIdentity()
    const origin = new URL(configuredOrigin)
    const hostname = origin.hostname.startsWith('[') && origin.hostname.endsWith(']')
      ? origin.hostname.slice(1, -1)
      : origin.hostname
    if (
      origin.protocol !== 'https:'
      || origin.username
      || origin.password
      || origin.port
      || origin.pathname !== '/'
      || origin.search
      || origin.hash
      || origin.hostname === 'localhost'
      || origin.hostname.endsWith('.localhost')
      || origin.hostname.endsWith('.local')
      || isIP(hostname) !== 0
    ) {
      throw new Error('ICON_DEPLOYED_ORIGIN must be the exact HTTPS origin.')
    }

    if (browserName === 'webkit') {
      webkitProxy = await startWebKitConnectProxy(origin)
      webkitContext = await browser.newContext({
        ...webkitDeviceContextOptions,
        baseURL: origin.origin,
        proxy: { server: webkitProxy.url },
      })
      context = webkitContext
      page = await context.newPage()
      recordPhase('webkit-proxy-started')
    }
    context.once('close', () => { contextClosed = true })

    recordPhase('initial-navigation-started')
    const response = await page.goto('/', { waitUntil: 'domcontentloaded' })
    expect(response?.status()).toBe(200)
    await expect(page.getByRole('heading', { name: 'Icon workbench' })).toBeVisible()
    recordPhase('initial-navigation-completed')
    recordPhase('edge-warm-up-started')
    const edgeWarmUp = await warmDeploymentEdgeCache(page.request, origin.origin, {
      timeoutMs: FRESH_DEPLOYMENT_EDGE_WARMUP_TIMEOUT_MS,
    })
    recordPhase('edge-warm-up-completed')
    await waitForControlledServiceWorker(page, {
      activationTimeoutMs: FRESH_DEPLOYMENT_FIRST_ACTIVATION_TIMEOUT_MS,
      onEvent: (event) => serviceWorkerReadiness.push(event),
    })
    recordPhase('service-worker-controlled')

    await page.getByLabel('Choose source image').setInputFiles(fixturePath)
    await expect(page.getByRole('group', { name: 'Current source' })).toContainText('path-only')
    await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
    await page.getByRole('slider', { name: 'Foreground scale', exact: true }).fill('0.81')
    recordPhase('online-download-started')
    const onlineZip = await downloadDefault(page)
    recordPhase('online-download-completed')
    await page.waitForTimeout(900)

    recordPhase('offline-reload-started')
    if (browserName === 'firefox') {
      await reloadDeployedFirefoxOffline(page, context, {
        browserName,
        onEvent: (event) => offlineReloadReadiness.push(event),
      })
    } else if (browserName === 'webkit') {
      if (!webkitProxy) throw new Error('WebKit CONNECT proxy is unavailable.')
      const documentMarker = {
        property: `__issue96OfflineReload_${randomUUID().replaceAll('-', '')}`,
        currentToken: randomUUID(),
        futureToken: randomUUID(),
      }
      await page.evaluate(({ property, currentToken }) => {
        Object.defineProperty(globalThis, property, {
          configurable: false,
          enumerable: false,
          value: currentToken,
          writable: false,
        })
      }, documentMarker)
      await context.addInitScript(({ property, futureToken }) => {
        Object.defineProperty(globalThis, property, {
          configurable: false,
          enumerable: false,
          value: futureToken,
          writable: false,
        })
      }, documentMarker)
      webkitProxy.cutoff()
      recordPhase('webkit-proxy-cutoff')
      await page.reload({ waitUntil: 'domcontentloaded' })
      expect(await page.evaluate(
        (property) => (globalThis as Record<string, unknown>)[property],
        documentMarker.property,
      )).toBe(documentMarker.futureToken)
      recordPhase('offline-new-document-observed')
    } else {
      await context.setOffline(true)
      offlineEnabled = true
      recordPhase('offline-enabled')
      await page.reload({ waitUntil: 'domcontentloaded' })
    }
    recordPhase('offline-reload-completed')
    await expect(page.getByRole('heading', { name: 'Icon workbench' })).toBeVisible()
    await expect(page.getByRole('group', { name: 'Current source' })).toContainText('path-only')
    await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
    if (browserName === 'webkit') {
      await page.locator('[role="tab"]:not([disabled])').first().click({ trial: true })
      recordPhase('offline-shell-interactive')
    }
    await page.getByRole('slider', { name: 'Foreground scale', exact: true }).fill('0.82')
    recordPhase('offline-download-started')
    const offlineZip = await downloadDefault(page)
    recordPhase('offline-download-completed')
    if (webkitProxy) {
      expect(webkitProxy.snapshot().postCutoff.successfulUpstreamConnections).toBe(0)
      expect(webkitProxy.snapshot().postCutoff.forwardedOriginBytes).toBe(0)
    }

    verifyCandidateIdentity()

    const evidence = {
      schemaVersion: 1,
      status: 'passed',
      checkedAt: new Date().toISOString(),
      candidateId,
      origin: origin.origin,
      browser: {
        engine: browserName,
        version: browser.version(),
        userAgent: await page.evaluate(() => navigator.userAgent),
      },
      serviceWorkerControlled: await page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
      serviceWorkerReadiness,
      edgeWarmUp,
      offlineReloadReadiness,
      webkitConnectProxy: webkitProxy?.snapshot() ?? null,
      phases,
      serverLifecycle: { kind: 'remote-deployed-origin', managedByTest: false },
      onlineZip,
      offlineZip,
      boundary: 'Browser deployment smoke; real Safari/iOS Safari and the full two-version support matrix remain separate gates.',
    }
    await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`)
  } catch (error) {
    primaryFailed = true
    primaryFailure = error
    await writeFile(evidencePath, `${JSON.stringify({
      schemaVersion: 1,
      status: 'failed',
      checkedAt: new Date().toISOString(),
      candidateId: candidateId || null,
      origin: configuredOrigin || null,
      browser: { engine: browserName, version: browser.version() },
      message: error instanceof Error ? error.message : 'Deployment browser readback failed.',
      serviceWorkerReadiness,
      offlineReloadReadiness,
      webkitConnectProxy: webkitProxy?.snapshot() ?? null,
      phases,
      serverLifecycle: { kind: 'remote-deployed-origin', managedByTest: false },
    }, null, 2)}\n`)
  } finally {
    try {
      if (offlineEnabled && !contextClosed) await context.setOffline(false)
    } catch (error) {
      cleanupFailed = true
      cleanupFailure = error
    }
    try {
      if (!contextClosed) await webkitContext?.close()
    } catch (error) {
      if (!cleanupFailed) {
        cleanupFailed = true
        cleanupFailure = error
      }
    }
    try {
      await webkitProxy?.close()
    } catch (error) {
      if (!cleanupFailed) {
        cleanupFailed = true
        cleanupFailure = error
      }
    }
  }
  if (primaryFailed) throw primaryFailure
  if (cleanupFailed) throw cleanupFailure
})
