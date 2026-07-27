import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import { JSDOM } from 'jsdom'
import {
  assertDefaultZip,
  assertProject,
  clickProjectAction,
  downloadSnapshot,
  downloadTimeoutForFamily,
  parseVersion,
  resolveRegularFileIdentity,
  restoreBrowserWindowAfterDownload,
  verifyRegularFileIdentity,
  waitForNewDownload,
  waitForServiceWorkerControl,
  writeFailedWebDriverRun,
} from '../../scripts/run-w3c-browser.mjs'

const fileMenuLocator = {
  using: 'xpath',
  value: '//details[summary[normalize-space(.)="File"]]',
}
const projectActionsLocator = {
  using: 'css selector',
  value: '[aria-label="Project actions"]',
}
const saveProjectLocator = {
  using: 'xpath',
  value: './/button[normalize-space(.)="Save Project"]',
}

function assertLocator(actual, expected) {
  assert.deepEqual({ using: actual.using, value: actual.value }, expected)
}

function projectActionButton(node, { displayed = true, enabled = true, clickError } = {}) {
  const calls = []
  return {
    calls,
    node,
    async isDisplayed() { return displayed },
    async isEnabled() { return enabled },
    async click() {
      calls.push('click')
      if (clickError) throw clickError
    },
  }
}

function projectActionDriver({
  buttons,
  fileMenuCount = 1,
  projectActionsCount = 1,
  open = false,
}) {
  const calls = []
  const summary = {
    async click() {
      calls.push('open-file')
      open = true
    },
  }
  const projectActions = {
    async findElements(locator) {
      assertLocator(locator, saveProjectLocator)
      return buttons
    },
  }
  const fileMenu = {
    async getAttribute(name) {
      assert.equal(name, 'open')
      return open ? 'true' : null
    },
    async findElement(locator) {
      assertLocator(locator, { using: 'css selector', value: 'summary' })
      return summary
    },
    async findElements(locator) {
      assertLocator(locator, projectActionsLocator)
      return Array.from({ length: projectActionsCount }, () => projectActions)
    },
  }
  return {
    calls,
    async findElements(locator) {
      assertLocator(locator, fileMenuLocator)
      return Array.from({ length: fileMenuCount }, () => fileMenu)
    },
    async executeScript(script, element) {
      return new Function(script).call(null, element.node)
    },
    async wait(predicate) {
      assert.equal(await predicate(), true)
    },
  }
}

function projectActionFixture() {
  const dom = new JSDOM(`
    <div>
      <div hidden><button id="hidden">Save Project</button></div>
      <div aria-hidden="true"><button id="aria-hidden">Save Project</button></div>
      <div inert><button id="inert">Save Project</button></div>
      <button id="not-displayed">Save Project</button>
      <button id="disabled" disabled>Save Project</button>
      <button id="visible">Save Project</button>
    </div>
  `)
  const button = (id, options) => projectActionButton(dom.window.document.getElementById(id), options)
  return {
    hidden: button('hidden'),
    ariaHidden: button('aria-hidden'),
    inert: button('inert'),
    notDisplayed: button('not-displayed', { displayed: false }),
    disabled: button('disabled', { enabled: false }),
    visible: button('visible'),
  }
}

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

function fileEntry(name) {
  return { name, isFile: () => true }
}

function missingFileError() {
  return Object.assign(new Error('download disappeared'), { code: 'ENOENT' })
}

function pollingRuntime(entries, statResults) {
  let now = 0
  const waits = []
  return {
    waits,
    readdir: async () => entries,
    stat: async () => {
      const result = statResults.shift()
      if (result instanceof Error) throw result
      if (!result) throw new Error('Unexpected stat call.')
      return result
    },
    now: () => now,
    wait: async (duration) => {
      waits.push(duration)
      now += duration
    },
  }
}

