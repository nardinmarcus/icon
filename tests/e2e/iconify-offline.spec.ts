import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { expect, test, type Browser, type Page, type Route } from '@playwright/test'
import { unzipSync } from 'fflate'

const fixedTime = new Date('2026-07-28T00:00:00.000Z')
const fixture = (name: string) => JSON.parse(readFileSync(
  new URL(`../../fixtures/source-icons/iconify/${name}`, import.meta.url),
  'utf8',
)) as Record<string, unknown>
const homeSearch = fixture('search-home.v1.json')
const brandSearch = fixture('search-github-brands.v1.json')
const homeIcon = fixture('mdi-home.v1.json')
const brandIcon = fixture('simple-icons-github.v1.json')

type RequestEvidence = Readonly<{
  method: string
  url: string
  postData: string | null
  authorization?: string
  cookie?: string
}>

type SourceEvidence = Readonly<{
  projectBytes: Buffer
  zipBytes: Buffer
  sourceSha256: string
  requestEvidence: readonly RequestEvidence[]
  provider: 'iconify'
  collectionId: string
  iconId: string
  brand: boolean
}>

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

const expectedHashes = {
  chromium: {
    genericSource: '545242382a0155c18603893d3de2f18ab3027331b5eeb279e2feebfb2db855ab',
    genericProject: 'a7eba188183ba8fde69354ed5b74f5fdf989ab2ea885f26414d06967bebf5a78',
    genericZip: '72077229fd20650beae2458f95d39c4d432cb2d3cf695d6d254c4603c8741fca',
    brandSource: 'a140fae9dcb34f1737c60022cf8faefc6558a46ae777b724e30b625b6b041d05',
    brandProject: '7127d3cc647f432d666f3693939f65e25400b521a12aa1adfd4eb91bacbb8cca',
    brandZip: '27819deff2d60027f01de86eac5ea959c2490a1a5daf51231aa7c301ecb350c4',
  },
  firefox: {
    genericSource: '545242382a0155c18603893d3de2f18ab3027331b5eeb279e2feebfb2db855ab',
    genericProject: 'a7eba188183ba8fde69354ed5b74f5fdf989ab2ea885f26414d06967bebf5a78',
    genericZip: '72077229fd20650beae2458f95d39c4d432cb2d3cf695d6d254c4603c8741fca',
    brandSource: 'a140fae9dcb34f1737c60022cf8faefc6558a46ae777b724e30b625b6b041d05',
    brandProject: '920b1be4922d49ae86139f71261d35c925f34d9bd165325ea9f8a66e8614b1ed',
    brandZip: '631f5655da314a5ab72ad2e57cc233e965f0b50baf77095fab7de70a552e4d91',
  },
  webkit: {
    genericSource: '545242382a0155c18603893d3de2f18ab3027331b5eeb279e2feebfb2db855ab',
    genericProject: '91c3b0ce06159df1b6108918be46904fc731757959fd3db540d24cce0643a90c',
    genericZip: 'a135ba6471073d2ce96d78dd844dfe50ac99fd048e64b1fc4dc92be311b35243',
    brandSource: 'a140fae9dcb34f1737c60022cf8faefc6558a46ae777b724e30b625b6b041d05',
    brandProject: 'fa1d89c8f08a2a47ea7c19406bb0871bc9cdf254827c1ffdada628835d5c3dac',
    brandZip: 'a11e0e4b49c58ec536098b3acb679bc748a4f11fc4fac834b315c64fb06a2a33',
  },
} as const

type StaticTestServer = Readonly<{
  origin: string
  close: () => Promise<void>
}>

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
        'Connection': 'close',
        'Content-Length': bytes.byteLength,
        'Content-Type': mediaTypes[path.extname(normalized)] ?? 'application/octet-stream',
        'Content-Security-Policy': "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' https://api.iconify.design; worker-src 'self'; manifest-src 'self'; media-src 'none'",
        ...(normalized === 'sw.js' ? { 'Service-Worker-Allowed': '/' } : {}),
      })
      response.end(bytes)
    } catch {
      response.writeHead(404, { 'Connection': 'close' }).end()
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address() as AddressInfo
  let closed = false
  return Object.freeze({
    origin: `http://127.0.0.1:${address.port}`,
    async close() {
      if (closed) return
      closed = true
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve())
        server.closeAllConnections()
      })
    },
  })
}

