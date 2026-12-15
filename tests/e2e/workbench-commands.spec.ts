import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

test.use({ serviceWorkers: 'block' })

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const

test.beforeEach(async ({ page }) => {
  await page.route('https://api.iconify.design/**', (route) => route.abort('blockedbyclient'))
  await page.goto('/')
})

test('opens bilingual command Help with trapped focus and Escape restoration', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const help = page.getByRole('button', { name: 'Keyboard shortcuts', exact: true })
  await help.focus()
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const animation = document.querySelector<HTMLElement>('[role="dialog"]')?.getAnimations()[0]
      if (!animation) return
      animation.pause()
      observer.disconnect()
    })
    observer.observe(document.body, { childList: true, subtree: true })
  })
  await page.keyboard.press('?')

  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(dialog).toBeVisible()
  const motion = await dialog.evaluate((element) => {
    const style = getComputedStyle(element)
    const animation = element.getAnimations()[0]
    if (!(animation?.effect instanceof KeyframeEffect)) {
      throw new Error('Expected Help to have a running keyframe animation')
    }
    const firstKeyframe = animation.effect.getKeyframes()[0]
    const firstTransform = new DOMMatrix(String(firstKeyframe.transform))
    const [originX = Number.NaN, originY = Number.NaN] = style.transformOrigin
      .split(' ')
      .map(Number.parseFloat)
    return {
      name: style.animationName,
      duration: style.animationDuration,
      timingFunction: style.animationTimingFunction,
      originX,
      originY,
      expectedOriginX: element.offsetWidth / 2,
      expectedOriginY: element.offsetHeight / 2,
      initialOpacity: Number(firstKeyframe.opacity),
      initialTranslateY: firstTransform.m42,
      initialScaleX: firstTransform.a,
      initialScaleY: firstTransform.d,
    }
  })
  expect(motion.name).not.toBe('none')
  expect(motion.duration).toBe('0.2s')
  expect(motion.timingFunction).toBe('cubic-bezier(0.77, 0, 0.175, 1)')
  expect(Math.abs(motion.originX - motion.expectedOriginX)).toBeLessThanOrEqual(0.5)
  expect(Math.abs(motion.originY - motion.expectedOriginY)).toBeLessThanOrEqual(0.5)
  expect(motion.initialOpacity).toBe(0)
  expect(motion.initialTranslateY).toBe(8)
  expect(motion.initialScaleX).toBeCloseTo(0.96, 5)
  expect(motion.initialScaleY).toBeCloseTo(0.96, 5)
  await expect(dialog.getByRole('button', { name: 'Close keyboard shortcuts' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: 'Close keyboard shortcuts' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(help).toBeFocused()

  await page.getByRole('group', { name: 'Display Locale' }).getByRole('button', { name: '中文' }).click()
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
