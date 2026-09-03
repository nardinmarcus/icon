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
// scenario 2 of the Doctor Fix loop: 900px dark reduced
const context = await browser.newContext({ viewport: { width: 900, height: 900 } })
const page = await context.newPage()
await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
await page.setViewportSize({ width: 900, height: 900 })
await page.goto('http://localhost:4899/')
await page.evaluate(() => {
  window.__drawerLog = []
  const record = (tag) => {
    const drawer = document.querySelector('details[class*="mobileSettingsDrawer"]')
    const tab = [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent?.trim() === 'Image')
    window.__drawerLog.push({
      t: Math.round(performance.now()),
      tag,
      drawerExists: !!drawer,
      open: drawer?.open ?? null,
      drawerNode: drawer ? String(!!drawer.__probeMark) : null,
      imageTabAttached: !!tab,
      imageTabVisible: tab ? tab.getBoundingClientRect().width > 0 && tab.getBoundingClientRect().height > 0 : null,
    })
  }
  // mark the current drawer node so a remount is detectable
  const d0 = document.querySelector('details[class*="mobileSettingsDrawer"]')
  if (d0) d0.__probeMark = true
  const obs = new MutationObserver(() => record('mutation'))
  obs.observe(document.body, { childList: true, subtree: true })
  setInterval(() => record('poll'), 200)
  window.__record = record
})
// mirror importPathOnlySource
const imageTab = page.getByRole('tab', { name: 'Image', exact: true })
console.log('imageTab visible pre-click:', await imageTab.isVisible())
await page.getByText('Source and settings', { exact: true }).click()
await page.waitForTimeout(500)
await page.evaluate(() => window.__record('after-summary-click'))
try {
  await imageTab.click({ timeout: 5000 })
  console.log('imageTab click OK')
} catch (error) {
  console.log('imageTab click FAILED:', error.message.split('\n')[0])
}
await page.waitForTimeout(500)
const log = await page.evaluate(() => window.__drawerLog)
const interesting = log.filter((e, i) => i === 0 || JSON.stringify(e) !== JSON.stringify(log[i - 1]))
console.log(JSON.stringify(interesting.slice(0, 20), null, 1))
await browser.close()
server.close()
