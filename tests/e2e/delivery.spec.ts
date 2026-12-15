import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { decodeCanonicalRgbaPng } from '../../src/export/png'
import { compileEnabledTargets, openDownloadReview } from './helpers/download-flow'
import { openWorkbenchSheet } from './helpers/workbench-sheets'
import { reloadFromStoppedServerOffline, waitForControlledOfflineShell } from './helpers/service-worker-readiness'

test.use({ serviceWorkers: 'allow' }) // exercises the offline service worker

const packageVersion = (JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }).version

type StaticTestServer = Readonly<{
  origin: string
  close: () => Promise<void>
}>

const activeStaticServers = new Set<StaticTestServer>()

test.beforeEach(async ({ page }) => {
  await page.route('https://api.iconify.design/**', (route) => route.abort('blockedbyclient'))
})

async function openFileMenu(page: Page): Promise<void> {
  const fileMenu = page.locator('details').filter({ has: page.getByText('File', { exact: true }) })
  if (!(await fileMenu.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await fileMenu.locator('summary').click()
  }
}

async function closeFileMenu(page: Page): Promise<void> {
  const fileMenu = page.locator('details').filter({ has: page.getByText('File', { exact: true }) })
  if (await fileMenu.evaluate((element) => (element as HTMLDetailsElement).open)) {
    await fileMenu.locator('summary').click()
  }
}

async function clickProjectAction(page: Page, name: 'Save Project' | 'Clear Project'): Promise<void> {
  await openFileMenu(page)
  await page.getByRole('button', { name }).click()
}

async function openDoctorDetails(page: Page): Promise<void> {
  await openWorkbenchSheet(page, 'Icon Doctor')
  const disclosure = page.getByRole('region', { name: 'Icon Doctor' }).getByRole('button', { name: 'Show details' })
  if (await disclosure.count()) await disclosure.click()
}

// Customize follows the previewed platform in the scene-wall Workbench, so only click it while it is off.
async function customizeTarget(page: Page, target: string): Promise<void> {
  await openWorkbenchSheet(page, 'Targets')
  const customize = page.getByRole('button', { name: `Customize ${target}`, exact: true })
  if (await customize.getAttribute('aria-expanded') !== 'true') await customize.click()
}

async function startStaticTestServer(): Promise<StaticTestServer> {
  const distRoot = path.join(process.cwd(), 'dist')
  const mediaTypes: Readonly<Record<string, string>> = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ttf': 'font/ttf',
    '.wasm': 'application/wasm',
    '.webmanifest': 'application/manifest+json',
  }
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname)
      const relativePath = pathname === '/' ? 'index.html' : pathname.slice(1)
      const normalized = path.normalize(relativePath)
      if (path.isAbsolute(normalized) || normalized === '..' || normalized.startsWith(`..${path.sep}`)) {
        response.writeHead(400).end()
        return
      }
      const bytes = await readFile(path.join(distRoot, normalized))
      response.writeHead(200, {
        'Cache-Control': 'no-cache',
        'Content-Length': bytes.byteLength,
        'Content-Type': mediaTypes[path.extname(normalized)] ?? 'application/octet-stream',
        'Content-Security-Policy': "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' https://api.iconify.design; worker-src 'self'; manifest-src 'self'; media-src 'none'",
        ...(normalized === 'sw.js' ? { 'Service-Worker-Allowed': '/' } : {}),
      })
      response.end(bytes)
    } catch {
      response.writeHead(404).end()
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address() as AddressInfo
  let closed = false
  const instance: StaticTestServer = {
    origin: `http://127.0.0.1:${address.port}`,
    async close() {
      if (closed) return
      closed = true
      activeStaticServers.delete(instance)
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve())
      })
    },
  }
  activeStaticServers.add(instance)
  return instance
}

test.afterEach(async () => {
  await Promise.all([...activeStaticServers].map((server) => server.close()))
})

async function revealPinnedCatalogResult(page: Page, target: ReturnType<Page['getByRole']>): Promise<void> {
  const showMore = page.getByRole('button', { name: 'Show more icons' })
  for (let reveal = 0; reveal < 4; reveal += 1) {
    if (await target.isVisible().catch(() => false)) return
    if (!(await showMore.isVisible().catch(() => false))) return
    await showMore.click()
  }
}

async function downloadBytes(download: import('@playwright/test').Download): Promise<Buffer> {
  const stream = await download.createReadStream()
  if (!stream) throw new Error('Download stream is unavailable.')
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

async function seedCriticalUpdate(page: Page, targetVersion: string): Promise<void> {
  await page.evaluate(async ({ blockedAppVersion, targetVersion: target }) => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('icon-update-policy', 1)
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('policy')) request.result.createObjectStore('policy')
      }
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const database = request.result
        const transaction = database.transaction('policy', 'readwrite')
        transaction.objectStore('policy').put({
          schemaVersion: 1,
          blockedAppVersion,
          targetVersion: target,
          severity: 'critical',
          discoveredAt: Date.now(),
        }, 'critical-update')
        transaction.oncomplete = () => {
          database.close()
          resolve()
        }
        transaction.onerror = () => reject(transaction.error)
        transaction.onabort = () => reject(transaction.error)
      }
    })
  }, { blockedAppVersion: packageVersion, targetVersion })
}

async function reviewWarnings(page: Page, expectedCount: number): Promise<void> {
  const reviewButtons = page.getByRole('button', { name: /^Review warning:/ })
  await expect(reviewButtons).toHaveCount(expectedCount)
  for (let index = 0; index < expectedCount; index += 1) {
    await reviewButtons.first().click()
  }
  const continueButton = page.getByRole('button', { name: 'Continue & Download' })
  await expect(continueButton).toBeEnabled()
  await continueButton.click()
}

function exactColorBounds(
  rgba: Uint8ClampedArray,
  width: number,
  color: readonly [number, number, number, number],
): Readonly<{ minX: number; minY: number; maxX: number; maxY: number }> {
  let minX = width
  let minY = rgba.length / 4 / width
  let maxX = -1
  let maxY = -1
  for (let index = 0; index < rgba.length; index += 4) {
    if (
      rgba[index] !== color[0]
      || rgba[index + 1] !== color[1]
      || rgba[index + 2] !== color[2]
      || rgba[index + 3] !== color[3]
    ) continue
    const pixel = index / 4
    const x = pixel % width
    const y = Math.floor(pixel / width)
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  if (maxX < minX || maxY < minY) throw new Error('Expected color was not rendered.')
  return { minX, minY, maxX, maxY }
}

function pixelAt(
  rgba: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
): readonly [number, number, number, number] {
  const offset = (y * width + x) * 4
  return [rgba[offset], rgba[offset + 1], rgba[offset + 2], rgba[offset + 3]]
}

function artifactEntryHashes(entries: Readonly<Record<string, Uint8Array>>): Readonly<Record<string, string>> {
  return Object.fromEntries(Object.entries(entries)
    .filter(([relativePath]) => relativePath !== 'icon-doctor.json')
    .map(([relativePath, bytes]) => [relativePath, createHash('sha256').update(bytes).digest('hex')]))
}

function artifactPixelHashes(entries: Readonly<Record<string, Uint8Array>>): Readonly<Record<string, string>> {
  return Object.fromEntries(Object.entries(entries)
    .filter(([relativePath]) => relativePath.endsWith('.png'))
    .map(([relativePath, bytes]) => {
      const decoded = decodeCanonicalRgbaPng(bytes)
      const hash = createHash('sha256')
        .update(`${decoded.width}x${decoded.height}:`)
        .update(decoded.rgba)
        .digest('hex')
      return [relativePath, hash]
    }))
}

async function cachedRequestPaths(page: Page): Promise<Readonly<Record<string, readonly string[]>>> {
  return page.evaluate(async () => {
    const result: Record<string, string[]> = {}
    for (const name of await caches.keys()) {
      const requests = await (await caches.open(name)).keys()
      result[name] = requests.map((request) => new URL(request.url).pathname).sort()
    }
    return result
  })
}

async function importPathOnlySource(page: Page): Promise<void> {
  const imageTab = page.getByRole('tab', { name: 'Image', exact: true })
  await openWorkbenchSheet(page, 'Source')
  if (!(await imageTab.isVisible())) {
    await page.getByText('Source and settings', { exact: true }).click()
  }
  await openWorkbenchSheet(page, 'Source')
  await imageTab.click()
  await page.getByLabel('Choose source image').setInputFiles(
    path.join(process.cwd(), 'tests/e2e/fixtures/path-only.svg'),
  )
  await openWorkbenchSheet(page, 'Source')
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('path-only')
  await openWorkbenchSheet(page, 'Foreground')
  await expect(page.getByRole('slider', { name: 'Foreground scale', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
}

async function canvasPixelEvidence(canvas: Locator): Promise<Readonly<{
  width: number
  height: number
  sha256: string
}>> {
  return canvas.evaluate(async (element) => {
    const preview = element as HTMLCanvasElement
    const context = preview.getContext('2d')
    if (!context) throw new Error('Preview canvas is unavailable.')
    const raf = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    const read = async () => {
      const pixels = context.getImageData(0, 0, preview.width, preview.height).data
      const digest = await crypto.subtle.digest('SHA-256', pixels)
      return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    }
    // The app renders through requestAnimationFrame settle frames; wait for two
    // consecutive identical reads so the evidence captures the settled render
    // instead of racing it.
    await raf()
    let settled = await read()
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await raf()
      await raf()
      const current = await read()
      if (current === settled) {
        return { width: preview.width, height: preview.height, sha256: current }
      }
      settled = current
    }
    return { width: preview.width, height: preview.height, sha256: settled }
  })
}

async function previewPixelEvidence(page: Page): Promise<Readonly<{
  width: number
  height: number
  sha256: string
}>> {
  const compareCurrent = page.getByLabel('B · Current rendered icon preview', { exact: true })
  if (await compareCurrent.count() > 0) return canvasPixelEvidence(compareCurrent)
  return canvasPixelEvidence(page.getByLabel('Rendered icon preview', { exact: true }))
}

async function expectCurrentSource(page: Page, name: string, detail: string, timeout = 5_000): Promise<void> {
  const currentSource = page.getByRole('group', { name: 'Current source' })
  await openWorkbenchSheet(page, 'Source')
  await expect(currentSource).toContainText(name, { timeout })
  await expect(currentSource).toContainText(detail, { timeout })
}

type ImageSourceTransport = 'choose' | 'drop' | 'paste'

async function importPathOnlySourceVia(page: Page, transport: ImageSourceTransport): Promise<void> {
  const name = 'path-only.svg'
  const mimeType = 'image/svg+xml'
  const bytes = [...readFileSync(path.join(process.cwd(), 'tests/e2e/fixtures/path-only.svg'))]
  await openWorkbenchSheet(page, 'Source')
  await page.getByRole('tab', { name: 'Image', exact: true }).click()
  if (transport === 'choose') {
    await page.getByLabel('Choose source image').setInputFiles({ name, mimeType, buffer: Buffer.from(bytes) })
  } else {
    const intake = page.getByRole('group', { name: 'Image source intake' })
    await openWorkbenchSheet(page, 'Source')
    await intake.focus()
    await intake.evaluate((element, payload) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([Uint8Array.from(payload.bytes)], payload.name, { type: payload.mimeType }))
      if (payload.transport === 'drop') {
        for (const type of ['dragenter', 'drop']) {
          const event = new Event(type, { bubbles: true, cancelable: true })
          Object.defineProperty(event, 'dataTransfer', { value: transfer })
          element.dispatchEvent(event)
        }
      } else {
        const event = new Event('paste', { bubbles: true, cancelable: true })
        Object.defineProperty(event, 'clipboardData', { value: transfer })
        element.dispatchEvent(event)
      }
    }, { bytes, mimeType, name, transport })
  }
  await openWorkbenchSheet(page, 'Source')
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('path-only')
  await openWorkbenchSheet(page, 'Foreground')
  await expect(page.getByRole('slider', { name: 'Foreground scale', exact: true })).toBeVisible()
  await expect(page.getByLabel('Rendered icon preview')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
}

async function sourceTransportEvidence(browser: Browser, transport: ImageSourceTransport) {
  const context = await browser.newContext()
  const page = await context.newPage()
  try {
    await page.clock.setFixedTime(new Date('2026-07-26T00:00:00.000Z'))
    await page.goto('/')
    await importPathOnlySourceVia(page, transport)
    await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')
    await openDoctorDetails(page)
    await openWorkbenchSheet(page, 'Icon Doctor')
    await expect(page.getByText('Source · Uploaded asset')).toBeVisible()
    const previewSha256 = (await previewPixelEvidence(page)).sha256
    const recovery = await recoverySnapshot(page)

    const savePromise = page.waitForEvent('download')
    await clickProjectAction(page, 'Save Project')
    const projectBytes = await downloadBytes(await savePromise)
    const projectEntries = unzipSync(projectBytes)
    const projectDocument = JSON.parse(new TextDecoder().decode(projectEntries['project.json'])) as {
      source: { sha256: string }
      sourceOrigin: { kind: string }
    }

    const exportPromise = page.waitForEvent('download')
    await compileEnabledTargets(page)
    const zipBytes = await downloadBytes(await exportPromise)
    const entries = unzipSync(zipBytes)
    await openWorkbenchSheet(page, 'Icon Doctor')
    await expect(page.getByText('Last export passed')).toBeVisible()
    return {
      artifactHashes: artifactEntryHashes(entries),
      doctor: new TextDecoder().decode(entries['icon-doctor.json']),
      projectBytes,
      projectDocument,
      previewSha256,
      recovery,
      zipBytes,
    }
  } finally {
    await context.close()
  }
}

type RecipeAuthoringSurface = 'slider' | 'numeric'

async function exactScaleEvidence(browser: Browser, authoring: RecipeAuthoringSurface) {
  const context = await browser.newContext()
  const page = await context.newPage()
  try {
    await page.clock.setFixedTime(new Date('2026-07-27T00:00:00.000Z'))
    await page.goto('/')
    await importPathOnlySource(page)
    const before = await previewPixelEvidence(page)

    if (authoring === 'slider') {
      await openWorkbenchSheet(page, 'Foreground')
      await page.getByRole('slider', { name: 'Foreground scale', exact: true }).fill('0.72')
    } else {
      const numeric = page.getByRole('spinbutton', { name: 'Foreground scale exact value' })
      await openWorkbenchSheet(page, 'Foreground')
      await numeric.fill('72')
      await numeric.press('Enter')
    }
    await openWorkbenchSheet(page, 'Foreground')
    await expect(page.getByRole('spinbutton', { name: 'Foreground scale exact value' })).toHaveValue('72')
    await expect(page.getByRole('slider', { name: 'Foreground scale', exact: true })).toHaveValue('0.72')
    const edited = await previewPixelEvidence(page)
    expect(edited.sha256).not.toBe(before.sha256)

    await page.getByRole('button', { name: 'Undo' }).click()
    const undone = await previewPixelEvidence(page)
    expect(undone).toEqual(before)
    await page.getByRole('button', { name: 'Redo' }).click()
    const redone = await previewPixelEvidence(page)
    expect(redone).toEqual(edited)
    await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')
    const recovery = await recoverySnapshot(page)

    const savePromise = page.waitForEvent('download')
    await clickProjectAction(page, 'Save Project')
    const projectBytes = await downloadBytes(await savePromise)
    await closeFileMenu(page)
    const projectDocument = JSON.parse(
      new TextDecoder().decode(unzipSync(projectBytes)['project.json']),
    ) as { recipe: { foreground: { scale: number } } }

    const exportPromise = page.waitForEvent('download')
    await compileEnabledTargets(page)
    const zipBytes = await downloadBytes(await exportPromise)
    const entries = unzipSync(zipBytes)
    await openWorkbenchSheet(page, 'Icon Doctor')
    await expect(page.getByText('Last export passed')).toBeVisible()
    return {
      artifactHashes: artifactEntryHashes(entries),
      doctor: new TextDecoder().decode(entries['icon-doctor.json']),
      edited,
      projectBytes,
      projectDocument,
      recovery,
      zipBytes,
    }
  } finally {
    await context.close()
  }
}

async function recoverySnapshot(page: Page): Promise<Readonly<{
  id: string
  formatVersion: number
  updatedAt: number
  byteLength: number
  sha256: string
  bytes: readonly number[]
}>> {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('icon-recovery', 1)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const database = request.result
      const transaction = database.transaction('snapshots', 'readonly')
      const getRequest = transaction.objectStore('snapshots').get('current-project')
      getRequest.onerror = () => reject(getRequest.error)
      getRequest.onsuccess = () => {
        const record = getRequest.result as {
          id: string
          formatVersion: number
          updatedAt: number
          byteLength: number
          sha256: string
          bytes: Uint8Array
        } | undefined
        if (!record) {
          reject(new Error('Expected a recovery snapshot.'))
          return
        }
        resolve({ ...record, bytes: Array.from(record.bytes) })
      }
      transaction.oncomplete = () => database.close()
    }
  }))
}

test('keeps choose, drop, and focused paste exactly equivalent through Preview, Doctor, recovery, and Download', async ({ browser }) => {
  test.slow()
  const choose = await sourceTransportEvidence(browser, 'choose')
  const drop = await sourceTransportEvidence(browser, 'drop')
  const paste = await sourceTransportEvidence(browser, 'paste')

  expect(choose.projectDocument.sourceOrigin).toEqual({ kind: 'upload' })
  expect(drop.projectDocument).toEqual(choose.projectDocument)
  expect(paste.projectDocument).toEqual(choose.projectDocument)
  expect(drop.previewSha256).toBe(choose.previewSha256)
  expect(paste.previewSha256).toBe(choose.previewSha256)
  expect(drop.recovery).toEqual(choose.recovery)
  expect(paste.recovery).toEqual(choose.recovery)
  expect(drop.projectBytes).toEqual(choose.projectBytes)
  expect(paste.projectBytes).toEqual(choose.projectBytes)
  expect(drop.doctor).toBe(choose.doctor)
  expect(paste.doctor).toBe(choose.doctor)
  expect(drop.artifactHashes).toEqual(choose.artifactHashes)
  expect(paste.artifactHashes).toEqual(choose.artifactHashes)
  expect(drop.zipBytes).toEqual(choose.zipBytes)
  expect(paste.zipBytes).toEqual(choose.zipBytes)
})

test('keeps slider and exact numeric authoring equivalent through Preview, history, recovery, Doctor, and Download', async ({ browser }) => {
  test.slow()
  const slider = await exactScaleEvidence(browser, 'slider')
  const numeric = await exactScaleEvidence(browser, 'numeric')

  expect(slider.projectDocument.recipe.foreground.scale).toBe(0.72)
  expect(numeric.projectDocument).toEqual(slider.projectDocument)
  expect(numeric.edited).toEqual(slider.edited)
  expect(numeric.recovery).toEqual(slider.recovery)
  expect(numeric.projectBytes).toEqual(slider.projectBytes)
  expect(numeric.doctor).toBe(slider.doctor)
  expect(numeric.artifactHashes).toEqual(slider.artifactHashes)
  expect(numeric.zipBytes).toEqual(slider.zipBytes)
})

const representativeRecipePresets = [
  {
    id: 'calm-blue',
    fingerprint: 'd00db36d9bd60ce7802557fd75a37f31661b69337d4e8bb3c284fde94c096d6b',
    warningCount: 0,
  },
  {
    id: 'soft-depth',
    fingerprint: '189a6618471c526c5254c23e56b12b9d67657eb13a344513673414edc9d6cfd4',
    warningCount: 1,
  },
] as const

for (const preset of representativeRecipePresets) {
  test.describe(`Recipe Preset ${preset.id}`, () => {
    test('preserves representative Recipe Preset Doctor and Download bytes through schema 11 Save/Open', async ({ browser, baseURL }) => {
      // Two clean pages, each with a full Delivery Compilation, Download Review and
      // Save/Open round trip. Compilation and previews raster on the main thread;
      // on Linux WebKit (software rendering) that is 3-4x slower than locally
      // (7-11 s), straddling the default 30 s test timeout. Same budget as the
      // Artifact Gallery journeys (#348); every assertion below is unchanged.
      test.setTimeout(120_000)
      if (!baseURL) throw new Error('Expected the Workbench base URL.')

      const withCleanPage = async <Result>(run: (page: Page) => Promise<Result>): Promise<Result> => {
        const context = await browser.newContext({ baseURL })
        const page = await context.newPage()
        try {
          await page.route('https://api.iconify.design/**', (route) => route.abort('blockedbyclient'))
          await page.clock.setFixedTime(new Date('2026-08-10T00:00:00.000Z'))
          await page.goto('/')
          return await run(page)
        } finally {
          await context.close()
        }
      }

      const downloadProject = async (page: Page, warningCount: number) => {
        const gallery = page.getByRole('region', { name: 'Generated files', includeHidden: true })
        await openWorkbenchSheet(page, 'Icon Doctor')
        await expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
        const downloadPromise = page.waitForEvent('download')
        await openDownloadReview(page)
        const review = page.getByRole('dialog', { name: 'Download Review' })
        await expect(review.locator('[data-review-phase]')).toHaveAttribute('data-review-phase', 'reviewing')
        await review.getByRole('button', { name: 'Confirm & Download' }).click()
        if (warningCount > 0) await reviewWarnings(page, warningCount)
        const zipBytes = await downloadBytes(await downloadPromise)
        const entries = unzipSync(zipBytes)
        const doctorBytes = entries['icon-doctor.json']
        if (!doctorBytes) throw new Error('Expected the canonical Icon Doctor envelope.')
        const doctor = JSON.parse(new TextDecoder().decode(doctorBytes)) as {
          deliveryManifest?: {
            isFinal: boolean
            targets: Array<{ target: string; status: string }>
          }
        }
        if (!doctor.deliveryManifest) throw new Error('Expected the final Delivery Manifest.')
        await review.getByRole('button', { name: 'Close Download Review' }).click()
        await expect(review).toHaveCount(0)
        return { zipBytes, doctorBytes, deliveryManifest: doctor.deliveryManifest }
      }

      const beforeSaveOpen = await withCleanPage(async (page) => {
        await importPathOnlySource(page)
        const gallery = page.getByRole('region', { name: 'Generated files', includeHidden: true })
        await openWorkbenchSheet(page, 'Icon Doctor')
        await expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
        const initialAttemptId = await gallery.getAttribute('data-attempt-id')
        if (!initialAttemptId) throw new Error('Expected the initial Delivery Compilation Attempt.')

        await openWorkbenchSheet(page, 'Foreground')
        const selector = page.getByRole('combobox', { name: 'Recipe Preset' })
        await openWorkbenchSheet(page, 'Foreground')
        await selector.selectOption(preset.id)
        await expect(selector).toHaveValue(preset.id)
        const recipeReview = page.getByRole('region', { name: 'Review Recipe changes' })
        await openWorkbenchSheet(page, 'Foreground')
        await expect(recipeReview).toBeVisible()
        await recipeReview.getByRole('button', { name: 'Apply Recipe' }).click()
        await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled()
        await openWorkbenchSheet(page, 'Icon Doctor')
        await expect(gallery).not.toHaveAttribute('data-attempt-id', initialAttemptId)

        const download = await downloadProject(page, preset.warningCount)
        expect(download.deliveryManifest).toMatchObject({ isFinal: true })
        expect(download.deliveryManifest.targets).toEqual([
          { target: 'android', status: 'ready' },
          { target: 'ios', status: 'ready' },
          { target: 'web', status: 'ready' },
        ])

        const savePromise = page.waitForEvent('download')
        await clickProjectAction(page, 'Save Project')
        const projectBytes = await downloadBytes(await savePromise)
        const projectEntries = unzipSync(projectBytes)
        const projectDocumentBytes = projectEntries['project.json']
        if (!projectDocumentBytes) throw new Error('Expected schema 11 project.json.')
        const projectDocument = JSON.parse(new TextDecoder().decode(projectDocumentBytes)) as unknown
        expect(projectDocument).toMatchObject({
          schemaVersion: 11,
          enabledTargets: ['android', 'ios', 'web'],
          appliedRecipePreset: {
            presetId: preset.id,
            presetVersion: '1.0.0',
            presetFingerprint: preset.fingerprint,
          },
        })
        return { download, projectBytes }
      })

      const afterSaveOpen = await withCleanPage(async (page) => {
        await page.getByLabel('Open Project').setInputFiles({
          name: `path-only-${preset.id}.icon-project`,
          mimeType: 'application/vnd.icon-project+zip',
          buffer: beforeSaveOpen.projectBytes,
        })
        await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
        await openWorkbenchSheet(page, 'Foreground')
        const selector = page.getByRole('combobox', { name: 'Recipe Preset' })
        await openWorkbenchSheet(page, 'Foreground')
        await selector.selectOption(preset.id)
        await expect(selector).toHaveValue(preset.id)
        await expect(page.getByRole('region', { name: 'Review Recipe changes' })
          .getByRole('button', { name: 'Apply Recipe' })).toBeDisabled()
        return downloadProject(page, preset.warningCount)
      })

      expect(afterSaveOpen.deliveryManifest).toEqual(beforeSaveOpen.download.deliveryManifest)
      expect(afterSaveOpen.doctorBytes).toEqual(beforeSaveOpen.download.doctorBytes)
      expect(afterSaveOpen.zipBytes).toEqual(beforeSaveOpen.download.zipBytes)
    })
  })
}

