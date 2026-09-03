import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Download, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { compileEnabledTargets } from './helpers/download-flow'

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

async function saveProject(page: Page, locale: 'en' | 'zh-CN'): Promise<Buffer> {
  const labels = locale === 'en'
    ? { menu: 'File', save: 'Save Project' }
    : { menu: '文件', save: '保存项目' }
  const details = page.locator('details').filter({ has: page.getByText(labels.menu, { exact: true }) })
  if (!(await details.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await details.locator('summary').click()
  }
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: labels.save }).click()
  const bytes = await downloadBytes(await downloadPromise)
  await expect(page.getByRole('status')).toContainText(locale === 'en' ? 'verified project round trip' : '项目往返验证通过')
  if (await details.evaluate((element) => (element as HTMLDetailsElement).open)) {
    await details.locator('summary').click()
  }
  return bytes
}

async function exportProject(page: Page, locale: 'en' | 'zh-CN'): Promise<Buffer> {
  const downloadPromise = page.waitForEvent('download')
  await compileEnabledTargets(page, locale)
  const bytes = await downloadBytes(await downloadPromise)
  await expect(page.getByText(locale === 'en' ? 'Last export passed' : '上次导出已通过')).toBeVisible()
  return bytes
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

function deliveryEntries(bytes: Buffer): Readonly<Record<string, readonly number[]>> {
  return Object.fromEntries(Object.entries(unzipSync(bytes))
    .filter(([entry]) => entry !== 'icon-doctor.json')
    .map(([entry, value]) => [entry, Array.from(value)]))
}

async function selectOrbitSample(page: Page, locale: 'en' | 'zh-CN' = 'en'): Promise<void> {
  const imageTab = page.getByRole('tab', { name: locale === 'zh-CN' ? '图像' : 'Image' })
  if (!(await imageTab.isVisible())) {
    await page.getByText(locale === 'zh-CN' ? '来源与设置' : 'Source and settings', { exact: true }).click()
  }
  await imageTab.click()
  await page.getByRole('button', { name: locale === 'zh-CN' ? '试用示例' : 'Try a sample' }).click()
  await expect(page.getByRole('group', { name: locale === 'zh-CN' ? '当前来源' : 'Current source' })).toContainText('Orbit')
}

test('Display Locale preserves one complete Source to Doctor delivery journey', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.clock.setFixedTime(new Date('2026-07-29T00:00:00.000Z'))
  await page.goto('/')

  const localeGroup = page.getByRole('group', { name: 'Display Locale' })
  await expect(localeGroup.getByRole('button', { name: 'EN' })).toHaveAttribute('aria-pressed', 'true')
  await selectOrbitSample(page)
  await expect(page.getByRole('status')).toContainText('Sample selected · Orbit · ready to export')
  await expect(page.getByRole('img', { name: 'Rendered icon preview' })).toBeVisible()
  await expect(page.getByRole('status')).toContainText('Recovery snapshot saved')
  const recoveryBeforeLocale = await recoverySnapshot(page)
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()

  const englishProject = await saveProject(page, 'en')
  const englishDelivery = await exportProject(page, 'en')
  await page.getByRole('region', { name: 'Icon Doctor' }).getByRole('button', { name: 'Show details' }).click()
  await expect(page.getByText('ios · ios.appicon.clear-system-derived')).toBeVisible()
  await expect(page.getByText('web · web.integration.partial-manifest')).toBeVisible()

  const chineseOption = page.getByRole('group', { name: 'Display Locale' }).getByRole('button', { name: '中文' })
  await chineseOption.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
  const chineseOptionAfter = page.getByRole('group', { name: '显示语言' }).getByRole('button', { name: '中文' })
  await expect(chineseOptionAfter).toBeFocused()
  await expect(chineseOptionAfter).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('slider', { name: '前景缩放', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '来源' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '前景' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '背景' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '目标' })).toBeVisible()
  await expect(page.getByRole('tab', { name: '图像' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('heading', { name: '实时预览' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Icon 医生' })).toBeVisible()
  await expect(page.getByText('Clear 外观由系统派生')).toBeVisible()
  const clearAppearanceIssue = page.locator('[data-doctor-issue="ios:ios.appicon.clear-system-derived"]')
  await expect(clearAppearanceIssue).toHaveAttribute('data-severity', 'info')
  await expect(clearAppearanceIssue).toContainText('info')
  await expect(page.getByText('Manifest 片段集成')).toBeVisible()
  const publicInformation = page.getByRole('contentinfo', { name: '公共信息' })
  await expect(publicInformation.getByRole('link', { name: '隐私' })).toHaveAttribute('href', '/privacy.html')
  await expect(publicInformation.getByRole('link', { name: '第三方声明' })).toHaveAttribute('href', '/notices.html')
  await expect(publicInformation.getByRole('link', { name: '规范来源' })).toHaveAttribute('href', '/sources.html')
  await expect(publicInformation.getByRole('link', { name: '集成帮助' })).toHaveAttribute('href', '/integration.html')
  await expect(page.getByRole('button', { name: '撤销' })).toBeDisabled()
  await page.waitForTimeout(850)
  expect(await recoverySnapshot(page)).toEqual(recoveryBeforeLocale)

  const chineseProject = await saveProject(page, 'zh-CN')
  const chineseDelivery = await exportProject(page, 'zh-CN')
  expect(chineseProject).toEqual(englishProject)
  expect(chineseDelivery).toEqual(englishDelivery)
  expect(deliveryEntries(chineseDelivery)).toEqual(deliveryEntries(englishDelivery))

  const englishProjectJson = new TextDecoder().decode(unzipSync(englishProject)['project.json'])
  expect(englishProjectJson).not.toContain('displayLocale')
  expect(englishProjectJson).not.toContain('zh-CN')
  const englishDoctorJson = new TextDecoder().decode(unzipSync(englishDelivery)['icon-doctor.json'])
  const chineseDoctorJson = new TextDecoder().decode(unzipSync(chineseDelivery)['icon-doctor.json'])
  expect(chineseDoctorJson).toBe(englishDoctorJson)
  const report = JSON.parse(chineseDoctorJson) as {
    project: unknown
    issues: readonly { ruleId: string; severity: string; title: string }[]
    artifacts: readonly { target: string; path: string; mediaType: string; sha256: string; sourceRuleIds: readonly string[] }[]
  }
  expect(report.issues).toEqual(expect.arrayContaining([
    expect.objectContaining({
      ruleId: 'ios.appicon.clear-system-derived',
      severity: 'info',
      title: 'Clear appearance is system-derived',
    }),
    expect.objectContaining({
      ruleId: 'web.integration.partial-manifest',
      title: 'Manifest fragment integration',
    }),
  ]))
  expect(report.artifacts.length).toBeGreaterThan(0)
  expect(report.artifacts.every((artifact) => (
    /^[\x20-\x7e]+$/.test(artifact.target)
    && /^[\x20-\x7e]+$/.test(artifact.path)
    && /^[\x20-\x7e]+$/.test(artifact.mediaType)
    && /^[a-f0-9]{64}$/.test(artifact.sha256)
    && artifact.sourceRuleIds.every((ruleId) => /^[\x20-\x7e]+$/.test(ruleId))
  ))).toBe(true)

  await page.reload()
  await expect(page.getByRole('group', { name: '显示语言' }).getByRole('button', { name: '中文' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('group', { name: '当前来源' })).toContainText('Orbit')
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
})

test('Display Locale stays keyboard and focus usable without compact overflow', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/')

  const locale = page.getByRole('group', { name: 'Display Locale' })
  const englishOption = locale.getByRole('button', { name: 'EN' })
  const chineseOption = locale.getByRole('button', { name: '中文' })
  for (const option of [englishOption, chineseOption]) {
    const bounds = await option.boundingBox()
    expect(bounds?.width ?? 0).toBeGreaterThanOrEqual(24)
    expect(bounds?.height ?? 0).toBeGreaterThanOrEqual(24)
  }
  await englishOption.focus()
  await page.keyboard.press('Tab')
  await expect(chineseOption).toBeFocused()
  const focusStyle = await chineseOption.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      outlineOffset: Number.parseFloat(style.outlineOffset),
      outlineWidth: Number.parseFloat(style.outlineWidth),
      outlineStyle: style.outlineStyle,
    }
  })
  expect(focusStyle.outlineStyle).not.toBe('none')
  expect(focusStyle.outlineWidth).toBeGreaterThanOrEqual(2)
  expect(focusStyle.outlineOffset).toBeGreaterThanOrEqual(2)

  await page.keyboard.press('Enter')
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
  const renamedChineseOption = page.getByRole('group', { name: '显示语言' }).getByRole('button', { name: '中文' })
  await expect(renamedChineseOption).toBeFocused()
  await expect(renamedChineseOption).toHaveAttribute('aria-pressed', 'true')
  const bannerMetrics = await page.getByRole('banner').evaluate((banner) => ({
    clientWidth: banner.clientWidth,
    scrollWidth: banner.scrollWidth,
  }))
  expect(bannerMetrics.scrollWidth).toBeLessThanOrEqual(bannerMetrics.clientWidth)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)

  await selectOrbitSample(page, 'zh-CN')
  await expect(page.getByRole('img', { name: '已渲染的图标预览' })).toBeVisible()
  const axe = await new AxeBuilder({ page }).withTags([...WCAG_TAGS]).analyze()
  expect(axe.violations, JSON.stringify(axe.violations, null, 2)).toEqual([])
})

test('Scenario Gallery stays bilingual, keyboard-operable, responsive, and preview-only', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 })
  await page.goto('/')
  await selectOrbitSample(page)
  await expect(page.getByRole('status')).toContainText('Recovery snapshot saved')

  const projectBefore = await saveProject(page, 'en')
  const recoveryBefore = await recoverySnapshot(page)
  const doctorBefore = await page.getByRole('region', { name: 'Icon Doctor' }).textContent()
  const gallery = page.getByRole('region', { name: 'Scenario Gallery' })
  await expect(gallery).toContainText('Separate from Artifact Gallery')
  await expect(gallery).toContainText('not compiled Artifacts, platform proof, device certification, or Download evidence')
  const selector = gallery.getByRole('radiogroup', { name: 'Governed preview scenarios' })
  const scenarios = selector.getByRole('radio')
  await expect(scenarios).toHaveCount(12)

  const favicon = selector.getByRole('radio', { name: 'Web · favicon · Preview only' })
  const appleTouch = selector.getByRole('radio', { name: 'Web · Apple Touch · Preview only' })
  const regularPwa = selector.getByRole('radio', { name: 'Web · regular PWA · Preview only' })
  const maskable = selector.getByRole('radio', { name: 'Web · maskable PWA · Preview only' })
  await favicon.click()
  const faviconBounds = await page.getByRole('img', { name: 'Rendered icon preview' }).boundingBox()
  await appleTouch.click()
  const appleTouchBounds = await page.getByRole('img', { name: 'Rendered icon preview' }).boundingBox()
  await regularPwa.click()
  const regularPwaBounds = await page.getByRole('img', { name: 'Rendered icon preview' }).boundingBox()
  expect(faviconBounds?.width ?? 0).toBeLessThan(appleTouchBounds?.width ?? 0)
  expect(appleTouchBounds?.width ?? 0).toBeLessThan(regularPwaBounds?.width ?? 0)
  await regularPwa.focus()
  await page.keyboard.press('End')
  await expect(maskable).toBeFocused()
  await expect(maskable).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('button', { name: 'Preview Web' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('group', { name: 'Web Maskable calibration guides' })).toBeVisible()
  await expect(gallery).toContainText('Fixture authority · web-pwa-icons-spec#spec.manifestFragment.icons.maskable')
  await expect(gallery).toContainText('192/512px · maskable · 80% safe zone')

  const maskableBounds = await maskable.boundingBox()
  expect(maskableBounds?.height ?? 0).toBeGreaterThanOrEqual(44)
  const focusStyle = await maskable.evaluate((element) => {
    const style = getComputedStyle(element)
    return { outlineStyle: style.outlineStyle, outlineWidth: Number.parseFloat(style.outlineWidth) }
  })
  expect(focusStyle.outlineStyle).not.toBe('none')
  expect(focusStyle.outlineWidth).toBeGreaterThanOrEqual(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)

  await page.waitForTimeout(850)
  expect(await recoverySnapshot(page)).toEqual(recoveryBefore)
  expect(await saveProject(page, 'en')).toEqual(projectBefore)
  expect(await page.getByRole('region', { name: 'Icon Doctor' }).textContent()).toBe(doctorBefore)
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()

  await page.getByRole('group', { name: 'Display Locale' }).getByRole('button', { name: '中文' }).click()
  const chineseGallery = page.getByRole('region', { name: '场景画廊' })
  await expect(chineseGallery).toContainText('它与产物画廊分离')
  await expect(chineseGallery.getByRole('radiogroup', { name: '受治理的预览场景' })).toBeVisible()
  await expect(chineseGallery.getByRole('radio', { name: 'Web · 可遮罩 PWA · 仅预览' }))
    .toHaveAttribute('aria-checked', 'true')
  await expect(chineseGallery).toContainText('192/512px · 可遮罩 · 80% 安全区')

  const axe = await new AxeBuilder({ page }).withTags([...WCAG_TAGS]).analyze()
  expect(axe.violations, JSON.stringify(axe.violations, null, 2)).toEqual([])
})
