import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { verifyReleaseCandidate } from './release-candidate.mjs'

const root = process.cwd()
const MAX_RESPONSE_BYTES = 12 * 1024 * 1024
const candidatePattern = /^sha256-[0-9a-f]{64}$/
const workbenchMarker = 'Build one icon for three platforms'
const releaseStatusMarker = 'Web technical preview'
const releaseBoundaryMarker = 'Public MVP certification remains incomplete'
const publicPages = Object.freeze([
  ['/', null],
  ['/privacy', 'Files stay in your browser'],
  ['/notices', 'Complete license text'],
  ['/sources', 'Specification sources'],
  ['/integration', 'Integration help'],
])

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

export function validatePublicOrigin(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error('Deployment origin must be a valid absolute URL.')
  }
  if (
    url.protocol !== 'https:'
    || url.username
    || url.password
    || url.pathname !== '/'
    || url.search
    || url.hash
    || url.port
  ) {
    throw new Error('Deployment origin must be a credential-free HTTPS origin without a port, path, query, or fragment.')
  }
  const hostname = url.hostname.toLowerCase()
  const addressCandidate = hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname
  if (
    hostname === 'localhost'
    || hostname.endsWith('.localhost')
    || hostname.endsWith('.local')
    || isIP(addressCandidate) !== 0
  ) {
    throw new Error('Deployment origin must use a public DNS hostname, not localhost, mDNS, or an IP literal.')
  }
  return url.origin
}

function selectedHeaders(headers) {
  return Object.fromEntries([
    'cache-control',
    'content-security-policy',
    'content-type',
    'permissions-policy',
    'referrer-policy',
    'x-content-type-options',
  ].map((name) => [name, headers.get(name)]))
}

function assertSecurityHeaders(headers, label) {
  const csp = headers.get('content-security-policy') ?? ''
  for (const directive of [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "frame-ancestors 'none'",
  ]) {
    if (!csp.includes(directive)) throw new Error(`${label} is missing CSP directive ${directive}.`)
  }
  if ((headers.get('x-content-type-options') ?? '').toLowerCase() !== 'nosniff') {
    throw new Error(`${label} is missing X-Content-Type-Options: nosniff.`)
  }
  if ((headers.get('referrer-policy') ?? '').toLowerCase() !== 'no-referrer') {
    throw new Error(`${label} is missing Referrer-Policy: no-referrer.`)
  }
  if (!(headers.get('permissions-policy') ?? '').trim()) {
    throw new Error(`${label} is missing Permissions-Policy.`)
  }
}

async function checkedFetch(fetchImpl, origin, pathname) {
  const requested = new URL(pathname, origin)
  const response = await fetchImpl(requested, {
    cache: 'no-store',
    redirect: 'follow',
    signal: AbortSignal.timeout(30_000),
  })
  const finalUrl = new URL(response.url || requested)
  if (finalUrl.origin !== origin || finalUrl.pathname !== requested.pathname) {
    throw new Error(`${requested.pathname} redirected outside its exact production path.`)
  }
  if (response.status !== 200) throw new Error(`${requested.pathname} returned HTTP ${response.status}.`)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.byteLength < 1 || bytes.byteLength > MAX_RESPONSE_BYTES) {
    throw new Error(`${requested.pathname} has an invalid response size.`)
  }
  return { response, bytes, pathname: requested.pathname }
}

function textOf(resource) {
  return resource.bytes.toString('utf8')
}

function record(resource) {
  return {
    path: resource.pathname,
    byteLength: resource.bytes.byteLength,
    sha256: sha256(resource.bytes),
    headers: selectedHeaders(resource.response.headers),
  }
}

function findRootScripts(html) {
  return [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/gi)]
    .map((match) => match[1])
}

