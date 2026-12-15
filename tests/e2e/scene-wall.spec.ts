import { expect, test } from '@playwright/test'
import { openWorkbenchSheet } from './helpers/workbench-sheets'

test.use({ serviceWorkers: 'block' })

test('advances focus through warning review to Continue & Download with the mouse', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.getByRole('group', { name: 'Start with your icon' }).getByRole('button', { name: 'Try a sample' }).click()
  await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()

  await openWorkbenchSheet(page, 'Foreground')
  await page.getByRole('group', { name: 'Effect' }).getByText('Drop Shadow', { exact: true }).click()

  await page.getByRole('group', { name: 'Workbench tools' }).getByRole('button', { name: 'Download ZIP' }).click()
  const inspector = page.getByRole('complementary', { name: 'Inspector' })
  const firstReview = inspector.getByRole('button', { name: /Review warning/ }).first()
  await expect(firstReview).toBeVisible()
  await expect(firstReview).toBeInViewport()

  const continueDownload = inspector.getByRole('button', { name: 'Continue & Download' })
  for (let step = 0; step < 6 && !(await continueDownload.isEnabled()); step += 1) {
    const review = inspector.locator('button:not(:disabled)', { hasText: 'Review warning' }).first()
    await review.click()
    // The clicked button disables itself; focus must move on instead of dropping to <body>.
    await expect.poll(() => page.evaluate(() => {
      const active = document.activeElement
      return active instanceof HTMLButtonElement && !active.disabled && active.closest('[data-sheet-host="inspector"]') !== null
    })).toBe(true)
  }

  await expect(continueDownload).toBeEnabled()
  await expect(continueDownload).toBeFocused()
  await expect(continueDownload).toBeInViewport()
  const downloadPromise = page.waitForEvent('download')
  await continueDownload.click()
  expect((await downloadPromise).suggestedFilename()).toMatch(/\.zip$/)
})
