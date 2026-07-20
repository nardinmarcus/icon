import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

const distRoot = path.resolve('dist')
const html = await readFile(path.join(distRoot, 'index.html'), 'utf8')
const entryScripts = [...html.matchAll(/<script\b([^>]*)><\/script>/g)]
  .map((match) => match[1])
  .filter((attributes) => /\btype=["']module["']/.test(attributes))
  .map((attributes) => attributes.match(/\bsrc=["']([^"']+\.js)["']/)?.[1])
  .filter((source) => source !== undefined)
const modulePreloads = [...html.matchAll(/<link\b([^>]*)>/g)]
  .map((match) => match[1])
  .filter((attributes) => /\brel=["']modulepreload["']/.test(attributes))
  .map((attributes) => attributes.match(/\bhref=["']([^"']+\.js)["']/)?.[1])
  .filter((source) => source !== undefined)

if (entryScripts.length === 0) {
  throw new Error('Production index.html does not contain a module entry script.')
}

const files = []
const bundleHash = createHash('sha256')
let gzipBytes = 0
for (const source of [...new Set([...entryScripts, ...modulePreloads])].sort()) {
  const relativePath = source.replace(/^\//, '')
  const bytes = await readFile(path.join(distRoot, relativePath))
  const compressedBytes = gzipSync(bytes, { level: 9 }).byteLength
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  bundleHash.update(relativePath).update('\0').update(bytes).update('\0')
  gzipBytes += compressedBytes
  files.push({ path: relativePath, bytes: bytes.byteLength, gzipBytes: compressedBytes, sha256: `sha256-${sha256}` })
}

const budgetBytes = 350 * 1024
const result = {
  metric: 'initial-javascript',
  method: 'production index module scripts plus modulepreload dependencies, gzip level 9',
  environment: { node: process.version, zlib: process.versions.zlib },
  files,
  bundleSha256: `sha256-${bundleHash.digest('hex')}`,
  gzipBytes,
  gzipKiB: Number((gzipBytes / 1024).toFixed(2)),
  budgetBytes,
  budgetKiB: 350,
  status: gzipBytes < budgetBytes ? 'passed' : 'failed',
}

console.log(JSON.stringify(result, null, 2))
if (result.status === 'failed') process.exitCode = 1
