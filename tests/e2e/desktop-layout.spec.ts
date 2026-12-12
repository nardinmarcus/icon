import { expect, test, type Locator, type Page } from '@playwright/test'

// #293: no clipped or overflowing Workbench surface at the reference desktop viewport.

async function overflowingDescendants(container: Locator): Promise<string[]> {
  return container.evaluate((root) => {
    const bounds = root.getBoundingClientRect()
    const found: string[] = []
    for (const element of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
      const rect = element.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      if (element.closest('[aria-hidden="true"]') || getComputedStyle(element).clipPath === 'inset(50%)') continue
      const { display, overflowX, overflowY, textOverflow } = getComputedStyle(element)
      const scrolls = (value: string) => value === 'auto' || value === 'scroll'
      const leaf = element.children.length === 0 && display !== 'inline'
      const truncated = leaf && (
        (!scrolls(overflowX) && textOverflow !== 'ellipsis' && element.scrollWidth > element.clientWidth + 1)
        || (!scrolls(overflowY) && element.scrollHeight > element.clientHeight + 1)
      )
      if (rect.right > bounds.right + 1 || rect.left < bounds.left - 1 || truncated) {
        const text = (element.textContent || element.getAttribute('aria-label') || element.tagName).trim().slice(0, 40)
        found.push(`${element.tagName} "${text}"`)
      }
    }
    return Array.from(new Set(found))
  })
}

async function loadSampleAt1440(page: Page, locale: 'en' | 'zh'): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  if (locale === 'zh') await page.getByRole('button', { name: '中文' }).click()
  await page.getByRole('button', { name: locale === 'zh' ? '试用示例' : 'Try a sample' }).first().click()
  await expect(page.getByRole('group', { name: locale === 'zh' ? '当前来源' : 'Current source' })).toContainText('Orbit')
}

for (const locale of ['en', 'zh'] as const) {
  test(`keeps every desktop Workbench surface unclipped at 1440x900 (${locale})`, async ({ page }) => {
    test.setTimeout(90_000)
    await loadSampleAt1440(page, locale)

    const inspector = page.getByRole('complementary', { name: locale === 'zh' ? '检查器' : 'Inspector' })
    const gallery = inspector.getByRole('region', { name: locale === 'zh' ? '生成的文件' : 'Generated files' })
    await expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
    await gallery.locator('summary').click()
    await expect(gallery.locator('[role="option"]').first()).toBeVisible()
    expect.soft(await overflowingDescendants(inspector), 'Artifact Gallery inside Inspector').toEqual([])

    const extras = page.getByRole('region', { name: locale === 'zh' ? '额外尺寸' : 'Extra sizes' })
    expect.soft(await overflowingDescendants(extras), 'Extra sizes').toEqual([])

    const background = page.locator('[data-workbench-section="background"]')
    expect.soft(await overflowingDescendants(background), 'Background').toEqual([])

    const ladder = await page.locator('[class*="sizeLadder"]').evaluate((element) => {
      const stage = element.closest('[class*="_stage_"]') as HTMLElement
      return { ladderBottom: element.getBoundingClientRect().bottom, stageBottom: stage.getBoundingClientRect().bottom }
    })
    expect.soft(ladder.ladderBottom, 'size ladder inside the stage').toBeLessThanOrEqual(ladder.stageBottom)

    const scenarios = page.getByRole('region', { name: locale === 'zh' ? '场景预览' : 'Scenario preview' })
    const lineBreaks = await scenarios.evaluate((root) => Array.from(
      root.querySelectorAll<HTMLElement>('[class*="scenarioGroupState"], [class*="scenarioScopeCaption"]'),
    ).filter((element) => element.getBoundingClientRect().height > parseFloat(getComputedStyle(element).fontSize) * 2)
      .map((element) => element.textContent))
    expect.soft(lineBreaks, 'Scenario Gallery single-line labels').toEqual([])
  })
}

// #316: focusing any control must never scroll a container the user cannot scroll back.
test('never scrolls a clipped container when any control receives focus at 1440x900', async ({ page }) => {
  test.setTimeout(90_000)
  await loadSampleAt1440(page, 'en')
  const scrolledClipped = await page.evaluate(() => {
    const clipped = (element: Element) => {
      const { overflowX, overflowY } = getComputedStyle(element)
      return [overflowX, overflowY].some((value) => value === 'hidden' || value === 'clip')
    }
    const containers = [document.documentElement, document.body, ...document.querySelectorAll('body *')].filter(clipped)
    const focusables = Array.from(document.querySelectorAll<HTMLElement>(
      'button, input, select, textarea, summary, a[href], [tabindex]:not([tabindex="-1"])',
    )).filter((element) => !(element as HTMLButtonElement).disabled && element.getClientRects().length > 0)
    const found = new Set<string>()
    for (const control of focusables) {
      control.focus()
      for (const container of containers) {
        const { overflowX, overflowY } = getComputedStyle(container)
        const lockedY = overflowY === 'hidden' || overflowY === 'clip'
        const lockedX = overflowX === 'hidden' || overflowX === 'clip'
        if ((lockedY && container.scrollTop > 0) || (lockedX && container.scrollLeft > 0)) {
          found.add(`${control.getAttribute('aria-label') ?? control.textContent?.trim().slice(0, 30)} scrolled ${container.className || container.tagName}`)
          container.scrollTop = 0
          container.scrollLeft = 0
        }
      }
    }
    return Array.from(found)
  })
  expect(scrolledClipped).toEqual([])
})

// #319: the include switch shows its state as visible text, so it does not read as "Customize: on".
test('labels each platform include switch with visible text at 1440x900', async ({ page }) => {
  await loadSampleAt1440(page, 'en')
  const android = page.locator('[data-workbench-section="targets"] li[data-platform="android"]')
  const label = android.locator('label', { has: page.getByRole('checkbox', { name: 'Include Android in Preview and Download' }) })
  await expect(label).toContainText('Included')
  const textBox = await label.getByText('Included', { exact: true }).boundingBox()
  expect(textBox?.width ?? 0).toBeGreaterThan(20)
})

// #323: Icon Doctor details flow at full height in the Inspector instead of a nested scroll box.
test('shows Icon Doctor details without a nested scroll box in the desktop Inspector', async ({ page }) => {
  await loadSampleAt1440(page, 'en')
  const doctor = page.getByRole('region', { name: 'Icon Doctor' })
  await doctor.getByRole('button', { name: 'Show details' }).click()
  const details = page.locator('#doctor-details')
  await expect(details.locator('[data-doctor-issue]').first()).toBeVisible()
  const metrics = await details.evaluate((element) => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }))
  expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight + 1)
})
