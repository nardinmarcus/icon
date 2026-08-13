import type { Page } from '@playwright/test'

export async function openDownloadReview(
  page: Page,
  locale: 'en' | 'zh-CN' = 'en',
): Promise<void> {
  const labels = locale === 'en'
    ? { download: 'Download ZIP', dialog: 'Download targets', compile: /^Compile/ }
    : { download: '下载 ZIP', dialog: '下载目标', compile: /^编译/ }

  await page.getByRole('button', { name: labels.download }).click()
  const scope = page.getByRole('dialog', { name: labels.dialog })
  await scope.getByRole('button', { name: labels.compile }).click()
}

export async function compileEnabledTargets(
  page: Page,
  locale: 'en' | 'zh-CN' = 'en',
): Promise<void> {
  await openDownloadReview(page, locale)
  const review = page.getByRole('dialog', {
    name: locale === 'en' ? 'Download Review' : '下载复核',
  })
  await review.getByRole('button', {
    name: locale === 'en' ? 'Confirm & Download' : '确认并下载',
  }).click()
}