async function downloadBytes(download: import('@playwright/test').Download): Promise<Buffer> {
  const stream = await download.createReadStream()
  if (!stream) throw new Error('Download stream is unavailable.')
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

async function clickProjectAction(page: Page, name: 'Save Project'): Promise<void> {
  const menu = page.locator('details').filter({ has: page.getByText('File', { exact: true }) })
  if (!(await menu.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await menu.locator('summary').click()
  }
  await page.getByRole('button', { name }).click()
}

async function saveProject(page: Page): Promise<Buffer> {
  const download = page.waitForEvent('download')
  await clickProjectAction(page, 'Save Project')
  const bytes = await downloadBytes(await download)
  const menu = page.locator('details').filter({ has: page.getByText('File', { exact: true }) })
  if (await menu.evaluate((element) => (element as HTMLDetailsElement).open)) {
    await menu.locator('summary').click()
  }
  return bytes
}

async function exportZip(page: Page): Promise<Buffer> {
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download ZIP' }).click()
  return downloadBytes(await download)
}

async function openDoctorDetails(page: Page): Promise<void> {
  const disclosure = page.getByRole('button', { name: 'Show details' })
  if (await disclosure.count()) await disclosure.click()
}

async function waitForControlledOfflineShell(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_resolve, reject) => {
        window.setTimeout(() => reject(new Error('Service Worker registration timed out.')), 10_000)
      }),
    ])
  })
  if (!await page.evaluate(() => Boolean(navigator.serviceWorker.controller))) {
    await page.reload({ waitUntil: 'domcontentloaded' })
  }
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
}

async function fulfillIconify(
  route: Route,
  mode: 'generic' | 'brand',
  evidence: RequestEvidence[],
): Promise<void> {
  const request = route.request()
  const url = new URL(request.url())
  evidence.push({
    method: request.method(),
    url: request.url(),
    postData: request.postData(),
    ...(request.headers().authorization ? { authorization: request.headers().authorization } : {}),
    ...(request.headers().cookie ? { cookie: request.headers().cookie } : {}),
  })
  let body: Record<string, unknown>
  if (url.pathname === '/search') {
    body = structuredClone(mode === 'generic' ? homeSearch : brandSearch)
    body.limit = Number(url.searchParams.get('limit'))
    body.request = Object.fromEntries(url.searchParams.entries())
  } else if (mode === 'generic' && url.pathname === '/mdi.json') {
    body = homeIcon
  } else if (mode === 'brand' && url.pathname === '/simple-icons.json') {
    body = brandIcon
  } else {
    await route.abort('failed')
    return
  }
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify(body),
  })
}

function inspectClosedZip(bytes: Buffer, expectedBrand: boolean): void {
  const entries = unzipSync(bytes)
  expect(entries['SOURCE-LICENSES.txt']).toBeDefined()
  expect(entries['icon-doctor.json']).toBeDefined()
  expect(Object.keys(entries).some((path) => path.startsWith('android/'))).toBe(true)
  expect(Object.keys(entries).some((path) => path.startsWith('ios/'))).toBe(true)
  expect(Object.keys(entries).some((path) => path.startsWith('web/'))).toBe(true)
  const licenses = new TextDecoder().decode(entries['SOURCE-LICENSES.txt'])
  expect(licenses).toContain('Provider: iconify')
  expect(licenses).toContain(`Brand: ${expectedBrand ? 'Yes' : 'No'}`)
  expect(licenses).toContain(`Attribution: ${expectedBrand
    ? 'Simple Icons by Simple Icons Collaborators'
    : 'Material Design Icons by Pictogrammers'}`)
  const doctor = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json'])) as {
    status: string
    project: { catalog: { intent: { provider: string }; provenance: { brand: boolean } } }
  }
  expect(doctor).toMatchObject({
    status: 'passed',
    project: { catalog: { intent: { provider: 'iconify' }, provenance: { brand: expectedBrand } } },
  })
}