test('keeps stable snapshot identities when an enumerated download transiently disappears', async () => {
  let finalized = false
  const runtime = {
    readdir: async () => [fileEntry('stable.zip'), fileEntry('path-only.icon-project')],
    stat: async (filePath) => {
      if (path.basename(filePath) === 'path-only.icon-project' && !finalized) throw missingFileError()
      return path.basename(filePath) === 'stable.zip'
        ? { size: 75_961, mtimeMs: 1_234 }
        : { size: 1_213, mtimeMs: 5_678 }
    },
  }

  assert.deepEqual([...await downloadSnapshot('/downloads', runtime)], [
    ['stable.zip', '75961:1234'],
  ])

  finalized = true
  assert.deepEqual([...await downloadSnapshot('/downloads', runtime)], [
    ['stable.zip', '75961:1234'],
    ['path-only.icon-project', '1213:5678'],
  ])
})

test('continues bounded polling after ENOENT at initial download metadata capture', async () => {
  const metadata = { size: 1_213, mtimeMs: 5_678 }
  const runtime = pollingRuntime(
    [fileEntry('path-only.icon-project')],
    [missingFileError(), metadata, metadata],
  )

  assert.equal(
    await waitForNewDownload('/downloads', new Map(), ['.icon-project'], 1_000, runtime),
    '/downloads/path-only.icon-project',
  )
  assert.deepEqual(runtime.waits, [100, 250])
})

test('continues bounded polling after ENOENT at settled download metadata capture', async () => {
  const metadata = { size: 1_213, mtimeMs: 5_678 }
  const runtime = pollingRuntime(
    [fileEntry('path-only.icon-project')],
    [metadata, missingFileError(), metadata, metadata],
  )

  assert.equal(
    await waitForNewDownload('/downloads', new Map(), ['.icon-project'], 1_000, runtime),
    '/downloads/path-only.icon-project',
  )
  assert.deepEqual(runtime.waits, [250, 100, 250])
})

test('fails closed on non-ENOENT metadata errors at every download stat boundary', async () => {
  const permissionError = () => Object.assign(new Error('permission denied'), { code: 'EACCES' })
  const entry = fileEntry('path-only.icon-project')

  await assert.rejects(
    downloadSnapshot('/downloads', {
      readdir: async () => [entry],
      stat: async () => { throw permissionError() },
    }),
    { code: 'EACCES' },
  )

  await assert.rejects(
    waitForNewDownload('/downloads', new Map(), ['.icon-project'], 1_000, pollingRuntime(
      [entry],
      [permissionError()],
    )),
    { code: 'EACCES' },
  )

  await assert.rejects(
    waitForNewDownload('/downloads', new Map(), ['.icon-project'], 1_000, pollingRuntime(
      [entry],
      [{ size: 1_213, mtimeMs: 5_678 }, permissionError()],
    )),
    { code: 'EACCES' },
  )
})

test('keeps zero-byte, unchanged, and partial downloads inside the bounded timeout', async () => {
  const cases = [
    {
      name: 'zero-byte',
      before: new Map(),
      entry: fileEntry('path-only.icon-project'),
      metadata: { size: 0, mtimeMs: 5_678 },
    },
    {
      name: 'unchanged',
      before: new Map([['path-only.icon-project', '1213:5678']]),
      entry: fileEntry('path-only.icon-project'),
      metadata: { size: 1_213, mtimeMs: 5_678 },
    },
    {
      name: 'partial',
      before: new Map(),
      entry: fileEntry('path-only.icon-project.part'),
      metadata: { size: 1_213, mtimeMs: 5_678 },
    },
  ]

  for (const scenario of cases) {
    let now = 0
    const runtime = {
      readdir: async () => [scenario.entry],
      stat: async () => scenario.metadata,
      now: () => now,
      wait: async (duration) => { now += duration },
    }
    await assert.rejects(
      waitForNewDownload('/downloads', scenario.before, ['.icon-project'], 200, runtime),
      { message: 'Browser download did not finish within 200ms.' },
      scenario.name,
    )
  }
})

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

