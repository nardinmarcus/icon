import { expect, test } from '@playwright/test'

test('keeps the complete pinned catalog browse bounded and incrementally rendered', async ({ page }) => {
  const catalogRequests: string[] = []
  const finishedCatalogRequests: string[] = []
  page.on('request', (request) => {
    const pathname = new URL(request.url()).pathname
    if (pathname.startsWith('/catalog/open-source/')) catalogRequests.push(pathname)
  })
  page.on('requestfinished', (request) => {
    const pathname = new URL(request.url()).pathname
    if (pathname.startsWith('/catalog/open-source/')) finishedCatalogRequests.push(pathname)
  })
  await page.addInitScript(() => {
    const longTasks: Array<{ startTime: number; duration: number }> = []
    Object.defineProperty(window, '__catalogLongTasks', { value: longTasks })
    new PerformanceObserver((list) => {
      longTasks.push(...list.getEntries().map(({ startTime, duration }) => ({ startTime, duration })))
    }).observe({ type: 'longtask', buffered: true })
  })

  await page.goto('/', { waitUntil: 'domcontentloaded' })

  const status = page.locator('p[aria-live="polite"][aria-atomic="true"]')
  await expect(status).toHaveText('48 of 200 verified results shown.')

  const results = page.getByLabel('Icon results').getByRole('button')
  await expect(results).toHaveCount(48)
  await expect(results.locator('img').first()).toBeVisible()
  await expect.poll(() => new Set(
    finishedCatalogRequests.filter((pathname) => /-index-\d{3}\.json$/.test(pathname)),
  ).size).toBe(4)
  await expect.poll(() => results.evaluateAll((buttons) => Object.fromEntries(
    ['Material Symbols', 'Lucide', 'Tabler Icons', 'Phosphor Icons', 'Heroicons'].map((collection) => [
      collection,
      buttons.filter((button) => button.textContent?.includes(`${collection} ·`)).length,
    ]),
  ))).toEqual({
    'Material Symbols': 10,
    Lucide: 10,
    'Tabler Icons': 10,
    'Phosphor Icons': 9,
    Heroicons: 9,
  })
  await expect(status).toHaveText('48 of 200 verified results shown.')
  await page.waitForFunction(() => performance.getEntriesByName('icon.catalog-browse-ready', 'measure').length === 1)
  const browseMeasure = await page.evaluate(() => {
    const entry = performance.getEntriesByName('icon.catalog-browse-ready', 'measure')[0]
    return entry ? { startTime: entry.startTime, duration: entry.duration } : undefined
  })
  expect(browseMeasure?.duration ?? Number.NaN).toBeLessThanOrEqual(3_000)

  for (const visibleCount of [96, 144, 192, 200]) {
    await page.evaluate(() => performance.clearMeasures('icon.catalog-window-ready'))
    await page.getByRole('button', { name: 'Show more icons' }).click()
    await expect(status).toHaveText(`${visibleCount} of 200 verified results shown.`)
    await expect(results).toHaveCount(visibleCount)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    await page.waitForFunction(() => performance.getEntriesByName('icon.catalog-window-ready', 'measure').length === 1)
    const windowMeasure = await page.evaluate(() => {
      const entry = performance.getEntriesByName('icon.catalog-window-ready', 'measure')[0]
      return entry ? { startTime: entry.startTime, duration: entry.duration } : undefined
    })
    expect(windowMeasure?.duration ?? Number.NaN).toBeLessThanOrEqual(300)
    const windowLongTasks = await page.evaluate((measure) => {
      if (!measure) return []
      const measureEnd = measure.startTime + measure.duration
      return (window as unknown as {
        __catalogLongTasks: Array<{ startTime: number; duration: number }>
      }).__catalogLongTasks.filter((task) => (
        task.startTime < measureEnd && task.startTime + task.duration > measure.startTime
      ))
    }, windowMeasure)
    expect(windowLongTasks).toEqual([])
  }
  await expect(page.getByRole('button', { name: 'Show more icons' })).toHaveCount(0)

  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  const catalogLongTasks = await page.evaluate((measure) => {
    if (!measure) return []
    const measureEnd = measure.startTime + measure.duration
    return (window as unknown as {
      __catalogLongTasks: Array<{ startTime: number; duration: number }>
    }).__catalogLongTasks.filter((task) => (
      task.startTime < measureEnd && task.startTime + task.duration > measure.startTime
    ))
  }, browseMeasure)
  expect(catalogLongTasks).toEqual([])

  const uniqueRequests = new Set(catalogRequests)
  const indexRequests = [...uniqueRequests].filter((pathname) => /-index-\d{3}\.json$/.test(pathname))
  const assetRequests = [...uniqueRequests].filter((pathname) => /-assets-\d{3}\.json$/.test(pathname))
  expect(indexRequests).toHaveLength(4)
  expect(assetRequests.sort()).toEqual([
    '/catalog/open-source/heroicons-assets-000.json',
    '/catalog/open-source/lucide-assets-000.json',
    '/catalog/open-source/phosphor-assets-000.json',
    '/catalog/open-source/tabler-assets-000.json',
  ])
})
