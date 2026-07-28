import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../../', import.meta.url)

test('publishes the exact browser-direct Iconify privacy and CSP boundary', async () => {
  const [headers, privacy] = await Promise.all([
    readFile(new URL('public/_headers', root), 'utf8'),
    readFile(new URL('public/privacy.html', root), 'utf8'),
  ])

  const cspHeader = headers.split('\n')
    .map((line) => line.trim())
    .find((line) => line.startsWith('Content-Security-Policy:'))
  const connectSourceTokens = cspHeader
    ?.slice('Content-Security-Policy:'.length)
    .split(';')
    .map((directive) => directive.trim().split(/\s+/))
    .find(([name]) => name === 'connect-src')
    ?.slice(1)
  assert.deepEqual(connectSourceTokens, ["'self'", 'https://api.iconify.design'])
  for (const marker of [
    'normalized icon search query',
    'category and bounded result controls',
    'source art',
    'project or recovery data',
    'recipe, diagnostics, or export information',
  ]) {
    assert.ok(privacy.includes(marker), `Privacy page is missing Iconify boundary marker: ${marker}`)
  }
})