test('selects, saves, reopens, recovers, and exports the verified offline icon catalog', async ({ page, browser, browserName, context }) => {
  test.setTimeout(180_000)

  // The catalog grid renders lazily; under full-suite webkit load individual
  // assertions must tolerate the slower hydration instead of a fixed 5s window.
  test.slow()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.clock.setFixedTime(new Date('2026-07-28T00:00:00.000Z'))
  const staticServer = await startStaticTestServer()
  await page.goto(staticServer.origin)

  const iconsTab = page.getByRole('tab', { name: 'Icons', exact: true })
  await openWorkbenchSheet(page, 'Source')
  await iconsTab.click()
  await openWorkbenchSheet(page, 'Source')
  await expect(iconsTab).toHaveAttribute('aria-selected', 'true')
  const search = page.getByRole('searchbox', { name: 'Search icons' })
  await openWorkbenchSheet(page, 'Source')
  await search.fill('home')
  const materialFilled = page.getByLabel('Icon results').getByRole('button', {
    name: 'Home material-symbols · Material Symbols · filled Apache-2.0',
    exact: true,
  })
  await revealPinnedCatalogResult(page, materialFilled)
  await expect(materialFilled).toBeVisible({ timeout: 15_000 })
  await materialFilled.click()
  await expectCurrentSource(page, 'Icon', 'Material Symbols · filled · Apache-2.0')
  await expect(materialFilled.locator('img')).toBeVisible({ timeout: 15_000 })
  const filledPreview = await previewPixelEvidence(page)
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  const baseline = page.getByRole('group', { name: /A · Baseline/ })
  await expect(baseline).toContainText('Canvas')

  const style = page.getByRole('combobox', { name: 'Icon style' })
  await style.selectOption('round')
  await expect(style).toHaveValue('round')
  const color = page.getByLabel('Icon color')
  await color.fill('#123456')
  await expect(color).toHaveValue('#123456')
  const editedPreview = await previewPixelEvidence(page)
  expect(editedPreview.sha256).not.toBe(filledPreview.sha256)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(color).toHaveValue('#000000')
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect(color).toHaveValue('#123456')
  await expect(baseline).toContainText('Canvas')
  await expect(page.getByRole('button', { name: 'Update baseline' })).toBeEnabled()
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')

  const savePromise = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const projectBytes = await downloadBytes(await savePromise)
  await closeFileMenu(page)
  const projectEntries = unzipSync(projectBytes)
  expect(Object.keys(projectEntries).sort()).toEqual(['assets/source.svg', 'project.json'])
  const projectDocument = JSON.parse(new TextDecoder().decode(projectEntries['project.json'])) as {
    schemaVersion: number
    sourceOrigin: { kind: string }
    source: {
      kind: string
      intent: { provider: string; collectionId: string; iconId: string; variant: string; colorMode: string }
      provenance: { license: { status: string; spdxId?: string; text: { status: string } } }
      canonicalAsset: { asset: { path: string; sha256: string } }
      sha256: string
    }
  }
  expect(projectDocument).toMatchObject({
    schemaVersion: 11,
    sourceOrigin: { kind: 'catalog' },
    source: {
      kind: 'catalog',
      intent: {
        provider: 'material-symbols',
        collectionId: 'material-symbols',
        iconId: 'home',
        variant: 'round',
        colorMode: 'monochrome',
      },
      provenance: { license: { status: 'known', spdxId: 'Apache-2.0', text: { status: 'included' } } },
      canonicalAsset: { asset: { path: 'assets/source.svg' } },
    },
  })
  expect(projectDocument.source.canonicalAsset.asset.sha256).toBe(projectDocument.source.sha256)

  const emojiCategory = page.getByRole('radio', { name: 'Emoji' })
  await page.locator('label').filter({ has: emojiCategory }).click()
  await expect(emojiCategory).toBeChecked()
  await openWorkbenchSheet(page, 'Source')
  await search.fill('grinning face')
  const twemoji = page.getByLabel('Icon results').getByRole('button', {
    name: 'Grinning face twemoji · Twemoji · color CC-BY-4.0 Twemoji graphics are licensed under CC-BY-4.0 by the Twemoji contributors and Twitter.',
    exact: true,
  })
  await revealPinnedCatalogResult(page, twemoji)
  await expect(twemoji).toBeVisible({ timeout: 15_000 })
  await twemoji.click()
  await expectCurrentSource(page, 'Icon', 'Twemoji · color · CC-BY-4.0')
  await expect(page.getByText('Original multicolor palette preserved.')).toBeVisible()
  await expect(page.getByLabel('Icon color')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Exit compare' })).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')
  const emojiProjectPromise = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const emojiProjectBytes = await downloadBytes(await emojiProjectPromise)
  await closeFileMenu(page)
  const emojiProjectDocument = JSON.parse(
    new TextDecoder().decode(unzipSync(emojiProjectBytes)['project.json']),
  ) as {
    source: {
      sha256: string
      intent: { iconId: string; colorMode: string }
      provenance: { nativeVariants: string[]; normalizedAssetSha256: string }
    }
  }
  expect(emojiProjectDocument.source).toMatchObject({
    intent: { iconId: '1f600', colorMode: 'preserve-palette' },
    provenance: { nativeVariants: ['color'] },
  })
  expect(emojiProjectDocument.source.sha256).toBe(emojiProjectDocument.source.provenance.normalizedAssetSha256)
  const emojiExportPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const emojiZip = await downloadBytes(await emojiExportPromise)
  const emojiEntries = unzipSync(emojiZip)
  expect(emojiEntries['SOURCE-LICENSES.txt']).toBeDefined()
  expect(emojiEntries['LICENSES/CC-BY-4.0.txt']).toBeDefined()
  const emojiReport = JSON.parse(new TextDecoder().decode(emojiEntries['icon-doctor.json'])) as {
    status: string
    project: { catalog: { intent: { provider: string; iconId: string; colorMode: string } } }
  }
  expect(emojiReport).toMatchObject({
    status: 'passed',
    project: { catalog: { intent: { provider: 'twemoji', iconId: '1f600', colorMode: 'preserve-palette' } } },
  })

  await page.getByLabel('Open Project').setInputFiles({
    name: 'Home.icon-project',
    mimeType: 'application/vnd.icon-project+zip',
    buffer: projectBytes,
  })
  await expectCurrentSource(page, 'Icon', 'Material Symbols · round · Apache-2.0')
  await expect(page.getByRole('combobox', { name: 'Icon style' })).toHaveValue('round')
  await expect(page.getByLabel('Icon color')).toHaveValue('#123456')
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')
  await expect.poll(async () => {
    try {
      const snapshot = await recoverySnapshot(page)
      const recovered = JSON.parse(
        new TextDecoder().decode(unzipSync(new Uint8Array(snapshot.bytes))['project.json']),
      ) as { source: { sha256: string } }
      return recovered.source.sha256
    } catch {
      return undefined
    }
  }).toBe(projectDocument.source.sha256)

  const onlineExportPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const onlineZip = await downloadBytes(await onlineExportPromise)
  const onlineEntries = unzipSync(onlineZip)
  expect(onlineEntries['SOURCE-LICENSES.txt']).toBeDefined()
  expect(onlineEntries['LICENSES/Apache-2.0.txt']).toBeDefined()
  await openWorkbenchSheet(page, 'Icon Doctor')
  await expect(page.getByText('Last export passed')).toBeVisible()

  const selfContainedContext = await browser.newContext()
  try {
    const selfContainedPage = await selfContainedContext.newPage()
    await selfContainedPage.clock.setFixedTime(new Date('2026-07-28T00:00:00.000Z'))
    await selfContainedPage.route('**/catalog/**', (route) => route.abort())
    await selfContainedPage.goto(staticServer.origin)
    await selfContainedPage.getByLabel('Open Project').setInputFiles({
      name: 'Home.icon-project',
      mimeType: 'application/vnd.icon-project+zip',
      buffer: projectBytes,
    })
    await expectCurrentSource(selfContainedPage, 'Icon', 'Material Symbols · round · Apache-2.0')
    await expect(selfContainedPage.getByLabel('Rendered icon preview')).toBeVisible()
    await expect(selfContainedPage.getByRole('combobox', { name: 'Icon style' })).toHaveValue('round')
    await openDoctorDetails(selfContainedPage)
    const containedMaterialDownload = selfContainedPage.waitForEvent('download')
    await compileEnabledTargets(selfContainedPage)
    expect(await downloadBytes(await containedMaterialDownload)).toEqual(onlineZip)

    await selfContainedPage.getByLabel('Open Project').setInputFiles({
      name: 'Grinning-Face.icon-project',
      mimeType: 'application/vnd.icon-project+zip',
      buffer: emojiProjectBytes,
    })
    await expectCurrentSource(selfContainedPage, 'Icon', 'Twemoji · color · CC-BY-4.0')
    await expect(selfContainedPage.getByText('Original multicolor palette preserved.')).toBeVisible()
    const containedEmojiDownload = selfContainedPage.waitForEvent('download')
    await compileEnabledTargets(selfContainedPage)
    expect(await downloadBytes(await containedEmojiDownload)).toEqual(emojiZip)
  } finally {
    await selfContainedContext.close()
  }

  await waitForControlledOfflineShell(page)
  await expect(page.getByRole('status')).not.toContainText('Choose an icon or another source to begin.')
  await reloadFromStoppedServerOffline(page, context, () => staticServer.close(), { browserName })
  await expect(page.getByRole('region', { name: 'Network status' })).toContainText('Offline')
  await expectCurrentSource(page, 'Icon', 'Material Symbols · round · Apache-2.0')
  await expect(page.getByRole('combobox', { name: 'Icon style' })).toHaveValue('round')
  await expect(page.getByLabel('Icon color')).toHaveValue('#123456')
  await page.locator('label').filter({ has: page.getByRole('radio', { name: 'Emoji' }) }).click()
  await openWorkbenchSheet(page, 'Source')
  await page.getByRole('searchbox', { name: 'Search icons' }).fill('grinning face')
  // Offline hydration reads the registry, routing, index and asset shards from
  // Cache Storage sequentially; under full-suite load this can exceed the
  // default window. Wait for the actual hydration state, not a fixed slice.
  await expect(page.getByLabel('Icon results').getByRole('button', {
    name: 'Grinning face twemoji · Twemoji · color CC-BY-4.0 Twemoji graphics are licensed under CC-BY-4.0 by the Twemoji contributors and Twitter.',
    exact: true,
  })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('combobox', { name: 'Icon style' }).selectOption('outline')
  await expect(page.getByRole('combobox', { name: 'Icon style' })).toHaveValue('outline')
  await page.getByLabel('Icon color').fill('#654321')
  await expect(page.getByLabel('Icon color')).toHaveValue('#654321')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByLabel('Icon color')).toHaveValue('#123456')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('combobox', { name: 'Icon style' })).toHaveValue('round')

  const offlineExportPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const offlineZip = await downloadBytes(await offlineExportPromise)
  expect(offlineZip).toEqual(onlineZip)
})

test('fetches a pinned open-source icon from an empty verified cache and repeats the complete flow offline', async ({ page, browser, browserName, context }) => {
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.clock.setFixedTime(new Date('2026-07-28T00:00:00.000Z'))
  const staticServer = await startStaticTestServer()
  const openSourceCacheName = 'icon-source-icons-open-source-v1'
  const catalogRequests: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/catalog/open-source/')) catalogRequests.push(request.url())
  })
  await page.goto(`${staticServer.origin}/privacy.html`)
  await page.evaluate(async (cacheName) => { await caches.delete(cacheName) }, openSourceCacheName)
  expect(catalogRequests).toEqual([])
  let tamperedIndexPath = ''
  const tamperedIndexPattern = '**/catalog/open-source/lucide-index-*.json'
  await page.route(tamperedIndexPattern, async (route) => {
    const response = await route.fetch()
    const body = Buffer.from(await response.body())
    body[Math.max(0, body.length - 2)] ^= 1
    tamperedIndexPath = new URL(route.request().url()).pathname
    await route.fulfill({ response, body })
  })
  await page.goto(staticServer.origin)
  await openWorkbenchSheet(page, 'Source')
  const initialSource = await page.getByRole('group', { name: 'Current source' }).textContent()

  await openWorkbenchSheet(page, 'Source')
  await page.getByRole('tab', { name: 'Icons', exact: true }).click()
  const openSourceCategory = page.getByRole('radio', { name: 'Open source' })
  await page.locator('label').filter({ has: openSourceCategory }).click()
  await expect(page.getByText('Open-source catalogs unavailable · verified cached results remain available.')).toBeVisible()
  expect(tamperedIndexPath).toMatch(/\/catalog\/open-source\/lucide-index-\d{3}\.json$/)
  await openWorkbenchSheet(page, 'Source')
  expect(await page.getByRole('group', { name: 'Current source' }).textContent()).toBe(initialSource)
  expect(catalogRequests.some((request) => /\/lucide-assets-\d{3}\.json$/.test(new URL(request).pathname))).toBe(false)
  const tamperedCachePaths = await cachedRequestPaths(page)
  expect(tamperedCachePaths[openSourceCacheName] ?? []).not.toContain(tamperedIndexPath)
  await page.unroute(tamperedIndexPattern)

  await page.goto(`${staticServer.origin}/privacy.html`)
  catalogRequests.length = 0
  await page.evaluate(async (cacheName) => { await caches.delete(cacheName) }, openSourceCacheName)
  expect(catalogRequests).toEqual([])
  await page.goto(staticServer.origin)

  await openWorkbenchSheet(page, 'Source')
  await page.getByRole('tab', { name: 'Icons', exact: true }).click()
  const search = page.getByRole('searchbox', { name: 'Search icons' })
  await openWorkbenchSheet(page, 'Source')
  await search.fill('air vent')
  const lucide = page.getByLabel('Icon results').getByRole('button', {
    name: 'Air Vent lucide · Lucide · outline ISC',
    exact: true,
  })
  await revealPinnedCatalogResult(page, lucide)
  await expect(lucide).toBeVisible({ timeout: 15_000 })
  await expect(lucide.locator('img')).toBeVisible({ timeout: 15_000 })
  await lucide.click()
  await expectCurrentSource(page, 'Icon', 'Lucide · outline · ISC')
  await expect(page.getByLabel('Rendered icon preview')).toBeVisible()
  await page.getByLabel('Icon color').fill('#654321')
  await expect(page.getByLabel('Icon color')).toHaveValue('#654321')
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')

  const requestUrls = catalogRequests.map((request) => new URL(request))
  expect(requestUrls.length).toBeGreaterThanOrEqual(4)
  expect(requestUrls.every((url) => url.origin === staticServer.origin)).toBe(true)
  expect(requestUrls.map((url) => url.pathname)).toEqual(expect.arrayContaining([
    '/catalog/open-source/registry.v1.json',
    '/catalog/open-source/search-routes.v1.json',
  ]))
  expect(requestUrls.some((url) => /\/lucide-index-\d{3}\.json$/.test(url.pathname))).toBe(true)
  expect(requestUrls.some((url) => /\/lucide-assets-\d{3}\.json$/.test(url.pathname))).toBe(true)

  await openWorkbenchSheet(page, 'Source')
  await expect.poll(
    async () => (await cachedRequestPaths(page))[openSourceCacheName] ?? [],
    {
      message: `Expected ${openSourceCacheName} to contain the required verified paths`,
      timeout: 10_000,
    },
  ).toEqual(expect.arrayContaining([
    '/catalog/open-source/registry.v1.json',
    '/catalog/open-source/search-routes.v1.json',
  ]))
  const cachePaths = await cachedRequestPaths(page)
  const verifiedPaths = cachePaths[openSourceCacheName]
  expect(verifiedPaths).toBeDefined()
  expect(verifiedPaths).toEqual(expect.arrayContaining([
    '/catalog/open-source/registry.v1.json',
    '/catalog/open-source/search-routes.v1.json',
  ]))
  expect(verifiedPaths.some((pathname) => /\/lucide-index-\d{3}\.json$/.test(pathname))).toBe(true)
  expect(verifiedPaths.some((pathname) => /\/lucide-assets-\d{3}\.json$/.test(pathname))).toBe(true)
  expect(Object.entries(cachePaths)
    .filter(([name]) => name !== openSourceCacheName)
    .flatMap(([, paths]) => paths)
    .some((pathname) => pathname.startsWith('/catalog/open-source/'))).toBe(false)

  const projectDownload = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const projectBytes = await downloadBytes(await projectDownload)
  await closeFileMenu(page)
  const projectEntries = unzipSync(projectBytes)
  expect(Object.keys(projectEntries).sort()).toEqual([
    'assets/source.render.png',
    'assets/source.svg',
    'project.json',
  ])
  const projectDocument = JSON.parse(new TextDecoder().decode(projectEntries['project.json'])) as {
    source: {
      sha256: string
      intent: { provider: string; iconId: string; variant: string; color: { red: number; green: number; blue: number } }
      provenance: { nativeVariants: string[]; license: { spdxId?: string; text: { textId?: string } } }
      canonicalAsset: { kind: string; asset: { path: string; sha256: string } }
    }
  }
  expect(projectDocument.source).toMatchObject({
    intent: {
      provider: 'lucide',
      iconId: 'air-vent',
      variant: 'outline',
      color: { red: 101, green: 67, blue: 33 },
    },
    provenance: {
      nativeVariants: ['outline'],
      license: { spdxId: 'ISC', text: { textId: 'lucide-1.27.0' } },
    },
    canonicalAsset: { kind: 'safe-svg', asset: { path: 'assets/source.svg' } },
  })
  expect(projectDocument.source.canonicalAsset.asset.sha256).toBe(projectDocument.source.sha256)

  const onlineDownload = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const onlineZip = await downloadBytes(await onlineDownload)
  const onlineEntries = unzipSync(onlineZip)
  expect(onlineEntries['SOURCE-LICENSES.txt']).toBeDefined()
  expect(onlineEntries['LICENSES/Lucide-1.27.0-ISC-MIT.txt']).toBeDefined()
  const onlineDoctor = JSON.parse(new TextDecoder().decode(onlineEntries['icon-doctor.json'])) as {
    status: string
    project: { catalog: { intent: { provider: string; iconId: string; variant: string } } }
  }
  expect(onlineDoctor).toMatchObject({
    status: 'passed',
    project: { catalog: { intent: { provider: 'lucide', iconId: 'air-vent', variant: 'outline' } } },
  })

  const selfContainedContext = await browser.newContext()
  try {
    const selfContainedPage = await selfContainedContext.newPage()
    await selfContainedPage.clock.setFixedTime(new Date('2026-07-28T00:00:00.000Z'))
    await selfContainedPage.route('**/catalog/**', (route) => route.abort())
    await selfContainedPage.goto(staticServer.origin)
    await selfContainedPage.getByLabel('Open Project').setInputFiles({
      name: 'Air-Vent.icon-project',
      mimeType: 'application/vnd.icon-project+zip',
      buffer: projectBytes,
    })
    await expectCurrentSource(selfContainedPage, 'Icon', 'Lucide · outline · ISC')
    await expect(selfContainedPage.getByLabel('Rendered icon preview')).toBeVisible()
    await openDoctorDetails(selfContainedPage)
    const selfContainedDownload = selfContainedPage.waitForEvent('download')
    await compileEnabledTargets(selfContainedPage)
    expect(await downloadBytes(await selfContainedDownload)).toEqual(onlineZip)
  } finally {
    await selfContainedContext.close()
  }

  await openWorkbenchSheet(page, 'Source')
  await search.fill('home')
  await expect(page.getByText(/^Loading Iconify results…/)).not.toBeVisible()
  const material = page.getByLabel('Icon results').getByRole('button')
    .filter({ has: page.getByText('Home', { exact: true }) })
    .filter({ has: page.getByText('material-symbols · Material Symbols · filled', { exact: true }) })
    .filter({ has: page.getByText('Apache-2.0', { exact: true }) })
  await expect(material).toHaveCount(1)
  await expect(material).toBeVisible()
  await material.click()
  await expectCurrentSource(page, 'Icon', 'Material Symbols · filled · Apache-2.0')
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')

  await waitForControlledOfflineShell(page)
  await expect(page.getByRole('status')).not.toContainText('Choose an icon or another source to begin.')
  await reloadFromStoppedServerOffline(page, context, () => staticServer.close(), { browserName })
  await expect(page.getByRole('region', { name: 'Network status' })).toContainText('Offline')
  await expectCurrentSource(page, 'Icon', 'Material Symbols · filled · Apache-2.0')

  await openWorkbenchSheet(page, 'Source')
  await page.getByRole('searchbox', { name: 'Search icons' }).fill('air vent')
  const cachedLucide = page.getByLabel('Icon results').getByRole('button', {
    name: 'Air Vent lucide · Lucide · outline ISC',
    exact: true,
  })
  await expect(cachedLucide).toBeVisible()
  await cachedLucide.click()
  await expectCurrentSource(page, 'Icon', 'Lucide · outline · ISC', 20_000)
  await page.getByLabel('Icon color').fill('#654321')
  await expect(page.getByLabel('Icon color')).toHaveValue('#654321')
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')
  await expect.poll(async () => {
    const snapshot = await recoverySnapshot(page)
    const recovered = JSON.parse(
      new TextDecoder().decode(unzipSync(new Uint8Array(snapshot.bytes))['project.json']),
    ) as { source: { intent: { provider: string; iconId: string } } }
    return `${recovered.source.intent.provider}:${recovered.source.intent.iconId}`
  }).toBe('lucide:air-vent')

  const offlineProjectDownload = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const offlineProjectBytes = await downloadBytes(await offlineProjectDownload)
  await closeFileMenu(page)
  expect(offlineProjectBytes).toEqual(projectBytes)

  await openWorkbenchSheet(page, 'Source')
  await page.getByRole('searchbox', { name: 'Search icons' }).fill('home')
  await page.getByLabel('Icon results').getByRole('button', {
    name: 'Home material-symbols · Material Symbols · filled Apache-2.0',
    exact: true,
  }).click()
  // Offline resolve over Cache Storage under full-serial webkit load has
  // exceeded the 5s default window; give this most load-sensitive selection
  // an explicit state-based budget (same family as the a11y 801/618 budgets).
  await expectCurrentSource(page, 'Icon', 'Material Symbols · filled · Apache-2.0', 20_000)
  await page.getByLabel('Open Project').setInputFiles({
    name: 'Air-Vent.icon-project',
    mimeType: 'application/vnd.icon-project+zip',
    buffer: offlineProjectBytes,
  })
  await expectCurrentSource(page, 'Icon', 'Lucide · outline · ISC')
  await expect(page.getByLabel('Rendered icon preview')).toBeVisible()
  await openDoctorDetails(page)
  const offlineDownload = page.waitForEvent('download')
  await compileEnabledTargets(page)
  expect(await downloadBytes(await offlineDownload)).toEqual(onlineZip)
})

