import { createHash } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const

test.beforeEach(async ({ page }) => {
  await page.route('https://api.iconify.design/**', (route) => route.abort('blockedbyclient'))
  await page.addInitScript(() => {
    const created: string[] = []
    const revoked: string[] = []
    const createObjectURL = URL.createObjectURL.bind(URL)
    const revokeObjectURL = URL.revokeObjectURL.bind(URL)
    URL.createObjectURL = (object) => {
      const url = createObjectURL(object)
      created.push(url)
      return url
    }
    URL.revokeObjectURL = (url) => {
      revoked.push(url)
      revokeObjectURL(url)
    }
    Object.defineProperty(window, '__artifactUrlLog', {
      configurable: false,
      value: { created, revoked },
    })
  })
})

async function selectOrbitSample(page: Page): Promise<void> {
  await page.getByRole('tab', { name: 'Examples' }).click()
  const orbit = page.getByRole('radio', { name: /^Orbit / })
  await page.locator('label').filter({ has: orbit }).click()
  await expect(orbit).toBeChecked()
}

type DigestGateMode = 'hold' | 'reject'

async function installSourceExampleDigestGate(page: Page, mode: DigestGateMode): Promise<void> {
  await page.addInitScript(({ mode: gateMode }: { mode: DigestGateMode }) => {
    const nativeDigest = crypto.subtle.digest.bind(crypto.subtle)
    let matches = 0
    let released = gateMode !== 'hold'
    let releaseHold = () => {}
    const holdPromise = gateMode === 'hold'
      ? new Promise<void>((resolve) => {
        releaseHold = () => {
          released = true
          resolve()
        }
      })
      : Promise.resolve()
    Object.defineProperty(window, '__sourceExampleDigestGate', {
      configurable: false,
      value: {
        get matches() { return matches },
        get released() { return released },
        release() { releaseHold() },
      },
    })
    Object.defineProperty(crypto.subtle, 'digest', {
      configurable: true,
      value: async (algorithm: AlgorithmIdentifier, data: BufferSource): Promise<ArrayBuffer> => {
        const bytes = data instanceof ArrayBuffer
          ? new Uint8Array(data)
          : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
        const algorithmName = typeof algorithm === 'string' ? algorithm : algorithm.name
        const text = new TextDecoder().decode(bytes)
        const isSourceExampleFixture = algorithmName.toUpperCase() === 'SHA-256'
          && text.startsWith('{"checkedAt":')
          && text.includes('"fixtureId":"source-examples"')
          && text.includes('"licenseNotice":')
          && text.includes('"samples":[')
        if (isSourceExampleFixture) {
          matches += 1
          if (gateMode === 'hold') await holdPromise
          if (gateMode === 'reject') throw new Error('Test source-examples fixture digest rejected.')
        }
        return nativeDigest(algorithm, data)
      },
    })
  }, { mode })
}

async function digestGateMatches(page: Page): Promise<number> {
  return page.evaluate(() => (
    (window as typeof window & {
      __sourceExampleDigestGate?: { matches: number }
    }).__sourceExampleDigestGate?.matches ?? 0
  ))
}

async function releaseSourceExampleDigestGate(page: Page): Promise<void> {
  await page.evaluate(() => {
    const gate = (window as typeof window & {
      __sourceExampleDigestGate?: { release: () => void }
    }).__sourceExampleDigestGate
    if (!gate) throw new Error('Source-example digest gate is not installed.')
    gate.release()
  })
}

async function establishOrbitRecovery(page: Page): Promise<void> {
  await page.goto('/')
  await selectOrbitSample(page)
  const gallery = page.getByRole('region', { name: 'Artifact Gallery' })
  await expect(gallery).toBeVisible()
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
  await expect(page.getByRole('status')).toContainText('Recovery snapshot saved')
}

async function expectReloadedAttemptPreparing(page: Page): Promise<ReturnType<Page['getByRole']>> {
  const gallery = page.getByRole('region', { name: 'Artifact Gallery' })
  await expect(gallery).toBeVisible()
  await expect(gallery).toHaveAttribute('data-attempt-id', /^delivery-attempt-/)
  await expect(gallery).toHaveAttribute('data-manifest-revision', /^\d+$/)
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'preparing')
  await expect(gallery).toHaveAttribute('data-doctor-state', 'pending')
  return gallery
}