async function selectAndProveRecovery(
  browser: Browser,
  mode: 'generic' | 'brand',
): Promise<SourceEvidence> {
  const staticServer = await startStaticTestServer()
  const context = await browser.newContext({ baseURL: staticServer.origin })
  const page = await context.newPage()
  const requests: RequestEvidence[] = []
  await page.clock.setFixedTime(fixedTime)
  await page.route('https://api.iconify.design/**', (route) => fulfillIconify(route, mode, requests))
  try {
    await page.goto('/')
    const search = page.getByRole('searchbox', { name: 'Search icons' })
    if (mode === 'brand') {
      await page.locator('label').filter({ has: page.getByRole('radio', { name: 'Brands' }) }).click()
      await search.fill('  GITHUB   ')
    } else {
      await search.fill('  HOME   ')
    }
    const result = page.getByLabel('Icon results').getByRole('button', {
      name: mode === 'brand'
        ? 'Github iconify · Simple Icons · default CC0-1.0 · Brand Simple Icons by Simple Icons Collaborators'
        : 'Home iconify · Material Design Icons · default Apache-2.0 Material Design Icons by Pictogrammers',
      exact: true,
    })
    await expect(result).toBeVisible()
    await expect(result).toBeEnabled()
    await result.click()
    await expect(page.getByRole('group', { name: 'Current source' })).toContainText(
      mode === 'brand' ? 'Simple Icons · default · CC0-1.0 · Brand' : 'Material Design Icons · default · Apache-2.0',
    )
    await expect(page.getByText('Provider · iconify')).toBeVisible()
    await expect(page.getByRole('group', { name: 'Selected icon controls' }).getByText(mode === 'brand'
      ? 'Simple Icons by Simple Icons Collaborators'
      : 'Material Design Icons by Pictogrammers')).toBeVisible()
    if (mode === 'brand') {
      await expect(page.getByText('Brand identity · selection does not grant trademark rights.')).toBeVisible()
    }
    await expect(page.getByRole('status')).toContainText('Recovery snapshot saved')
    const projectBytes = await saveProject(page)
    const zipBytes = await exportZip(page)
    inspectClosedZip(zipBytes, mode === 'brand')

    const project = JSON.parse(
      new TextDecoder().decode(unzipSync(projectBytes)['project.json']),
    ) as {
      source: {
        sha256: string
        intent: { provider: 'iconify'; collectionId: string; iconId: string; variant: string }
        provenance: { normalizedAssetSha256: string; brand: boolean; registryId: string; resolverId: string }
        canonicalAsset: { asset: { sha256: string } }
      }
    }
    expect(project.source).toMatchObject({
      intent: {
        provider: 'iconify',
        collectionId: mode === 'brand' ? 'simple-icons' : 'mdi',
        iconId: mode === 'brand' ? 'github' : 'home',
        variant: 'default',
      },
      provenance: {
        brand: mode === 'brand',
        registryId: 'iconify-public-api',
        resolverId: 'iconify-json-safe-svg',
      },
    })
    expect(project.source.sha256).toBe(project.source.canonicalAsset.asset.sha256)
    expect(project.source.sha256).toBe(project.source.provenance.normalizedAssetSha256)

    const searchRequest = requests.find(({ url }) => new URL(url).pathname === '/search')
    expect(searchRequest).toBeDefined()
    const searchUrl = new URL(searchRequest?.url ?? '')
    expect([...searchUrl.searchParams.entries()]).toEqual(mode === 'brand'
      ? [['query', 'github'], ['limit', '201'], ['category', 'Logos']]
      : [['query', 'home'], ['limit', '201']])
    expect(searchRequest).toMatchObject({ method: 'GET', postData: null })
    expect(searchRequest).not.toHaveProperty('authorization')
    expect(searchRequest).not.toHaveProperty('cookie')
    expect(requests).toHaveLength(2)
    const iconRequest = requests.find(({ url }) => new URL(url).pathname !== '/search')
    expect(iconRequest).toBeDefined()
    const iconUrl = new URL(iconRequest?.url ?? '')
    expect(iconUrl.origin).toBe('https://api.iconify.design')
    expect(iconUrl.pathname).toBe(mode === 'brand' ? '/simple-icons.json' : '/mdi.json')
    expect([...iconUrl.searchParams.entries()]).toEqual([['icons', mode === 'brand' ? 'github' : 'home']])
    for (const request of requests) {
      expect(request).toMatchObject({ method: 'GET', postData: null })
      expect(request).not.toHaveProperty('authorization')
      expect(request).not.toHaveProperty('cookie')
    }
    expect(requests.map(({ url }) => url).join('\n')).not.toMatch(/project|recovery|recipe|diagnostic|export|source\.svg/i)

    await waitForControlledOfflineShell(page)
    const requestCount = requests.length
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false })
    })
    await staticServer.close()
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('region', { name: 'Network status' })).toContainText('Offline')
    await expect(page.getByRole('status')).toContainText('Restored recovery snapshot')
    await expect(page.getByRole('group', { name: 'Current source' })).toContainText(
      mode === 'brand' ? 'Simple Icons · default · CC0-1.0 · Brand' : 'Material Design Icons · default · Apache-2.0',
    )
    await expect(page.getByLabel('Rendered icon preview')).toBeVisible()
    expect(requests).toHaveLength(requestCount)
    expect(await saveProject(page)).toEqual(projectBytes)
    await openDoctorDetails(page)
    await expect(page.getByText(new RegExp(`Source · Catalog iconify · .* · ${mode === 'brand' ? 'github' : 'home'} ·`))).toBeVisible()
    expect(await exportZip(page)).toEqual(zipBytes)

    return {
      projectBytes,
      zipBytes,
      sourceSha256: project.source.sha256,
      requestEvidence: requests,
      provider: 'iconify',
      collectionId: mode === 'brand' ? 'simple-icons' : 'mdi',
      iconId: mode === 'brand' ? 'github' : 'home',
      brand: mode === 'brand',
    }
  } finally {
    await staticServer.close()
    await context.close()
  }
}