test('isolates one exact sparse scale edit through project, recovery, Preview, Doctor, and ZIP outputs', async ({ page }) => {
  test.slow()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.clock.setFixedTime(new Date('2026-07-27T00:00:00.000Z'))
  await page.goto('/')
  await importPathOnlySource(page)
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')
  await openWorkbenchSheet(page, 'Targets')
  await customizeTarget(page, 'Android')
  await page.getByRole('button', { name: 'Play Store', exact: true }).click()

  const previewByTarget = async () => {
    const evidence: Record<string, Awaited<ReturnType<typeof previewPixelEvidence>>> = {}
    for (const target of ['Android', 'iOS', 'Web']) {
      await openWorkbenchSheet(page, 'Targets')
      await page.getByRole('button', { name: `Preview ${target}`, exact: true }).click()
      evidence[target] = await previewPixelEvidence(page)
    }
    await openWorkbenchSheet(page, 'Targets')
    await page.getByRole('button', { name: 'Preview Android', exact: true }).click()
    return evidence
  }
  const saveProject = async () => {
    const download = page.waitForEvent('download')
    await clickProjectAction(page, 'Save Project')
    const bytes = await downloadBytes(await download)
    await closeFileMenu(page)
    return bytes
  }
  const downloadClosure = async () => {
    const download = page.waitForEvent('download')
    await compileEnabledTargets(page)
    const zipBytes = await downloadBytes(await download)
    const entries = unzipSync(zipBytes)
    await openWorkbenchSheet(page, 'Icon Doctor')
    await expect(page.getByText('Last export passed')).toBeVisible()
    return {
      entries,
      artifactHashes: artifactEntryHashes(entries),
      doctor: JSON.parse(new TextDecoder().decode(entries['icon-doctor.json'])) as {
        resolvedScopes: Array<{
          target: string
          scope: string
          overrideFields: string[]
          recipe: { foreground: { scale: number } }
        }>
        artifacts: Array<{ target: string; path: string; sha256: string }>
      },
      zipBytes,
    }
  }
  const projectDocument = (bytes: Uint8Array) => JSON.parse(
    new TextDecoder().decode(unzipSync(bytes)['project.json']),
  ) as {
    source: { sha256: string }
    enabledTargets: string[]
    recipe: unknown
    overrides: Record<string, unknown>
  }

  const baselinePreview = await previewByTarget()
  const baselineProjectBytes = await saveProject()
  const baselineProject = projectDocument(baselineProjectBytes)
  const baselineRecovery = await recoverySnapshot(page)
  const baselineClosure = await downloadClosure()

  await openWorkbenchSheet(page, 'Targets')
  await customizeTarget(page, 'Android')
  await page.getByRole('button', { name: 'Play Store', exact: true }).click()
  const exactScale = page.getByRole('spinbutton', { name: 'Foreground scale exact value' })
  await openWorkbenchSheet(page, 'Foreground')
  await exactScale.fill('90')
  await exactScale.press('Enter')
  await expect(page.getByLabel('Android Play Store scale override status')).toHaveText('Custom')
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')

  const customPreview = await previewByTarget()
  expect(customPreview.Android.sha256).not.toBe(baselinePreview.Android.sha256)
  expect(customPreview.iOS).toEqual(baselinePreview.iOS)
  expect(customPreview.Web).toEqual(baselinePreview.Web)

  const customProjectBytes = await saveProject()
  const customProject = projectDocument(customProjectBytes)
  const customRecovery = await recoverySnapshot(page)
  const recoveredProject = projectDocument(Uint8Array.from(customRecovery.bytes))
  expect(customProject).toMatchObject({
    source: baselineProject.source,
    enabledTargets: baselineProject.enabledTargets,
    recipe: baselineProject.recipe,
    overrides: { android: { subconfigs: { playStore: { recipe: { foreground: { scale: 0.9 } } } } } },
  })
  expect(recoveredProject).toEqual(customProject)
  expect(customProjectBytes).not.toEqual(baselineProjectBytes)
  expect(customRecovery).not.toEqual(baselineRecovery)

  const customClosure = await downloadClosure()
  const baselineScopes = baselineClosure.doctor.resolvedScopes
  const customScopes = customClosure.doctor.resolvedScopes
  const scopeKey = ({ target, scope }: { target: string; scope: string }) => `${target}/${scope}`
  const baselineSiblingScopes = Object.fromEntries(baselineScopes
    .filter((scope) => scopeKey(scope) !== 'android/play-store')
    .map((scope) => [scopeKey(scope), scope]))
  const customSiblingScopes = Object.fromEntries(customScopes
    .filter((scope) => scopeKey(scope) !== 'android/play-store')
    .map((scope) => [scopeKey(scope), scope]))
  expect(customSiblingScopes).toEqual(baselineSiblingScopes)
  expect(customScopes.find((scope) => scopeKey(scope) === 'android/play-store')).toMatchObject({
    overrideFields: ['android.subconfigs.playStore.recipe.foreground.scale'],
    recipe: { foreground: { scale: 0.9 } },
  })

  expect(Object.keys(customClosure.artifactHashes).sort()).toEqual(Object.keys(baselineClosure.artifactHashes).sort())
  const changedPaths = Object.keys(customClosure.artifactHashes)
    .filter((relativePath) => customClosure.artifactHashes[relativePath] !== baselineClosure.artifactHashes[relativePath])
    .sort()
  expect(changedPaths).toEqual(['android/play_store_512.png'])
  expect(customClosure.entries['android/play_store_512.png'])
    .not.toEqual(baselineClosure.entries['android/play_store_512.png'])
  for (const relativePath of Object.keys(customClosure.artifactHashes).filter((path) => !changedPaths.includes(path))) {
    expect(customClosure.entries[relativePath]).toEqual(baselineClosure.entries[relativePath])
  }
  for (const artifact of customClosure.doctor.artifacts.filter(({ target }) => target !== 'android')) {
    expect(artifact.sha256).toBe(
      baselineClosure.doctor.artifacts.find(({ target, path }) => (
        target === artifact.target && path === artifact.path
      ))?.sha256,
    )
  }
  expect(customClosure.zipBytes).not.toEqual(baselineClosure.zipBytes)
})

test('settles valid and invalid numeric sessions before Preview Context and responsive layout changes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await importPathOnlySource(page)
  const exactScale = page.getByRole('spinbutton', { name: 'Foreground scale exact value' })

  await openWorkbenchSheet(page, 'Foreground')
  await exactScale.fill('80')
  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('button', { name: 'Preview iOS', exact: true }).click()
  await openWorkbenchSheet(page, 'Foreground')
  await expect(exactScale).toHaveValue('80')
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled()
  await page.getByRole('button', { name: 'Undo' }).click()
  await openWorkbenchSheet(page, 'Foreground')
  await expect(exactScale).toHaveValue('73')

  await exactScale.fill('151')
  await expect(exactScale).toHaveAttribute('aria-invalid', 'true')
  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('button', { name: 'Preview Web', exact: true }).click()
  await openWorkbenchSheet(page, 'Foreground')
  await expect(exactScale).toHaveValue('73')
  await expect(exactScale).toHaveAttribute('aria-invalid', 'false')
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()

  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('button', { name: 'Preview Android', exact: true }).click()
  await openWorkbenchSheet(page, 'Targets')
  await customizeTarget(page, 'Android')
  await openWorkbenchSheet(page, 'Foreground')
  await exactScale.fill('72')
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.getByText('Source and settings', { exact: true }).click()
  await expect(page.getByText('1 custom field across 1 scope is preserved. Edit overrides at 900px or wider.')).toBeVisible()
  await openWorkbenchSheet(page, 'Foreground')
  await expect(page.getByRole('spinbutton', { name: 'Foreground scale exact value' })).toHaveValue('73')
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled()
})

test('captures a desktop baseline while Current remains the only editable project', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await importPathOnlySource(page)

  const compare = page.getByRole('button', { name: 'Compare', exact: true })
  await expect(compare).toBeVisible()
  await compare.click()

  const baseline = page.getByRole('group', { name: /A · Baseline · Android · Adaptive · Canvas · Delivered/ })
  const current = page.getByRole('group', { name: /B · Current · Android · Adaptive · Canvas · Delivered/ })
  await expect(baseline).toBeVisible()
  await expect(current).toBeVisible()
  await expect(baseline.getByRole('img', { name: 'A · Baseline rendered icon preview' })).toBeVisible()
  await expect(current.getByRole('img', { name: 'B · Current rendered icon preview' })).toBeVisible()
  const capturedPixels = await canvasPixelEvidence(
    baseline.getByRole('img', { name: 'A · Baseline rendered icon preview' }),
  )
  expect(await canvasPixelEvidence(
    current.getByRole('img', { name: 'B · Current rendered icon preview' }),
  )).toEqual(capturedPixels)
  await expect(page.getByText('No project changes since baseline', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Update baseline' })).toBeDisabled()

  const exactScale = page.getByRole('spinbutton', { name: 'Foreground scale exact value' })
  await openWorkbenchSheet(page, 'Foreground')
  await exactScale.fill('72')
  await exactScale.press('Enter')
  await expect(page.getByRole('button', { name: 'Update baseline' })).toBeEnabled()
  await expect(page.getByText('No project changes since baseline', { exact: true })).toHaveCount(0)
  expect(await canvasPixelEvidence(
    baseline.getByRole('img', { name: 'A · Baseline rendered icon preview' }),
  )).toEqual(capturedPixels)
  const editedPixels = await canvasPixelEvidence(
    current.getByRole('img', { name: 'B · Current rendered icon preview' }),
  )
  expect(editedPixels.sha256).not.toBe(capturedPixels.sha256)

  await page.getByRole('button', { name: 'Undo' }).click()
  expect(await canvasPixelEvidence(
    current.getByRole('img', { name: 'B · Current rendered icon preview' }),
  )).toEqual(capturedPixels)
  await page.getByRole('button', { name: 'Redo' }).click()
  expect(await canvasPixelEvidence(
    current.getByRole('img', { name: 'B · Current rendered icon preview' }),
  )).toEqual(editedPixels)

  await page.getByRole('button', { name: 'Update baseline' }).click()
  await expect(page.getByText('No project changes since baseline', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Update baseline' })).toBeDisabled()
  expect(await canvasPixelEvidence(
    baseline.getByRole('img', { name: 'A · Baseline rendered icon preview' }),
  )).toEqual(editedPixels)

  await page.getByRole('button', { name: 'Exit compare' }).click()
  await expect(compare).toBeFocused()
  await expect(page.getByRole('group', { name: /A · Baseline/ })).toHaveCount(0)
  await expect(page.getByRole('img', { name: 'Rendered icon preview' })).toBeVisible()
})

test('freezes Baseline across sparse scope edits, target enablement, and their history', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await importPathOnlySource(page)
  const includeIos = page.getByRole('checkbox', { name: 'Include iOS in Preview and Download' })
  await openWorkbenchSheet(page, 'Targets')
  await includeIos.click()
  await openWorkbenchSheet(page, 'Targets')
  await expect(includeIos).not.toBeChecked()
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await openWorkbenchSheet(page, 'Targets')
  await customizeTarget(page, 'Web')
  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('group', { name: 'Web override scope' }).getByRole('button', { name: 'Maskable' }).click()

  const baselineCanvas = page.getByRole('img', { name: 'A · Baseline rendered icon preview' })
  const currentCanvas = page.getByRole('img', { name: 'B · Current rendered icon preview' })
  const capturedPixels = await canvasPixelEvidence(baselineCanvas)
  expect(await canvasPixelEvidence(currentCanvas)).toEqual(capturedPixels)

  await openWorkbenchSheet(page, 'Foreground')
  await page.getByRole('slider', { name: 'Foreground scale', exact: true }).fill('0.61')
  await openWorkbenchSheet(page, 'Targets')
  await expect(page.getByLabel('Web overrides')).toHaveText('Custom · 1')
  const sparsePixels = await canvasPixelEvidence(currentCanvas)
  expect(sparsePixels.sha256).not.toBe(capturedPixels.sha256)
  expect(await canvasPixelEvidence(baselineCanvas)).toEqual(capturedPixels)

  await page.getByRole('button', { name: 'Undo' }).click()
  expect(await canvasPixelEvidence(currentCanvas)).toEqual(capturedPixels)
  expect(await canvasPixelEvidence(baselineCanvas)).toEqual(capturedPixels)
  await page.getByRole('button', { name: 'Redo' }).click()
  expect(await canvasPixelEvidence(currentCanvas)).toEqual(sparsePixels)
  expect(await canvasPixelEvidence(baselineCanvas)).toEqual(capturedPixels)

  await openWorkbenchSheet(page, 'Targets')
  await includeIos.click()
  await openWorkbenchSheet(page, 'Targets')
  await expect(includeIos).toBeChecked()
  await page.getByRole('button', { name: 'Preview iOS', exact: true }).click()
  await expect(page.getByRole('group', {
    name: 'A · Baseline · iOS · Any · Canvas · Preview only',
  })).toBeVisible()
  await expect(page.getByRole('group', {
    name: 'B · Current · iOS · Any · Canvas · Delivered',
  })).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await openWorkbenchSheet(page, 'Targets')
  await expect(includeIos).not.toBeChecked()
  await expect(page.getByRole('group', { name: /A · Baseline/ })).toBeVisible()
  await page.getByRole('button', { name: 'Redo' }).click()
  await openWorkbenchSheet(page, 'Targets')
  await expect(includeIos).toBeChecked()
  await page.getByRole('button', { name: 'Preview iOS', exact: true }).click()
  await expect(page.getByRole('group', {
    name: 'A · Baseline · iOS · Any · Canvas · Preview only',
  })).toBeVisible()
  await expect(page.getByRole('group', {
    name: 'B · Current · iOS · Any · Canvas · Delivered',
  })).toBeVisible()
})

test('shares every Preview Context and calibration authority across both compare panes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await importPathOnlySource(page)
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await page.getByRole('radio', { name: 'Home Screen' }).click()

  const contexts = [
    { target: 'Android', scopes: ['Adaptive', 'Monochrome', 'Legacy', 'Play Store'] },
    { target: 'iOS', scopes: ['Any', 'Dark', 'Tinted'] },
    { target: 'Web', scopes: ['Base', 'Maskable'] },
  ] as const

  for (const context of contexts) {
    await openWorkbenchSheet(page, 'Targets')
    await page.getByRole('button', { name: `Customize ${context.target}` }).click()
    const scopes = page.getByRole('group', { name: `${context.target} override scope` })
    for (const scope of context.scopes) {
      await scopes.getByRole('button', { name: scope, exact: true }).click()
      const panes = page.getByRole('group', {
        name: new RegExp(`[AB] · (Baseline|Current) · ${context.target} · ${scope} · Home Screen ·`),
      })
      await expect(panes).toHaveCount(2)
      await expect(panes.getByRole('img', { name: /rendered icon preview/ })).toHaveCount(2)
      await expect(panes.getByRole('img', { name: /rendered icon preview/ }).first()).toHaveAttribute('width', '512')
      await expect(panes.getByRole('img', { name: /rendered icon preview/ }).last()).toHaveAttribute('height', '512')

      const supportedGuide = context.target === 'Android' && scope === 'Adaptive'
        ? 'Android Adaptive calibration guides'
        : context.target === 'Web' && scope === 'Maskable'
          ? 'Web Maskable calibration guides'
          : undefined
      if (supportedGuide) {
        await expect(page.getByRole('group', { name: supportedGuide })).toHaveCount(2)
        await expect(page.getByRole('note', { name: new RegExp(`${context.target} ${scope} calibration legend`) })).toHaveCount(1)
      } else {
        await expect(page.getByRole('group', { name: /calibration guides$/ })).toHaveCount(0)
        await expect(page.getByRole('note', { name: /calibration legend$/ })).toHaveCount(0)
      }
    }
  }

  await page.getByRole('radio', { name: 'Canvas' }).click()
  await expect(page.getByRole('group', { name: /A · Baseline · Web · Maskable · Canvas ·/ })).toBeVisible()
  await expect(page.getByRole('group', { name: /B · Current · Web · Maskable · Canvas ·/ })).toBeVisible()
  await expect(page.getByText(/Canvas shows the exact rendered pixels/)).toBeVisible()
})

test('keeps captured and current delivery truth separate for iOS appearances', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await importPathOnlySource(page)
  await openWorkbenchSheet(page, 'Targets')
  await customizeTarget(page, 'iOS')
  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('group', { name: 'iOS override scope' }).getByRole('button', { name: 'Dark' }).click()
  await page.getByRole('button', { name: 'Compare', exact: true }).click()

  await expect(page.getByRole('group', {
    name: 'A · Baseline · iOS · Dark · Canvas · Preview only',
  })).toBeVisible()
  await expect(page.getByRole('group', {
    name: 'B · Current · iOS · Dark · Canvas · Preview only',
  })).toBeVisible()

  await openWorkbenchSheet(page, 'Targets')

  await page.getByRole('button', { name: 'Enable iOS Dark appearance' }).click()
  await expect(page.getByRole('group', {
    name: 'A · Baseline · iOS · Dark · Canvas · Preview only',
  })).toBeVisible()
  await expect(page.getByRole('group', {
    name: 'B · Current · iOS · Dark · Canvas · Delivered',
  })).toBeVisible()
})

