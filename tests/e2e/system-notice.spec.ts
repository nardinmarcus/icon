import { expect, test, type Locator } from '@playwright/test'

test.use({ serviceWorkers: 'block' })

/** True when the centre of the element is the topmost hit target (nothing covers it). */
async function receivesPointerAtCentre(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    const hit = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)
    return hit !== null && (hit === element || element.contains(hit))
  })
}

// #341: on desktop the floating app bar must not cover system notices, and the
// notice must not cover the scene wall either.
test('keeps the desktop update notice visible and clickable below the app bar', async ({ page }) => {
  await page.addInitScript(() => { window.__ICON_E2E_PWA_UPDATE_AVAILABLE__ = true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')

  const notice = page.getByRole('region', { name: 'Application update' })
  await expect(notice).toContainText('Update available')
  const banner = page.getByRole('banner')
  const noticeBox = await notice.boundingBox()
  const bannerBox = await banner.boundingBox()
  const controlsBottom = await banner.evaluate((element) => Math.max(
    ...[...element.querySelectorAll('button, summary')]
      .filter((control) => control.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .map((control) => control.getBoundingClientRect().bottom),
  ))
  expect(noticeBox?.y ?? 0).toBeGreaterThanOrEqual(controlsBottom)
  expect(bannerBox).not.toBeNull()

  const secure = notice.getByRole('button', { name: 'Secure work and update' })
  const later = notice.getByRole('button', { name: 'Later' })
  await expect(secure).toBeVisible()
  expect(await receivesPointerAtCentre(secure)).toBe(true)
  expect(await receivesPointerAtCentre(later)).toBe(true)

  const wall = page.locator('[data-workbench-section="preview"]')
  const wallBox = await wall.boundingBox()
  expect(wallBox?.y ?? 0).toBeGreaterThanOrEqual((noticeBox?.y ?? 0) + (noticeBox?.height ?? 0))
  await expect(page.getByRole('group', { name: 'Workbench tools' })).toBeInViewport()

  await later.click()
  await expect(notice).toHaveCount(0)
  // Whatever notice follows (here Offline setup status, as service workers are blocked),
  // the wall still starts below it.
  await expect.poll(() => page.evaluate(() => {
    const main = document.querySelector('main')
    const noticeBottom = Math.max(0, ...[...(main?.parentElement?.children ?? [])]
      .filter((child) => child.tagName === 'SECTION')
      .map((child) => child.getBoundingClientRect().bottom))
    const wallTop = document.querySelector('[data-workbench-section="preview"]')?.getBoundingClientRect().top ?? 0
    return wallTop >= noticeBottom
  })).toBe(true)
})
