import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import { expect, test } from '@playwright/test'
import { openWorkbenchSheet } from './helpers/workbench-sheets'

test.use({ serviceWorkers: 'block' })

/*
 * Issue #120 browser evidence: the committed Extras SVG golden vectors are
 * reproduced through the real Workbench request path (upload → Extras service
 * → compiler eligibility → canonical serializer → verified archive → download)
 * in a real browser engine. The serializer is pure deterministic TypeScript →
 * UTF-8, so byte identity holds by construction; this spec proves it in the
 * production build. One local engine gate; additional engine rows belong to
 * the issue-close tier per the host-bound browser matrix policy (#251).
 */
const goldenRoot = fileURLToPath(new URL('../../fixtures/extras/svg', import.meta.url))
const goldenSvg = new Uint8Array(readFileSync(path.join(goldenRoot, 'golden.svg')))

test('an eligible path-only project reproduces the committed SVG golden byte-for-byte', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[accept^=".svg"]').setInputFiles(path.join(goldenRoot, 'golden-source.svg'))
  await openWorkbenchSheet(page, 'Source')
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('golden-source')

  await openWorkbenchSheet(page, 'Extra sizes')
  const panel = page.getByRole('region', { name: 'Extra sizes' })
  await expect(panel.getByRole('button', { name: 'Generate extra sizes' })).toBeEnabled()
  await panel.getByRole('checkbox', { name: 'PNG' }).uncheck()
  await panel.getByRole('checkbox', { name: 'SVG (vector)' }).check()
  await panel.getByRole('button', { name: 'Generate extra sizes' }).click()

  const downloadButton = panel.getByRole('button', { name: 'Download extra sizes' })
  await expect(downloadButton).toBeVisible()
  await expect(panel.getByText('svg/icon.svg')).toBeVisible()
  await expect(panel.getByText(/Extra sizes ready · 0 PNG · 0 WebP · 1 SVG/)).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await panel.getByRole('button', { name: 'Download extra sizes' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toMatch(/-extras\.zip$/)
  const archive = unzipSync(new Uint8Array(readFileSync(await download.path())))
  const svgEntry = archive['svg/icon.svg']
  expect(svgEntry).toBeDefined()
  expect(svgEntry!.byteLength).toBe(goldenSvg.byteLength)
  expect(svgEntry!.every((byte, index) => byte === goldenSvg[index])).toBe(true)
})

test('an ineligible raster project reports the typed SVG reason with the recovery path', async ({ page }) => {
  await page.goto('/')
  await openWorkbenchSheet(page, 'Source')
  await page.getByRole('tab', { name: 'Image' }).click()
  const imageIntake = page.getByRole('group', { name: 'Image source intake' })
  await imageIntake.locator('input[type="file"]').setInputFiles(path.join(goldenRoot, 'golden-ineligible-source.png'))
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('golden-ineligible-source')

  await openWorkbenchSheet(page, 'Extra sizes')
  const panel = page.getByRole('region', { name: 'Extra sizes' })
  await expect(panel.getByRole('button', { name: 'Generate extra sizes' })).toBeEnabled()
  await panel.getByRole('checkbox', { name: 'SVG (vector)' }).check()
  await panel.getByRole('button', { name: 'Generate extra sizes' }).click()

  await expect(panel.getByRole('alert')).toHaveText(
    'Raster sources cannot be serialized to SVG. No package was produced; your PNG and WebP sizes remain available — generate again without SVG.',
  )
  await expect(panel.getByRole('button', { name: 'Download extra sizes' })).toHaveCount(0)
})
