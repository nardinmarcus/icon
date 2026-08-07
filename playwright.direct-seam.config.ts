import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig as definePlaywrightConfig, devices } from '@playwright/test'
import { defineConfig as defineViteConfig, type Plugin } from 'vite'

const packageMetadata = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version?: unknown
}
if (typeof packageMetadata.version !== 'string') throw new Error('package.json version is unavailable.')
const repositoryRoot = fileURLToPath(new URL('.', import.meta.url))
const directConfigPath = fileURLToPath(import.meta.url)

const directPagePlugin: Plugin = {
  name: 'icon-109-r5-direct-seam-page',
  transform(code, id) {
    if (!id.endsWith('/src/version.ts') || !code.includes('__APP_VERSION__')) return undefined
    return code.replaceAll('__APP_VERSION__', JSON.stringify(packageMetadata.version))
  },
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
      if (pathname !== '/') {
        next()
        return
      }
      response.statusCode = 200
      response.setHeader('Cache-Control', 'no-store')
      response.setHeader('Content-Type', 'text/html; charset=utf-8')
      response.end(`<!doctype html><html><head><meta charset="utf-8"><title>Icon direct seam</title></head><body><main id="icon-109-direct-seam"></main><script type="module" src="/tests/e2e/iconify-direct-seam-page.ts"></script></body></html>`)
    })
  },
}

const playwrightConfig = definePlaywrightConfig({
  testDir: './tests/e2e',
  testMatch: 'iconify-offline.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['json', { outputFile: '.tmp/candidate-r5/receipts/playwright-report.json' }]],
  use: {
    baseURL: 'http://127.0.0.1:4319',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: `ICON_109_DIRECT_VITE=1 ${repositoryRoot}node_modules/.bin/vite --config=${directConfigPath} --host 127.0.0.1 --port 4319 --strictPort`,
    cwd: repositoryRoot,
    reuseExistingServer: false,
    url: 'http://127.0.0.1:4319/',
  },
})

const viteConfig = defineViteConfig({
  root: repositoryRoot,
  configFile: false,
  clearScreen: false,
  define: {
    __APP_VERSION__: JSON.stringify(packageMetadata.version),
  },
  plugins: [directPagePlugin],
  server: {
    host: '127.0.0.1',
    port: 4319,
    strictPort: true,
    hmr: false,
  },
  optimizeDeps: {
    noDiscovery: true,
  },
  appType: 'custom',
})

export default process.env.ICON_109_DIRECT_VITE === '1' ? viteConfig : playwrightConfig