test('discards the session baseline for every source-changing action and desktop breakpoint exit', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await importPathOnlySource(page)

  for (const transport of ['choose', 'drop', 'paste'] as const) {
    await page.getByRole('button', { name: 'Compare', exact: true }).click()
    await importPathOnlySourceVia(page, transport)
    await expect(page.getByRole('group', { name: /A · Baseline/ })).toHaveCount(0)
  }

  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await openWorkbenchSheet(page, 'Source')
  await page.getByRole('tab', { name: 'Text', exact: true }).click()
  await openWorkbenchSheet(page, 'Source')
  await page.getByRole('textbox', { name: 'Text' }).fill('COMPARE')
  await expect(page.getByText('Coverage complete · 7 grapheme clusters')).toBeVisible()
  await page.getByRole('button', { name: 'Use Text' }).click()
  await expect(page.getByRole('group', { name: /A · Baseline/ })).toHaveCount(0)

  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('group', { name: /A · Baseline/ })).toHaveCount(0)

  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect(page.getByRole('group', { name: /A · Baseline/ })).toHaveCount(0)

  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await page.setViewportSize({ width: 1179, height: 900 })
  await expect(page.getByRole('group', { name: /A · Baseline/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Compare', exact: true })).toHaveCount(0)
  await expect(page.getByRole('img', { name: 'Rendered icon preview' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(1179)

  await page.setViewportSize({ width: 1180, height: 900 })
  await expect(page.getByRole('button', { name: 'Compare', exact: true })).toBeVisible()
  await expect(page.getByRole('group', { name: /A · Baseline/ })).toHaveCount(0)
})

test('discards baseline on Open and confirmed Clear while Save keeps Compare active', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await importPathOnlySource(page)

  const firstSave = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const projectBytes = await downloadBytes(await firstSave)

  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  const compareSave = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  await downloadBytes(await compareSave)
  await expect(page.getByRole('group', { name: /A · Baseline/ })).toBeVisible()

  await page.getByLabel('Open Project').setInputFiles({
    name: 'compare.icon-project',
    mimeType: 'application/vnd.icon-project+zip',
    buffer: projectBytes,
  })
  await expect(page.getByRole('status')).toContainText('Opened compare.icon-project')
  await expect(page.getByRole('group', { name: /A · Baseline/ })).toHaveCount(0)

  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  page.once('dialog', (dialog) => void dialog.accept())
  await clickProjectAction(page, 'Clear Project')
  await expect(page.getByRole('status')).toContainText('Project cleared')
  await expect(page.getByRole('group', { name: /A · Baseline/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Compare', exact: true })).toHaveCount(0)
})

test('keeps canonical preview pixels identical between Home Screen and Canvas for every target scope', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await importPathOnlySource(page)

  const homeScreen = page.getByRole('radio', { name: 'Home Screen' })
  const canvas = page.getByRole('radio', { name: 'Canvas' })
  await expect(canvas).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText('Preview · Android / Adaptive · Canvas', { exact: true })).toBeVisible()

  const scopes = [
    { target: 'Android', names: ['Adaptive', 'Monochrome', 'Legacy', 'Play Store'] },
    { target: 'iOS', names: ['Any', 'Dark', 'Tinted'] },
    { target: 'Web', names: ['Base', 'Maskable'] },
  ] as const

  for (const { target, names } of scopes) {
    await openWorkbenchSheet(page, 'Targets')
    await page.getByRole('button', { name: `Preview ${target}`, exact: true }).click()
    await openWorkbenchSheet(page, 'Targets')
    await customizeTarget(page, target)
    const scopeGroup = page.getByRole('group', { name: `${target} override scope` })
    for (const scope of names) {
      await scopeGroup.getByRole('button', { name: scope, exact: true }).click()
      await homeScreen.click()
      const homePixels = await previewPixelEvidence(page)
      expect(homePixels.width).toBe(512)
      expect(homePixels.height).toBe(512)
      await canvas.click()
      const canvasPixels = await previewPixelEvidence(page)
      expect(canvasPixels).toEqual(homePixels)
      await expect(page.getByText(`Preview · ${target} / ${scope} · Canvas`, { exact: true })).toBeVisible()
    }
  }

  await homeScreen.click()
  const desktopPixels = await previewPixelEvidence(page)
  await page.setViewportSize({ width: 360, height: 640 })
  await expect(page.getByLabel('Rendered icon preview')).toHaveAttribute('width', '512')
  expect(await previewPixelEvidence(page)).toEqual(desktopPixels)
})

test('cancels non-file dragover before atomically rejecting the subsequent drop', async ({ page }) => {
  await page.goto('/')
  await importPathOnlySource(page)
  const intake = page.getByRole('group', { name: 'Image source intake' })

  await openWorkbenchSheet(page, 'Source')
  const dragover = await intake.evaluate((element) => {
    const transfer = new DataTransfer()
    transfer.setData('text/uri-list', 'https://example.invalid/icon.png')
    const event = new DragEvent('dragover', {
      bubbles: true,
      cancelable: true,
      dataTransfer: transfer,
    })
    const dispatchResult = element.dispatchEvent(event)
    return { defaultPrevented: event.defaultPrevented, dispatchResult }
  })

  expect(dragover).toEqual({ defaultPrevented: true, dispatchResult: false })
  await openWorkbenchSheet(page, 'Source')
  await expect(intake).not.toHaveAttribute('data-drag-active')
  await expect(intake).toContainText('Replace Image')

  await intake.evaluate((element) => {
    const transfer = new DataTransfer()
    transfer.setData('text/uri-list', 'https://example.invalid/icon.png')
    element.dispatchEvent(new DragEvent('drop', {
      bubbles: true,
      cancelable: true,
      dataTransfer: transfer,
    }))
  })

  await expect(page.getByRole('alert')).toContainText('Drop exactly one local image file.')
  await expectCurrentSource(page, 'path-only', '1 paths')
  await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
})

test('shows fixture-backed calibration guides only in supported Live Preview contexts', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Calibration guides' })).toHaveCount(0)

  await importPathOnlySource(page)
  const control = page.getByRole('button', { name: 'Calibration guides' })
  await expect(control).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('group', { name: 'Android Adaptive calibration guides' })).toBeVisible()
  await expect(page.getByText('Android adaptive · 108dp layer canvas', { exact: true })).toBeVisible()
  await expect(page.getByText('Solid line · what launchers show (72dp)', { exact: true })).toBeVisible()
  await expect(page.getByText('Dashed line · keep your logo inside (66dp)', { exact: true })).toBeVisible()
  await expect(page.getByText(
    'Launcher masks vary by device; this is a guide, not a guarantee.',
    { exact: true },
  )).toBeVisible()

  const surface = page.getByLabel('Rendered icon preview')
  const surfaceBox = await surface.boundingBox()
  const viewportBox = await page.getByLabel('72dp masked viewport guide').boundingBox()
  const safeZoneBox = await page.getByLabel('66dp conservative safe zone guide').boundingBox()
  expect((surfaceBox?.width ?? 0) / (surfaceBox?.height ?? 1)).toBeCloseTo(1, 5)
  expect((viewportBox?.width ?? 0) / (surfaceBox?.width ?? 1)).toBeCloseTo(2 / 3, 2)
  expect((safeZoneBox?.width ?? 0) / (surfaceBox?.width ?? 1)).toBeCloseTo(11 / 18, 2)
  expect(await surface.evaluate((element) => getComputedStyle(element).borderRadius)).toBe('0px')
  expect(await page.getByLabel('72dp masked viewport guide').evaluate((element) => getComputedStyle(element).borderWidth)).toBe('1px')
  const androidLegendBox = await page.getByRole('note', { name: 'Android Adaptive calibration legend' }).boundingBox()
  const previewNoteBox = await page.getByText(
    /This canvas shows one variant\. Download includes every variant for each enabled platform\./,
  ).boundingBox()
  expect(androidLegendBox?.y ?? 0).toBeGreaterThanOrEqual((surfaceBox?.y ?? 0) + (surfaceBox?.height ?? 0))
  expect((androidLegendBox?.y ?? 0) + (androidLegendBox?.height ?? 0)).toBeLessThanOrEqual(previewNoteBox?.y ?? 0)

  await page.getByRole('radio', { name: 'Canvas' }).click()
  await expect(page.getByRole('group', { name: 'Android Adaptive calibration guides' })).toBeVisible()
  const canvasSurfaceBox = await surface.boundingBox()
  const canvasViewportBox = await page.getByLabel('72dp masked viewport guide').boundingBox()
  const canvasSafeZoneBox = await page.getByLabel('66dp conservative safe zone guide').boundingBox()
  expect((canvasViewportBox?.width ?? 0) / (canvasSurfaceBox?.width ?? 1)).toBeCloseTo(2 / 3, 2)
  expect((canvasSafeZoneBox?.width ?? 0) / (canvasSurfaceBox?.width ?? 1)).toBeCloseTo(11 / 18, 2)
  await expect(page.getByText('Launcher masks vary by device; this is a guide, not a guarantee.')).toBeVisible()
  const canvasLegendBox = await page.getByRole('note', { name: 'Android Adaptive calibration legend' }).boundingBox()
  const canvasPreviewNoteBox = await page.getByText(
    /This canvas shows one variant\. Download includes every variant for each enabled platform\./,
  ).boundingBox()
  expect((canvasLegendBox?.y ?? 0) + (canvasLegendBox?.height ?? 0)).toBeLessThanOrEqual(canvasPreviewNoteBox?.y ?? 0)
  await page.getByRole('radio', { name: 'Home Screen' }).click()
  await expect(page.getByRole('group', { name: 'Android Adaptive calibration guides' })).toBeVisible()
  const homeSurfaceBox = await surface.boundingBox()

  await control.click()
  await expect(control).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('group', { name: 'Android Adaptive calibration guides' })).toHaveCount(0)
  const guidesOffSurfaceBox = await surface.boundingBox()
  expect(Math.abs((guidesOffSurfaceBox?.width ?? 0) - (homeSurfaceBox?.width ?? 0))).toBeLessThanOrEqual(0.001)
  expect(Math.abs((guidesOffSurfaceBox?.height ?? 0) - (homeSurfaceBox?.height ?? 0))).toBeLessThanOrEqual(0.001)
  await control.click()
  await expect(control).toHaveAttribute('aria-pressed', 'true')

  await openWorkbenchSheet(page, 'Targets')
  await customizeTarget(page, 'Android')
  const androidScopes = page.getByRole('group', { name: 'Android override scope' })
  for (const scope of ['Monochrome', 'Legacy', 'Play Store']) {
    await openWorkbenchSheet(page, 'Targets')
    await androidScopes.getByRole('button', { name: scope, exact: true }).click()
    await expect(page.getByRole('button', { name: 'Calibration guides' })).toHaveCount(0)
    await expect(page.getByRole('group', { name: 'Android Adaptive calibration guides' })).toHaveCount(0)
  }
  await openWorkbenchSheet(page, 'Targets')
  await androidScopes.getByRole('button', { name: 'Adaptive', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Calibration guides' })).toHaveAttribute('aria-pressed', 'true')

  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('button', { name: 'Preview Web', exact: true }).click()
  await openWorkbenchSheet(page, 'Targets')
  await customizeTarget(page, 'Web')
  const webScopes = page.getByRole('group', { name: 'Web override scope' })
  await openWorkbenchSheet(page, 'Targets')
  await webScopes.getByRole('button', { name: 'Maskable' }).click()
  await expect(control).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('group', { name: 'Web Maskable calibration guides' })).toBeVisible()
  await expect(page.getByText('Web maskable · mask guide', { exact: true })).toBeVisible()
  await expect(page.getByText('Dashed line · keep your logo inside (80% of the icon)', { exact: true })).toBeVisible()
  await expect(page.getByText(
    'Browsers crop to different shapes. Keep important content inside the safe zone.',
    { exact: true },
  )).toBeVisible()

  const webGuideBox = await page.getByLabel('Centered 80% diameter maskable safe zone guide').boundingBox()
  const webSurfaceBox = await surface.boundingBox()
  expect((webGuideBox?.width ?? 0) / (webSurfaceBox?.width ?? 1)).toBeCloseTo(0.8, 2)
  const webGuideCenterX = (webGuideBox?.x ?? 0) + (webGuideBox?.width ?? 0) / 2
  const webGuideCenterY = (webGuideBox?.y ?? 0) + (webGuideBox?.height ?? 0) / 2
  const webSurfaceCenterX = (webSurfaceBox?.x ?? 0) + (webSurfaceBox?.width ?? 0) / 2
  const webSurfaceCenterY = (webSurfaceBox?.y ?? 0) + (webSurfaceBox?.height ?? 0) / 2
  expect(Math.abs(webGuideCenterX - webSurfaceCenterX)).toBeLessThanOrEqual(0.125)
  expect(Math.abs(webGuideCenterY - webSurfaceCenterY)).toBeLessThanOrEqual(0.125)

  await page.getByRole('radio', { name: 'Canvas' }).click()
  await expect(page.getByRole('group', { name: 'Web Maskable calibration guides' })).toBeVisible()
  const webCanvasSurfaceBox = await surface.boundingBox()
  const webCanvasGuideBox = await page.getByLabel('Centered 80% diameter maskable safe zone guide').boundingBox()
  expect((webCanvasGuideBox?.width ?? 0) / (webCanvasSurfaceBox?.width ?? 1)).toBeCloseTo(0.8, 2)
  await page.getByRole('radio', { name: 'Home Screen' }).click()

  await openWorkbenchSheet(page, 'Targets')
  await webScopes.getByRole('button', { name: 'Base' }).click()
  await expect(control).toHaveCount(0)
  await expect(page.getByText(/fixture-defined safe zone is presented as geometric authority/)).toHaveCount(0)
  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('button', { name: 'Preview iOS', exact: true }).click()
  await openWorkbenchSheet(page, 'Targets')
  await customizeTarget(page, 'iOS')
  const iosScopes = page.getByRole('group', { name: 'iOS override scope' })
  for (const scope of ['Any', 'Dark', 'Tinted']) {
    await openWorkbenchSheet(page, 'Targets')
    await iosScopes.getByRole('button', { name: scope, exact: true }).click()
    await expect(page.getByRole('button', { name: 'Calibration guides' })).toHaveCount(0)
    await expect(page.getByLabel('72dp masked viewport guide')).toHaveCount(0)
    await expect(page.getByLabel('Centered 80% diameter maskable safe zone guide')).toHaveCount(0)
  }

  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('button', { name: 'Preview Android', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Calibration guides' })).toHaveAttribute('aria-pressed', 'true')
  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('checkbox', { name: 'Include Android in Preview and Download' }).click()
  await expect(page.getByRole('button', { name: 'Calibration guides' })).toHaveCount(0)
})

test('keeps scene and calibration UI state out of project, history, recovery, Doctor, and fixed ZIP bytes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.clock.setFixedTime(new Date('2026-07-26T00:00:00.000Z'))
  await page.goto('/')
  await importPathOnlySource(page)
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')
  await expect(page.getByRole('radio', { name: 'Canvas' })).toHaveAttribute('aria-checked', 'true')
  const firstPreviewPixels = await previewPixelEvidence(page)
  const firstRecovery = await recoverySnapshot(page)

  const firstSave = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const firstProjectBytes = await downloadBytes(await firstSave)
  await closeFileMenu(page)
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled()
  expect(await page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  })).toBe(false)

  const firstExport = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const firstZipBytes = await downloadBytes(await firstExport)
  const firstEntries = unzipSync(firstZipBytes)
  const firstDoctor = new TextDecoder().decode(firstEntries['icon-doctor.json'])
  const firstArtifactHashes = artifactEntryHashes(firstEntries)
  await openWorkbenchSheet(page, 'Icon Doctor')
  await expect(page.getByText('Last export passed')).toBeVisible()

  const guides = page.getByRole('button', { name: 'Calibration guides' })
  await guides.click()
  await expect(guides).toHaveAttribute('aria-pressed', 'false')
  const canvasScene = page.getByRole('radio', { name: 'Canvas' })
  await page.getByRole('radio', { name: 'Home Screen' }).focus()
  await page.keyboard.press('End')
  await expect(canvasScene).toBeFocused()
  await expect(canvasScene).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText('Preview · Android / Adaptive · Canvas', { exact: true })).toBeVisible()
  expect(await previewPixelEvidence(page)).toEqual(firstPreviewPixels)
  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('button', { name: 'Preview Web', exact: true }).click()
  await openWorkbenchSheet(page, 'Targets')
  await customizeTarget(page, 'Web')
  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('group', { name: 'Web override scope' }).getByRole('button', { name: 'Maskable' }).click()
  await expect(guides).toHaveAttribute('aria-pressed', 'false')
  await guides.click()
  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('button', { name: 'Preview Android', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Calibration guides' })).toHaveAttribute('aria-pressed', 'true')
  expect(await previewPixelEvidence(page)).toEqual(firstPreviewPixels)
  await page.waitForTimeout(800)
  expect(await recoverySnapshot(page)).toEqual(firstRecovery)

  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled()
  expect(await page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  })).toBe(false)

  const secondSave = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const secondProjectBytes = await downloadBytes(await secondSave)
  await closeFileMenu(page)
  expect(secondProjectBytes).toEqual(firstProjectBytes)

  const secondExport = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const secondZipBytes = await downloadBytes(await secondExport)
  const secondEntries = unzipSync(secondZipBytes)
  expect(new TextDecoder().decode(secondEntries['icon-doctor.json'])).toBe(firstDoctor)
  expect(artifactEntryHashes(secondEntries)).toEqual(firstArtifactHashes)
  expect(secondZipBytes).toEqual(firstZipBytes)
  await openWorkbenchSheet(page, 'Icon Doctor')
  await expect(page.getByText('Last export passed')).toBeVisible()
})

test('keeps Compare update and exit out of formal project, recovery, history, Doctor, and ZIP closure', async ({ page }) => {
  test.slow()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.clock.setFixedTime(new Date('2026-07-26T00:00:00.000Z'))
  await page.goto('/')
  await importPathOnlySource(page)
  await openWorkbenchSheet(page, 'Foreground')
  await page.getByRole('slider', { name: 'Foreground scale', exact: true }).focus()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')

  const readSessionAuthority = async () => ({
    recovery: await recoverySnapshot(page),
    undoDisabled: await page.getByRole('button', { name: 'Undo' }).isDisabled(),
    redoDisabled: await page.getByRole('button', { name: 'Redo' }).isDisabled(),
    beforeUnloadPrevented: await page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }),
  })
  const saveFormalProject = async () => {
    const download = page.waitForEvent('download')
    await clickProjectAction(page, 'Save Project')
    const bytes = await downloadBytes(await download)
    await closeFileMenu(page)
    return bytes
  }
  const readExportClosure = async () => {
    const download = page.waitForEvent('download')
    await compileEnabledTargets(page)
    const zipBytes = await downloadBytes(await download)
    const entries = unzipSync(zipBytes)
    await openWorkbenchSheet(page, 'Icon Doctor')
    await expect(page.getByText('Last export passed')).toBeVisible()
    return {
      doctor: new TextDecoder().decode(entries['icon-doctor.json']),
      artifactHashes: artifactEntryHashes(entries),
      pixelHashes: artifactPixelHashes(entries),
      zipBytes,
    }
  }

  const projectBeforeEntry = await saveFormalProject()
  const authorityBeforeEntry = await readSessionAuthority()
  expect(authorityBeforeEntry).toMatchObject({ undoDisabled: false, redoDisabled: true, beforeUnloadPrevented: false })
  const closureBeforeEntry = await readExportClosure()

  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  expect(await readSessionAuthority()).toEqual(authorityBeforeEntry)
  expect(await saveFormalProject()).toEqual(projectBeforeEntry)

  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('button', { name: 'Preview Web', exact: true }).click()
  expect(await readSessionAuthority()).toEqual(authorityBeforeEntry)
  await openWorkbenchSheet(page, 'Targets')
  await customizeTarget(page, 'Web')
  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('group', { name: 'Web override scope' }).getByRole('button', { name: 'Maskable' }).click()
  expect(await readSessionAuthority()).toEqual(authorityBeforeEntry)
  const baselineCanvas = page.getByRole('img', { name: 'A · Baseline rendered icon preview' })
  const currentCanvas = page.getByRole('img', { name: 'B · Current rendered icon preview' })
  const capturedPixels = await canvasPixelEvidence(baselineCanvas)
  expect(await canvasPixelEvidence(currentCanvas)).toEqual(capturedPixels)

  await page.getByRole('radio', { name: 'Canvas' }).click()
  expect(await readSessionAuthority()).toEqual(authorityBeforeEntry)
  const guides = page.getByRole('button', { name: 'Calibration guides' })
  await guides.click()
  expect(await readSessionAuthority()).toEqual(authorityBeforeEntry)
  await guides.click()
  expect(await readSessionAuthority()).toEqual(authorityBeforeEntry)
  expect(await saveFormalProject()).toEqual(projectBeforeEntry)
  expect(await readExportClosure()).toEqual(closureBeforeEntry)

  await openWorkbenchSheet(page, 'Foreground')
  await page.getByRole('slider', { name: 'Foreground scale', exact: true }).fill('0.61')
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')
  expect(await canvasPixelEvidence(baselineCanvas)).toEqual(capturedPixels)
  const editedPixels = await canvasPixelEvidence(currentCanvas)
  expect(editedPixels.sha256).not.toBe(capturedPixels.sha256)
  const projectBeforeUpdate = await saveFormalProject()
  const authorityBeforeUpdate = await readSessionAuthority()
  expect(authorityBeforeUpdate).toMatchObject({ undoDisabled: false, redoDisabled: true, beforeUnloadPrevented: false })
  const closureBeforeUpdate = await readExportClosure()

  await page.getByRole('button', { name: 'Update baseline' }).click()
  await expect(page.getByRole('button', { name: 'Update baseline' })).toBeDisabled()
  expect(await canvasPixelEvidence(baselineCanvas)).toEqual(editedPixels)
  expect(await readSessionAuthority()).toEqual(authorityBeforeUpdate)
  expect(await saveFormalProject()).toEqual(projectBeforeUpdate)
  expect(await readExportClosure()).toEqual(closureBeforeUpdate)

  await page.getByRole('button', { name: 'Exit compare' }).click()
  await expect(page.getByRole('button', { name: 'Compare', exact: true })).toBeFocused()
  expect(await readSessionAuthority()).toEqual(authorityBeforeUpdate)
  expect(await saveFormalProject()).toEqual(projectBeforeUpdate)
  expect(await readExportClosure()).toEqual(closureBeforeUpdate)

  await page.getByRole('button', { name: 'Undo' }).click()
  await openWorkbenchSheet(page, 'Foreground')
  await expect(page.getByRole('slider', { name: 'Foreground scale', exact: true })).toHaveValue('0.72')
  await expect(page.getByRole('button', { name: 'Redo' })).toBeEnabled()
  await page.getByRole('button', { name: 'Redo' }).click()
  await openWorkbenchSheet(page, 'Foreground')
  await expect(page.getByRole('slider', { name: 'Foreground scale', exact: true })).toHaveValue('0.61')
})

