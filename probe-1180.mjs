import { webkit, expect } from '@playwright/test'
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
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await page.goto('http://localhost:4899/')
await page.getByRole('tab', { name: 'Image', exact: true }).click()
await page.getByLabel('Choose source image').setInputFiles('tests/e2e/fixtures/path-only.svg')
await page.getByRole('group', { name: 'Current source' }).waitFor()
const exactScale = page.getByRole('spinbutton', { name: 'Foreground scale exact value' })

await exactScale.fill('80')
console.log('after fill 80:', await exactScale.getAttribute('aria-invalid'), await exactScale.inputValue())
await page.getByRole('button', { name: 'Preview iOS' }).click()
await expect(exactScale).toHaveValue('80')
await page.getByRole('button', { name: 'Undo' }).click()
await expect(exactScale).toHaveValue('73')
console.log('after undo:', await exactScale.inputValue())

// instrument event order on the input
await page.evaluate(() => {
  const input = [...document.querySelectorAll('input')].find((el) => el.getAttribute('aria-label') === 'Foreground scale exact value')
  window.__evlog = []
  for (const type of ['focus', 'blur', 'input', 'change', 'keydown', 'keyup']) {
    input.addEventListener(type, (event) => {
      window.__evlog.push({ t: Math.round(performance.now() * 100) / 100, type, value: input.value, isTrusted: event.isTrusted })
    })
  }
  // also watch the document for capture-phase events (React root attaches at the container)
  document.addEventListener('input', (event) => {
    if (event.target === input) window.__evlog.push({ t: Math.round(performance.now() * 100) / 100, type: 'doc-input', value: input.value })
  }, true)
})

await exactScale.fill('151')
await page.waitForTimeout(400)
const log = await page.evaluate(() => window.__evlog)
console.log('event log:', JSON.stringify(log, null, 1))
console.log('final: invalid =', await exactScale.getAttribute('aria-invalid'), '| value =', await exactScale.inputValue())
await browser.close()
server.close()
