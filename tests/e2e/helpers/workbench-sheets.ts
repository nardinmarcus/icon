import type { Page } from '@playwright/test'

export type WorkbenchSheetName = 'Source' | 'Foreground' | 'Background' | 'Targets' | 'Extra sizes' | 'Icon Doctor'
export type WorkbenchSheetLocale = 'en' | 'zh-CN'
export type WorkbenchOpenOptions = Readonly<{
  locale?: WorkbenchSheetLocale
  /** Activate from the keyboard so later focus checks keep keyboard (:focus-visible) modality. */
  keyboard?: boolean
}>

const dockLabels: Readonly<Record<WorkbenchSheetLocale, string>> = {
  en: 'Workbench tools',
  'zh-CN': '工作台工具',
}

const sheetLabels: Readonly<Record<WorkbenchSheetLocale, Readonly<Record<WorkbenchSheetName, string>>>> = {
  en: {
    Source: 'Source',
    Foreground: 'Foreground',
    Background: 'Background',
    Targets: 'Targets',
    'Extra sizes': 'Extra sizes',
    'Icon Doctor': 'Icon Doctor',
  },
  'zh-CN': {
    Source: '来源',
    Foreground: '前景',
    Background: '背景',
    Targets: '目标',
    'Extra sizes': '额外尺寸',
    'Icon Doctor': 'Icon 医生',
  },
}

/** Desktop editors and the Inspector open on demand from the dock; this is a no-op in the single-column layout. */
export async function openWorkbenchSheet(
  page: Page,
  name: WorkbenchSheetName,
  { locale = 'en', keyboard = false }: WorkbenchOpenOptions = {},
): Promise<void> {
  const dock = page.getByRole('group', { name: dockLabels[locale] })
  if (!(await dock.isVisible())) return
  const label = sheetLabels[locale][name]
  const button = name === 'Icon Doctor'
    ? dock.getByRole('button', { name: new RegExp(`^${label} · `) })
    : dock.getByRole('button', { name: label, exact: true })
  if (await button.getAttribute('aria-expanded') === 'true') return
  if (keyboard) {
    await button.focus()
    await page.keyboard.press('Enter')
  } else {
    await button.click()
  }
}

/** Appearance and Display Locale live in the header "Display" menu in the single-column layout; no-op on desktop. */
export async function openDisplayMenu(page: Page, { keyboard = false }: WorkbenchOpenOptions = {}): Promise<void> {
  await page.getByRole('banner').waitFor()
  const menu = page.getByRole('banner').locator('details').filter({
    has: page.locator('summary', { hasText: /^(Display|显示)$/ }),
  })
  if (await menu.count() === 0) return
  if (await menu.evaluate((element) => (element as HTMLDetailsElement).open)) return
  if (keyboard) {
    await menu.locator('summary').focus()
    await page.keyboard.press('Enter')
  } else {
    await menu.locator('summary').click()
  }
}
