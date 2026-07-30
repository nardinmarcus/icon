import { createHash } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Download, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const

test.beforeEach(async ({ page }) => {
  await page.route('https://api.iconify.design/**', (route) => route.abort('blockedbyclient'))
})

async function downloadBytes(download: Download): Promise<Buffer> {
  const stream = await download.createReadStream()
  if (!stream) throw new Error('Download stream is unavailable.')
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

async function selectOrbitSample(page: Page): Promise<void> {
  await page.getByRole('tab', { name: 'Examples' }).click()
  const orbit = page.getByRole('radio', { name: /^Orbit / })
  await page.locator('label').filter({ has: orbit }).click()
  await expect(orbit).toBeChecked()
}

type ReviewedEntry = Readonly<{
  artifactIdentity: string
  archivePath: string
  mediaType: string
  byteLength: number
  sha256: string
}>

async function reviewedEntries(page: Page): Promise<readonly ReviewedEntry[]> {
  return page.locator('[data-download-entry]').evaluateAll((nodes) => nodes.map((node) => {
    const element = node as HTMLElement
    return {
      artifactIdentity: element.dataset.artifactIdentity ?? '',
      archivePath: element.dataset.archivePath ?? '',
      mediaType: element.dataset.mediaType ?? '',
      byteLength: Number(element.dataset.byteLength),
      sha256: element.dataset.sha256 ?? '',
    }
  }))
}

test('reviews one immutable Manifest attempt and delivers those exact bytes with canonical Doctor', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await selectOrbitSample(page)
  await page.getByRole('group', { name: 'Effect' }).getByText('Drop Shadow', { exact: true }).click()

  let observedDownloads = 0
  page.on('download', () => { observedDownloads += 1 })
  await page.getByRole('button', { name: 'Download ZIP' }).click()

  const review = page.getByRole('dialog', { name: 'Download Review' })
  await expect(review).toBeVisible()
  await expect(review.locator('[data-review-phase]')).toHaveAttribute('data-review-phase', 'reviewing')
  await expect(page.getByRole('button', { name: /^Review warning:/ })).toHaveCount(1)
  expect(observedDownloads).toBe(0)

  const attemptId = await review.getAttribute('data-attempt-id')
  const manifestIdentity = await review.getAttribute('data-manifest-identity')
  const manifestRevision = Number(await review.getAttribute('data-manifest-revision'))
  const beforeDownload = await reviewedEntries(page)
  expect(attemptId).toMatch(/^delivery-attempt-/)
  expect(manifestIdentity).toMatch(/^sha256-[a-f0-9]{64}$/)
  expect(manifestRevision).toBeGreaterThan(0)
  expect(beforeDownload.length).toBeGreaterThan(0)
  expect(new Set(beforeDownload.map(({ archivePath }) => archivePath)).size).toBe(beforeDownload.length)
  expect(beforeDownload.every(({ archivePath, mediaType, byteLength, sha256, artifactIdentity }) => (
    archivePath.length > 0
    && mediaType.length > 0
    && byteLength > 0
    && /^[a-f0-9]{64}$/.test(sha256)
    && artifactIdentity.length > 0
  ))).toBe(true)

  const firstEntry = review.locator('[data-download-entry]').first()
  await firstEntry.click()
  const details = review.getByRole('region', { name: 'Selected Manifest entry' })
  await expect(details).toContainText(beforeDownload[0].archivePath)
  await expect(details).toContainText(beforeDownload[0].mediaType)
  await expect(details).toContainText(String(beforeDownload[0].byteLength))
  await expect(details).toContainText(beforeDownload[0].sha256)
  await expect(review.locator('[data-doctor-envelope]')).toHaveCount(0)
  await expect(review.locator('a[download], [data-download-entry][download]')).toHaveCount(0)

  const axe = await new AxeBuilder({ page })
    .include('[role="dialog"]')
    .withTags([...WCAG_TAGS])
    .analyze()
  expect(axe.violations, JSON.stringify(axe.violations, null, 2)).toEqual([])

  await page.setViewportSize({ width: 390, height: 844 })
  const reviewingBounds = await review.boundingBox()
  expect(reviewingBounds?.x ?? -1).toBeGreaterThanOrEqual(0)
  expect((reviewingBounds?.x ?? 0) + (reviewingBounds?.width ?? 0)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: /^Review warning:/ }).click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Continue & Download' }).click()
  const bytes = await downloadBytes(await downloadPromise)
  await expect(review.locator('[data-review-phase]')).toHaveAttribute('data-review-phase', 'complete')
  await expect(review.locator('[data-doctor-envelope]')).toContainText('icon-doctor.json')
  expect(observedDownloads).toBe(1)
  expect(await reviewedEntries(page)).toEqual(beforeDownload)

  const archive = unzipSync(bytes)
  const archivePaths = Object.keys(archive).sort()
  expect(archivePaths).toEqual([...beforeDownload.map(({ archivePath }) => archivePath), 'icon-doctor.json'].sort())
  for (const entry of beforeDownload) {
    const delivered = archive[entry.archivePath]
    expect(delivered, entry.archivePath).toBeDefined()
    expect(delivered.byteLength, entry.archivePath).toBe(entry.byteLength)
    expect(createHash('sha256').update(delivered).digest('hex'), entry.archivePath).toBe(entry.sha256)
  }

  const report = JSON.parse(new TextDecoder().decode(archive['icon-doctor.json'])) as {
    deliveryManifest: {
      attemptId: string
      revision: number
      identity: string
      isFinal: boolean
      targets: readonly { target: string; status: string }[]
      entries: readonly {
        target: string
        artifactIdentity: string
        path: string
        mediaType: string
        byteLength: number
        sha256: string
      }[]
    }
  }
  expect(report.deliveryManifest).toMatchObject({
    attemptId,
    revision: manifestRevision,
    identity: manifestIdentity,
    isFinal: true,
  })
  expect(report.deliveryManifest.targets.every(({ status }) => status === 'ready')).toBe(true)
  expect(report.deliveryManifest.entries.map((entry) => ({
    artifactIdentity: entry.artifactIdentity,
    archivePath: entry.target === 'export' ? entry.path : `${entry.target}/${entry.path}`,
    mediaType: entry.mediaType,
    byteLength: entry.byteLength,
    sha256: entry.sha256,
  }))).toEqual(beforeDownload)

  await page.getByRole('combobox', { name: 'Display Locale' }).selectOption('zh-CN')
  await expect(page.getByRole('dialog', { name: '下载复核' })).toBeVisible()
  expect(await reviewedEntries(page)).toEqual(beforeDownload)

  const bounds = await page.getByRole('dialog', { name: '下载复核' }).boundingBox()
  expect(bounds?.x ?? -1).toBeGreaterThanOrEqual(0)
  expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(390)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)

  const chineseReview = page.getByRole('dialog', { name: '下载复核' })
  await chineseReview.locator('[data-download-entry]').first().focus()
  await page.keyboard.press('End')
  await expect(chineseReview.locator('[data-doctor-envelope]')).toBeFocused()
  await page.keyboard.press('Home')
  await expect(chineseReview.locator('[data-review-tree-item]').first()).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(chineseReview.locator('[data-download-entry]').first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: '下载复核' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '下载 ZIP' })).toBeFocused()
})
