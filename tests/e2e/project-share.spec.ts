import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Download, type Page } from '@playwright/test'
import path from 'node:path'
import { waitForControlledServiceWorker } from './helpers/service-worker-readiness'

test.use({ serviceWorkers: 'allow' }) // exercises the offline service worker

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const
const fixture = path.join(process.cwd(), 'tests/e2e/fixtures/path-only.svg')

type ShareRecord = Readonly<{
  canShareKeys: readonly string[]
  shareKeys: readonly string[]
  filename: string
  mediaType: string
  bytes: readonly number[]
  sameFile: boolean
  shareCalls: number
}>

async function downloadBytes(download: Download): Promise<Buffer> {
  const stream = await download.createReadStream()
  if (!stream) throw new Error('Download stream is unavailable.')
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

async function openFileMenu(page: Page): Promise<void> {
  const menu = page.locator('details').filter({ has: page.getByText('File', { exact: true }) })
  if (!(await menu.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await menu.locator('summary').click()
  }
}

async function installShareStub(page: Page, outcome: 'shared' | 'unavailable' | 'failed'): Promise<void> {
  await page.addInitScript((stubOutcome) => {
    let checkedFile: File | undefined
    const record = {
      canShareKeys: [] as string[],
      shareKeys: [] as string[],
      filename: '',
      mediaType: '',
      bytes: [] as number[],
      sameFile: false,
      shareCalls: 0,
    }
    Object.defineProperty(window, '__ICON_PROJECT_SHARE_RECORD__', { value: record })
    Object.defineProperty(Navigator.prototype, 'canShare', {
      configurable: true,
      value(data?: ShareData) {
        record.canShareKeys = Object.keys(data ?? {}).sort()
        checkedFile = data?.files?.[0]
        return stubOutcome !== 'unavailable'
      },
    })
    Object.defineProperty(Navigator.prototype, 'share', {
      configurable: true,
      async value(data?: ShareData) {
        record.shareCalls += 1
        record.shareKeys = Object.keys(data ?? {}).sort()
        const file = data?.files?.[0]
        if (!file) throw new Error('Project Share did not provide a file.')
        record.sameFile = file === checkedFile
        record.filename = file.name
        record.mediaType = file.type
        record.bytes = [...new Uint8Array(await file.arrayBuffer())]
        if (stubOutcome === 'failed') {
          throw new DOMException('The document is not active.', 'InvalidStateError')
        }
      },
    })
  }, outcome)
}

async function shareRecord(page: Page): Promise<ShareRecord> {
  return page.evaluate(() => (
    window as unknown as { __ICON_PROJECT_SHARE_RECORD__: ShareRecord }
  ).__ICON_PROJECT_SHARE_RECORD__)
}

test.beforeEach(async ({ page }) => {
  await page.route('https://api.iconify.design/**', (route) => route.abort('blockedbyclient'))
})

test('shares only the exact canonical Save file without a second download', async ({ page }) => {
  await installShareStub(page, 'shared')
  await page.goto('/')
  await page.getByLabel('Choose source image').setInputFiles(fixture)
  await openFileMenu(page)
  const saveButton = page.getByRole('button', { name: 'Save Project' })
  await expect(saveButton).toBeEnabled()

  const savePromise = page.waitForEvent('download')
  await saveButton.click()
  const saved = await savePromise
  const savedBytes = await downloadBytes(saved)
  expect(saved.suggestedFilename()).toBe('path-only.icon-project')

  let laterDownloads = 0
  page.on('download', () => { laterDownloads += 1 })
  const shareButton = page.getByRole('button', { name: 'Share Project' })
  await expect(shareButton).toBeEnabled()
  await shareButton.click()
  await expect(page.getByRole('status')).toContainText('Project shared · exact project file handed to the system')

  const record = await shareRecord(page)
  expect(record).toMatchObject({
    canShareKeys: ['files'],
    shareKeys: ['files'],
    filename: 'path-only.icon-project',
    mediaType: 'application/vnd.icon-project+zip',
    sameFile: true,
    shareCalls: 1,
  })
  expect(Buffer.from(record.bytes)).toEqual(savedBytes)
  expect(laterDownloads).toBe(0)
})

test('falls back offline to one canonical local download when file sharing is unavailable', async ({ context, page }) => {
  // The offline-share journey is load-sensitive end to end (gate pre-verification
  // exceeded the default 30s timeout while 'Share Project' awaited import
  // completion); give the whole journey headroom.
  test.slow()
  await installShareStub(page, 'unavailable')
  await page.goto('/')
  // The offline flip can land before the service worker controls the page; an
  // uncontrolled import then cannot reach the precached geometry renderer and
  // fails honestly offline ('Canonical SVG path geometry is unavailable.').
  // Establish worker control first so the offline share exercises the real
  // offline contract instead of that race.
  await waitForControlledServiceWorker(page)
  await page.getByLabel('Choose source image').setInputFiles(fixture)
  await openFileMenu(page)
  await context.setOffline(true)

  // The import flips !project/busy transiently and the offline flip can land
  // mid-import under full-suite load; anchor on the control's enabled state
  // instead of relying on click actionability alone.
  const shareButton = page.getByRole('button', { name: 'Share Project' })
  await expect(shareButton).toBeEnabled({ timeout: 30_000 })
  const downloadPromise = page.waitForEvent('download')
  await shareButton.click()
  const fallback = await downloadPromise

  expect(fallback.suggestedFilename()).toBe('path-only.icon-project')
  const fallbackBytes = await downloadBytes(fallback)
  expect(fallbackBytes.byteLength).toBeGreaterThan(0)
  await expect(page.getByRole('status')).toContainText('File sharing unavailable · saved path-only.icon-project instead')
  expect(await shareRecord(page)).toMatchObject({
    canShareKeys: ['files'],
    shareCalls: 0,
  })

  await context.setOffline(false)
  await page.getByLabel('Open Project').setInputFiles({
    name: 'path-only.icon-project',
    mimeType: 'application/vnd.icon-project+zip',
    buffer: fallbackBytes,
  })
  await expect(page.getByRole('status')).toContainText('Opened path-only.icon-project · ready to export')
  await expect(page.getByLabel('Rendered icon preview')).toBeVisible()
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`keeps a failed share keyboard-accessible and Save-focused at 360px in ${colorScheme} reduced motion`, async ({ page }) => {
    await installShareStub(page, 'failed')
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 360, height: 640 })
    await page.goto('/')
    await page.getByLabel('Choose source image').setInputFiles(fixture)
    await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')
    await openFileMenu(page)

    let downloads = 0
    page.on('download', () => { downloads += 1 })
    const share = page.getByRole('button', { name: 'Share Project' })
    await expect(share).toBeEnabled()
    await share.focus()
    await expect(share).toBeFocused()
    await share.press('Enter')

    await expect(page.getByRole('alert')).toContainText('Project share failed.')
    await expect(page.getByRole('status')).toContainText('Project share stopped · project unchanged')
    await expect(page.getByRole('button', { name: 'Save Project' })).toBeFocused()
    expect(downloads).toBe(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
    const axe = await new AxeBuilder({ page }).withTags([...WCAG_TAGS]).analyze()
    expect(axe.violations, JSON.stringify(axe.violations, null, 2)).toEqual([])
  })
}
