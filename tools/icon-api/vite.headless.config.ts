import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

const packageMetadata = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  version?: unknown
}
if (typeof packageMetadata.version !== 'string') throw new Error('package.json version is unavailable.')
const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url))

const headlessPagePlugin: Plugin = {
  name: 'icon-headless-engine-page',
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
      response.end(`<!doctype html><html><head><meta charset="utf-8"><title>Icon headless engine</title></head><body><main id="icon-headless-engine"></main><script type="module" src="/tools/icon-api/headless-engine.js"></script></body></html>`)
    })
  },
}

// Dedicated dev-server config for the headless compile API engine (issue #275).
// It never replaces the production Workbench build: no PWA, no Workbench
// chrome, no dist entry. The engine page is served from tools/icon-api/ and
// imports the same public seam modules as the Workbench.
export default defineConfig({
  root: repositoryRoot,
  clearScreen: false,
  define: {
    __APP_VERSION__: JSON.stringify(packageMetadata.version),
  },
  plugins: [headlessPagePlugin],
  server: {
    host: '127.0.0.1',
    strictPort: true,
    hmr: false,
  },
  optimizeDeps: {
    noDiscovery: true,
  },
  appType: 'custom',
})