test('inspects actual active-target bytes from one eager attempt with accessible responsive lifecycle', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await selectOrbitSample(page)

  const gallery = page.getByRole('region', { name: 'Artifact Gallery' })
  await expect(gallery).toBeVisible()
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
  await expect(gallery.locator('details')).not.toHaveAttribute('open', '')
  const options = gallery.locator('[role="option"]')
  await expect(options.first()).toBeHidden()
  const summary = gallery.locator('summary')
  const summaryTouchMetrics = await summary.evaluate((element) => ({
    height: element.getBoundingClientRect().height,
    touchAction: getComputedStyle(element).touchAction,
  }))
  expect(summaryTouchMetrics.height).toBeGreaterThanOrEqual(44)
  expect(summaryTouchMetrics.touchAction).toBe('manipulation')
  await summary.click()
  await expect(gallery.locator('details')).toHaveAttribute('open', '')
  await expect(options.first()).toBeVisible()
  const attemptId = await gallery.getAttribute('data-attempt-id')
  expect(attemptId).toMatch(/^delivery-attempt-/)
  await expect(gallery).toHaveAttribute('data-doctor-state', 'prepared')
  await expect(gallery).toHaveAttribute('data-doctor-attempt-id', attemptId ?? '')
  expect(await options.count()).toBeGreaterThan(1)
  const touchMetrics = await options.evaluateAll((elements) => elements.map((element, index) => {
    const rect = element.getBoundingClientRect()
    const nextRect = elements[index + 1]?.getBoundingClientRect()
    return {
      height: rect.height,
      gapAfter: nextRect ? nextRect.top - rect.bottom : undefined,
      touchAction: getComputedStyle(element).touchAction,
    }
  }))
  expect(touchMetrics.every(({ height }) => height >= 44)).toBe(true)
  expect(touchMetrics.slice(0, -1).every(({ gapAfter }) => (gapAfter ?? 0) >= 8)).toBe(true)
  expect(touchMetrics.every(({ touchAction }) => touchAction === 'manipulation')).toBe(true)

  const first = options.first()
  await expect(first).toHaveAttribute('aria-selected', 'true')
  const metadata = await first.evaluate((element) => {
    const item = element as HTMLElement
    return {
      identity: item.dataset.artifactIdentity ?? '',
      path: item.dataset.archivePath ?? '',
      mediaType: item.dataset.mediaType ?? '',
      byteLength: Number(item.dataset.byteLength),
      sha256: item.dataset.sha256 ?? '',
    }
  })
  expect(metadata.identity).not.toBe('')
  expect(metadata.path).not.toBe('')
  expect(metadata.mediaType.startsWith('image/')).toBe(true)
  expect(metadata.byteLength).toBeGreaterThan(0)
  expect(metadata.sha256).toMatch(/^[a-f0-9]{64}$/)

  const preview = gallery.getByRole('img', { name: new RegExp(metadata.path) })
  await expect(preview).toBeVisible()
  const previewUrl = await preview.getAttribute('src')
  expect(previewUrl).toMatch(/^blob:/)
  const previewBytes = await page.evaluate(async (url) => {
    if (!url) throw new Error('Artifact preview URL is missing.')
    return [...new Uint8Array(await (await fetch(url)).arrayBuffer())]
  }, previewUrl)
  expect(previewBytes).toHaveLength(metadata.byteLength)
  expect(createHash('sha256').update(Uint8Array.from(previewBytes)).digest('hex')).toBe(metadata.sha256)

  await first.focus()
  await page.keyboard.press('End')
  await expect(options.last()).toBeFocused()
  await expect(options.last()).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => page.evaluate((url) => {
    const log = (window as typeof window & {
      __artifactUrlLog: { revoked: string[] }
    }).__artifactUrlLog
    return url ? log.revoked.includes(url) : false
  }, previewUrl)).toBe(true)
  await page.keyboard.press('Home')
  await expect(options.first()).toBeFocused()
  await expect(options.first()).toHaveAttribute('aria-selected', 'true')

  const axe = await new AxeBuilder({ page })
    .include('[data-gallery-phase]')
    .withTags([...WCAG_TAGS])
    .analyze()
  expect(axe.violations, JSON.stringify(axe.violations, null, 2)).toEqual([])

  await page.getByRole('group', { name: 'Effect' }).getByText('Drop Shadow', { exact: true }).click()
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
  await page.getByRole('button', { name: 'Download ZIP' }).click()
  const cancellationReview = page.getByRole('dialog', { name: 'Download Review' })
  await cancellationReview.getByRole('button', { name: 'Confirm & Download' }).click()
  await expect(page.getByRole('button', { name: /^Review warning:/ })).toHaveCount(1)
  await page.getByRole('button', { name: 'Cancel Export' }).click()
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'cancelled')
  const prepareAgain = gallery.getByRole('button', { name: 'Prepare again' })
  const prepareAgainTouchMetrics = await prepareAgain.evaluate((element) => ({
    height: element.getBoundingClientRect().height,
    touchAction: getComputedStyle(element).touchAction,
  }))
  expect(prepareAgainTouchMetrics.height).toBeGreaterThanOrEqual(44)
  expect(prepareAgainTouchMetrics.touchAction).toBe('manipulation')
  await prepareAgain.click()
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
  const repreparedAttemptId = await gallery.getAttribute('data-attempt-id')
  expect(repreparedAttemptId).toMatch(/^delivery-attempt-/)
  expect(repreparedAttemptId).not.toBe(attemptId)

  await page.getByRole('combobox', { name: 'Display Locale' }).selectOption('zh-CN')
  await expect(page.getByRole('region', { name: '产物画廊' })).toBeVisible()
  await expect(page.getByText('选择仅用于检查，绝不会改变项目、配方、历史记录、保存字节或编译器输入。')).toBeVisible()
  await expect(page.getByText('来自本次交付编译尝试中当前目标的真实已完成文件。', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '产物画廊' })).toContainText('清单修订')
  expect(await page.getByRole('region', { name: '产物画廊' }).innerText()).not.toMatch(/\b(?:attempt|revision|pending|ready|failed)\b/i)

  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  const mobileGallery = page.getByRole('region', { name: '产物画廊' })
  await expect(mobileGallery).toBeVisible()
  const observed = { bounds: null as Awaited<ReturnType<typeof mobileGallery.boundingBox>> }
  await expect.poll(async () => {
    observed.bounds = await mobileGallery.boundingBox()
    return observed.bounds !== null
  }).toBe(true)
  if (!observed.bounds) throw new Error('Visible mobile Gallery did not expose a bounding box.')
  expect(observed.bounds.x).toBeGreaterThanOrEqual(0)
  expect(observed.bounds.x + observed.bounds.width).toBeLessThanOrEqual(390)

  await page.getByRole('button', { name: '下载 ZIP' }).click()
  const review = page.getByRole('dialog', { name: '下载复核' })
  await expect(review).toBeVisible()
  expect(await review.getAttribute('data-attempt-id')).toBe(repreparedAttemptId)
  await expect(review.getByRole('button', { name: '确认并下载' })).toBeVisible()
})

