import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  collectDeploymentEvidence,
  validatePublicOrigin,
} from '../../scripts/verify-deployed-release.mjs'

const candidateId = `sha256-${'1'.repeat(64)}`
const wasm = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0])
const securityHeaders = {
  'content-security-policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=()',
}

function response(url, body, headers = {}) {
  const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body)
  return {
    status: 200,
    url,
    headers: new Headers(headers),
    async arrayBuffer() {
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    },
  }
}

function fixture(overrides = {}) {
  const origin = 'https://icons.example.com'
  const bodies = {
    '/': '<!doctype html><meta content="Web technical preview"><div id="root"></div><script type="module" src="/assets/index-Ab1.js"></script>',
    '/privacy': '<h1>Privacy</h1><p>Web technical preview</p><p>Files stay in your browser</p>',
    '/notices': '<h1>Third-party notices</h1><p>Web technical preview</p><p>Complete license text</p>',
    '/sources': '<h1>Specification sources</h1><p>Web technical preview</p>',
    '/integration': '<h1>Integration help</h1><p>Web technical preview</p>',
    '/update.json': JSON.stringify({ severity: 'normal', version: '0.1.0' }),
    '/sw.js': 'precacheAndRoute([{url:"assets/pathkit-X1.wasm",revision:"abc"}])',
    '/assets/index-Ab1.js': 'const heading="Build one icon for three platforms"; const status="Public MVP certification remains incomplete"; const chunks=["pathkit-A1.js","pathkit-B1.js"]',
    '/assets/pathkit-A1.js': 'export const wasm="/assets/pathkit-X1.wasm"',
    '/assets/pathkit-B1.js': 'export const packageName="pathkit.wasm"',
    '/assets/pathkit-X1.wasm': wasm,
    ...overrides.bodies,
  }
  const headerOverrides = overrides.headers ?? {}
  return {
    origin,
    async fetch(input) {
      const url = new URL(input)
      if (!(url.pathname in bodies)) return response(url.href, 'missing')
      const contentType = url.pathname.endsWith('.wasm')
        ? 'application/wasm'
        : url.pathname.endsWith('.json')
          ? 'application/json'
          : url.pathname.endsWith('.js')
            ? 'text/javascript'
            : 'text/html'
      return response(url.href, bodies[url.pathname], {
        ...securityHeaders,
        'content-type': contentType,
        ...(url.pathname === '/update.json' ? { 'cache-control': 'no-store' } : {}),
        ...headerOverrides[url.pathname],
      })
    },
  }
}

test('accepts only a credential-free public HTTPS origin', () => {
  assert.equal(validatePublicOrigin('https://icons.example.com'), 'https://icons.example.com')
  for (const value of [
    'http://icons.example.com',
    'https://user:secret@icons.example.com',
    'https://icons.example.com:8443',
    'https://icons.example.com/app',
    'https://localhost',
    'https://127.0.0.1',
    'https://[::1]',
    'https://icons.local',
  ]) {
    assert.throws(() => validatePublicOrigin(value))
  }
})

test('binds exact public pages, headers, metadata, chunks, WASM bytes, and Service Worker precache', async () => {
  const current = fixture()
  const evidence = await collectDeploymentEvidence({
    origin: current.origin,
    candidateId,
    expectedVersion: '0.1.0',
    expectedWasmBytes: wasm,
    fetchImpl: current.fetch,
  })
  assert.equal(evidence.status, 'passed')
  assert.equal(evidence.candidateId, candidateId)
  assert.equal(evidence.pathKitWasm.contentType, 'application/wasm')
  assert.equal(evidence.pathKitWasm.precached, true)
  assert.equal(evidence.resources.some((resource) => resource.path === '/update.json'), true)
  assert.equal(evidence.resources.some((resource) => resource.path === '/assets/pathkit-X1.wasm'), true)
})

test('rejects stale metadata, incorrect WASM MIME or bytes, missing app identity, and missing precache evidence', async () => {
  const cases = [
    fixture({ headers: { '/update.json': { 'cache-control': 'max-age=60' } } }),
    fixture({ headers: { '/assets/pathkit-X1.wasm': { 'content-type': 'application/octet-stream' } } }),
    fixture({ bodies: { '/assets/pathkit-X1.wasm': Buffer.from([1, 2, 3]) } }),
    fixture({ bodies: { '/assets/index-Ab1.js': 'const chunks=["pathkit-A1.js","pathkit-B1.js"]' } }),
    fixture({ bodies: { '/privacy': '<h1>Privacy</h1><p>Files stay in your browser</p>' } }),
    fixture({ bodies: { '/sw.js': 'precacheAndRoute([])' } }),
  ]
  for (const current of cases) {
    await assert.rejects(collectDeploymentEvidence({
      origin: current.origin,
      candidateId,
      expectedVersion: '0.1.0',
      expectedWasmBytes: wasm,
      fetchImpl: current.fetch,
    }))
  }
})