test('opens File and clicks only the visible interactable Save Project action', async () => {
  const fixture = projectActionFixture()
  const driver = projectActionDriver({ buttons: Object.values(fixture) })

  await clickProjectAction(driver, 'Save Project')

  assert.deepEqual(driver.calls, ['open-file'])
  assert.deepEqual(fixture.hidden.calls, [])
  assert.deepEqual(fixture.ariaHidden.calls, [])
  assert.deepEqual(fixture.inert.calls, [])
  assert.deepEqual(fixture.notDisplayed.calls, [])
  assert.deepEqual(fixture.disabled.calls, [])
  assert.deepEqual(fixture.visible.calls, ['click'])
})

test('does not toggle an already-open File disclosure before Save Project', async () => {
  const fixture = projectActionFixture()
  const driver = projectActionDriver({ buttons: [fixture.visible], open: true })

  await clickProjectAction(driver, 'Save Project')

  assert.deepEqual(driver.calls, [])
  assert.deepEqual(fixture.visible.calls, ['click'])
})

test('fails closed when File or Project actions has no unique semantic owner', async () => {
  const fixture = projectActionFixture()
  await assert.rejects(
    clickProjectAction(projectActionDriver({ buttons: [fixture.visible], fileMenuCount: 0 }), 'Save Project'),
    /exactly one File menu/,
  )
  await assert.rejects(
    clickProjectAction(projectActionDriver({ buttons: [fixture.visible], fileMenuCount: 2 }), 'Save Project'),
    /exactly one File menu/,
  )
  await assert.rejects(
    clickProjectAction(projectActionDriver({ buttons: [fixture.visible], projectActionsCount: 0 }), 'Save Project'),
    /exactly one Project actions owner/,
  )
  await assert.rejects(
    clickProjectAction(projectActionDriver({ buttons: [fixture.visible], projectActionsCount: 2 }), 'Save Project'),
    /exactly one Project actions owner/,
  )
})

test('fails closed when Save Project has no unique interactable action', async () => {
  const fixture = projectActionFixture()
  await assert.rejects(
    clickProjectAction(projectActionDriver({ buttons: [
      fixture.notDisplayed,
      fixture.ariaHidden,
    ] }), 'Save Project'),
    /exactly one visible interactable Save Project action/,
  )
  await assert.rejects(
    clickProjectAction(projectActionDriver({ buttons: [fixture.visible, projectActionButton(fixture.visible.node)] }), 'Save Project'),
    /exactly one visible interactable Save Project action/,
  )
})

test('preserves the real Save Project interaction failure', async () => {
  const interactionFailure = new Error('Element could not be scrolled into view')
  const fixture = projectActionFixture()
  const driver = projectActionDriver({
    buttons: [projectActionButton(fixture.visible.node, { clickError: interactionFailure })],
  })

  await assert.rejects(clickProjectAction(driver, 'Save Project'), interactionFailure)
})

test('persists the original Save Project failure in the versioned candidate-bound run', async (context) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'icon-w3c-failed-run-'))
  context.after(() => rm(directory, { recursive: true, force: true }))
  const runRoot = path.join(directory, 'firefox-152.0.6')
  const runPath = path.join(runRoot, 'run.json')
  const candidateId = `sha256-${'a'.repeat(64)}`
  const interactionFailure = new Error('Element could not be scrolled into view')
  await mkdir(runRoot)

  await writeFailedWebDriverRun(runPath, {
    candidateId,
    family: 'firefox',
    versionOutput: 'Mozilla Firefox 152.0.6',
    executable: '/browsers/firefox-152/firefox',
    driverExecutable: '/browsers/geckodriver-0.37.0/geckodriver',
    error: interactionFailure,
    runtime: { visibilityState: 'visible' },
    failureScreenshotPath: path.join(runRoot, 'failure.png'),
  })

  const run = JSON.parse(await readFile(runPath, 'utf8'))
  assert.equal(path.basename(path.dirname(runPath)), 'firefox-152.0.6')
  assert.equal(run.status, 'failed')
  assert.equal(run.candidateId, candidateId)
  assert.equal(run.message, interactionFailure.message)
  assert.equal(run.browser.family, 'firefox')
  assert.equal(run.browser.versionOutput, 'Mozilla Firefox 152.0.6')
  assert.equal(run.screenshot, path.relative(process.cwd(), path.join(runRoot, 'failure.png')))
})