test('imports a safe SVG and downloads one verified atomic ZIP', async ({ page }, testInfo) => {
  const consoleErrors: Array<Readonly<{
    type: string
    text: string
    location: Readonly<{ url: string, lineNumber: number, columnNumber: number }>
  }>> = []
  const nonSuccessfulResponses: Array<Readonly<{
    url: string
    status: number
    resourceType: string
  }>> = []
  const failedRequests: Array<Readonly<{
    url: string
    errorText: string
    resourceType: string
  }>> = []
  await page.addInitScript(() => {
    type ObjectUrlLedger = {
      events: Array<Readonly<{
        sequence: number
        operation: 'create' | 'revoke'
        url: string
        elapsedMs: number
        objectType?: string
        byteLength?: number
      }>>
      droppedEventCount: number
    }
    const ledger: ObjectUrlLedger = { events: [], droppedEventCount: 0 }
    const record = (event: ObjectUrlLedger['events'][number]) => {
      if (ledger.events.length < 64) ledger.events.push(event)
      else ledger.droppedEventCount += 1
    }
    const createObjectURL = URL.createObjectURL.bind(URL)
    const revokeObjectURL = URL.revokeObjectURL.bind(URL)
    URL.createObjectURL = (object: Blob | MediaSource) => {
      const url = createObjectURL(object)
      const blob = object instanceof Blob ? object : undefined
      record({
        sequence: ledger.events.length + ledger.droppedEventCount,
        operation: 'create',
        url,
        elapsedMs: performance.now(),
        ...(blob ? { objectType: blob.type, byteLength: blob.size } : { objectType: 'MediaSource' }),
      })
      return url
    }
    URL.revokeObjectURL = (url: string) => {
      record({
        sequence: ledger.events.length + ledger.droppedEventCount,
        operation: 'revoke',
        url,
        elapsedMs: performance.now(),
      })
      revokeObjectURL(url)
    }
    ;(window as typeof window & { __ICON_E2E_OBJECT_URL_LEDGER__: ObjectUrlLedger })
      .__ICON_E2E_OBJECT_URL_LEDGER__ = ledger
  })
  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push({
        type: message.type(),
        text: message.text(),
        location: message.location(),
      })
    }
  })
  page.on('response', (response) => {
    if (response.status() >= 200 && response.status() < 300) return
    nonSuccessfulResponses.push({
      url: response.url(),
      status: response.status(),
      resourceType: response.request().resourceType(),
    })
  })
  page.on('requestfailed', (request) => {
    failedRequests.push({
      url: request.url(),
      errorText: request.failure()?.errorText ?? 'Unknown request failure',
      resourceType: request.resourceType(),
    })
  })

  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Icon workbench' })).toBeVisible()
  const downloadButton = page.getByRole('button', { name: 'Download ZIP' })
  await expect(downloadButton).toBeDisabled()

  await importPathOnlySource(page)
  await expect(page.getByLabel('Rendered icon preview')).toBeVisible()
  await expect(downloadButton).toBeEnabled()

  const downloadPromise = page.waitForEvent('download')
  await openDownloadReview(page)
  const downloadReview = page.getByRole('dialog', { name: 'Download Review' })
  await expect(downloadReview).toBeVisible()
  await downloadReview.getByRole('button', { name: 'Confirm & Download' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('path-only.zip')
  const entries = unzipSync(await downloadBytes(download))

  expect(Object.keys(entries).sort()).toEqual([
    'android/README.md',
    'android/play_store_512.png',
    'android/res/drawable/ic_launcher_background.xml',
    'android/res/drawable/ic_launcher_foreground.xml',
    'android/res/drawable/ic_launcher_monochrome.xml',
    'android/res/mipmap-anydpi-v26/ic_launcher.xml',
    'android/res/mipmap-anydpi-v26/ic_launcher_round.xml',
    'android/res/mipmap-hdpi/ic_launcher.png',
    'android/res/mipmap-hdpi/ic_launcher_round.png',
    'android/res/mipmap-mdpi/ic_launcher.png',
    'android/res/mipmap-mdpi/ic_launcher_round.png',
    'android/res/mipmap-xhdpi/ic_launcher.png',
    'android/res/mipmap-xhdpi/ic_launcher_round.png',
    'android/res/mipmap-xxhdpi/ic_launcher.png',
    'android/res/mipmap-xxhdpi/ic_launcher_round.png',
    'android/res/mipmap-xxxhdpi/ic_launcher.png',
    'android/res/mipmap-xxxhdpi/ic_launcher_round.png',
    'icon-doctor.json',
    'ios/Assets.xcassets/AppIcon.appiconset/AppIcon-Any-1024.png',
    'ios/Assets.xcassets/AppIcon.appiconset/Contents.json',
    'ios/README.md',
    'web/README.md',
    'web/apple-touch-icon.png',
    'web/favicon.ico',
    'web/icon-192-maskable.png',
    'web/icon-192.png',
    'web/icon-512-maskable.png',
    'web/icon-512.png',
    'web/manifest-icons.fragment.json',
  ])

  expect(Object.keys(entries).some((entry) => /Dark|Tinted/.test(entry))).toBe(false)
  const androidDensities = [
    ['mdpi', 48],
    ['hdpi', 72],
    ['xhdpi', 96],
    ['xxhdpi', 144],
    ['xxxhdpi', 192],
  ] as const
  for (const [density, size] of androidDensities) {
    expect(decodeCanonicalRgbaPng(entries[`android/res/mipmap-${density}/ic_launcher.png`]))
      .toMatchObject({ width: size, height: size })
    expect(decodeCanonicalRgbaPng(entries[`android/res/mipmap-${density}/ic_launcher_round.png`]))
      .toMatchObject({ width: size, height: size })
  }
  const defaultLegacy = decodeCanonicalRgbaPng(entries['android/res/mipmap-mdpi/ic_launcher.png'])
  const defaultRound = decodeCanonicalRgbaPng(entries['android/res/mipmap-mdpi/ic_launcher_round.png'])
  expect(pixelAt(defaultLegacy.rgba, defaultLegacy.width, 0, 0)[3]).toBe(255)
  expect(pixelAt(defaultRound.rgba, defaultRound.width, 0, 0)[3]).toBe(0)
  expect(decodeCanonicalRgbaPng(entries['android/play_store_512.png']))
    .toMatchObject({ width: 512, height: 512 })
  const roundAdaptiveXml = new TextDecoder().decode(entries['android/res/mipmap-anydpi-v26/ic_launcher_round.xml'])
  expect(roundAdaptiveXml).toContain('@drawable/ic_launcher_background')
  expect(roundAdaptiveXml).toContain('@drawable/ic_launcher_foreground')
  expect(roundAdaptiveXml).toContain('@drawable/ic_launcher_monochrome')
  const fragment = JSON.parse(new TextDecoder().decode(entries['web/manifest-icons.fragment.json'])) as {
    icons: Array<{ src: string }>
  }
  expect(fragment.icons).toHaveLength(4)
  for (const icon of fragment.icons) expect(entries[`web/${icon.src}`]).toBeDefined()

  const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json'])) as {
    status: string
    resolvedScopes: Array<{ target: string; scope: string; delivery: string; shape?: string }>
    artifacts: Array<{
      target: string
      path: string
      mediaType: string
      byteLength: number
      sha256: string
      sourceRuleIds: string[]
    }>
    deliveryManifest: {
      identity: string
      isFinal: boolean
      entries: Array<{
        target: string
        path: string
        mediaType: string
        byteLength: number
        sha256: string
        ruleRefs: string[]
      }>
    }
  }
  expect(report.status).toBe('passed')
  expect(report.deliveryManifest).toMatchObject({
    identity: expect.stringMatching(/^sha256-[a-f0-9]{64}$/),
    isFinal: true,
  })
  expect(report.artifacts).toHaveLength(28)
  expect(report.artifacts).toEqual(report.deliveryManifest.entries.map((entry) => ({
    target: entry.target,
    path: entry.path,
    mediaType: entry.mediaType,
    byteLength: entry.byteLength,
    sha256: entry.sha256,
    sourceRuleIds: entry.ruleRefs,
  })))
  expect(Object.keys(entries).sort()).toEqual([
    ...report.deliveryManifest.entries.map((entry) => (
      entry.target === 'export' ? entry.path : `${entry.target}/${entry.path}`
    )),
    'icon-doctor.json',
  ].sort())
  expect(report.deliveryManifest.entries.some((entry) => entry.path === 'icon-doctor.json')).toBe(false)
  expect(report.resolvedScopes.filter(({ target }) => target === 'android')).toEqual([
    expect.objectContaining({ scope: 'adaptive', delivery: 'mvp' }),
    expect.objectContaining({ scope: 'monochrome', delivery: 'mvp' }),
    expect.objectContaining({ scope: 'legacy', delivery: 'mvp', shape: 'square' }),
    expect.objectContaining({ scope: 'play-store', delivery: 'mvp' }),
  ])
  for (const artifact of report.artifacts) {
    const bytes = entries[`${artifact.target}/${artifact.path}`]
    expect(bytes.byteLength).toBe(artifact.byteLength)
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(artifact.sha256)
  }
  await expect(page.getByRole('status')).toContainText('28 icon files (Android 17 · iOS 3 · Web 8) + Icon Doctor report')
  await openWorkbenchSheet(page, 'Icon Doctor')
  await expect(page.getByText('Last export passed')).toBeVisible()
  const objectUrlLedger = await page.evaluate(() => (
    (window as typeof window & {
      __ICON_E2E_OBJECT_URL_LEDGER__?: Readonly<{
        events: readonly Readonly<{
          sequence: number
          operation: 'create' | 'revoke'
          url: string
          elapsedMs: number
          objectType?: string
          byteLength?: number
        }>[]
        droppedEventCount: number
      }>
    }).__ICON_E2E_OBJECT_URL_LEDGER__ ?? { events: [], droppedEventCount: 0 }
  ))
  await testInfo.attach('webkit-resource-diagnostics.json', {
    body: JSON.stringify({
      consoleErrors,
      nonSuccessfulResponses,
      failedRequests,
      objectUrlLedger,
    }, null, 2),
    contentType: 'application/json',
  })
  expect(consoleErrors).toEqual([])
  expect(nonSuccessfulResponses).toEqual([])
  expect(failedRequests).toEqual([])
})

test('uses one bundled Sample as an ordinary, self-contained project source', async ({ page }) => {
  await page.goto('/')
  const iconsTab = page.getByRole('tab', { name: 'Icons', exact: true })
  const imageTab = page.getByRole('tab', { name: 'Image', exact: true })
  await openWorkbenchSheet(page, 'Source')
  await expect(imageTab).toHaveAttribute('aria-selected', 'true')
  await iconsTab.click()
  await openWorkbenchSheet(page, 'Source')
  await imageTab.click()
  await openWorkbenchSheet(page, 'Source')
  await expect(imageTab).toHaveAttribute('aria-selected', 'true')

  await page.getByRole('button', { name: 'Try a sample' }).click()
  await openWorkbenchSheet(page, 'Source')
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('Sample')
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('Orbit')
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('CC0-1.0')
  await openDoctorDetails(page)
  await openWorkbenchSheet(page, 'Icon Doctor')
  await expect(page.getByText('Source · Sample Orbit · CC0-1.0')).toBeVisible()
  await expect(page.getByLabel('Rendered icon preview')).toBeVisible()

  const sampleExportPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const sampleEntries = unzipSync(await downloadBytes(await sampleExportPromise))
  const sampleReport = JSON.parse(new TextDecoder().decode(sampleEntries['icon-doctor.json'])) as {
    schemaVersion: number
    project: { sourceOrigin: Record<string, unknown> }
    artifacts: unknown[]
  }
  expect(sampleReport.schemaVersion).toBe(7)
  expect(sampleReport.artifacts).toHaveLength(28)
  expect(sampleReport.project.sourceOrigin).toMatchObject({
    kind: 'sample',
    sampleId: 'orbit',
    sampleName: 'Orbit',
    registryId: 'source-examples',
    registryVersion: '1.0.0',
    license: 'CC0-1.0',
  })
  expect(Object.keys(sampleEntries).some((entry) => entry.includes('source-examples'))).toBe(false)

  await openWorkbenchSheet(page, 'Source')
  await imageTab.click()
  await page.getByLabel('Choose source image').setInputFiles(
    path.join(process.cwd(), 'fixtures/source-examples/assets/orbit.svg'),
  )
  await openWorkbenchSheet(page, 'Source')
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('Upload')

  const uploadExportPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const uploadEntries = unzipSync(await downloadBytes(await uploadExportPromise))
  const uploadReport = JSON.parse(new TextDecoder().decode(uploadEntries['icon-doctor.json'])) as {
    project: { sourceOrigin: Record<string, unknown> }
  }
  expect(uploadReport.project.sourceOrigin).toEqual({ kind: 'upload' })
  expect(artifactEntryHashes(uploadEntries)).toEqual(artifactEntryHashes(sampleEntries))

  await page.getByRole('button', { name: 'Undo' }).click()
  await openWorkbenchSheet(page, 'Source')
  await expect(imageTab).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('Orbit')
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')
  await page.reload()
  await openWorkbenchSheet(page, 'Source')
  await expect(imageTab).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('Orbit')

  const savePromise = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const savedBytes = await downloadBytes(await savePromise)
  const savedEntries = unzipSync(savedBytes)
  expect(Object.keys(savedEntries).sort()).toEqual(['assets/source.svg', 'project.json'])
  const savedDocument = JSON.parse(new TextDecoder().decode(savedEntries['project.json'])) as {
    schemaVersion: number
    sourceOrigin: Record<string, unknown>
  }
  expect(savedDocument.schemaVersion).toBe(11)
  expect(savedDocument.sourceOrigin).toMatchObject({
    kind: 'sample',
    sampleId: 'orbit',
    registryId: 'source-examples',
    license: 'CC0-1.0',
  })

  await page.getByLabel('Open Project').setInputFiles({
    name: 'Orbit.icon-project',
    mimeType: 'application/vnd.icon-project+zip',
    buffer: savedBytes,
  })
  await openWorkbenchSheet(page, 'Source')
  await expect(imageTab).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('Orbit')
})

// #321: no offline delivery here; blocking the service worker keeps Firefox reloads plain network navigations.
test.describe(() => {
  test.use({ serviceWorkers: 'block' })

  test('compiles one bundled font into a self-contained Text source and bitmap-only platform output', async ({ page }) => {
    const fontRequests: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.endsWith('.ttf')) fontRequests.push(request.url())
    })

    await page.goto('/')
    const iconsTab = page.getByRole('tab', { name: 'Icons', exact: true })
    const imageTab = page.getByRole('tab', { name: 'Image', exact: true })
    const textTab = page.getByRole('tab', { name: 'Text', exact: true })
    await openWorkbenchSheet(page, 'Source')
    await expect(imageTab).toHaveAttribute('aria-selected', 'true')
    await iconsTab.focus()
    await iconsTab.press('End')
    await expect(textTab).toBeFocused()
    await expect(textTab).toHaveAttribute('aria-selected', 'true')
    await textTab.press('ArrowRight')
    await expect(iconsTab).toBeFocused()
    await iconsTab.press('ArrowLeft')
    await expect(textTab).toBeFocused()
    await textTab.press('Home')
    await expect(iconsTab).toBeFocused()
    await iconsTab.press('ArrowRight')
    await expect(imageTab).toBeFocused()
    await imageTab.press('ArrowRight')
    await expect(textTab).toBeFocused()
    await expect(textTab).toHaveAttribute('aria-selected', 'true')
    const fontSelect = page.getByRole('combobox', { name: 'Font' })
    await openWorkbenchSheet(page, 'Source')
    await expect(fontSelect.locator('option')).toHaveCount(17)
    await fontSelect.selectOption('press-start-2p')
    const textInput = page.getByRole('textbox', { name: 'Text' })
    await openWorkbenchSheet(page, 'Source')
    await textInput.fill('ICON42')
    await expect(page.getByText('Coverage complete · 6 grapheme clusters')).toBeVisible()
    await expect.poll(() => fontRequests.length).toBe(1)
    expect(new URL(fontRequests[0]).origin).toBe(new URL(page.url()).origin)

    await openWorkbenchSheet(page, 'Source')
    await page.getByRole('button', { name: 'Use Text' }).click()
    await openWorkbenchSheet(page, 'Source')
    await expect(page.getByRole('group', { name: 'Current source' })).toContainText('Text')
    await expect(page.getByRole('group', { name: 'Current source' })).toContainText('ICON42')
    await expect(page.getByRole('group', { name: 'Current source' })).toContainText('Press Start 2P')
    await openDoctorDetails(page)
    await openWorkbenchSheet(page, 'Icon Doctor')
    await expect(page.getByText(/Source · Text “ICON42” · Press Start 2P/)).toBeVisible()

    await openWorkbenchSheet(page, 'Source')
    await textInput.fill('ICON43')
    await expect(page.getByText('Coverage complete · 6 grapheme clusters')).toBeVisible()
    await expect(page.getByText('Draft not applied · Download uses the current source; apply before Save.')).toBeVisible()
    await openFileMenu(page)
    await expect(page.getByRole('button', { name: 'Save Project' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
    await openWorkbenchSheet(page, 'Source')
    await page.getByRole('button', { name: 'Update Text' }).click()
    await openWorkbenchSheet(page, 'Source')
    await expect(page.getByRole('group', { name: 'Current source' })).toContainText('ICON43')
    await page.getByRole('button', { name: 'Undo' }).click()
    await openWorkbenchSheet(page, 'Source')
    await expect(textInput).toHaveValue('ICON42')
    await page.getByRole('button', { name: 'Redo' }).click()
    await openWorkbenchSheet(page, 'Source')
    await expect(textInput).toHaveValue('ICON43')
    await page.getByRole('button', { name: 'Undo' }).click()
    await openWorkbenchSheet(page, 'Source')
    await expect(textInput).toHaveValue('ICON42')
    expect(fontRequests).toHaveLength(1)

    const textExportPromise = page.waitForEvent('download')
    await compileEnabledTargets(page)
    const textEntries = unzipSync(await downloadBytes(await textExportPromise))
    const textReport = JSON.parse(new TextDecoder().decode(textEntries['icon-doctor.json'])) as {
      schemaVersion: number
      project: {
        schemaVersion: number
        sourceOrigin: Record<string, unknown>
        sourceSha256: string
        text: {
          intent: { text: string; font: { id: string; version: string; fingerprint: string } }
          compilation: { registryId: string; rendererId: string }
          canonicalAssetSha256: string
        }
      }
      vectorEligibility: Record<string, string>
      artifacts: unknown[]
    }
    expect(textReport.schemaVersion).toBe(7)
    expect(textReport.project).toMatchObject({
      schemaVersion: 11,
      sourceOrigin: { kind: 'text' },
      text: {
        intent: { text: 'ICON42', font: { id: 'press-start-2p', version: '3.000' } },
        compilation: { registryId: 'source-text-fonts', rendererId: 'source-text-renderer' },
      },
    })
    expect(textReport.project.text.intent.font.fingerprint).toMatch(/^[a-f0-9]{64}$/)
    expect(textReport.project.text.canonicalAssetSha256).toBe(textReport.project.sourceSha256)
    expect(textReport.vectorEligibility).toEqual({
      foreground: 'ineligible:text-source',
      background: 'eligible',
      monochrome: 'ineligible:text-source',
    })
    expect(textReport.artifacts).toHaveLength(36)
    expect(Object.keys(textEntries)).toHaveLength(37)
    expect(Object.keys(textEntries).some((entry) => /\.ttf$|source-text-fonts/.test(entry))).toBe(false)
    expect(textEntries['android/res/mipmap-mdpi/ic_launcher_foreground.png']).toBeDefined()
    expect(textEntries['android/res/mipmap-mdpi/ic_launcher_monochrome.png']).toBeDefined()
    expect(textEntries['android/res/drawable/ic_launcher_foreground.xml']).toBeUndefined()
    expect(textEntries['android/res/drawable/ic_launcher_monochrome.xml']).toBeUndefined()

    const savePromise = page.waitForEvent('download')
    await clickProjectAction(page, 'Save Project')
    const savedBytes = await downloadBytes(await savePromise)
    const savedEntries = unzipSync(savedBytes)
    expect(Object.keys(savedEntries).sort()).toEqual(['assets/source.png', 'project.json'])
    const savedDocument = JSON.parse(new TextDecoder().decode(savedEntries['project.json'])) as {
      schemaVersion: number
      sourceOrigin: Record<string, unknown>
      source: {
        kind: string
        intent: { text: string; font: { id: string; fingerprint: string } }
        compilation: { registryId: string; rendererId: string }
        asset: { path: string; sha256: string }
        sha256: string
      }
    }
    expect(savedDocument).toMatchObject({
      schemaVersion: 11,
      sourceOrigin: { kind: 'text' },
      source: {
        kind: 'text',
        intent: { text: 'ICON42', font: { id: 'press-start-2p' } },
        compilation: { registryId: 'source-text-fonts', rendererId: 'source-text-renderer' },
        asset: { path: 'assets/source.png' },
      },
    })
    expect(savedDocument.source.intent.font.fingerprint).toMatch(/^[a-f0-9]{64}$/)
    expect(savedDocument.source.sha256).toBe(savedDocument.source.asset.sha256)

    await openWorkbenchSheet(page, 'Source')
    await page.getByRole('tab', { name: 'Image', exact: true }).click()
    await page.getByLabel('Choose source image').setInputFiles({
      name: 'text-canonical.png',
      mimeType: 'image/png',
      buffer: Buffer.from(savedEntries['assets/source.png']),
    })
    await openWorkbenchSheet(page, 'Source')
    await expect(page.getByRole('group', { name: 'Current source' })).toContainText('Upload')
    const uploadExportPromise = page.waitForEvent('download')
    await compileEnabledTargets(page)
    const uploadEntries = unzipSync(await downloadBytes(await uploadExportPromise))
    const comparableHashes = (entries: Readonly<Record<string, Uint8Array>>) => Object.fromEntries(
      Object.entries(entries)
        .filter(([relativePath]) => relativePath !== 'icon-doctor.json' && !relativePath.endsWith('/README.md'))
        .map(([relativePath, bytes]) => [relativePath, createHash('sha256').update(bytes).digest('hex')]),
    )
    expect(comparableHashes(uploadEntries)).toEqual(comparableHashes(textEntries))

    await page.getByRole('button', { name: 'Undo' }).click()
    await openWorkbenchSheet(page, 'Source')
    await expect(textTab).toHaveAttribute('aria-selected', 'true')
    await expect(textInput).toHaveValue('ICON42')
    await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
    await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')
    const compiledFontRequestCount = fontRequests.length
    await page.reload()
    await openWorkbenchSheet(page, 'Source')
    await expect(textTab).toHaveAttribute('aria-selected', 'true')
    await expect(textInput).toHaveValue('ICON42')
    await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
    expect(fontRequests).toHaveLength(compiledFontRequestCount)

    await page.getByLabel('Open Project').setInputFiles({
      name: 'ICON-42.icon-project',
      mimeType: 'application/vnd.icon-project+zip',
      buffer: savedBytes,
    })
    await openWorkbenchSheet(page, 'Source')
    await expect(textTab).toHaveAttribute('aria-selected', 'true')
    await expect(textInput).toHaveValue('ICON42')
    expect(fontRequests).toHaveLength(compiledFontRequestCount)

    await openWorkbenchSheet(page, 'Source')
    await textInput.fill('中')
    // The bundled-font compile is debounced and heavy; under full-suite serial
    // load it can exceed the default 5s actionability window on slower engines.
    // Since #271 Han is inside the Unicode 17 script allowlist, so this sample
    // is rejected by the font-bound glyph check, not the script policy.
    await expect
      .poll(async () => page.getByRole('alert').textContent(), { timeout: 20_000 })
      .toContain('The selected registered font does not provide this glyph.')
    await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
    // The first post-reload draft compile may fetch the font bytes once (the
    // module cache restarts with the page; the glyph check needs them). After
    // that first fetch, further draft compiles must not re-fetch.
    const postReloadFontRequests = fontRequests.length
    expect(postReloadFontRequests).toBeLessThanOrEqual(compiledFontRequestCount + 1)
    await openWorkbenchSheet(page, 'Source')
    await textInput.fill('ICON42')
    await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
    expect(fontRequests).toHaveLength(postReloadFontRequests)
  })
})

test('saves and reopens the authoritative .icon-project container', async ({ page, browser }) => {
  await page.goto('/')
  await importPathOnlySource(page)
  await openFileMenu(page)
  await expect(page.getByRole('button', { name: 'Save Project' })).toBeEnabled()

  const savePromise = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const saved = await savePromise
  expect(saved.suggestedFilename()).toBe('path-only.icon-project')
  const bytes = await downloadBytes(saved)
  expect(Object.keys(unzipSync(bytes)).sort()).toEqual(['assets/source.svg', 'project.json'])

  const cleanContext = await browser.newContext()
  try {
    const cleanPage = await cleanContext.newPage()
    await cleanPage.goto(page.url())
    await expect(cleanPage.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
    await cleanPage.getByLabel('Open Project').setInputFiles({
      name: 'path-only.icon-project',
      mimeType: 'application/vnd.icon-project+zip',
      buffer: bytes,
    })
    await expect(cleanPage.getByRole('status')).toContainText('ready to export')
    await expect(cleanPage.getByLabel('Rendered icon preview')).toBeVisible()
    await expect(cleanPage.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
  } finally {
    await cleanContext.close()
  }
})

test('goes from the empty Live Preview intake to one atomic ZIP in two clicks (#289)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const intake = page.getByRole('group', { name: 'Start with your icon' })
  await expect(intake).toBeVisible()
  await expect(intake.getByRole('button', { name: 'Upload image' })).toBeVisible()

  await intake.getByRole('button', { name: 'Try a sample' }).click()
  await expect(intake).toHaveCount(0)
  await expect(page.getByLabel('Rendered icon preview')).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download ZIP' }).click()
  const archive = unzipSync(await downloadBytes(await downloadPromise))
  expect(Object.keys(archive)).toContain('icon-doctor.json')
  expect(Object.keys(archive).some((path) => path.startsWith('android/'))).toBe(true)
})

test('renders a small-viewport safe SVG at Artifact resolution instead of upscaling its intrinsic raster (#285)', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Choose source image').setInputFiles({
    name: 'small-safe.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" fill="#000"/></svg>'),
  })
  await expect(page.getByLabel('Rendered icon preview')).toBeVisible()

  const exportPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const entries = unzipSync(await downloadBytes(await exportPromise))
  const artifact = decodeCanonicalRgbaPng(entries['android/play_store_512.png'])
  expect(artifact).toMatchObject({ width: 512, height: 512 })

  const row = artifact.height / 2
  const pixel = (x: number) => [...artifact.rgba.slice((row * artifact.width + x) * 4, (row * artifact.width + x) * 4 + 3)]
  const background = pixel(2)
  const distance = (left: number[], right: number[]) => Math.max(...left.map((channel, index) => Math.abs(channel - right[index])))
  // A vector-resolution edge resolves within ~1–2 output pixels; an upscaled
  // 24px raster smears each edge across roughly the upscale factor.
  let transitional = 0
  let foreground = 0
  for (let x = 0; x < artifact.width; x += 1) {
    const value = pixel(x)
    if (distance(value, [0, 0, 0]) <= 24) foreground += 1
    else if (distance(value, background) > 24) transitional += 1
  }
  expect(foreground).toBeGreaterThan(100)
  expect(transitional).toBeLessThanOrEqual(4)
})

