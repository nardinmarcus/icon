import { expect, test } from '@playwright/test'

test('loads and decodes the fixed Web artifact contract', async ({ page }) => {
  const consoleErrors: string[] = []
  const failedRequests: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  page.on('requestfailed', (request) => failedRequests.push(request.url()))

  await page.goto('/')

  await expect(page).toHaveTitle('Icon Web Toolchain')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('sizes', '16x16 32x32')
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('sizes', '180x180')

  const faviconHref = await page.locator('link[rel="icon"]').getAttribute('href')
  const touchIconHref = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')
  if (!faviconHref || !touchIconHref) throw new Error('The Web fixture is missing icon link href values.')
  expect(faviconHref).toBe('/favicon.ico')
  expect(touchIconHref).toBe('/apple-touch-icon.png')

  const manifestResponse = await page.request.get('/manifest.webmanifest')
  expect(manifestResponse.ok()).toBe(true)
  expect(manifestResponse.headers()['content-type']).toContain('application/manifest+json')
  const manifest = (await manifestResponse.json()) as { icons: Array<{ src: string }> }
  expect(manifest.icons).toHaveLength(4)

  const imagePaths = [faviconHref, touchIconHref, ...manifest.icons.map((icon) => `/${icon.src}`)]
  for (const imagePath of imagePaths) {
    const response = await page.request.get(imagePath)
    expect(response.ok(), imagePath).toBe(true)
    const dimensions = await page.evaluate(
      (src) =>
        new Promise<{ width: number; height: number }>((resolve, reject) => {
          const image = new Image()
          image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight })
          image.onerror = () => reject(new Error(`Unable to decode ${src}.`))
          image.src = src
        }),
      imagePath,
    )
    expect(dimensions.width).toBeGreaterThan(0)
    expect(dimensions.height).toBeGreaterThan(0)
  }

  expect(consoleErrors).toEqual([])
  expect(failedRequests).toEqual([])
})
