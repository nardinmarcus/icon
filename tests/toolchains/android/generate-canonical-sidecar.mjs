import { chromium } from '@playwright/test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { createServer } from 'vite'
import { resetToolchainOutput } from '../safe-output-root.mjs'
import { ANDROID_LAYERS, createCanonicalSidecar, sha256 } from './runtime-evidence.mjs'

const root = process.cwd()
const [candidateArgument, outputArgument, scenario = 'default'] = process.argv.slice(2)
if (!candidateArgument || !outputArgument) {
  throw new Error('Usage: generate-canonical-sidecar.mjs <candidate.zip> <output-directory> [default]')
}
if (scenario !== 'default') {
  throw new Error('Android canonical sidecar generation currently accepts only the default path-only candidate.')
}

const candidatePath = path.resolve(root, candidateArgument)
const outputRoot = path.resolve(root, outputArgument)
const candidateBytes = await readFile(candidatePath)
await resetToolchainOutput(root, outputRoot)

let server
let browser
try {
  server = await createServer({
    root,
    configFile: false,
    appType: 'mpa',
    logLevel: 'error',
    optimizeDeps: { entries: ['tests/toolchains/android/reference/index.html'] },
    server: { host: '127.0.0.1', port: 0, strictPort: true },
  })
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === 'string') throw new Error('Vite did not expose a local reference port.')
  browser = await chromium.launch()
  const page = await browser.newPage()
  await page.goto(`http://127.0.0.1:${address.port}/tests/toolchains/android/reference/index.html`)
  const result = await page.evaluate(() => window.__ICON_ANDROID_REFERENCE__)
  const deviceScaleFactor = await page.evaluate(() => window.devicePixelRatio)
  const sidecar = createCanonicalSidecar({
    candidateZipSha256: sha256(candidateBytes),
    scenario,
    reference: {
      ...result.reference,
      environment: {
        browserEngine: 'chromium',
        browserVersion: browser.version(),
        colorSpace: 'srgb',
        deviceScaleFactor,
      },
    },
    layers: Object.fromEntries(ANDROID_LAYERS.map((layer) => [layer, Buffer.from(result.layers[layer])])),
  })
  await mkdir(outputRoot, { recursive: true })
  for (const [file, bytes] of sidecar.files) await writeFile(path.join(outputRoot, file), bytes)
  await writeFile(path.join(outputRoot, 'manifest.json'), `${JSON.stringify(sidecar.manifest, null, 2)}\n`)
  process.stdout.write(`Generated Android canonical RGBA sidecar for ${path.relative(root, candidatePath)}.\n`)
} finally {
  await browser?.close()
  await server?.close()
}