test('imports, exports, saves, and reopens a full safe SVG through the internal scene renderer', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Choose source image').setInputFiles(path.join(process.cwd(), 'tests/e2e/fixtures/full-safe.svg'))

  await expect(page.getByRole('status')).toContainText('safe SVG uses raster platform fallback')
  await expectCurrentSource(page, 'full-safe', '12 SVG elements · sRGB work copy')
  await expect(page.getByLabel('Rendered icon preview')).toBeVisible()

  const exportPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const exportEntries = unzipSync(await downloadBytes(await exportPromise))
  expect(Object.keys(exportEntries).filter((entry) => entry.startsWith('android/'))).toHaveLength(25)
  expect(exportEntries['android/res/mipmap-mdpi/ic_launcher_foreground.png']).toBeDefined()
  const report = JSON.parse(new TextDecoder().decode(exportEntries['icon-doctor.json'])) as {
    artifacts: unknown[]
    vectorEligibility: Record<string, string>
  }
  expect(report.artifacts).toHaveLength(36)
  expect(report.vectorEligibility).toEqual({
    foreground: 'ineligible:raster-source',
    background: 'eligible',
    monochrome: 'ineligible:raster-source',
  })

  const savePromise = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const saved = await savePromise
  expect(saved.suggestedFilename()).toBe('full-safe.icon-project')
  const projectBytes = await downloadBytes(saved)
  expect(Object.keys(unzipSync(projectBytes)).sort()).toEqual([
    'assets/source.render.png',
    'assets/source.svg',
    'project.json',
  ])
  const projectEntries = unzipSync(projectBytes)
  const workCopy = decodeCanonicalRgbaPng(projectEntries['assets/source.render.png'])
  const pixel = (x: number, y: number) => [...workCopy.rgba.slice((y * workCopy.width + x) * 4, (y * workCopy.width + x) * 4 + 4)]
  expect(workCopy).toMatchObject({ width: 64, height: 64 })
  expect(pixel(0, 0)[3]).toBe(0)
  const left = pixel(8, 32)
  const right = pixel(56, 32)
  expect(left[3]).toBeGreaterThan(200)
  expect(right[3]).toBeGreaterThan(200)
  expect(right[0]).toBeGreaterThan(left[0])

  await page.reload()
  await page.getByLabel('Open Project').setInputFiles({
    name: 'full-safe.icon-project',
    mimeType: 'application/vnd.icon-project+zip',
    buffer: projectBytes,
  })
  await expect(page.getByRole('status')).toContainText('ready to export')
  await expectCurrentSource(page, 'full-safe', '12 SVG elements · sRGB work copy')
  await expect(page.getByLabel('Rendered icon preview')).toBeVisible()
})

test('restores the current project from a non-authoritative IndexedDB snapshot', async ({ page }) => {
  await page.goto('/')
  await importPathOnlySource(page)
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')

  await page.reload()
  await expect(page.getByRole('status')).toContainText('Restored recovery snapshot')
  await expect(page.getByLabel('Rendered icon preview')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
})

test('clears the current project and its automatic recovery snapshot together', async ({ page }) => {
  await page.goto('/')
  await importPathOnlySource(page)
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')

  page.once('dialog', async (dialog) => dialog.accept())
  await clickProjectAction(page, 'Clear Project')
  await expect(page.getByRole('status')).toContainText('Project cleared')
  await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
  await expect(page.getByLabel('Rendered icon preview')).toHaveCount(0)

  await page.reload()
  await expect(page.getByRole('status')).toContainText('Choose an icon or another source')
  await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
  await expect(page.getByLabel('Rendered icon preview')).toHaveCount(0)
})

test('discards a damaged IndexedDB recovery snapshot without creating a project', async ({ page }) => {
  await page.goto('/')
  await importPathOnlySource(page)
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')

  await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('icon-recovery', 1)
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const database = request.result
        const transaction = database.transaction('snapshots', 'readwrite')
        const store = transaction.objectStore('snapshots')
        const get = store.get('current-project')
        get.onerror = () => reject(get.error)
        get.onsuccess = () => {
          store.put({ ...get.result, bytes: new Uint8Array([1, 2, 3]) })
        }
        transaction.oncomplete = () => {
          database.close()
          resolve()
        }
        transaction.onerror = () => reject(transaction.error)
      }
    })
  })

  await page.reload()
  await expect(page.getByRole('status')).toContainText('damaged recovery snapshot was discarded')
  await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
  await expect(page.getByLabel('Rendered icon preview')).toHaveCount(0)
})

test('rejects an unsafe SVG without replacing the current valid project', async ({ page }) => {
  await page.goto('/')
  const input = page.locator('input[accept^=".svg"]')
  await importPathOnlySource(page)
  await expectCurrentSource(page, 'path-only', '1 paths')

  const unsafe = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>alert(1)</script></svg>')
  await input.setInputFiles({ name: 'unsafe.svg', mimeType: 'image/svg+xml', buffer: unsafe })
  await expect(page.getByRole('alert')).toContainText('outside the safe SVG subset')
  await expectCurrentSource(page, 'path-only', '1 paths')
  await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
})

test('normalizes PNG, JPEG, and static WebP before exporting raster-safe platform artifacts', async ({ page }) => {
  await page.goto('/')
  const input = page.getByLabel('Choose source image')
  const formats = [
    { extension: 'png', mediaType: 'image/png', width: 16, height: 12 },
    { extension: 'jpg', mediaType: 'image/jpeg', width: 16, height: 12 },
    { extension: 'webp', mediaType: 'image/webp', width: 1, height: 1 },
  ]
  let pngBytes: Buffer | undefined
  for (const format of formats) {
    const encoded = format.mediaType === 'image/webp'
      ? Array.from(Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64'))
      : await page.evaluate(async (mediaType) => {
          const canvas = document.createElement('canvas')
          canvas.width = 16
          canvas.height = 12
          const context = canvas.getContext('2d')
          if (!context) throw new Error('Canvas unavailable in browser fixture.')
          context.fillStyle = '#0b6bd3'
          context.fillRect(0, 0, 16, 12)
          context.fillStyle = '#ffffff'
          context.fillRect(4, 2, 8, 8)
          const blob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob((value) => value ? resolve(value) : reject(new Error(`Unable to encode ${mediaType}.`)), mediaType)
          })
          if (blob.type !== mediaType) throw new Error(`Browser encoded ${blob.type} instead of ${mediaType}.`)
          return Array.from(new Uint8Array(await blob.arrayBuffer()))
        }, format.mediaType)
    const buffer = Buffer.from(encoded)
    if (format.mediaType === 'image/png') pngBytes = buffer
    await input.setInputFiles({
      name: `browser-${format.extension}.${format.extension}`,
      mimeType: format.mediaType,
      buffer,
    })
    await expectCurrentSource(page, `browser-${format.extension}`, `${format.width}×${format.height} sRGB`)
    await expect(page.getByLabel('Rendered icon preview')).toBeVisible()
  }

  if (!pngBytes) throw new Error('PNG browser fixture is missing.')
  await input.setInputFiles({ name: 'effect-raster.png', mimeType: 'image/png', buffer: pngBytes })
  await openWorkbenchSheet(page, 'Foreground')
  await page.getByRole('group', { name: 'Effect' }).getByText('Drop Shadow', { exact: true }).click()

  const downloadPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  await reviewWarnings(page, 2)
  const entries = unzipSync(await downloadBytes(await downloadPromise))
  const androidPaths = Object.keys(entries).filter((entry) => entry.startsWith('android/'))
  expect(androidPaths).toHaveLength(25)
  expect(entries['android/res/drawable/ic_launcher_foreground.xml']).toBeUndefined()
  expect(entries['android/res/mipmap-mdpi/ic_launcher_foreground.png']).toBeDefined()
  expect(entries['android/res/mipmap-mdpi/ic_launcher_monochrome.png']).toBeDefined()
  const adaptiveXml = new TextDecoder().decode(entries['android/res/mipmap-anydpi-v26/ic_launcher.xml'])
  expect(adaptiveXml).toContain('@mipmap/ic_launcher_foreground')
  expect(adaptiveXml).toContain('@mipmap/ic_launcher_monochrome')
  expect(adaptiveXml).toContain('@drawable/ic_launcher_background')
  const foreground = decodeCanonicalRgbaPng(entries['android/res/mipmap-mdpi/ic_launcher_foreground.png'])
  const monochrome = decodeCanonicalRgbaPng(entries['android/res/mipmap-mdpi/ic_launcher_monochrome.png'])
  expect(pixelAt(foreground.rgba, foreground.width, 54, 78)[3]).toBeGreaterThan(0)
  expect(pixelAt(monochrome.rgba, monochrome.width, 54, 78)[3]).toBe(0)

  const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json'])) as {
    status: string
    issues: Array<{ severity: string; ruleId: string; confirmation?: { acknowledged: boolean } }>
    artifacts: unknown[]
    vectorEligibility: Record<string, string>
    effectRendering: { foreground: string; androidForeground: string; monochrome: string }
  }
  expect(report.status).toBe('passed-with-warnings')
  expect(report.issues
    .filter(({ severity }) => severity === 'warning')
    .map(({ ruleId, confirmation }) => ({ ruleId, acknowledged: confirmation?.acknowledged })))
    .toEqual([
      { ruleId: 'android.play.icon.no-outer-shadow', acknowledged: true },
      { ruleId: 'web.maskable.safe-zone', acknowledged: true },
    ])
  expect(report.artifacts).toHaveLength(36)
  expect(report.vectorEligibility).toEqual({
    foreground: 'ineligible:raster-source',
    background: 'eligible',
    monochrome: 'ineligible:raster-source',
  })
  expect(report.effectRendering).toMatchObject({
    foreground: 'drop-shadow',
    androidForeground: 'drop-shadow',
    monochrome: 'none',
  })
})

