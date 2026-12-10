import type { Page } from '@playwright/test'

// Optional Manifest review: File → "Review files, then download" opens the
// Download Review for the current attempt and pauses until confirmation.
export async function openDownloadReview(
  page: Page,
  locale: 'en' | 'zh-CN' = 'en',
): Promise<void> {
  const labels = locale === 'en'
    ? { menu: 'File', review: 'Review files, then download' }
    : { menu: '文件', review: '先检查文件再下载' }

  const fileMenu = page.locator('details').filter({ has: page.getByText(labels.menu, { exact: true }) })
  if (!(await fileMenu.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await fileMenu.locator('summary').click()
  }
  await page.getByRole('button', { name: labels.review }).click()
}

// One-click delivery: Download ZIP compiles every Enabled Target and hands off
// the atomic ZIP when Icon Doctor has no blocking errors or unreviewed warnings.
export async function compileEnabledTargets(
  page: Page,
  locale: 'en' | 'zh-CN' = 'en',
): Promise<void> {
  await page.getByRole('button', { name: locale === 'en' ? 'Download ZIP' : '下载 ZIP' }).click()
}