test('keeps Save Project interaction inside the durable failed-run state machine', async () => {
  const source = await readFile(new URL('../../scripts/run-w3c-browser.mjs', import.meta.url), 'utf8')
  const main = source.slice(source.indexOf('async function main()'))
  const failureBoundary = main.indexOf('try {')
  const saveInteraction = main.indexOf("await clickProjectAction(driver, 'Save Project')", failureBoundary)
  const failureHandler = main.indexOf('} catch (error) {', saveInteraction)
  const failedRecord = main.indexOf('await writeFailedWebDriverRun(runPath', failureHandler)

  assert.notEqual(failureBoundary, -1)
  assert.notEqual(saveInteraction, -1)
  assert.notEqual(failureHandler, -1)
  assert.notEqual(failedRecord, -1)
  assert.ok(failureBoundary < saveInteraction)
  assert.ok(saveInteraction < failureHandler)
  assert.ok(failureHandler < failedRecord)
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

test('accepts only a schema v9 path-only project', () => {
  const valid = zipSync({
    'project.json': strToU8(JSON.stringify({
      schemaVersion: 9,
      source: { kind: 'path-only-svg' },
      recipe: { foreground: { scale: 0.7272727272727273 } },
    })),
    'assets/source.svg': strToU8('<svg/>'),
  }, { mtime: new Date(2000, 0, 1) })
  assert.deepEqual(assertProject(valid), {
    sha256: assertProject(valid).sha256,
    bytes: valid.byteLength,
    entries: 2,
    schemaVersion: 9,
    foregroundScale: 0.7272727272727273,
  })

  const oldSchema = zipSync({
    'project.json': strToU8(JSON.stringify({ schemaVersion: 8, source: { kind: 'path-only-svg' } })),
  }, { mtime: new Date(2000, 0, 1) })
  assert.throws(() => assertProject(oldSchema), /schema v9 source/)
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

test('replaces stale success before authorizing one exact candidate plan row and building', async () => {
  const source = await readFile(new URL('../../scripts/run-w3c-browser.mjs', import.meta.url), 'utf8')
  const main = source.slice(source.indexOf('async function main()'))
  const executableAccess = main.indexOf('await access(executable)')
  const authorization = main.indexOf('const authorization = await authorizeBrowserReleaseProbe({')
  const firefoxVersionProbe = main.indexOf("const versionProbe = execute(executable, ['--version'])", authorization)
  const driverAccess = main.indexOf('await access(driverExecutable)', authorization)
  const build = main.indexOf('buildProductionForWebDriver()')
  const webdriver = main.indexOf('await createDriver(family, executable, driverExecutable, downloadRoot)')
  const postflight = main.indexOf('releasePlan = await finalizeBrowserReleaseExecution({')

  assert.ok(executableAccess >= 0 && executableAccess < authorization)
  assert.ok(authorization < firefoxVersionProbe)
  assert.ok(authorization < driverAccess && driverAccess < build)
  assert.match(main, /writeRunning: async \(binding\).*status: 'running'/s)
  assert.match(main, /writeFailed: \(error, binding\) => writeFailedWebDriverRun/s)
  assert.ok(authorization < webdriver)
  assert.ok(webdriver < postflight)
  assert.match(main, /releasePlan = await finalizeBrowserReleaseExecution\(\{/)
})
