import { expect, test, type Locator, type Page } from '@playwright/test'
import { openWorkbenchSheet, type WorkbenchSheetName } from './helpers/workbench-sheets'

// Layout regressions for the scene-wall Workbench (#293, #316, #319, #323, #328) at the reference desktop viewport.
test.use({ serviceWorkers: 'block' })

const sheetNames: readonly WorkbenchSheetName[] = ['Source', 'Foreground', 'Background', 'Targets', 'Extra sizes', 'Icon Doctor']

async function overflowingDescendants(container: Locator): Promise<string[]> {
  return container.evaluate((root) => {
    const bounds = root.getBoundingClientRect()
    const found: string[] = []
    for (const element of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
      const rect = element.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      if (element.closest('[aria-hidden="true"]') || getComputedStyle(element).clipPath === 'inset(50%)') continue
      const { display, overflowX, textOverflow } = getComputedStyle(element)
      const scrollsX = overflowX === 'auto' || overflowX === 'scroll'
      const leaf = element.children.length === 0 && display !== 'inline'
      // Horizontal only: the sheets scroll vertically by design. Long file paths in the
      // Generated files list are shortened on purpose; the selected file shows its full path.
      const shortenedPath = element.tagName === 'CODE' && Boolean(element.closest('[role="option"]'))
      const cutOff = !scrollsX && !shortenedPath && (leaf || textOverflow === 'ellipsis')
        && element.scrollWidth > element.clientWidth + 1
      if (rect.right > bounds.right + 1 || rect.left < bounds.left - 1 || cutOff) {
        const text = (element.textContent || element.getAttribute('aria-label') || element.tagName).trim().slice(0, 40)
        found.push(`${element.tagName} "${text}"${cutOff && textOverflow === 'ellipsis' ? ' (ellipsis)' : ''}`)
      }
    }
    return Array.from(new Set(found))
  })
}

