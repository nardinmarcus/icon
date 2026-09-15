/**
 * Playwright-backed compile engine for the Icon headless API (issue #275).
 *
 * Spawns a dedicated Vite dev server that serves the headless engine page,
 * opens it in Playwright Chromium, and funnels compile requests through
 * `window.__iconHeadless.compile()`. The raster engine stays inside the app
 * runtime (Canvas2D), so produced artifacts come from the exact Delivery
 * Compiler authority the Workbench uses.
 *
 * Jobs are serialized: one immutable Delivery Compilation Attempt runs at a
 * time, matching the product's one-attempt semantics.
 */

import { spawn } from 'node:child_process'
import { createServer as createNetServer } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url))
const VITE_CONFIG = path.join(repositoryRoot, 'tools', 'icon-api', 'vite.headless.config.ts')
const READY_TIMEOUT_MS = 120_000

async function pickFreePort() {
  return new Promise((resolve, reject) => {
    const server = createNetServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

function waitForViteReady(childProcess, url) {
  const stderrChunks = []
  childProcess.stderr?.on('data', (chunk) => stderrChunks.push(String(chunk)))
  const deadline = Date.now() + READY_TIMEOUT_MS
  return new Promise((resolve, reject) => {
    const poll = async () => {
      if (Date.now() > deadline) {
        reject(new Error(`Headless Vite dev server did not become ready at ${url}. Stderr:\n${stderrChunks.join('')}`))
        return
      }
      if (childProcess.exitCode !== null) {
        reject(new Error(`Headless Vite dev server exited with code ${childProcess.exitCode}. Stderr:\n${stderrChunks.join('')}`))
        return
      }
      try {
        const response = await fetch(url)
        if (response.ok) {
          resolve()
          return
        }
      } catch {
        // not ready yet
      }
      setTimeout(poll, 250)
    }
    void poll()
  })
}

/**
 * @param {{root?: string, vitePort?: number}} [options]
 */
export async function createHeadlessCompileEngine(options = {}) {
  const root = options.root ?? repositoryRoot
  const vitePort = options.vitePort ?? (await pickFreePort())
  const pageUrl = `http://127.0.0.1:${vitePort}/`

  const viteProcess = spawn(
    path.join(root, 'node_modules', '.bin', 'vite'),
    ['--config', VITE_CONFIG, '--host', '127.0.0.1', '--port', String(vitePort), '--strictPort'],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ICON_HEADLESS_VITE: '1' } },
  )

  try {
    await waitForViteReady(viteProcess, pageUrl)
    const browser = await chromium.launch()
    const context = await browser.newContext()
    const page = await context.newPage()
    await page.goto(pageUrl, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.__iconHeadlessReady === true, null, { timeout: READY_TIMEOUT_MS })

    /** @type {Promise<unknown>} */
    let queue = Promise.resolve()
    const serialize = (task) => {
      const next = queue.then(task, task)
      queue = next.catch(() => {})
      return next
    }

    return {
      port: vitePort,
      /** @param {{projectBytes: Uint8Array, acknowledgedWarnings: readonly {target: string, ruleId: string}[]}} request */
      compile(request) {
        return serialize(async () => {
          const payload = request.sourceBytes !== undefined
            ? {
                sourceBase64: Buffer.from(request.sourceBytes).toString('base64'),
                filename: request.filename,
                acknowledgedWarnings: [...(request.acknowledgedWarnings ?? [])],
              }
            : {
                projectBase64: Buffer.from(request.projectBytes).toString('base64'),
                acknowledgedWarnings: [...(request.acknowledgedWarnings ?? [])],
              }
          const pageResult = await page.evaluate((args) => window.__iconHeadless.compile(args), payload)
          if (pageResult && typeof pageResult === 'object' && ('zipBytesBase64' in pageResult || 'projectBytesBase64' in pageResult)) {
            const { zipBytesBase64, projectBytesBase64, ...rest } /** @type {Record<string, unknown>} */ = pageResult
            const expanded = { ...rest }
            if (typeof zipBytesBase64 === 'string') expanded.zipBytes = new Uint8Array(Buffer.from(zipBytesBase64, 'base64'))
            if (typeof projectBytesBase64 === 'string') expanded.projectBytes = new Uint8Array(Buffer.from(projectBytesBase64, 'base64'))
            return expanded
          }
          return pageResult
        })
      },
      /** @param {{mode?: 'generic' | 'brand'}} [args] */
      createSampleProject(args = {}) {
        return serialize(() => page.evaluate((payload) => window.__iconHeadless.createSampleProject(payload), args))
      },
      async close() {
        await browser.close().catch(() => {})
        if (viteProcess.exitCode === null) {
          viteProcess.kill('SIGTERM')
          await new Promise((resolve) => {
            const timer = setTimeout(resolve, 3000)
            viteProcess.once('exit', () => {
              clearTimeout(timer)
              resolve()
            })
          })
        }
      },
    }
  } catch (error) {
    if (viteProcess.exitCode === null) viteProcess.kill('SIGTERM')
    throw error
  }
}
