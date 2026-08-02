import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const

test.beforeEach(async ({ page }) => {
  await page.route('https://api.iconify.design/**', (route) => route.abort('blockedbyclient'))
  await page.goto('/')
})

test('opens bilingual command Help with trapped focus and Escape restoration', async ({ page }) => {
  const help = page.getByRole('button', { name: 'Keyboard shortcuts' })
  await help.focus()
  await page.keyboard.press('?')

  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Close keyboard shortcuts' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: 'Close keyboard shortcuts' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(help).toBeFocused()

  await page.getByRole('combobox', { name: 'Display Locale' }).selectOption('zh-CN')
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: '键盘快捷键' })).toBeVisible()
})

test('keeps Help accessible, compact, and motion-free at 360px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click()

  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  const bounds = await dialog.boundingBox()
  expect(bounds?.x ?? -1).toBeGreaterThanOrEqual(0)
  expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(360)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  const closeBounds = await dialog.getByRole('button', { name: 'Close keyboard shortcuts' }).boundingBox()
  expect(closeBounds?.width ?? 0).toBeGreaterThanOrEqual(44)
  expect(closeBounds?.height ?? 0).toBeGreaterThanOrEqual(44)
  const motion = await dialog.evaluate((element) => {
    const style = getComputedStyle(element)
    return { animation: style.animationName, transition: style.transitionDuration }
  })
  expect(motion).toEqual({ animation: 'none', transition: '0s' })

  const results = await new AxeBuilder({ page }).include('[role="dialog"]').withTags([...WCAG_TAGS]).analyze()
  expect(results.violations).toEqual([])
})
