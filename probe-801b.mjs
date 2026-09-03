import { webkit } from '@playwright/test'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
const root = process.cwd() + '/dist'
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ttf': 'font/ttf' }
const server = createServer(async (req, res) => {
  try {
    const p = req.url === '/' ? '/index.html' : req.url.split('?')[0]
    const body = await readFile(join(root, p))
    res.writeHead(200, { 'content-type': mime[extname(p)] ?? 'application/octet-stream' })
    res.end(body)
  } catch { res.writeHead(404); res.end() }
})
await new Promise((r) => server.listen(4899, r))
const browser = await webkit.launch()
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
const page = await context.newPage()
const scenarios = [
  { label: 'desktop light', width: 1440, height: 900, colorScheme: 'light', reducedMotion: 'no-preference' },
  { label: '900px dark reduced', width: 900, height: 900, colorScheme: 'dark', reducedMotion: 'reduce' },
  { label: '899px light', width: 899, height: 900, colorScheme: 'light', reducedMotion: 'no-preference' },
  { label: 'mobile light reduced', width: 390, height: 844, colorScheme: 'light', reducedMotion: 'reduce' },
  { label: 'compact dark', width: 360, height: 640, colorScheme: 'dark', reducedMotion: 'no-preference' },
  { label: '200% zoom-equivalent dark reduced', width: 720, height: 450, colorScheme: 'dark', reducedMotion: 'reduce' },
]
for (const scenario of scenarios) {
  await page.emulateMedia({ colorScheme: scenario.colorScheme, reducedMotion: scenario.reducedMotion })
  await page.setViewportSize({ width: scenario.width, height: scenario.height })
  await page.goto('http://localhost:4899/')
  const imageTab = page.getByRole('tab', { name: 'Image', exact: true })
  let opened = 'not-needed'
  if (!(await imageTab.isVisible())) {
    opened = 'drawer-click'
    await page.getByText('Source and settings', { exact: true }).click()
  }
  try {
    await imageTab.click({ timeout: 8000 })
    await page.getByLabel('Choose source image').setInputFiles('tests/e2e/fixtures/path-only.svg')
    await page.getByRole('group', { name: 'Current source' }).waitFor({ timeout: 8000 })
    console.log(`${scenario.label}: OK (${opened})`)
  } catch (error) {
    console.log(`${scenario.label}: FAILED (${opened}) — ${error.message.split('\n')[0]}`)
    const state = await page.evaluate(() => {
      const drawer = document.querySelector('details[class*="mobileSettingsDrawer"]')
      const tab = [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent?.trim() === 'Image')
      return {
        drawerExists: !!drawer,
        open: drawer?.open ?? null,
        tabAttached: !!tab,
        tabVisible: tab ? tab.getBoundingClientRect().width > 0 : null,
        scrollY: window.scrollY,
      }
    }).catch((e) => String(e).slice(0, 80))
    console.log('  state:', JSON.stringify(state))
  }
}
await browser.close()
server.close()