function findPathKitChunks(source) {
  return [...source.matchAll(/["'`](?:\.\/|\/assets\/)?(pathkit-[A-Za-z0-9_-]+\.js)["'`]/g)]
    .map((match) => `/assets/${match[1]}`)
}

function findPathKitWasm(source) {
  return [...source.matchAll(/["'`](\/assets\/pathkit-[A-Za-z0-9_-]+\.wasm)["'`]/g)]
    .map((match) => match[1])
}

export async function collectDeploymentEvidence({
  origin: inputOrigin,
  candidateId,
  expectedVersion,
  expectedWasmBytes,
  fetchImpl = fetch,
}) {
  const origin = validatePublicOrigin(inputOrigin)
  if (!candidatePattern.test(candidateId)) throw new Error('Candidate ID must be a sha256-prefixed 64-hex digest.')
  if (!/^\d+\.\d+\.\d+$/.test(expectedVersion)) throw new Error('Expected app version must be stable semantic versioning.')
  if (!(expectedWasmBytes instanceof Uint8Array) || expectedWasmBytes.byteLength < 1) {
    throw new Error('Expected PathKit WASM bytes are required.')
  }

  const resources = new Map()
  for (const [pathname, marker] of publicPages) {
    const resource = await checkedFetch(fetchImpl, origin, pathname)
    assertSecurityHeaders(resource.response.headers, pathname)
    if (marker !== null && !textOf(resource).includes(marker)) {
      throw new Error(`${pathname} is missing its release marker.`)
    }
    if (!textOf(resource).includes(releaseStatusMarker)) {
      throw new Error(`${pathname} is missing its Web technical preview status.`)
    }
    resources.set(pathname, record(resource))
  }

  const update = await checkedFetch(fetchImpl, origin, '/update.json')
  const updateJson = JSON.parse(textOf(update))
  if (
    JSON.stringify(Object.keys(updateJson).sort()) !== JSON.stringify(['severity', 'version'])
    || updateJson.version !== expectedVersion
    || updateJson.severity !== 'normal'
  ) {
    throw new Error('/update.json does not match the exact release metadata contract.')
  }
  if (!(update.response.headers.get('cache-control') ?? '').toLowerCase().includes('no-store')) {
    throw new Error('/update.json is not served with Cache-Control: no-store.')
  }
  resources.set('/update.json', record(update))

  const serviceWorker = await checkedFetch(fetchImpl, origin, '/sw.js')
  assertSecurityHeaders(serviceWorker.response.headers, '/sw.js')
  resources.set('/sw.js', record(serviceWorker))

  const rootHtml = await checkedFetch(fetchImpl, origin, '/')
  const rootScripts = findRootScripts(textOf(rootHtml))
  if (rootScripts.length !== 1) throw new Error('Production HTML must expose exactly one application script.')
  const entryPath = new URL(rootScripts[0], origin).pathname
  if (!/^\/assets\/index-[A-Za-z0-9_-]+\.js$/.test(entryPath)) {
    throw new Error('Production HTML application script is not the fingerprinted entry asset.')
  }
  const entry = await checkedFetch(fetchImpl, origin, entryPath)
  if (!textOf(entry).includes(workbenchMarker) || !textOf(entry).includes(releaseBoundaryMarker)) {
    throw new Error(`${entryPath} is missing the workbench release-boundary marker.`)
  }
  resources.set(entryPath, record(entry))

  const chunkPaths = [...new Set(findPathKitChunks(textOf(entry)))]
  if (chunkPaths.length < 1 || chunkPaths.length > 4) {
    throw new Error('Production entry does not expose the bounded fingerprinted PathKit chunk set.')
  }
  const wasmPaths = new Set()
  for (const chunkPath of chunkPaths) {
    const chunk = await checkedFetch(fetchImpl, origin, chunkPath)
    resources.set(chunkPath, record(chunk))
    for (const wasmPath of findPathKitWasm(textOf(chunk))) wasmPaths.add(wasmPath)
  }
  if (wasmPaths.size !== 1) throw new Error('Production PathKit chunks must reference exactly one fingerprinted WASM asset.')
  const [wasmPath] = wasmPaths
  const wasm = await checkedFetch(fetchImpl, origin, wasmPath)
  if ((wasm.response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase() !== 'application/wasm') {
    throw new Error(`${wasmPath} is not served as application/wasm.`)
  }
  if (sha256(wasm.bytes) !== sha256(expectedWasmBytes) || wasm.bytes.byteLength !== expectedWasmBytes.byteLength) {
    throw new Error('Deployed PathKit WASM bytes differ from the locked release candidate dependency.')
  }
  if (!textOf(serviceWorker).includes(wasmPath.replace(/^\//, ''))) {
    throw new Error('Deployed Service Worker does not precache the deployed PathKit WASM asset.')
  }
  resources.set(wasmPath, record(wasm))

  return {
    schemaVersion: 1,
    status: 'passed',
    checkedAt: new Date().toISOString(),
    candidateId,
    origin,
    appVersion: expectedVersion,
    resources: [...resources.values()].sort((left, right) => left.path.localeCompare(right.path)),
    pathKitWasm: {
      path: wasmPath,
      byteLength: wasm.bytes.byteLength,
      sha256: sha256(wasm.bytes),
      contentType: wasm.response.headers.get('content-type'),
      precached: true,
    },
    boundary: 'HTTP/header/byte readback only; browser Service Worker and offline export require the deployment Playwright gate.',
  }
}

async function safeEvidencePath(argument) {
  const output = path.resolve(root, argument)
  const relative = path.relative(await realpath(root), output)
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('Deployment evidence output must be a file inside the repository.')
  }
  const segments = path.dirname(relative).split(path.sep).filter(Boolean)
  let current = await realpath(root)
  for (const segment of segments) {
    current = path.join(current, segment)
    try {
      const metadata = await lstat(current)
      if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
        throw new Error('Deployment evidence parent must contain only real directories.')
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
      await mkdir(current)
    }
  }
  try {
    if ((await lstat(output)).isSymbolicLink()) throw new Error('Deployment evidence file cannot be a symlink.')
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  return output
}

function option(name) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

async function main() {
  const origin = option('--origin') ?? process.env.ICON_DEPLOYED_ORIGIN
  const candidateId = option('--candidate-id') ?? process.env.ICON_RELEASE_CANDIDATE_ID
  const output = await safeEvidencePath(option('--output') ?? '.tmp/deployment/http-readback.json')
  const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
  const expectedWasmBytes = await readFile(path.join(root, 'node_modules/pathkit-wasm/bin/pathkit.wasm'))
  await writeFile(output, `${JSON.stringify({
    schemaVersion: 1,
    status: 'running',
    startedAt: new Date().toISOString(),
    candidateId: candidateId ?? null,
    origin: origin ?? null,
  }, null, 2)}\n`)
  try {
    const candidate = await verifyReleaseCandidate(root)
    if (candidate.candidateId !== candidateId) {
      throw new Error('Deployment readback candidate ID does not match the current verified release candidate.')
    }
    const evidence = await collectDeploymentEvidence({
      origin,
      candidateId,
      expectedVersion: packageJson.version,
      expectedWasmBytes,
    })
    const verifiedAfterReadback = await verifyReleaseCandidate(root)
    if (verifiedAfterReadback.candidateId !== candidateId) {
      throw new Error('Release candidate changed during deployment readback.')
    }
    await writeFile(output, `${JSON.stringify(evidence, null, 2)}\n`)
    process.stdout.write(`Deployment HTTP readback passed: ${evidence.origin}\n`)
  } catch (error) {
    await writeFile(output, `${JSON.stringify({
      schemaVersion: 1,
      status: 'failed',
      checkedAt: new Date().toISOString(),
      candidateId: candidateId ?? null,
      origin: origin ?? null,
      message: error instanceof Error ? error.message : 'Deployment readback failed.',
    }, null, 2)}\n`)
    throw error
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : undefined
if (invokedPath === import.meta.url) await main()