async function loadSampleAt1440(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Try a sample' }).first().click()
  await expect(page.getByRole('img', { name: 'Rendered icon preview' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
}

function openSheet(page: Page): Locator {
  return page.locator('[data-sheet-host][data-sheet-open="true"]')
}

test('keeps every sheet free of clipped or cut-off content at 1440x900', async ({ page }) => {
  test.setTimeout(90_000)
  await loadSampleAt1440(page)
  for (const name of sheetNames) {
    await openWorkbenchSheet(page, name)
    const sheet = openSheet(page)
    await expect(sheet).toBeVisible()
    expect.soft(await overflowingDescendants(sheet), `${name} sheet`).toEqual([])
  }
})

test('keeps Android, iOS, and Web on the scene wall in view while a sheet is open', async ({ page }) => {
  await loadSampleAt1440(page)
  await openWorkbenchSheet(page, 'Foreground')
  const wall = page.getByRole('region', { name: 'Scenario preview' })
  const view = await page.locator('[class*="wallScroll"]').boundingBox()
  if (!view) throw new Error('Scene wall is missing.')
  for (const scenario of ['Android · Adaptive', 'iOS · Any', 'Web · maskable PWA']) {
    const tile = await wall.getByRole('radio', { name: new RegExp(`^${scenario} `) }).boundingBox()
    if (!tile) throw new Error(`${scenario} tile is missing.`)
    expect.soft(tile.y, `${scenario} top`).toBeGreaterThanOrEqual(view.y - 1)
    expect.soft(tile.y + tile.height, `${scenario} bottom`).toBeLessThanOrEqual(view.y + view.height + 1)
    expect.soft(tile.x + tile.width, `${scenario} right`).toBeLessThanOrEqual(view.x + view.width + 1)
  }
})

test('keeps the dock the same width while the Icon Doctor status changes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const dock = page.getByRole('group', { name: 'Workbench tools' })
  const doctor = dock.getByRole('button', { name: /^Icon Doctor · / })
  const widthOf = async () => Math.round((await doctor.boundingBox())?.width ?? 0)
  const waiting = await widthOf()
  await page.getByRole('button', { name: 'Try a sample' }).first().click()
  await expect(doctor).toHaveAccessibleName(/No problems found so far/)
  expect(await widthOf()).toBe(waiting)
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download ZIP' }).click()
  await downloadPromise
  await expect(doctor).toHaveAccessibleName(/Last export passed/)
  expect(await widthOf()).toBe(waiting)
})

test('never scrolls a clipped container when any control receives focus at 1440x900', async ({ page }) => {
  test.setTimeout(90_000)
  await loadSampleAt1440(page)
  for (const name of sheetNames) {
    await openWorkbenchSheet(page, name)
    const scrolledClipped = await page.evaluate(() => {
      const locked = (value: string) => value === 'hidden' || value === 'clip'
      const containers = [document.documentElement, document.body, ...document.querySelectorAll('body *')].filter((element) => {
        const { overflowX, overflowY } = getComputedStyle(element)
        return locked(overflowX) || locked(overflowY)
      })
      const focusables = Array.from(document.querySelectorAll<HTMLElement>(
        'button, input, select, textarea, summary, a[href], [tabindex]:not([tabindex="-1"])',
      )).filter((element) => !(element as HTMLButtonElement).disabled && element.getClientRects().length > 0)
      const found = new Set<string>()
      for (const control of focusables) {
        control.focus()
        for (const container of containers) {
          const { overflowX, overflowY } = getComputedStyle(container)
          if ((locked(overflowY) && container.scrollTop > 0) || (locked(overflowX) && container.scrollLeft > 0)) {
            found.add(`${control.getAttribute('aria-label') ?? control.textContent?.trim().slice(0, 30)} scrolled ${container.className || container.tagName}`)
            container.scrollTop = 0
            container.scrollLeft = 0
          }
        }
      }
      return Array.from(found)
    })
    expect.soft(scrolledClipped, `${name} sheet`).toEqual([])
  }
})

test('labels each platform include switch with visible text', async ({ page }) => {
  await loadSampleAt1440(page)
  await openWorkbenchSheet(page, 'Targets')
  const android = page.locator('[data-workbench-section="targets"] li[data-platform="android"]')
  const label = android.locator('label', { has: page.getByRole('checkbox', { name: 'Include Android in Preview and Download' }) })
  await expect(label).toContainText('Included')
  const textBox = await label.getByText('Included', { exact: true }).boundingBox()
  expect(textBox?.width ?? 0).toBeGreaterThan(20)
})

test('shows Icon Doctor details without a nested scroll box in the Inspector', async ({ page }) => {
  await loadSampleAt1440(page)
  await openWorkbenchSheet(page, 'Icon Doctor')
  const details = page.locator('#doctor-details')
  await expect(details.locator('[data-doctor-issue]').first()).toBeVisible()
  const metrics = await details.evaluate((element) => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }))
  expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight + 1)
})

// #328: dragging a corner shows the live scale next to the pointer.
test('shows the live scale while a corner handle is dragged', async ({ page }) => {
  await loadSampleAt1440(page)
  const handle = page.locator('[data-corner="se"]')
  const box = await handle.boundingBox()
  if (!box) throw new Error('Scale handle is missing.')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x - 10, box.y - 10, { steps: 4 })
  await expect(page.locator('[data-stage-readout]')).toHaveText(/^\d+%$/)
  await page.mouse.up()
  await expect(page.locator('[data-stage-readout]')).toHaveCount(0)
})

// #328: the Home Screen view shows an app-sized icon among neighbours, not a full-bleed square.
test('shows an app-sized icon in the Home Screen view', async ({ page }) => {
  await loadSampleAt1440(page)
  await page.getByRole('radio', { name: 'Home Screen' }).click()
  const scene = await page.getByTestId('home-screen-scene').boundingBox()
  const icon = await page.getByRole('img', { name: 'Rendered icon preview' }).boundingBox()
  if (!scene || !icon) throw new Error('Home Screen scene is missing.')
  expect(icon.width).toBeLessThan(scene.width * 0.6)
})