test('coalesces a foreground scale gesture and preserves the edited intent in a project file', async ({ page }) => {
  await page.goto('/')
  await importPathOnlySource(page)
  const scale = page.getByRole('slider', { name: 'Foreground scale', exact: true })

  await openWorkbenchSheet(page, 'Foreground')
  await scale.dispatchEvent('pointerdown')
  await openWorkbenchSheet(page, 'Foreground')
  await scale.fill('0.8')
  await scale.fill('0.9')
  await scale.dispatchEvent('pointerup')
  await openWorkbenchSheet(page, 'Foreground')
  await expect(page.getByText('90%', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Undo' }).click()
  await openWorkbenchSheet(page, 'Foreground')
  await expect(page.getByText('73%', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Redo' }).click()
  await openWorkbenchSheet(page, 'Foreground')
  await expect(page.getByText('90%', { exact: true })).toBeVisible()

  const savePromise = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const bytes = await downloadBytes(await savePromise)
  await page.reload()
  await page.getByLabel('Open Project').setInputFiles({
    name: 'path-only.icon-project',
    mimeType: 'application/vnd.icon-project+zip',
    buffer: bytes,
  })
  await openWorkbenchSheet(page, 'Foreground')
  await expect(page.getByText('90%', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()
})

test('edits one solid background through preview, history, recovery, project, and platform outputs', async ({ page }) => {
  await page.goto('/')
  await importPathOnlySource(page)
  const picker = page.getByLabel('Background color')

  await openWorkbenchSheet(page, 'Background')
  await picker.fill('#ff0000')
  await expect(page.getByLabel('Background hex value')).toHaveValue('#ff0000')
  await expect.poll(() => page.getByLabel('Rendered icon preview').evaluate((canvas) => {
    const context = (canvas as HTMLCanvasElement).getContext('2d')
    return context ? [...context.getImageData(0, 0, 1, 1).data] : []
  })).toEqual([255, 0, 0, 255])

  await page.getByRole('button', { name: 'Undo' }).click()
  await openWorkbenchSheet(page, 'Background')
  await expect(picker).toHaveValue('#0b6bd3')
  await page.getByRole('button', { name: 'Redo' }).click()
  await openWorkbenchSheet(page, 'Background')
  await expect(picker).toHaveValue('#ff0000')
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser', { timeout: 30_000 })

  await page.reload()
  await expect(page.getByRole('status')).toContainText('Restored recovery snapshot')
  await openWorkbenchSheet(page, 'Background')
  await expect(picker).toHaveValue('#ff0000')
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()

  const savePromise = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const projectBytes = await downloadBytes(await savePromise)
  await openWorkbenchSheet(page, 'Background')
  await picker.fill('#0000ff')
  await page.getByLabel('Open Project').setInputFiles({
    name: 'path-only.icon-project',
    mimeType: 'application/vnd.icon-project+zip',
    buffer: projectBytes,
  })
  await openWorkbenchSheet(page, 'Background')
  await expect(picker).toHaveValue('#ff0000')
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()

  const exportPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const entries = unzipSync(await downloadBytes(await exportPromise))
  expect(new TextDecoder().decode(entries['android/res/drawable/ic_launcher_background.xml'])).toContain('#FFFF0000')
  const webIcon = decodeCanonicalRgbaPng(entries['web/icon-192.png'])
  expect([...webIcon.rgba.slice(0, 4)]).toEqual([255, 0, 0, 255])
  const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json'])) as {
    artifacts: Array<{ target: string; path: string; sha256: string }>
  }
  const background = report.artifacts.find((artifact) => artifact.path === 'res/drawable/ic_launcher_background.xml')
  expect(background?.target).toBe('android')
  expect(background?.sha256).toBe(createHash('sha256').update(entries['android/res/drawable/ic_launcher_background.xml']).digest('hex'))
})

test('persists normalized position and padding through RenderPlan platform outputs', async ({ page }) => {
  await page.goto('/')
  await importPathOnlySource(page)
  const positionX = page.getByRole('slider', { name: 'Position X' }).first()
  const padding = page.getByRole('slider', { name: 'Padding' })

  await openWorkbenchSheet(page, 'Foreground')
  await positionX.fill('0.25')
  await padding.fill('0.1')
  await expect(page.getByText('+25%', { exact: true })).toBeVisible()
  await expect(page.getByText('10%', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await openWorkbenchSheet(page, 'Foreground')
  await expect(padding).toHaveValue('0')
  await page.getByRole('button', { name: 'Redo' }).click()
  await openWorkbenchSheet(page, 'Foreground')
  await expect(padding).toHaveValue('0.1')

  const savePromise = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const projectBytes = await downloadBytes(await savePromise)
  const projectEntries = unzipSync(projectBytes)
  const projectDocument = JSON.parse(new TextDecoder().decode(projectEntries['project.json'])) as {
    schemaVersion: number
    recipe: { foreground: { positionX: number; positionY: number; padding: number; trim: boolean } }
  }
  expect(projectDocument.schemaVersion).toBe(11)
  expect(projectDocument.recipe.foreground).toMatchObject({ positionX: 0.25, positionY: 0, padding: 0.1, trim: false })

  await page.reload()
  await page.getByLabel('Open Project').setInputFiles({
    name: 'path-only.icon-project',
    mimeType: 'application/vnd.icon-project+zip',
    buffer: projectBytes,
  })
  await openWorkbenchSheet(page, 'Foreground')
  await expect(positionX).toHaveValue('0.25')
  await expect(padding).toHaveValue('0.1')

  const exportPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const entries = unzipSync(await downloadBytes(await exportPromise))
  const vector = new TextDecoder().decode(entries['android/res/drawable/ic_launcher_foreground.xml'])
  expect(vector).toContain('<clip-path android:pathData="M0,0H100V100H0Z" />')
  const numberAttribute = (name: string) => Number(new RegExp(`android:${name}="([^"]+)"`).exec(vector)?.[1])
  expect(numberAttribute('scaleX')).toBeCloseTo(0.384)
  expect(numberAttribute('translateX')).toBeCloseTo(43.05)
  expect(numberAttribute('translateY')).toBeCloseTo(34.8)

  const web = decodeCanonicalRgbaPng(entries['web/icon-192.png'])
  const bounds = exactColorBounds(web.rgba, web.width, [255, 255, 255, 255])
  expect((bounds.minX + bounds.maxX + 1) / 2).toBeCloseTo(120, 5)
  expect(bounds.maxX - bounds.minX + 1).toBeGreaterThanOrEqual(84)
  expect(bounds.maxX - bounds.minX + 1).toBeLessThanOrEqual(92)
})

test('trims transparent raster edges from the canonical alpha work copy', async ({ page }) => {
  await page.goto('/')
  const encoded = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 20
    canvas.height = 20
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas unavailable in browser fixture.')
    context.clearRect(0, 0, 20, 20)
    context.fillStyle = '#ffffff'
    context.fillRect(5, 2, 10, 16)
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Unable to encode PNG fixture.')), 'image/png')
    })
    return Array.from(new Uint8Array(await blob.arrayBuffer()))
  })
  await page.getByLabel('Choose source image').setInputFiles({
    name: 'transparent.png',
    mimeType: 'image/png',
    buffer: Buffer.from(encoded),
  })

  const trim = page.getByLabel('Trim transparent edges')
  await openWorkbenchSheet(page, 'Foreground')
  await expect(trim).toBeEnabled()
  await trim.check()
  await page.getByRole('button', { name: 'Undo' }).click()
  await openWorkbenchSheet(page, 'Foreground')
  await expect(trim).not.toBeChecked()
  await page.getByRole('button', { name: 'Redo' }).click()
  await openWorkbenchSheet(page, 'Foreground')
  await expect(trim).toBeChecked()

  const savePromise = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const projectBytes = await downloadBytes(await savePromise)
  await page.reload()
  await page.getByLabel('Open Project').setInputFiles({
    name: 'transparent.icon-project',
    mimeType: 'application/vnd.icon-project+zip',
    buffer: projectBytes,
  })
  await openWorkbenchSheet(page, 'Foreground')
  await expect(trim).toBeChecked()

  const exportPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const entries = unzipSync(await downloadBytes(await exportPromise))
  expect(entries['android/res/drawable/ic_launcher_foreground.xml']).toBeUndefined()
  const web = decodeCanonicalRgbaPng(entries['web/icon-192.png'])
  const savedDocument = JSON.parse(new TextDecoder().decode(unzipSync(projectBytes)['project.json'])) as {
    recipe: { background: { kind: 'solid'; color: { red: number; green: number; blue: number; alpha: number } } }
  }
  const white = [255, 255, 255, 255]
  const background = savedDocument.recipe.background.color
  const blue = [background.red, background.green, background.blue, background.alpha]
  for (const [x, y] of [[96, 96], [60, 96], [132, 96], [96, 36], [96, 156]]) {
    expect(pixelAt(web.rgba, web.width, x, y)).toEqual(white)
  }
  for (const [x, y] of [[0, 0], [191, 0], [0, 191], [191, 191]]) {
    expect(pixelAt(web.rgba, web.width, x, y)).toEqual(blue)
  }
  for (const [x, y] of [[48, 96], [144, 96], [96, 18], [96, 174]]) {
    const outside = pixelAt(web.rgba, web.width, x, y)
    const backgroundDistance = outside.slice(0, 3)
      .reduce((total, channel, index) => total + Math.abs(channel - blue[index]), 0)
    const foregroundDistance = outside.slice(0, 3)
      .reduce((total, channel, index) => total + Math.abs(channel - white[index]), 0)
    expect(outside[3]).toBe(255)
    expect(backgroundDistance).toBeLessThan(foregroundDistance)
  }
})

test('trims path-only SVG from canonical filled bounds through recovery, project, and platform outputs', async ({ page }) => {
  await page.goto('/')
  await importPathOnlySource(page)
  const trim = page.getByLabel('Trim transparent edges')
  await openWorkbenchSheet(page, 'Foreground')
  await expect(trim).toBeEnabled()
  await trim.check()
  await page.getByRole('button', { name: 'Undo' }).click()
  await openWorkbenchSheet(page, 'Foreground')
  await expect(trim).not.toBeChecked()
  await page.getByRole('button', { name: 'Redo' }).click()
  await openWorkbenchSheet(page, 'Foreground')
  await expect(trim).toBeChecked()
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')

  await page.reload()
  await expect(page.getByRole('status')).toContainText('Restored recovery snapshot')
  await openWorkbenchSheet(page, 'Foreground')
  await expect(trim).toBeChecked()

  const savePromise = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const projectBytes = await downloadBytes(await savePromise)
  const projectDocumentText = new TextDecoder().decode(unzipSync(projectBytes)['project.json'])
  const projectDocument = JSON.parse(projectDocumentText) as {
    recipe: { foreground: { trim: boolean } }
  }
  expect(projectDocument.recipe.foreground.trim).toBe(true)
  expect(projectDocumentText).not.toContain('filledBounds')

  await openWorkbenchSheet(page, 'Foreground')
  await trim.uncheck()
  await page.getByLabel('Open Project').setInputFiles({
    name: 'path-only.icon-project',
    mimeType: 'application/vnd.icon-project+zip',
    buffer: projectBytes,
  })
  await openWorkbenchSheet(page, 'Foreground')
  await expect(trim).toBeChecked()

  const exportPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const entries = unzipSync(await downloadBytes(await exportPromise))
  const vector = new TextDecoder().decode(entries['android/res/drawable/ic_launcher_foreground.xml'])
  const numberAttribute = (name: string) => Number(new RegExp(`android:${name}="([^"]+)"`).exec(vector)?.[1])
  expect(numberAttribute('scaleX')).toBeCloseTo(0.6)
  expect(numberAttribute('scaleY')).toBeCloseTo(0.6)
  expect(numberAttribute('translateX')).toBeCloseTo(24)
  expect(numberAttribute('translateY')).toBeCloseTo(24)

  const web = decodeCanonicalRgbaPng(entries['web/icon-192.png'])
  const bounds = exactColorBounds(web.rgba, web.width, [255, 255, 255, 255])
  expect((bounds.minX + bounds.maxX + 1) / 2).toBeCloseTo(96, 5)
  expect(bounds.maxX - bounds.minX + 1).toBeGreaterThanOrEqual(138)
  expect(bounds.maxX - bounds.minX + 1).toBeLessThanOrEqual(142)
})

test('intersects and clips path-only Trim to the root SVG viewport', async ({ page }) => {
  await page.goto('/')
  const source = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#fff" d="M-100 25H25V75H-100Z"/></svg>'
  await page.getByLabel('Choose source image').setInputFiles({
    name: 'clipped.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(source),
  })
  await expectCurrentSource(page, 'clipped', '1 paths')
  const trim = page.getByLabel('Trim transparent edges')
  await openWorkbenchSheet(page, 'Foreground')
  await expect(trim).toBeEnabled()
  await trim.check()

  const exportPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const entries = unzipSync(await downloadBytes(await exportPromise))
  const vector = new TextDecoder().decode(entries['android/res/drawable/ic_launcher_foreground.xml'])
  expect(vector).toContain('<clip-path android:pathData="M0,0H100V100H0Z" />')
  const numberAttribute = (name: string) => Number(new RegExp(`android:${name}="([^"]+)"`).exec(vector)?.[1])
  expect(numberAttribute('scaleX')).toBeCloseTo(0.96)
  expect(numberAttribute('translateX')).toBeCloseTo(42)
  expect(numberAttribute('translateY')).toBeCloseTo(6)

  const web = decodeCanonicalRgbaPng(entries['web/icon-192.png'])
  const bounds = exactColorBounds(web.rgba, web.width, [255, 255, 255, 255])
  expect(bounds.minX).toBeGreaterThan(50)
  expect(bounds.maxX).toBeLessThan(142)
  expect(bounds.maxX - bounds.minX + 1).toBeLessThan(80)
  expect(bounds.maxY - bounds.minY + 1).toBeGreaterThan(130)
})

test('edits and delivers one RenderPlan-backed linear gradient', async ({ page }) => {
  await page.goto('/')
  await importPathOnlySource(page)
  await openWorkbenchSheet(page, 'Background')
  await page.getByRole('button', { name: 'Linear' }).click()
  await page.getByLabel('Gradient start color').fill('#ff0000')
  await page.getByLabel('Gradient end color').fill('#0000ff')
  await page.getByRole('slider', { name: 'Angle' }).fill('0')

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByLabel('Gradient end color')).toHaveValue('#0b6bd3')
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect(page.getByLabel('Gradient end color')).toHaveValue('#0000ff')
  await expect.poll(() => page.getByLabel('Rendered icon preview').evaluate((canvas) => {
    const context = (canvas as HTMLCanvasElement).getContext('2d')
    if (!context) return false
    const left = [...context.getImageData(0, 256, 1, 1).data]
    const right = [...context.getImageData(511, 256, 1, 1).data]
    return left[0] > 250 && left[2] < 5 && left[3] === 255
      && right[0] < 5 && right[2] > 250 && right[3] === 255
  })).toBe(true)

  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')
  await page.reload()
  await expect(page.getByRole('status')).toContainText('Restored recovery snapshot')
  await expect(page.getByLabel('Gradient start color')).toHaveValue('#ff0000')
  await expect(page.getByLabel('Gradient end color')).toHaveValue('#0000ff')

  const savePromise = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const projectBytes = await downloadBytes(await savePromise)
  const projectDocument = JSON.parse(new TextDecoder().decode(unzipSync(projectBytes)['project.json'])) as {
    schemaVersion: number
    recipe: { background: unknown }
  }
  expect(projectDocument.schemaVersion).toBe(11)
  expect(projectDocument.recipe.background).toEqual({
    kind: 'linear-gradient',
    startColor: { red: 255, green: 0, blue: 0, alpha: 255 },
    endColor: { red: 0, green: 0, blue: 255, alpha: 255 },
    angleDegrees: 0,
  })

  await openWorkbenchSheet(page, 'Background')
  await page.getByRole('button', { name: 'Solid' }).click()
  await page.getByLabel('Open Project').setInputFiles({
    name: 'path-only.icon-project',
    mimeType: 'application/vnd.icon-project+zip',
    buffer: projectBytes,
  })
  await expect(page.getByLabel('Gradient start color')).toHaveValue('#ff0000')
  await expect(page.getByLabel('Gradient end color')).toHaveValue('#0000ff')

  const exportPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const entries = unzipSync(await downloadBytes(await exportPromise))
  const android = new TextDecoder().decode(entries['android/res/drawable/ic_launcher_background.xml'])
  expect(android).toContain('xmlns:aapt="http://schemas.android.com/aapt"')
  expect(android).toContain('android:startX="0"')
  expect(android).toContain('android:startY="54"')
  expect(android).toContain('android:endX="108"')
  expect(android).toContain('android:endY="54"')
  expect(android).toContain('android:startColor="#FFFF0000"')
  expect(android).toContain('android:endColor="#FF0000FF"')

  const web = decodeCanonicalRgbaPng(entries['web/icon-192.png'])
  const left = pixelAt(web.rgba, web.width, 0, 0)
  const right = pixelAt(web.rgba, web.width, 191, 0)
  expect(left[0]).toBeGreaterThan(250)
  expect(left[2]).toBeLessThan(5)
  expect(right[0]).toBeLessThan(5)
  expect(right[2]).toBeGreaterThan(250)
})

test('embeds, positions, restores, and delivers one normalized background image', async ({ page }) => {
  await page.goto('/')
  await importPathOnlySource(page)
  const encoded = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 4
    canvas.height = 2
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas unavailable in browser fixture.')
    context.fillStyle = '#ff0000'
    context.fillRect(0, 0, 2, 2)
    context.fillStyle = '#00ff00'
    context.fillRect(2, 0, 2, 2)
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Unable to encode PNG fixture.')), 'image/png')
    })
    return Array.from(new Uint8Array(await blob.arrayBuffer()))
  })

  const chooserPromise = page.waitForEvent('filechooser')
  await openWorkbenchSheet(page, 'Background')
  await page.getByRole('button', { name: 'Image', exact: true }).click()
  const chooser = await chooserPromise
  await chooser.setFiles({ name: 'wide-background.png', mimeType: 'image/png', buffer: Buffer.from(encoded) })
  await openWorkbenchSheet(page, 'Background')
  await expect(page.getByText('wide-background', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Image', exact: true })).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('button', { name: 'Undo' }).click()
  await openWorkbenchSheet(page, 'Background')
  await expect(page.getByLabel('Background hex value')).toBeVisible()
  await page.getByRole('button', { name: 'Redo' }).click()
  await openWorkbenchSheet(page, 'Background')
  await expect(page.getByText('wide-background', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Contain' }).click()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('button', { name: 'Cover' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect(page.getByRole('button', { name: 'Contain' })).toHaveAttribute('aria-pressed', 'true')

  await openWorkbenchSheet(page, 'Background')
  await expect(page.getByRole('spinbutton', { name: 'Background image position X exact value' })).toBeVisible()
  const exactPositionY = page.getByRole('spinbutton', { name: 'Background image position Y exact value' })
  await openWorkbenchSheet(page, 'Background')
  await exactPositionY.fill('50')
  await exactPositionY.fill('100')
  await exactPositionY.press('Enter')
  await expect(exactPositionY).toHaveValue('100')
  await expect(page.getByRole('slider', { name: 'Position Y' }).last()).toHaveValue('1')
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')

  await page.getByLabel('Choose background image').setInputFiles({
    name: 'not-an-image.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg/>'),
  })
  await expect(page.getByRole('alert')).toContainText('PNG, JPEG, or WebP')
  await openWorkbenchSheet(page, 'Background')
  await expect(page.getByText('wide-background', { exact: true })).toBeVisible()

  await page.reload()
  await expect(page.getByRole('status')).toContainText('Restored recovery snapshot')
  await openWorkbenchSheet(page, 'Background')
  await expect(page.getByText('wide-background', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Contain' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('slider', { name: 'Position Y' }).last()).toHaveValue('1')

  const savePromise = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const projectBytes = await downloadBytes(await savePromise)
  const projectEntries = unzipSync(projectBytes)
  expect(Object.keys(projectEntries).sort()).toEqual(['assets/background.png', 'assets/source.svg', 'project.json'])
  const projectDocument = JSON.parse(new TextDecoder().decode(projectEntries['project.json'])) as {
    schemaVersion: number
    recipe: { background: Record<string, unknown> }
  }
  expect(projectDocument.schemaVersion).toBe(11)
  expect(projectDocument.recipe.background).toMatchObject({
    kind: 'image',
    fit: 'contain',
    positionX: 0,
    positionY: 1,
    image: { asset: { path: 'assets/background.png', mediaType: 'image/png' } },
  })

  await openWorkbenchSheet(page, 'Background')
  await page.getByRole('button', { name: 'Solid' }).click()
  await page.getByLabel('Open Project').setInputFiles({
    name: 'background.icon-project',
    mimeType: 'application/vnd.icon-project+zip',
    buffer: projectBytes,
  })
  await openWorkbenchSheet(page, 'Background')
  await expect(page.getByText('wide-background', { exact: true })).toBeVisible()
  await expect(page.getByRole('slider', { name: 'Position Y' }).last()).toHaveValue('1')

  const exportPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  await reviewWarnings(page, 2)
  const entries = unzipSync(await downloadBytes(await exportPromise))
  expect(entries['android/res/drawable/ic_launcher_background.xml']).toBeUndefined()
  for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
    expect(entries[`android/res/mipmap-${density}/ic_launcher_background.png`]).toBeDefined()
  }
  const adaptive = new TextDecoder().decode(entries['android/res/mipmap-anydpi-v26/ic_launcher.xml'])
  expect(adaptive).toContain('@mipmap/ic_launcher_background')
  const androidBackground = decodeCanonicalRgbaPng(entries['android/res/mipmap-mdpi/ic_launcher_background.png'])
  expect(pixelAt(androidBackground.rgba, androidBackground.width, 10, 10)[3]).toBe(0)
  expect(pixelAt(androidBackground.rgba, androidBackground.width, 10, 90)).toEqual([255, 0, 0, 255])
  expect(pixelAt(androidBackground.rgba, androidBackground.width, 98, 90)).toEqual([0, 255, 0, 255])

  const web = decodeCanonicalRgbaPng(entries['web/icon-192.png'])
  expect(pixelAt(web.rgba, web.width, 10, 10)[3]).toBe(0)
  expect(pixelAt(web.rgba, web.width, 10, 150)).toEqual([255, 0, 0, 255])
  expect(pixelAt(web.rgba, web.width, 181, 150)).toEqual([0, 255, 0, 255])
  const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json'])) as {
    status: string
    issues: Array<{ severity: string; confirmation?: { acknowledged: boolean } }>
    artifacts: unknown[]
    vectorEligibility: Record<string, string>
  }
  expect(report.status).toBe('passed-with-warnings')
  expect(report.issues.filter(({ severity }) => severity === 'warning')).toEqual([
    expect.objectContaining({ confirmation: expect.objectContaining({ acknowledged: true }) }),
    expect.objectContaining({ confirmation: expect.objectContaining({ acknowledged: true }) }),
  ])
  expect(report.artifacts).toHaveLength(32)
  expect(report.vectorEligibility).toEqual({
    foreground: 'eligible',
    background: 'ineligible:background-image',
    monochrome: 'eligible',
  })

  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.getByText('Source and settings', { exact: true }).click()
  for (const button of [
    page.getByRole('button', { name: 'Image', exact: true }),
    page.getByRole('button', { name: 'Replace', exact: true }),
    page.getByRole('button', { name: 'Contain', exact: true }),
  ]) {
    await expect.poll(async () => (await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
  }
})

// #321: this test never depends on offline delivery, but the service worker it would install makes
// Firefox route the reload through a freshly activated worker, which can stall past the test timeout
// under load. Blocking registration keeps the reload a plain network navigation.
test.describe(() => {
  test.use({ serviceWorkers: 'block' })

  test('renders, persists, and delivers deterministic foreground effects without changing monochrome', async ({ page }) => {
    await page.goto('/')
    await importPathOnlySource(page)
    const effectGroup = page.getByRole('group', { name: 'Effect' })
    await openWorkbenchSheet(page, 'Foreground')
    await expect(effectGroup.getByRole('radio', { name: 'None', exact: true })).toBeChecked()

    await effectGroup.getByText('Drop Shadow', { exact: true }).click()
    await page.getByRole('button', { name: 'Undo' }).click()
    await openWorkbenchSheet(page, 'Foreground')
    await expect(effectGroup.getByRole('radio', { name: 'None', exact: true })).toBeChecked()
    await page.getByRole('button', { name: 'Redo' }).click()
    await openWorkbenchSheet(page, 'Foreground')
    await expect(effectGroup.getByRole('radio', { name: 'Drop Shadow', exact: true })).toBeChecked()

    let monochromeHash: string | undefined
    for (const effect of ['Drop Shadow', 'Cast Shadow', 'Score'] as const) {
      const expectedWarningRuleIds = effect === 'Drop Shadow'
        ? ['android.play.icon.no-outer-shadow']
        : effect === 'Cast Shadow'
          ? ['android.play.icon.no-outer-shadow', 'web.maskable.safe-zone']
          : []
      await openWorkbenchSheet(page, 'Foreground')
      await effectGroup.getByText(effect, { exact: true }).click()
      await openWorkbenchSheet(page, 'Foreground')
      await expect(effectGroup.getByRole('radio', { name: effect, exact: true })).toBeChecked()
      const downloadPromise = page.waitForEvent('download')
      await compileEnabledTargets(page)
      if (expectedWarningRuleIds.length > 0) await reviewWarnings(page, expectedWarningRuleIds.length)
      const entries = unzipSync(await downloadBytes(await downloadPromise))
      const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json'])) as {
        status: string
        issues: Array<{ severity: string; ruleId: string; confirmation?: { acknowledged: boolean } }>
        artifacts: unknown[]
        vectorEligibility: Record<string, string>
        effectRendering: { foreground: string; androidForeground: string; monochrome: string; monochromePolicy: string }
        renderingFixtures: Array<{ id: string; version: string; hash: string }>
      }
      const intent = effect === 'Drop Shadow' ? 'drop-shadow' : effect === 'Cast Shadow' ? 'cast-shadow' : 'score'
      expect(report.status).toBe(expectedWarningRuleIds.length === 0 ? 'passed' : 'passed-with-warnings')
      const warnings = report.issues.filter(({ severity }) => severity === 'warning')
      expect(warnings.map((issue) => issue.ruleId)).toEqual(expectedWarningRuleIds)
      expect(warnings.every((issue) => issue.confirmation?.acknowledged === true)).toBe(true)
      expect(report.artifacts).toHaveLength(32)
      expect(report.vectorEligibility).toMatchObject({
        foreground: 'ineligible:foreground-effect',
        background: 'eligible',
        monochrome: 'eligible',
      })
      expect(report.effectRendering).toEqual({
        foreground: intent,
        androidForeground: intent,
        monochrome: 'none',
        monochromePolicy: 'shared-effects-excluded',
      })
      expect(report.renderingFixtures).toEqual([
        expect.objectContaining({ id: 'foreground-effects', version: '1.0.0' }),
      ])
      expect(entries['android/res/drawable/ic_launcher_foreground.xml']).toBeUndefined()
      expect(entries['android/res/mipmap-mdpi/ic_launcher_foreground.png']).toBeDefined()
      expect(entries['android/res/drawable/ic_launcher_monochrome.xml']).toBeDefined()
      const adaptive = new TextDecoder().decode(entries['android/res/mipmap-anydpi-v26/ic_launcher.xml'])
      expect(adaptive).toContain('@mipmap/ic_launcher_foreground')
      expect(adaptive).toContain('@drawable/ic_launcher_monochrome')

      const monochrome = entries['android/res/drawable/ic_launcher_monochrome.xml']
      const currentMonochromeHash = createHash('sha256').update(monochrome).digest('hex')
      monochromeHash ??= currentMonochromeHash
      expect(currentMonochromeHash).toBe(monochromeHash)

      const foreground = decodeCanonicalRgbaPng(entries['android/res/mipmap-mdpi/ic_launcher_foreground.png'])
      if (effect === 'Drop Shadow') {
        expect(pixelAt(foreground.rgba, foreground.width, 54, 78)[3]).toBeGreaterThan(0)
        expect(pixelAt(foreground.rgba, foreground.width, 54, 25)[3]).toBe(0)
      } else if (effect === 'Cast Shadow') {
        expect(pixelAt(foreground.rgba, foreground.width, 80, 80)[3]).toBeGreaterThan(0)
        expect(pixelAt(foreground.rgba, foreground.width, 54, 25)[3]).toBe(0)
      } else {
        const score = pixelAt(foreground.rgba, foreground.width, 39, 54)
        const unchanged = pixelAt(foreground.rgba, foreground.width, 39, 48)
        expect(score[3]).toBe(255)
        expect(score[0]).toBeLessThan(230)
        expect(unchanged).toEqual([255, 255, 255, 255])
      }
    }

    await openWorkbenchSheet(page, 'Icon Doctor')
    await expect(page.getByText('Last export passed')).toBeVisible()
    await openDoctorDetails(page)
    await openWorkbenchSheet(page, 'Icon Doctor')
    await expect(page.getByText('Foreground effect · Score · not applied to the Android monochrome icon')).toBeVisible()
    await openWorkbenchSheet(page, 'Foreground')
    await effectGroup.getByText('Cast Shadow', { exact: true }).click()
    await openWorkbenchSheet(page, 'Foreground')
    await effectGroup.getByText('Score', { exact: true }).click()
    await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')
    await page.reload()
    await openWorkbenchSheet(page, 'Foreground')
    await expect(page.getByRole('radio', { name: 'Score', exact: true })).toBeChecked()

    const savePromise = page.waitForEvent('download')
    await clickProjectAction(page, 'Save Project')
    const projectBytes = await downloadBytes(await savePromise)
    const projectEntries = unzipSync(projectBytes)
    const document = JSON.parse(new TextDecoder().decode(projectEntries['project.json'])) as {
      schemaVersion: number
      recipe: { foreground: { effect: string } }
      renderingBaselines: Array<{ fixtureId: string; fixtureVersion: string }>
    }
    expect(document.schemaVersion).toBe(11)
    expect(document.recipe.foreground.effect).toBe('score')
    expect(document.renderingBaselines).toEqual([
      expect.objectContaining({ fixtureId: 'foreground-effects', fixtureVersion: '1.0.0' }),
    ])

    await openWorkbenchSheet(page, 'Foreground')
    await page.getByRole('group', { name: 'Effect' }).getByText('None', { exact: true }).click()
    await openWorkbenchSheet(page, 'Icon Doctor')
    await expect(page.getByText('No problems found so far · final check runs when you download')).toBeVisible()
    await page.getByLabel('Open Project').setInputFiles({
      name: 'effect.icon-project',
      mimeType: 'application/vnd.icon-project+zip',
      buffer: projectBytes,
    })
    await openWorkbenchSheet(page, 'Foreground')
    await expect(page.getByRole('radio', { name: 'Score', exact: true })).toBeChecked()
  })
})

test('cancels an ExportAttempt while a warning is awaiting review', async ({ page }) => {
  let downloads = 0
  page.on('download', () => { downloads += 1 })
  await page.goto('/')
  await importPathOnlySource(page)
  await openWorkbenchSheet(page, 'Foreground')
  await page.getByRole('group', { name: 'Effect' }).getByText('Drop Shadow', { exact: true }).click()

  await compileEnabledTargets(page)
  await expect(page.getByRole('button', { name: /^Review warning:/ })).toHaveCount(1)
  await page.getByRole('button', { name: 'Cancel Export' }).click()

  await expect(page.getByRole('status')).toContainText('Export cancelled')
  await expect(page.getByText('Warnings require review')).toBeVisible()
  expect(downloads).toBe(0)
})

// #321: no offline delivery here; blocking the service worker keeps Firefox reloads plain network navigations.
test.describe(() => {
  test.use({ serviceWorkers: 'block' })

  test('returns from Doctor Fix to Current and delivers one corrected atomic ZIP', async ({ page }) => {
    test.slow()
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.clock.setFixedTime(new Date('2026-07-27T00:00:00.000Z'))
    const zipDownloads: import('@playwright/test').Download[] = []
    page.on('download', (download) => {
      if (download.suggestedFilename().endsWith('.zip')) zipDownloads.push(download)
    })

    await page.goto('/')
    await importPathOnlySource(page)
    const effect = page.getByRole('group', { name: 'Effect' })
    await openWorkbenchSheet(page, 'Foreground')
    await effect.getByText('Drop Shadow', { exact: true }).click()
    await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')

    const firstSave = page.waitForEvent('download')
    await clickProjectAction(page, 'Save Project')
    const projectBeforeFix = await downloadBytes(await firstSave)
    await closeFileMenu(page)
    await page.getByRole('button', { name: 'Compare', exact: true }).click()
    const baselineCanvas = page.getByRole('img', { name: 'A · Baseline rendered icon preview' })
    const currentCanvas = page.getByRole('img', { name: 'B · Current rendered icon preview' })
    const warningPixels = await canvasPixelEvidence(baselineCanvas)
    expect(await canvasPixelEvidence(currentCanvas)).toEqual(warningPixels)
    const recoveryBeforeFix = await recoverySnapshot(page)
    const authorityBeforeFix = {
      undoDisabled: await page.getByRole('button', { name: 'Undo' }).isDisabled(),
      redoDisabled: await page.getByRole('button', { name: 'Redo' }).isDisabled(),
      beforeUnloadPrevented: await page.evaluate(() => {
        const event = new Event('beforeunload', { cancelable: true })
        window.dispatchEvent(event)
        return event.defaultPrevented
      }),
      enabledTargets: await page.getByRole('checkbox', { name: /in Preview and Download/ }).evaluateAll((inputs) => (
        inputs.map((input) => (input as HTMLInputElement).checked)
      )),
    }

    await compileEnabledTargets(page)
    const shadowIssue = page.getByRole('region', { name: 'Icon Doctor' }).getByRole('listitem').filter({ hasText: 'android.play.icon.no-outer-shadow' })
    await openWorkbenchSheet(page, 'Icon Doctor')
    await expect(shadowIssue).toBeVisible()
    const doctorIdentityBeforeFix = await shadowIssue.getAttribute('data-doctor-issue')
    await openWorkbenchSheet(page, 'Icon Doctor')
    await shadowIssue.getByRole('button', { name: 'Fix: Google Play outer-shadow review' }).click()

    await expect(page.getByRole('button', { name: 'Cancel Export' })).toHaveCount(0)
    await expect(page.getByRole('status')).toContainText('Fix · Android / Adaptive / Effect · make the correction')
    await openWorkbenchSheet(page, 'Foreground')
    await expect(effect).toBeFocused()
    expect(zipDownloads).toHaveLength(0)
    await expect(page.getByRole('group', { name: /A · Baseline · Android · Adaptive/ })).toBeVisible()
    expect(await canvasPixelEvidence(baselineCanvas)).toEqual(warningPixels)
    expect(await canvasPixelEvidence(currentCanvas)).toEqual(warningPixels)
    await openWorkbenchSheet(page, 'Icon Doctor')
    await expect(shadowIssue).toHaveAttribute('data-doctor-issue', doctorIdentityBeforeFix ?? '')
    expect(await recoverySnapshot(page)).toEqual(recoveryBeforeFix)
    expect({
      undoDisabled: await page.getByRole('button', { name: 'Undo' }).isDisabled(),
      redoDisabled: await page.getByRole('button', { name: 'Redo' }).isDisabled(),
      beforeUnloadPrevented: await page.evaluate(() => {
        const event = new Event('beforeunload', { cancelable: true })
        window.dispatchEvent(event)
        return event.defaultPrevented
      }),
      enabledTargets: await page.getByRole('checkbox', { name: /in Preview and Download/ }).evaluateAll((inputs) => (
        inputs.map((input) => (input as HTMLInputElement).checked)
      )),
    }).toEqual(authorityBeforeFix)
    const secondSave = page.waitForEvent('download')
    await clickProjectAction(page, 'Save Project')
    expect(await downloadBytes(await secondSave)).toEqual(projectBeforeFix)
    await closeFileMenu(page)

    await openWorkbenchSheet(page, 'Foreground')
    await effect.getByText('None', { exact: true }).click()
    const correctedPixels = await canvasPixelEvidence(currentCanvas)
    expect(correctedPixels.sha256).not.toBe(warningPixels.sha256)
    expect(await canvasPixelEvidence(baselineCanvas)).toEqual(warningPixels)
    await page.getByRole('button', { name: 'Undo' }).click()
    await openWorkbenchSheet(page, 'Foreground')
    await expect(effect.getByRole('radio', { name: 'Drop Shadow', exact: true })).toBeChecked()
    expect(await canvasPixelEvidence(currentCanvas)).toEqual(warningPixels)
    await page.getByRole('button', { name: 'Redo' }).click()
    await openWorkbenchSheet(page, 'Foreground')
    await expect(effect.getByRole('radio', { name: 'None', exact: true })).toBeChecked()
    expect(await canvasPixelEvidence(currentCanvas)).toEqual(correctedPixels)
    await openWorkbenchSheet(page, 'Foreground')
    await expect.poll(async () => {
      const snapshot = await recoverySnapshot(page)
      const recoveredProject = JSON.parse(new TextDecoder().decode(
        unzipSync(Uint8Array.from(snapshot.bytes))['project.json'],
      )) as { overrides: { android?: { recipe?: { foreground?: { effect?: string } } } } }
      return recoveredProject.overrides.android?.recipe?.foreground?.effect
    }).toBe('none')

    await page.reload()
    await openWorkbenchSheet(page, 'Targets')
    await customizeTarget(page, 'Android')
    await openWorkbenchSheet(page, 'Foreground')
    await expect(effect.getByRole('radio', { name: 'None', exact: true })).toBeChecked()
    const correctedProjectSave = page.waitForEvent('download')
    await clickProjectAction(page, 'Save Project')
    const correctedProjectBytes = await downloadBytes(await correctedProjectSave)
    const correctedProject = JSON.parse(new TextDecoder().decode(
      unzipSync(correctedProjectBytes)['project.json'],
    )) as {
      schemaVersion: number
      recipe: { foreground: { effect: string } }
      overrides: { android?: { recipe?: { foreground?: { effect?: string } } } }
    }
    expect(correctedProject).toMatchObject({
      schemaVersion: 11,
      recipe: { foreground: { effect: 'drop-shadow' } },
      overrides: { android: { recipe: { foreground: { effect: 'none' } } } },
    })
    await closeFileMenu(page)
    await openWorkbenchSheet(page, 'Foreground')
    await effect.getByText('Drop Shadow', { exact: true }).click()
    await openFileMenu(page)
    await page.getByLabel('Open Project').setInputFiles({
      name: 'doctor-fix-corrected.icon-project',
      mimeType: 'application/vnd.icon-project+zip',
      buffer: correctedProjectBytes,
    })
    await openWorkbenchSheet(page, 'Foreground')
    await expect(effect.getByRole('radio', { name: 'None', exact: true })).toBeChecked()

    const correctedDownload = page.waitForEvent('download')
    await compileEnabledTargets(page)
    const entries = unzipSync(await downloadBytes(await correctedDownload))
    const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json'])) as {
      issues: Array<{ ruleId: string }>
    }
    expect(report.issues.some((issue) => issue.ruleId === 'android.play.icon.no-outer-shadow')).toBe(false)
    expect(zipDownloads).toHaveLength(1)
    expect(Object.keys(entries)).toContain('icon-doctor.json')
  })
})

test('keeps target lifecycle session state separate from sparse project overrides', async ({ page }) => {
  await page.goto('/')
  await importPathOnlySource(page)

  const androidPreview = page.getByRole('button', { name: 'Preview Android', exact: true })
  const iosPreview = page.getByRole('button', { name: 'Preview iOS', exact: true })
  const androidEnabled = page.getByRole('checkbox', { name: 'Include Android in Preview and Download' })
  await openWorkbenchSheet(page, 'Targets')
  await expect(androidPreview).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Android diagnostic', { exact: true })).toHaveText('Ready')
  await expect(page.getByLabel('Android overrides')).toHaveText('Shared')

  await androidEnabled.uncheck()
  await expect(iosPreview).toHaveAttribute('aria-pressed', 'true')
  await expect(iosPreview).toBeFocused()
  await page.getByRole('button', { name: 'Undo' }).click()
  await openWorkbenchSheet(page, 'Targets')
  await expect(androidEnabled).toBeChecked()
  await expect(iosPreview).toHaveAttribute('aria-pressed', 'true')

  await androidPreview.click()
  await openWorkbenchSheet(page, 'Targets')
  await customizeTarget(page, 'Android')
  await expect(page.getByLabel('Android Adaptive scale override status')).toHaveText('Inherited')
  const exactScale = page.getByRole('spinbutton', { name: 'Foreground scale exact value' })
  await openWorkbenchSheet(page, 'Foreground')
  await exactScale.fill('90')
  await exactScale.press('Enter')
  await expect(page.getByRole('slider', { name: 'Foreground scale', exact: true })).toHaveValue('0.9')
  await openWorkbenchSheet(page, 'Targets')
  await expect(page.getByLabel('Android overrides')).toHaveText('Custom · 1')
  await expect(page.getByLabel('Android Adaptive scale override status')).toHaveText('Custom')

  await page.getByRole('button', { name: 'Reset Android Adaptive to shared' }).click()
  await openWorkbenchSheet(page, 'Targets')
  await expect(page.getByLabel('Android overrides')).toHaveText('Shared')
  await page.getByRole('button', { name: 'Undo' }).click()
  await openWorkbenchSheet(page, 'Targets')
  await expect(page.getByLabel('Android overrides')).toHaveText('Custom · 1')

  const exportPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const entries = unzipSync(await downloadBytes(await exportPromise))
  const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json'])) as {
    artifacts: unknown[]
    resolvedScopes: Array<{ target: string; scope: string; overrideFields: string[] }>
  }
  expect(report.artifacts).toHaveLength(28)
  expect(report.resolvedScopes.find(({ target, scope }) => target === 'android' && scope === 'adaptive'))
    .toMatchObject({ overrideFields: ['android.recipe.foreground.scale'] })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByText('Source and settings', { exact: true }).click()
  await openWorkbenchSheet(page, 'Targets')
  await expect(page.getByRole('button', { name: 'Customize Android' })).toHaveCount(0)
  await expect(page.getByText('1 custom field across 1 scope is preserved. Edit overrides at 900px or wider.')).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  const targetHitAreas = await page.locator('[data-workbench-section="targets"] button, [data-workbench-section="targets"] label')
    .evaluateAll((controls) => controls.map((control) => {
      const bounds = control.getBoundingClientRect()
      return { width: bounds.width, height: bounds.height }
    }))
  expect(targetHitAreas.every(({ width, height }) => width >= 44 && height >= 44)).toBe(true)
})

