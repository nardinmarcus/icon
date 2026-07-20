import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import {
  assertDefaultZip,
  assertProject,
  downloadTimeoutForFamily,
  parseVersion,
  resolveRegularFileIdentity,
  restoreBrowserWindowAfterDownload,
  verifyRegularFileIdentity,
  waitForServiceWorkerControl,
} from '../../scripts/run-w3c-browser.mjs'

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

function defaultZip(overrides = {}) {
  const artifacts = Array.from({ length: 28 }, (_value, index) => ({ artifactId: `artifact-${index}` }))
  const report = {
    status: 'passed',
    artifacts,
    resolvedScopes: [{ target: 'android' }, { target: 'ios' }, { target: 'web' }],
    ...overrides,
  }
  const entries = Object.fromEntries(artifacts.map((_artifact, index) => [
    `artifact-${index}.bin`,
    new Uint8Array([index]),
  ]))
  entries['icon-doctor.json'] = strToU8(JSON.stringify(report))
  return zipSync(entries, { mtime: new Date(2000, 0, 1) })
}

test('parses stable Firefox and Safari release versions', () => {
  assert.equal(parseVersion('Mozilla Firefox 152.0.6', 'firefox'), '152.0.6')
  assert.equal(parseVersion('Included with Safari 26.5.2 (21624.2.5.11.8)', 'safari'), '26.5.2')
  assert.throws(() => parseVersion('Safari unknown', 'safari'), /numeric release version/)
})

test('gives Safari package finalization its measured timeout without weakening Firefox', () => {
  assert.equal(downloadTimeoutForFamily('safari'), 120_000)
  assert.equal(downloadTimeoutForFamily('firefox'), 60_000)
})

test('binds a symlinked Safari system driver to its resolved regular file identity', async (context) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'icon-safaridriver-'))
  context.after(() => rm(directory, { recursive: true, force: true }))
  const target = path.join(directory, 'resolved', 'safaridriver')
  const systemDriver = path.join(directory, 'usr-bin-safaridriver')
  const bytes = Buffer.from('resolved-safaridriver')
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, bytes)
  await symlink(target, systemDriver)

  const identity = await resolveRegularFileIdentity(systemDriver, 'Safari driver')

  assert.deepEqual(identity, {
    executable: await realpath(target),
    sha256: sha256(bytes),
  })
  await verifyRegularFileIdentity(identity, 'Safari driver')
})

test('rejects broken and non-file Safari driver targets before a run', async (context) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'icon-safaridriver-invalid-'))
  context.after(() => rm(directory, { recursive: true, force: true }))
  const broken = path.join(directory, 'broken')
  const nonFile = path.join(directory, 'directory')
  await symlink(path.join(directory, 'missing'), broken)
  await mkdir(nonFile)

  await assert.rejects(resolveRegularFileIdentity(broken, 'Safari driver'))
  await assert.rejects(
    resolveRegularFileIdentity(nonFile, 'Safari driver'),
    /must resolve to a regular file/,
  )
})

test('rejects Safari driver bytes changed after identity capture', async (context) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'icon-safaridriver-changed-'))
  context.after(() => rm(directory, { recursive: true, force: true }))
  const target = path.join(directory, 'safaridriver')
  await writeFile(target, 'before')
  const identity = await resolveRegularFileIdentity(target, 'Safari driver')
  await writeFile(target, 'after')

  await assert.rejects(
    verifyRegularFileIdentity(identity, 'Safari driver'),
    /changed after identity capture/,
  )
})

test('reactivates Safari after a completed download without touching Firefox', async () => {
  const calls = []
  const driver = {
    async getWindowHandle() {
      calls.push('get-window')
      return 'window-1'
    },
    switchTo() {
      return {
        async window(handle) {
          calls.push(`switch:${handle}`)
        },
      }
    },
    async executeScript(script) {
      assert.match(script, /document\.visibilityState/)
      calls.push('visible')
      return true
    },
    async wait(predicate, timeout, message) {
      calls.push(`wait:${timeout}:${message}`)
      assert.equal(await predicate(), true)
    },
  }

  await restoreBrowserWindowAfterDownload(driver, 'safari')
  assert.deepEqual(calls, [
    'get-window',
    'switch:window-1',
    'wait:10000:Safari page did not become visible after download.',
    'visible',
  ])

  calls.length = 0
  await restoreBrowserWindowAfterDownload(driver, 'firefox')
  assert.deepEqual(calls, [])
})

