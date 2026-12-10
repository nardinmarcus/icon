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
    const gallery = inspector.getByRole('region', { name: locale === 'zh' ? '产物画廊' : 'Artifact Gallery' })
    await expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
    await gallery.locator('summary').click()
    await expect(gallery.locator('[role="option"]').first()).toBeVisible()
    expect.soft(await overflowingDescendants(inspector), 'Artifact Gallery inside Inspector').toEqual([])

    const extras = page.getByRole('region', { name: locale === 'zh' ? '额外资源包' : 'Extras Bundle' })
    expect.soft(await overflowingDescendants(extras), 'Extras Bundle').toEqual([])

    const background = page.locator('[data-workbench-section="background"]')
    expect.soft(await overflowingDescendants(background), 'Background').toEqual([])

    const ladder = await page.locator('[class*="sizeLadder"]').evaluate((element) => {
      const stage = element.closest('[class*="_stage_"]') as HTMLElement
      return { ladderBottom: element.getBoundingClientRect().bottom, stageBottom: stage.getBoundingClientRect().bottom }
    })
    expect.soft(ladder.ladderBottom, 'size ladder inside the stage').toBeLessThanOrEqual(ladder.stageBottom)

    const scenarios = page.getByRole('region', { name: locale === 'zh' ? '场景画廊' : 'Scenario Gallery' })
    const lineBreaks = await scenarios.evaluate((root) => Array.from(
      root.querySelectorAll<HTMLElement>('[class*="scenarioGroupState"], [class*="scenarioScopeCaption"]'),
    ).filter((element) => element.getBoundingClientRect().height > parseFloat(getComputedStyle(element).fontSize) * 2)
      .map((element) => element.textContent))
    expect.soft(lineBreaks, 'Scenario Gallery single-line labels').toEqual([])
  })
}
