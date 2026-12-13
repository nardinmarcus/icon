import type { Page } from '@playwright/test'

export type WorkbenchSheetName = 'Source' | 'Foreground' | 'Background' | 'Targets' | 'Extra sizes' | 'Icon Doctor'

/** Desktop editors and the Inspector open on demand from the dock; this is a no-op in the single-column layout. */
export async function openWorkbenchSheet(page: Page, name: WorkbenchSheetName): Promise<void> {
  const dock = page.getByRole('group', { name: 'Workbench tools' })
  if (!(await dock.isVisible())) return
  const button = name === 'Icon Doctor'
    ? dock.getByRole('button', { name: /^Icon Doctor · / })
    : dock.getByRole('button', { name, exact: true })
  if (await button.getAttribute('aria-expanded') !== 'true') await button.click()
}