test('accepts only the closed default three-target ZIP', () => {
  const result = assertDefaultZip(defaultZip())
  assert.equal(result.entries, 29)
  assert.equal(result.artifacts, 28)
  assert.match(result.sha256, /^sha256-[0-9a-f]{64}$/)

  assert.throws(
    () => assertDefaultZip(defaultZip({ artifacts: [] })),
    /default three-target artifact contract/,
  )
  assert.throws(
    () => assertDefaultZip(defaultZip({ resolvedScopes: [{ target: 'android' }] })),
    /three default resolved targets/,
  )
})

test('accepts only a schema v8 path-only project', () => {
  const valid = zipSync({
    'project.json': strToU8(JSON.stringify({
      schemaVersion: 8,
      source: { kind: 'path-only-svg' },
      recipe: { foreground: { scale: 0.7272727272727273 } },
    })),
    'assets/source.svg': strToU8('<svg/>'),
  }, { mtime: new Date(2000, 0, 1) })
  assert.deepEqual(assertProject(valid), {
    sha256: assertProject(valid).sha256,
    bytes: valid.byteLength,
    entries: 2,
    schemaVersion: 8,
    foregroundScale: 0.7272727272727273,
  })

  const oldSchema = zipSync({
    'project.json': strToU8(JSON.stringify({ schemaVersion: 7, source: { kind: 'path-only-svg' } })),
  }, { mtime: new Date(2000, 0, 1) })
  assert.throws(() => assertProject(oldSchema), /schema v8 source/)
})

test('acquires Service Worker control through normal navigation', async () => {
  const navigations = []
  let controlled = false
  const driver = {
    async executeAsyncScript(script) {
      if (script.includes('Promise.race')) return { ready: true }
      return {
        href: 'http://127.0.0.1:4173/',
        controller: controlled ? 'http://127.0.0.1:4173/sw.js' : null,
      }
    },
    async executeScript() {
      return controlled
    },
    async get(url) {
      navigations.push(url)
      controlled = true
    },
    async wait(predicate) {
      assert.equal(await predicate(), true)
    },
  }

  await waitForServiceWorkerControl(driver)
  assert.deepEqual(navigations, ['http://127.0.0.1:4173/'])
})

test('does not use WebDriver Refresh for Service Worker lifecycle checks', async () => {
  const source = await readFile(new URL('../../scripts/run-w3c-browser.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /navigate\(\)\.refresh\(/)
})

test('keeps physical iOS Safari outside the desktop WebDriver runner', async () => {
  const source = await readFile(new URL('../../scripts/run-w3c-browser.mjs', import.meta.url), 'utf8')
  assert.match(source, /supportedDesktopFamilies = new Set\(\['firefox', 'safari'\]\)/)
  assert.doesNotMatch(source, /supportedDesktopFamilies = new Set\([^\n]*ios-safari/)
  assert.match(source, /physical iOS Safari uses the manual evidence protocol/)
})

test('starts Safari WebDriver from the exact resolved driver identity', async () => {
  const source = await readFile(new URL('../../scripts/run-w3c-browser.mjs', import.meta.url), 'utf8')
  assert.match(source, /new safari\.ServiceBuilder\(driverExecutable\)/)
  assert.doesNotMatch(source, /new safari\.ServiceBuilder\(\)\.build\(\)/)
})

test('replaces stale Safari success before resolved driver validation can fail', async () => {
  const source = await readFile(new URL('../../scripts/run-w3c-browser.mjs', import.meta.url), 'utf8')
  const runningWrite = source.indexOf("status: 'running'", source.indexOf('async function main()'))
  const driverResolution = source.indexOf(
    "await resolveRegularFileIdentity('/usr/bin/safaridriver', 'Safari driver')",
    source.indexOf('async function main()'),
  )

  assert.notEqual(runningWrite, -1)
  assert.notEqual(driverResolution, -1)
  assert.ok(runningWrite < driverResolution, 'running state must replace stale success before driver validation')
})

test('keeps the Firefox build failure boundary outside the Safari state machine', async () => {
  const source = await readFile(new URL('../../scripts/run-w3c-browser.mjs', import.meta.url), 'utf8')
  const main = source.slice(source.indexOf('async function main()'))
  const firefoxBuild = main.indexOf("if (family === 'firefox') buildProductionForWebDriver()")
  const failureRecordingTry = main.indexOf('try {', firefoxBuild)
  const safariBuild = main.indexOf("if (family === 'safari') buildProductionForWebDriver()", failureRecordingTry)

  assert.notEqual(firefoxBuild, -1)
  assert.notEqual(failureRecordingTry, -1)
  assert.notEqual(safariBuild, -1)
  assert.ok(firefoxBuild < failureRecordingTry)
  assert.ok(failureRecordingTry < safariBuild)
})