async function proveFreshOfflineOpen(browser: Browser, evidence: readonly SourceEvidence[]): Promise<void> {
  const staticServer = await startStaticTestServer()
  const context = await browser.newContext({ baseURL: staticServer.origin })
  const page = await context.newPage()
  let iconifyRequestCount = 0
  await page.clock.setFixedTime(fixedTime)
  await page.route('https://**', (route) => {
    if (new URL(route.request().url()).origin === 'https://api.iconify.design') iconifyRequestCount += 1
    return route.abort('internetdisconnected')
  })
  try {
    await page.goto('/')
    await waitForControlledOfflineShell(page)
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false })
    })
    await staticServer.close()
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('region', { name: 'Network status' })).toContainText('Offline')
    for (const source of evidence) {
      await page.getByLabel('Open Project').setInputFiles({
        name: `${source.iconId}.icon-project`,
        mimeType: 'application/vnd.icon-project+zip',
        buffer: source.projectBytes,
      })
      await expect(page.getByRole('group', { name: 'Current source' })).toContainText(source.iconId === 'github' ? 'Simple Icons' : 'Material Design Icons')
      await expect(page.getByLabel('Rendered icon preview')).toBeVisible()
      await openDoctorDetails(page)
      await expect(page.getByText(new RegExp(`Source · Catalog iconify · .* · ${source.iconId} ·`))).toBeVisible()
      expect(await saveProject(page)).toEqual(source.projectBytes)
      expect(await exportZip(page)).toEqual(source.zipBytes)
    }
    expect(iconifyRequestCount).toBe(0)
  } finally {
    await staticServer.close()
    await context.close()
  }
}

test('keeps generic and Brand Iconify selections byte-stable through offline recovery, fresh Open, Doctor, and atomic Download', async ({ browser, browserName }) => {
  test.setTimeout(240_000)
  const generic = await selectAndProveRecovery(browser, 'generic')
  const brand = await selectAndProveRecovery(browser, 'brand')
  await proveFreshOfflineOpen(browser, [generic, brand])
  expect({
    genericSource: generic.sourceSha256,
    genericProject: sha256(generic.projectBytes),
    genericZip: sha256(generic.zipBytes),
    brandSource: brand.sourceSha256,
    brandProject: sha256(brand.projectBytes),
    brandZip: sha256(brand.zipBytes),
  }).toEqual(expectedHashes[browserName])
})