test('holds the real recovered Orbit prepare pending until the exact Chinese Doctor state is inspected', async ({ page }) => {
  test.setTimeout(120_000)
  await establishOrbitRecovery(page)
  await installSourceExampleDigestGate(page, 'hold')
  await page.reload()

  await expectReloadedAttemptPreparing(page)
  await expect.poll(() => digestGateMatches(page), { timeout: 30_000 }).toBeGreaterThan(0)
  await page.getByRole('combobox', { name: 'Display Locale' }).selectOption('zh-CN')
  const chineseGallery = page.getByRole('region', { name: '产物画廊' })
  await expect(chineseGallery).toHaveAttribute('data-gallery-phase', 'preparing')
  const details = chineseGallery.locator('details')
  await details.locator('summary').click()
  await expect(details).toHaveAttribute('open', '')
  await expect(chineseGallery.getByText('本次编译尝试的 Doctor 尚未就绪。', { exact: true })).toBeVisible()

  await releaseSourceExampleDigestGate(page)
  await expect(chineseGallery).toHaveAttribute('data-gallery-phase', 'prepared')
  await expect(chineseGallery).toHaveAttribute('data-doctor-state', 'prepared')
})

test('rejects the real recovered Orbit prepare through the source-examples digest and shows exact Chinese failure copy', async ({ page }) => {
  test.setTimeout(120_000)
  await establishOrbitRecovery(page)
  await installSourceExampleDigestGate(page, 'reject')
  await page.reload()

  const gallery = page.getByRole('region', { name: 'Artifact Gallery' })
  await expect(gallery).toBeVisible()
  await expect(gallery).toHaveAttribute('data-attempt-id', /^delivery-attempt-/)
  await expect(gallery).toHaveAttribute('data-manifest-revision', /^\d+$/)
  await expect.poll(() => digestGateMatches(page), { timeout: 30_000 }).toBeGreaterThan(0)
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'failed')
  await expect(gallery).toHaveAttribute('data-doctor-state', 'failed')

  await page.getByRole('combobox', { name: 'Display Locale' }).selectOption('zh-CN')
  const chineseGallery = page.getByRole('region', { name: '产物画廊' })
  await expect(chineseGallery.getByText('本次编译尝试已失败，无法下载。', { exact: true })).toBeVisible()
})