test('enables and delivers explicit iOS Dark and Tinted appearance variants', async ({ page }) => {
  await page.goto('/')
  await importPathOnlySource(page)
  await openWorkbenchSheet(page, 'Targets')
  await customizeTarget(page, 'iOS')
  const scopes = page.getByRole('group', { name: 'iOS override scope' })

  await openWorkbenchSheet(page, 'Targets')
  await scopes.getByRole('button', { name: 'Dark' }).click()
  await expect(page.getByText('Preview · iOS / Dark · Canvas')).toBeVisible()
  await openWorkbenchSheet(page, 'Targets')
  await expect(page.getByRole('button', { name: 'Enable iOS Dark appearance' })).toBeVisible()
  await page.getByRole('button', { name: 'Enable iOS Dark appearance' }).click()
  await openWorkbenchSheet(page, 'Background')
  await expect(page.getByText('Dark appearance requires a transparent background', { exact: false }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Use transparent background' }).click()
  await expect(page.getByText('Dark appearance background transparency is explicit in this scope.')).toBeVisible()

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('Dark appearance requires a transparent background', { exact: false }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect(page.getByText('Dark appearance background transparency is explicit in this scope.')).toBeVisible()

  await openWorkbenchSheet(page, 'Targets')
  await scopes.getByRole('button', { name: 'Tinted' }).click()
  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('button', { name: 'Enable iOS Tinted appearance' }).click()
  await openWorkbenchSheet(page, 'Foreground')
  await page.getByRole('slider', { name: 'Foreground scale', exact: true }).fill('0.83')
  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('button', { name: 'Disable iOS Tinted appearance' }).click()
  await expect(page.getByText('Not delivered · iOS / Tinted is disabled')).toBeVisible()
  await openWorkbenchSheet(page, 'Foreground')
  await expect(page.getByRole('slider', { name: 'Foreground scale', exact: true })).toHaveValue('0.83')
  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('button', { name: 'Enable iOS Tinted appearance' }).click()

  const savePromise = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const projectEntries = unzipSync(await downloadBytes(await savePromise))
  const saved = JSON.parse(new TextDecoder().decode(projectEntries['project.json'])) as {
    overrides: {
      ios: {
        appearances: {
          dark: { enabled: boolean; recipe: { background: { color: { alpha: number } } } }
          tinted: { enabled: boolean; recipe: { foreground: { scale: number } } }
        }
      }
    }
  }
  expect(saved.overrides.ios.appearances.dark).toMatchObject({
    enabled: true,
    recipe: { background: { kind: 'solid', color: { alpha: 0 } } },
  })
  expect(saved.overrides.ios.appearances.tinted).toMatchObject({
    enabled: true,
    recipe: { foreground: { scale: 0.83 } },
  })

  const exportPromise = page.waitForEvent('download')
  await compileEnabledTargets(page)
  const entries = unzipSync(await downloadBytes(await exportPromise))
  const dark = decodeCanonicalRgbaPng(entries['ios/Assets.xcassets/AppIcon.appiconset/AppIcon-Dark-1024.png'])
  const tinted = decodeCanonicalRgbaPng(entries['ios/Assets.xcassets/AppIcon.appiconset/AppIcon-Tinted-1024.png'])
  expect(Array.from({ length: dark.rgba.length / 4 }, (_, index) => dark.rgba[index * 4 + 3])
    .some((alpha) => alpha < 255)).toBe(true)
  expect(Array.from({ length: dark.rgba.length / 4 }, (_, index) => dark.rgba[index * 4 + 3])
    .some((alpha) => alpha > 0)).toBe(true)
  expect(Array.from({ length: tinted.rgba.length / 4 }, (_, index) => {
    const offset = index * 4
    return tinted.rgba[offset] === tinted.rgba[offset + 1]
      && tinted.rgba[offset] === tinted.rgba[offset + 2]
  }).every(Boolean)).toBe(true)

  const contents = JSON.parse(new TextDecoder().decode(
    entries['ios/Assets.xcassets/AppIcon.appiconset/Contents.json'],
  )) as { images: Array<{ filename: string; appearances?: Array<{ appearance: string; value: string }> }> }
  expect(contents.images).toEqual([
    expect.objectContaining({ filename: 'AppIcon-Any-1024.png' }),
    expect.objectContaining({
      filename: 'AppIcon-Dark-1024.png',
      appearances: [{ appearance: 'luminosity', value: 'dark' }],
    }),
    expect.objectContaining({
      filename: 'AppIcon-Tinted-1024.png',
      appearances: [{ appearance: 'luminosity', value: 'tinted' }],
    }),
  ])

  const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json'])) as {
    fixtures: Array<{ target: string; profile: string }>
    artifacts: Array<{ target: string }>
    resolvedScopes: Array<{ target: string; scope: string; delivery: string; enabled?: boolean }>
  }
  expect(report.fixtures.find(({ target }) => target === 'ios')?.profile).toBe('mvp')
  expect(report.artifacts).toHaveLength(30)
  expect(report.artifacts.filter(({ target }) => target === 'ios')).toHaveLength(5)
  expect(report.resolvedScopes.filter(({ target }) => target === 'ios')).toEqual([
    expect.objectContaining({ scope: 'any', delivery: 'mvp' }),
    expect.objectContaining({ scope: 'dark', delivery: 'mvp', enabled: true }),
    expect.objectContaining({ scope: 'tinted', delivery: 'mvp', enabled: true }),
  ])
  await expect(page.getByRole('status')).toContainText(/30 icon files \(Android \d+ · iOS \d+ · Web \d+\) \+ Icon Doctor report/)
})

test('keeps the mobile workflow DOM order aligned with its fixed export rail', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await importPathOnlySource(page)

  const sectionOrder = await page.locator('[data-workbench-section]').evaluateAll((sections) => (
    sections.map((section) => section.getAttribute('data-workbench-section'))
  ))
  expect(sectionOrder).toEqual(['preview', 'scenarios', 'doctor', 'source', 'foreground', 'background', 'targets'])

  const positions = await Promise.all(['preview', 'scenarios', 'doctor', 'source', 'foreground', 'background', 'targets'].map(async (name) => {
    const box = await page.locator(`[data-workbench-section="${name}"]`).boundingBox()
    return box?.y ?? Number.POSITIVE_INFINITY
  }))
  expect(positions).toEqual([...positions].sort((left, right) => left - right))

  const rail = page.getByLabel('Export actions')
  await expect(rail).toBeVisible()
  expect(await rail.evaluate((element) => getComputedStyle(element).position)).toBe('fixed')
  const railBox = await rail.boundingBox()
  expect(Math.round((railBox?.y ?? 0) + (railBox?.height ?? 0))).toBe(844)
  await expect(rail.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
  const effectLabels = page.getByRole('group', { name: 'Effect' }).locator('label')
  await openWorkbenchSheet(page, 'Foreground')
  await expect(effectLabels).toHaveCount(4)
  for (let index = 0; index < 4; index += 1) {
    // Gecko/blink report bounding boxes in fractional layout units; compare at whole-pixel precision.
    await openWorkbenchSheet(page, 'Foreground')
    await expect.poll(async () => Math.round((await effectLabels.nth(index).boundingBox())?.height ?? 0)).toBeGreaterThanOrEqual(44)
  }
  await openWorkbenchSheet(page, 'Foreground')
  const firstEffect = await effectLabels.nth(0).boundingBox()
  await openWorkbenchSheet(page, 'Foreground')
  const thirdEffect = await effectLabels.nth(2).boundingBox()
  expect(thirdEffect?.y ?? 0).toBeGreaterThan(firstEffect?.y ?? Number.POSITIVE_INFINITY)

  await openWorkbenchSheet(page, 'Source')
  await page.getByRole('tab', { name: 'Text', exact: true }).click()
  const textInput = page.getByRole('textbox', { name: 'Text' })
  const fontSelect = page.getByRole('combobox', { name: 'Font' })
  const useText = page.getByRole('button', { name: 'Use Text' })
  for (const control of [textInput, fontSelect, useText]) {
    // Same whole-pixel precision: firefox can report 43.99996px for a min-height:44px control.
    await expect.poll(async () => Math.round((await control.boundingBox())?.height ?? 0)).toBeGreaterThanOrEqual(44)
  }
  await openWorkbenchSheet(page, 'Source')
  expect(await textInput.evaluate((element) => getComputedStyle(element).fontSize)).toBe('16px')
  await openWorkbenchSheet(page, 'Source')
  expect(await fontSelect.evaluate((element) => getComputedStyle(element).fontSize)).toBe('16px')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)

  await page.setViewportSize({ width: 360, height: 640 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  const compactPreview = await page.getByLabel('Rendered icon preview').boundingBox()
  expect(compactPreview?.width ?? 0).toBeGreaterThanOrEqual(180)
  const compactRail = await rail.boundingBox()
  expect(Math.round((compactRail?.y ?? 0) + (compactRail?.height ?? 0))).toBe(640)
})

test('reloads the recovered workbench offline and exports the default three targets', async ({ page, browserName, context }) => {
  test.slow()
  const consoleErrors: string[] = []
  const failedRequests: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  page.on('requestfailed', (request) => failedRequests.push(`${request.url()} · ${request.failure()?.errorText ?? 'unknown'}`))
  const staticServer = await startStaticTestServer()
  await page.goto(staticServer.origin)
  await importPathOnlySource(page)
  await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser', { timeout: 5_000 })
  await waitForControlledOfflineShell(page)
  await expect(page.getByRole('status')).toContainText('Restored recovery snapshot')

  const onlineCaches = await cachedRequestPaths(page)
  expect(Object.values(onlineCaches).flat().some((requestPath) => requestPath.endsWith('.ttf'))).toBe(false)

  await reloadFromStoppedServerOffline(page, context, () => staticServer.close(), { browserName })
  const offlinePage = page
  await expect(offlinePage.getByRole('heading', { name: 'Icon workbench' })).toBeVisible()
  await expect(offlinePage.getByRole('region', { name: 'Network status' })).toContainText('Offline')
  await expect(
    offlinePage.getByRole('status'),
    `console errors: ${consoleErrors.join(' | ') || 'none'}; failed requests: ${failedRequests.join(' | ') || 'none'}`,
  ).toContainText('Restored recovery snapshot')
  await expect(offlinePage.getByLabel('Current source')).toContainText('path-only')
  const offlineTrim = offlinePage.getByLabel('Trim transparent edges')
  await openWorkbenchSheet(offlinePage, 'Foreground')
  await expect(offlineTrim).toBeEnabled()
  await offlineTrim.check()

  const downloadPromise = offlinePage.waitForEvent('download')
  await compileEnabledTargets(offlinePage)
  const entries = unzipSync(await downloadBytes(await downloadPromise))
  expect(Object.keys(entries)).toEqual(expect.arrayContaining([
    'android/README.md',
    'ios/README.md',
    'web/README.md',
    'icon-doctor.json',
  ]))
  const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json'])) as {
    appVersion: string
    status: string
    resolvedScopes: Array<{ target: string }>
    renderingFixtures: Array<{ id: string; version: string; hash: string }>
    fixtures: Array<{
      target: string
      spec: { id: string; version: string; hash: string }
      contract: { id: string; version: string; hash: string }
    }>
  }
  expect(report.appVersion).toBe(packageVersion)
  expect(report.status).toBe('passed')
  expect([...new Set(report.resolvedScopes.map(({ target }) => target))]).toEqual(['android', 'ios', 'web'])
  expect(report.renderingFixtures).not.toHaveLength(0)
  expect(report.renderingFixtures.every((fixture) => /^sha256-[a-f0-9]{64}$/.test(fixture.hash))).toBe(true)
  expect(report.fixtures.map(({ target }) => target)).toEqual(['android', 'ios', 'web'])
  expect(report.fixtures.every(({ spec, contract }) => (
    /^sha256-[a-f0-9]{64}$/.test(spec.hash) && /^sha256-[a-f0-9]{64}$/.test(contract.hash)
  ))).toBe(true)
  const offlineVector = new TextDecoder().decode(entries['android/res/drawable/ic_launcher_foreground.xml'])
  expect(offlineVector).toContain('android:scaleX="0.6"')
})

test('keeps a known critical update blocked after an offline reload and project clear', async ({ page, browserName, context }) => {
  test.slow()
  const staticServer = await startStaticTestServer()
  await page.goto(staticServer.origin)
  await importPathOnlySource(page)
  await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser', { timeout: 5_000 })
  await waitForControlledOfflineShell(page)
  await expect(page.getByRole('status')).toContainText('Restored recovery snapshot')
  await seedCriticalUpdate(page, '9.0.0')

  await reloadFromStoppedServerOffline(page, context, () => staticServer.close(), { browserName })

  await expect(page.getByRole('alert', { name: 'Critical update required' })).toContainText('Version 9.0.0 or later')
  await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
  await openFileMenu(page)
  await expect(page.getByRole('button', { name: 'Save Project' })).toBeEnabled()
  await expect(page.getByLabel('Open Project')).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Later' })).toHaveCount(0)

  page.once('dialog', async (dialog) => dialog.accept())
  await clickProjectAction(page, 'Clear Project')
  await expect(page.getByRole('status')).toContainText('Project cleared')
  const storedTarget = await page.evaluate(async () => new Promise<string | undefined>((resolve, reject) => {
    const request = indexedDB.open('icon-update-policy', 1)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const database = request.result
      const transaction = database.transaction('policy', 'readonly')
      const get = transaction.objectStore('policy').get('critical-update')
      get.onsuccess = () => resolve((get.result as { targetVersion?: string } | undefined)?.targetVersion)
      get.onerror = () => reject(get.error)
      transaction.oncomplete = () => database.close()
    }
  }))
  expect(storedTarget).toBe('9.0.0')
})

test('edits with one verified cached font and exports while offline', async ({ page, browserName, context }) => {
  test.slow()
  const staticServer = await startStaticTestServer()
  await page.goto(staticServer.origin)
  await waitForControlledOfflineShell(page)
  await openWorkbenchSheet(page, 'Source')
  await page.getByRole('tab', { name: 'Text', exact: true }).click()
  await openWorkbenchSheet(page, 'Source')
  await page.getByRole('combobox', { name: 'Font' }).selectOption('press-start-2p')
  await page.getByRole('textbox', { name: 'Text' }).fill('ICON42')
  await expect(page.getByText('Coverage complete · 6 grapheme clusters')).toBeVisible()
  await page.getByRole('button', { name: 'Use Text' }).click()
  await expect(page.getByLabel('Current source')).toContainText('ICON42')
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser', { timeout: 5_000 })

  const onlineCaches = await cachedRequestPaths(page)
  const fontCache = Object.entries(onlineCaches).find(([name]) => name === 'icon-font-assets-v1')
  expect(fontCache?.[1].filter((requestPath) => requestPath.endsWith('.ttf'))).toHaveLength(1)
  expect(fontCache?.[1][0]).toMatch(/press-start-2p.*\.ttf$/)
  const precacheFontPaths = Object.entries(onlineCaches)
    .filter(([name]) => name !== 'icon-font-assets-v1')
    .flatMap(([, requestPaths]) => requestPaths)
    .filter((requestPath) => requestPath.endsWith('.ttf'))
  expect(precacheFontPaths).toEqual([])

  await reloadFromStoppedServerOffline(page, context, () => staticServer.close(), { browserName })
  const offlinePage = page
  await expect(offlinePage.getByRole('status')).toContainText('Restored recovery snapshot')
  await openWorkbenchSheet(offlinePage, 'Source')
  await offlinePage.getByRole('tab', { name: 'Text', exact: true }).click()
  const fontSelect = offlinePage.getByRole('combobox', { name: 'Font' })
  await openWorkbenchSheet(offlinePage, 'Source')
  await expect(fontSelect.locator('option[value="press-start-2p"]')).toContainText('Cached')
  await expect(fontSelect.locator('option[value="abeezee"]')).toContainText('Unavailable offline')

  await offlinePage.getByRole('textbox', { name: 'Text' }).fill('ICON43')
  await expect(offlinePage.getByText('Coverage complete · 6 grapheme clusters · font cached offline')).toBeVisible()
  await offlinePage.getByRole('button', { name: 'Update Text' }).click()
  await expect(offlinePage.getByLabel('Current source')).toContainText('ICON43')

  const downloadPromise = offlinePage.waitForEvent('download')
  await compileEnabledTargets(offlinePage)
  const entries = unzipSync(await downloadBytes(await downloadPromise))
  const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json'])) as {
    status: string
    project: { text?: { intent: { text: string; font: { id: string } } } }
    resolvedScopes: Array<{ target: string }>
  }
  expect(report.status).toBe('passed')
  expect(report.project.text?.intent).toMatchObject({ text: 'ICON43', font: { id: 'press-start-2p' } })
  expect([...new Set(report.resolvedScopes.map(({ target }) => target))]).toEqual(['android', 'ios', 'web'])
})
