import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, lstat, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import process from 'node:process'
import selenium from 'selenium-webdriver'
import firefox from 'selenium-webdriver/firefox.js'
import safari from 'selenium-webdriver/safari.js'
import { unzipSync } from 'fflate'
import {
  authorizeBrowserReleaseProbe,
  finalizeBrowserReleaseExecution,
  verifyBrowserReleasePlanFreshness,
} from './browser-release-plan.mjs'
import { verifyReleaseCandidate } from './release-candidate.mjs'

const { Builder, By } = selenium
const root = process.cwd()
const candidatePattern = /^sha256-[0-9a-f]{64}$/
const supportedDesktopFamilies = new Set(['firefox', 'safari'])

function downloadTimeoutForFamily(family) {
  return family === 'safari' ? 120_000 : 60_000
}

async function restoreBrowserWindowAfterDownload(driver, family) {
  if (family !== 'safari') return
  const currentHandle = await driver.getWindowHandle()
  await driver.switchTo().window(currentHandle)
  await driver.wait(
    () => driver.executeScript('return document.visibilityState === "visible"'),
    10_000,
    'Safari page did not become visible after download.',
  )
}

function option(name) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

async function sha256File(filePath) {
  return sha256(await readFile(filePath))
}

async function resolveRegularFileIdentity(filePath, label) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) {
    throw new Error(`${label} path must be absolute.`)
  }
  let executable
  try {
    executable = await realpath(filePath)
  } catch (error) {
    throw new Error(`${label} must resolve to a regular file.`, { cause: error })
  }
  const metadata = await lstat(executable)
  if (!metadata.isFile() || metadata.isSymbolicLink()) {
    throw new Error(`${label} must resolve to a regular file.`)
  }
  return { executable, sha256: await sha256File(executable) }
}

async function verifyRegularFileIdentity(identity, label) {
  const current = await resolveRegularFileIdentity(identity.executable, label)
  if (current.executable !== identity.executable || current.sha256 !== identity.sha256) {
    throw new Error(`${label} changed after identity capture.`)
  }
}

function execute(command, args) {
  return spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  })
}

function buildProductionForWebDriver() {
  const build = execute('npm', ['run', 'build'])
  process.stdout.write(build.stdout)
  process.stderr.write(build.stderr)
  if (build.status !== 0) throw new Error('Production build failed before WebDriver testing.')
}

function parseVersion(output, family) {
  const version = /\b(\d+(?:\.\d+){1,3})\b/.exec(output)?.[1]
  if (!version) throw new Error(`${family} did not report a numeric release version.`)
  return version
}

function assertDefaultZip(bytes) {
  const entries = unzipSync(bytes)
  const reportBytes = entries['icon-doctor.json']
  if (!reportBytes) throw new Error('Downloaded ZIP is missing icon-doctor.json.')
  const report = JSON.parse(new TextDecoder().decode(reportBytes))
  if (report.status !== 'passed' || report.artifacts?.length !== 28 || Object.keys(entries).length !== 29) {
    throw new Error('Downloaded ZIP does not match the default three-target artifact contract.')
  }
  const targets = [...new Set(report.resolvedScopes?.map(({ target }) => target))]
  if (JSON.stringify(targets) !== JSON.stringify(['android', 'ios', 'web'])) {
    throw new Error('Downloaded ZIP does not contain the three default resolved targets.')
  }
  return {
    sha256: sha256(bytes),
    bytes: bytes.byteLength,
    entries: Object.keys(entries).length,
    artifacts: report.artifacts.length,
  }
}

function assertProject(bytes) {
  const entries = unzipSync(bytes)
  const projectBytes = entries['project.json']
  if (!projectBytes) throw new Error('Saved project is missing project.json.')
  const project = JSON.parse(new TextDecoder().decode(projectBytes))
  const foregroundScale = project.recipe?.foreground?.scale
  if (
    project.schemaVersion !== 10
    || project.source?.kind !== 'path-only-svg'
    || typeof foregroundScale !== 'number'
    || !Number.isFinite(foregroundScale)
  ) {
    throw new Error('Saved project does not preserve the current path-only schema v10 source.')
  }
  return {
    sha256: sha256(bytes),
    bytes: bytes.byteLength,
    entries: Object.keys(entries).length,
    schemaVersion: project.schemaVersion,
    foregroundScale,
  }
}

async function startStaticServer() {
  const distRoot = path.join(root, 'dist')
  const mediaTypes = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ttf': 'font/ttf',
    '.wasm': 'application/wasm',
    '.webmanifest': 'application/manifest+json',
  }
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname)
      const relativePath = pathname === '/' ? 'index.html' : pathname.slice(1)
      const normalized = path.normalize(relativePath)
      if (path.isAbsolute(normalized) || normalized === '..' || normalized.startsWith(`..${path.sep}`)) {
        response.writeHead(400).end()
        return
      }
      const bytes = await readFile(path.join(distRoot, normalized))
      response.writeHead(200, {
        'Cache-Control': 'no-cache',
        'Content-Length': bytes.byteLength,
        'Content-Type': mediaTypes[path.extname(normalized)] ?? 'application/octet-stream',
        'Content-Security-Policy': "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' https://api.iconify.design; worker-src 'self'; manifest-src 'self'; media-src 'none'",
        ...(normalized === 'sw.js' ? { 'Service-Worker-Allowed': '/' } : {}),
      })
      response.end(bytes)
    } catch {
      response.writeHead(404).end()
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  let closed = false
  return {
    origin: `http://127.0.0.1:${address.port}`,
    get closed() { return closed },
    async close() {
      if (closed) return
      closed = true
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    },
  }
}

async function readDownloadMetadata(filePath, statFile) {
  try {
    return await statFile(filePath)
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
}

async function downloadSnapshot(downloadRoot, runtime = {}) {
  const readDirectory = runtime.readdir ?? readdir
  const statFile = runtime.stat ?? stat
  const entries = await readDirectory(downloadRoot, { withFileTypes: true })
  const snapshots = await Promise.all(entries.filter((entry) => entry.isFile()).map(async (entry) => {
    const filePath = path.join(downloadRoot, entry.name)
    const metadata = await readDownloadMetadata(filePath, statFile)
    if (!metadata) return null
    return [entry.name, `${metadata.size}:${metadata.mtimeMs}`]
  }))
  return new Map(snapshots.filter((snapshot) => snapshot !== null))
}

async function waitForNewDownload(downloadRoot, before, extensions, timeout = 60_000, runtime = {}) {
  const readDirectory = runtime.readdir ?? readdir
  const statFile = runtime.stat ?? stat
  const now = runtime.now ?? Date.now
  const wait = runtime.wait ?? ((duration) => new Promise((resolve) => setTimeout(resolve, duration)))
  const deadline = now() + timeout
  while (now() < deadline) {
    const entries = await readDirectory(downloadRoot, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.endsWith('.part')) continue
      if (!extensions.some((extension) => entry.name.endsWith(extension))) continue
      const filePath = path.join(downloadRoot, entry.name)
      const metadata = await readDownloadMetadata(filePath, statFile)
      if (!metadata) continue
      if (before.get(entry.name) === `${metadata.size}:${metadata.mtimeMs}` || metadata.size === 0) continue
      await wait(250)
      const settled = await readDownloadMetadata(filePath, statFile)
      if (!settled) continue
      if (settled.size === metadata.size) return filePath
    }
    await wait(100)
  }
  throw new Error(`Browser download did not finish within ${timeout}ms.`)
}

async function waitForBodyText(driver, text, timeout = 30_000) {
  await driver.wait(async () => {
    try {
      return (await driver.findElement(By.css('body')).getText()).includes(text)
    } catch {
      return false
    }
  }, timeout, `Timed out waiting for body text: ${text}`)
}

async function waitForEnabled(driver, locator, timeout = 30_000) {
  await driver.wait(async () => {
    try {
      return await driver.findElement(locator).isEnabled()
    } catch {
      return false
    }
  }, timeout, `Timed out waiting for enabled element: ${locator}`)
}

async function waitForServiceWorkerControl(driver) {
  const ready = await driver.executeAsyncScript(`
    const done = arguments[arguments.length - 1];
    if (!('serviceWorker' in navigator)) { done({ error: 'unavailable' }); return; }
    Promise.race([
      navigator.serviceWorker.ready.then(() => ({ ready: true })),
      new Promise((resolve) => setTimeout(() => resolve({ error: 'timeout' }), 10000)),
    ]).then(done, (error) => done({ error: String(error) }));
  `)
  if (ready?.error) throw new Error(`Service Worker readiness failed: ${ready.error}`)
  const beforeNavigation = await serviceWorkerDiagnostics(driver)
  if (!await driver.executeScript('return Boolean(navigator.serviceWorker.controller)')) {
    // Firefox WebDriver refresh can behave like a force reload and leave an
    // activated worker without a controller. A normal same-URL navigation
    // exercises the user-facing lifecycle that the offline gate must prove.
    await driver.get(beforeNavigation.href)
  }
  try {
    await driver.wait(
      () => driver.executeScript('return Boolean(navigator.serviceWorker.controller)'),
      15_000,
      'Service Worker did not control the real browser page.',
    )
  } catch (error) {
    const afterNavigation = await serviceWorkerDiagnostics(driver)
    throw new Error(`Service Worker control failed: ${JSON.stringify({ beforeNavigation, afterNavigation })}`, { cause: error })
  }
}

async function serviceWorkerDiagnostics(driver) {
  return driver.executeAsyncScript(`
    const done = arguments[arguments.length - 1];
    (async () => {
      const registrations = await navigator.serviceWorker.getRegistrations();
      done({
        href: location.href,
        isSecureContext,
        controller: navigator.serviceWorker.controller?.scriptURL ?? null,
        registrations: registrations.map((registration) => ({
          scope: registration.scope,
          active: registration.active && { scriptURL: registration.active.scriptURL, state: registration.active.state },
          waiting: registration.waiting && { scriptURL: registration.waiting.scriptURL, state: registration.waiting.state },
          installing: registration.installing && { scriptURL: registration.installing.scriptURL, state: registration.installing.state },
        })),
        caches: await caches.keys(),
        visibilityState: document.visibilityState,
      });
    })().catch((error) => done({ error: String(error) }));
  `)
}

async function writeFailedWebDriverRun(runPath, {
  candidateId,
  releasePlan,
  family,
  versionOutput,
  executable,
  driverExecutable,
  driverSha256,
  error,
  runtime,
  failureScreenshotPath,
}) {
  await writeFile(runPath, `${JSON.stringify({
    schemaVersion: 1,
    status: 'failed',
    checkedAt: new Date().toISOString(),
    candidateId,
    ...(releasePlan ? { releasePlan } : {}),
    browser: {
      family,
      versionOutput,
      executable,
      ...(driverExecutable ? { driverExecutable } : {}),
      ...(driverSha256 ? { driverSha256 } : {}),
    },
    message: error instanceof Error ? error.message : 'WebDriver browser matrix failed.',
    runtime,
    ...(failureScreenshotPath ? { screenshot: path.relative(root, failureScreenshotPath) } : {}),
  }, null, 2)}\n`)
}

function button(text) {
  return By.xpath(`//button[normalize-space(.)=${JSON.stringify(text)}]`)
}

// The Download Review flow gates every ZIP behind two confirmations: the scope
// dialog ("Download targets" → Compile <targets>) and the immutable-manifest
// review ("Confirm & Download"). The chromium/edge rows exercise this through
// the playwright suite (helpers/download-flow.ts); the W3C journey must mirror
// it because a bare "Download ZIP" click now only opens the scope dialog.
async function confirmDownloadTargetsReview(driver, timeout = 30_000) {
  const compile = By.xpath('//button[starts-with(normalize-space(.), "Compile")]')
  await driver.wait(async () => (await driver.findElements(compile)).length === 1, timeout, 'Download targets compile control did not appear.')
  await driver.findElement(compile).click()
  const confirm = button('Confirm & Download')
  await waitForEnabled(driver, confirm, timeout)
  await driver.findElement(confirm).click()
}

async function clickProjectAction(driver, text) {
  const fileMenus = await driver.findElements(By.xpath('//details[summary[normalize-space(.)="File"]]'))
  if (fileMenus.length !== 1) {
    throw new Error(`Expected exactly one File menu; found ${fileMenus.length}.`)
  }
  const [fileMenu] = fileMenus
  if (await fileMenu.getAttribute('open') === null) {
    const summary = await fileMenu.findElement(By.css('summary'))
    await summary.click()
    await driver.wait(
      async () => await fileMenu.getAttribute('open') !== null,
      10_000,
      'File menu did not open for the project action.',
    )
  }
  const projectActions = await fileMenu.findElements(By.css('[aria-label="Project actions"]'))
  if (projectActions.length !== 1) {
    throw new Error(`Expected exactly one Project actions owner; found ${projectActions.length}.`)
  }
  const candidates = await projectActions[0].findElements(By.xpath(
    `.//button[normalize-space(.)=${JSON.stringify(text)}]`,
  ))
  const interactable = []
  for (const candidate of candidates) {
    if (!await candidate.isDisplayed() || !await candidate.isEnabled()) continue
    const exposed = await driver.executeScript(`
      let current = arguments[0];
      while (current) {
        if (
          current.hidden
          || current.hasAttribute('inert')
          || current.getAttribute('aria-hidden') === 'true'
        ) return false;
        current = current.parentElement;
      }
      return true;
    `, candidate)
    if (exposed) interactable.push(candidate)
  }
  if (interactable.length !== 1) {
    throw new Error(`Expected exactly one visible interactable ${text} action; found ${interactable.length}.`)
  }
  await interactable[0].click()
}

async function clickEffect(driver, value) {
  const locator = By.css(`input[name="foreground-effect"][value="${value}"]`)
  const input = await driver.findElement(locator)
  await driver.executeScript('arguments[0].click()', input)
  await driver.wait(async () => (await driver.findElement(locator).isSelected()), 10_000)
}

async function setRange(driver, label, value) {
  const input = await driver.findElement(By.css(`[aria-label="${label}"]`))
  await driver.executeScript(`
    const input = arguments[0];
    input.value = arguments[1];
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  `, input, value)
  await driver.wait(async () => (await driver.findElement(By.css(`[aria-label="${label}"]`)).getAttribute('value')) === value, 10_000)
}

async function createDriver(family, executable, driverExecutable, downloadRoot) {
  if (family === 'firefox') {
    const options = new firefox.Options()
      .setBinary(executable)
      .windowSize({ width: 1280, height: 900 })
      .setPreference('browser.download.folderList', 2)
      .setPreference('browser.download.dir', downloadRoot)
      .setPreference('browser.download.useDownloadDir', true)
      .setPreference('browser.download.alwaysOpenPanel', false)
      .setPreference('browser.download.manager.showWhenStarting', false)
      .setPreference('browser.helperApps.neverAsk.saveToDisk', 'application/zip,application/octet-stream,application/vnd.icon-project+zip')
      .setPreference('pdfjs.disabled', true)
    const driver = await new Builder()
      .forBrowser('firefox')
      .setFirefoxOptions(options)
      .setFirefoxService(new firefox.ServiceBuilder(driverExecutable))
      .build()
    return { driver, close: () => driver.quit() }
  }
  const options = new safari.Options().enableLogging()
  const service = new safari.ServiceBuilder(driverExecutable).build()
  try {
    const serviceUrl = await service.start()
    const driver = await new Builder()
      .usingServer(serviceUrl)
      .forBrowser('safari')
      .setSafariOptions(options)
      .build()
    return {
      driver,
      async close() {
        await driver.quit().catch(() => {})
        await service.kill().catch(() => {})
      },
    }
  } catch (error) {
    await service.kill().catch(() => {})
    throw error
  }
}

async function main() {
  const family = option('--browser')
  if (!supportedDesktopFamilies.has(family)) {
    throw new Error('--browser must be desktop firefox or safari; physical iOS Safari uses the manual evidence protocol.')
  }
  const candidateId = option('--candidate-id') ?? process.env.ICON_RELEASE_CANDIDATE_ID
  if (!candidatePattern.test(candidateId ?? '')) throw new Error('A sha256 release candidate ID is required.')
  const plannedVersion = option('--version')
  if (!/^\d+\.\d+(?:\.\d+)?$/.test(plannedVersion ?? '')) {
    throw new Error('An exact planned browser --version is required.')
  }

  const executable = family === 'firefox'
    ? path.resolve(option('--executable') ?? '')
    : path.resolve(option('--executable') ?? '/Applications/Safari.app/Contents/MacOS/Safari')
  let safariDriverIdentity = null
  let driverExecutable = family === 'firefox' ? path.resolve(option('--driver') ?? '') : undefined
  if (family === 'firefox' && (!option('--executable') || !option('--driver'))) {
    throw new Error('Firefox requires --executable and --driver.')
  }
  await access(executable)

  let versionOutput = `${family} planned ${plannedVersion}`
  let probedVersion = plannedVersion
  let releasePlan

  const runRoot = path.join(root, '.tmp', 'browser-matrix', `${family}-${plannedVersion}`)
  const downloadRoot = family === 'firefox'
    ? path.join(runRoot, 'downloads')
    : path.resolve(option('--download-dir') ?? path.join(process.env.HOME ?? root, 'Downloads'))
  const downloadTimeout = downloadTimeoutForFamily(family)
  if (family === 'firefox') await rm(runRoot, { recursive: true, force: true })
  await mkdir(downloadRoot, { recursive: true })
  await mkdir(runRoot, { recursive: true })
  const runPath = path.join(runRoot, 'run.json')
  const startedAt = new Date().toISOString()
  const authorization = await authorizeBrowserReleaseProbe({
    candidateId,
    family,
    plannedVersion,
    verifyCandidate: () => verifyReleaseCandidate(root),
    verifyFreshness: () => verifyBrowserReleasePlanFreshness(root),
    probeVersion: async () => {
      if (family === 'firefox') {
        const versionProbe = execute(executable, ['--version'])
        versionOutput = `${versionProbe.stdout}${versionProbe.stderr}`.trim()
        if (versionProbe.status !== 0) throw new Error('firefox version probe failed.')
      } else {
        const infoPlist = path.join(path.dirname(path.dirname(executable)), 'Info.plist')
        const versionProbe = execute('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', infoPlist])
        versionOutput = `${versionProbe.stdout}${versionProbe.stderr}`.trim()
        if (versionProbe.status !== 0) throw new Error('safari bundle version probe failed.')
      }
      probedVersion = parseVersion(versionOutput, family)
      return { version: probedVersion }
    },
    writeRunning: async (binding) => {
      await writeFile(runPath, `${JSON.stringify({
      schemaVersion: 1,
      status: 'running',
      startedAt,
      candidateId,
      ...(binding ? { releasePlan: binding } : {}),
      browser: {
        family,
        versionOutput,
        executable,
        ...(driverExecutable ? { driverExecutable } : {}),
      },
      }, null, 2)}\n`)
      if (binding && family === 'firefox') await access(driverExecutable)
    },
    writeFailed: (error, binding) => writeFailedWebDriverRun(runPath, {
      candidateId,
      releasePlan: binding,
      family,
      versionOutput,
      executable,
      driverExecutable,
      error,
      runtime: null,
    }),
  })
  releasePlan = authorization.binding

  if (family === 'firefox') buildProductionForWebDriver()

  let server
  let driver
  let driverSession
  let failure
  try {
    if (family === 'safari') {
      safariDriverIdentity = await resolveRegularFileIdentity('/usr/bin/safaridriver', 'Safari driver')
      driverExecutable = safariDriverIdentity.executable
      const versionProbe = execute(driverExecutable, ['--version'])
      versionOutput = `${versionProbe.stdout}${versionProbe.stderr}`.trim()
      if (versionProbe.status !== 0) throw new Error('safari version probe failed.')
      if (parseVersion(versionOutput, family) !== probedVersion) {
        throw new Error('Safari bundle and resolved driver versions differ.')
      }
      await writeFile(runPath, `${JSON.stringify({
        schemaVersion: 1,
        status: 'running',
        startedAt,
        candidateId,
        releasePlan,
        browser: {
          family,
          versionOutput,
          executable,
          driverExecutable,
          driverSha256: safariDriverIdentity.sha256,
        },
      }, null, 2)}\n`)
    }

    if (family === 'safari') buildProductionForWebDriver()

    server = await startStaticServer()
    driverSession = await createDriver(family, executable, driverExecutable, downloadRoot)
    driver = driverSession.driver
    await driver.manage().setTimeouts({ implicit: 0, pageLoad: 30_000, script: 30_000 })
    if (family === 'safari') await driver.manage().window().setRect({ width: 1280, height: 900 })
    const capabilities = await driver.getCapabilities()
    const browserVersion = capabilities.getBrowserVersion() || probedVersion

    await driver.get(server.origin)
    await waitForBodyText(driver, 'Icon workbench')
    const sourceInput = await driver.findElement(By.css('[aria-label="Choose source image"]'))
    await sourceInput.sendKeys(path.join(root, 'tests/e2e/fixtures/path-only.svg'))
    await waitForBodyText(driver, 'path-only')
    await waitForEnabled(driver, button('Download ZIP'))
    await waitForBodyText(driver, 'Recovery snapshot saved')

    const onlineBefore = await downloadSnapshot(downloadRoot)
    await driver.findElement(button('Download ZIP')).click()
    await confirmDownloadTargetsReview(driver)
    const onlinePath = await waitForNewDownload(downloadRoot, onlineBefore, ['.zip'], downloadTimeout)
    const onlineZip = assertDefaultZip(await readFile(onlinePath))
    await restoreBrowserWindowAfterDownload(driver, family)
    // The review dialog stays mounted in its complete phase and would obscure
    // the File menu for the Save Project action below.
    const reviewClose = By.css('button[aria-label="Close Download Review"]')
    await driver.wait(async () => (await driver.findElements(reviewClose)).length === 1, 30_000, 'Download review close control did not appear.')
    await driver.findElement(reviewClose).click()
    await driver.wait(async () => (await driver.findElements(reviewClose)).length === 0, 30_000, 'Download review did not close.')

    const projectBefore = await downloadSnapshot(downloadRoot)
    await clickProjectAction(driver, 'Save Project')
    const projectPath = await waitForNewDownload(downloadRoot, projectBefore, ['.icon-project'], downloadTimeout)
    const project = assertProject(await readFile(projectPath))
    await restoreBrowserWindowAfterDownload(driver, family)
    await setRange(driver, 'Foreground scale', '0.81')
    await driver.findElement(By.css('[aria-label="Open Project"]')).sendKeys(projectPath)
    await waitForBodyText(driver, `Opened ${path.basename(projectPath)} · ready to export`)
    await driver.wait(async () => (
      Math.abs(Number(await driver.findElement(By.css('[aria-label="Foreground scale"]')).getAttribute('value')) - project.foregroundScale) <= 0.0051
    ), 30_000, 'Saved project did not restore its persisted foreground scale.')

    await clickEffect(driver, 'drop-shadow')
    const cancelBefore = await downloadSnapshot(downloadRoot)
    await driver.findElement(button('Download ZIP')).click()
    await confirmDownloadTargetsReview(driver)
    await driver.wait(async () => {
      const matches = await driver.findElements(By.css('button[aria-label^="Review warning:"]'))
      return matches.length === 1
    }, 30_000, 'Warning review did not appear.')
    await driver.findElement(button('Cancel Export')).click()
    await waitForBodyText(driver, 'Export cancelled')
    await new Promise((resolve) => setTimeout(resolve, 750))
    const cancelAfter = await downloadSnapshot(downloadRoot)
    if (JSON.stringify([...cancelAfter]) !== JSON.stringify([...cancelBefore])) {
      throw new Error('Cancelled export created or changed a downloaded file.')
    }
    await clickEffect(driver, 'none')

    await waitForBodyText(driver, 'Recovery snapshot saved')
    await waitForServiceWorkerControl(driver)
    await waitForBodyText(driver, 'path-only')
    await server.close()
    await driver.get(server.origin)
    await waitForBodyText(driver, 'Icon workbench')
    await waitForBodyText(driver, 'path-only')
    if (!await driver.executeScript('return Boolean(navigator.serviceWorker.controller)')) {
      throw new Error('Offline page lost Service Worker control.')
    }
    const networkUnavailable = await driver.executeAsyncScript(`
      const done = arguments[arguments.length - 1];
      fetch('/__icon_network_probe__', { cache: 'no-store' })
        .then(() => done(false), () => done(true));
    `)
    if (!networkUnavailable) throw new Error('Closed test origin still answered the offline network probe.')

    const trim = await driver.findElement(By.css('[aria-label="Trim transparent edges"]'))
    if (!await trim.isSelected()) await trim.click()
    const offlineBefore = await downloadSnapshot(downloadRoot)
    await driver.findElement(button('Download ZIP')).click()
    await confirmDownloadTargetsReview(driver)
    const offlinePath = await waitForNewDownload(downloadRoot, offlineBefore, ['.zip'], downloadTimeout)
    const offlineZip = assertDefaultZip(await readFile(offlinePath))
    await restoreBrowserWindowAfterDownload(driver, family)

    releasePlan = await finalizeBrowserReleaseExecution({
      candidateId,
      family,
      version: probedVersion,
      binding: releasePlan,
      verifyCandidate: () => verifyReleaseCandidate(root),
      verifyFreshness: () => verifyBrowserReleasePlanFreshness(root),
    })
    if (safariDriverIdentity) await verifyRegularFileIdentity(safariDriverIdentity, 'Safari driver')
    const screenshotPath = path.join(runRoot, 'offline.png')
    await writeFile(screenshotPath, Buffer.from(await driver.takeScreenshot(), 'base64'))

    await writeFile(runPath, `${JSON.stringify({
      schemaVersion: 1,
      status: 'passed',
      checkedAt: new Date().toISOString(),
      candidateId,
      releasePlan,
      browser: {
        family,
        version: browserVersion,
        versionOutput,
        executable,
        executableSha256: await sha256File(executable),
        driverExecutable,
        driverSha256: safariDriverIdentity?.sha256 ?? await sha256File(driverExecutable),
        userAgent: await driver.executeScript('return navigator.userAgent'),
      },
      origin: server.origin,
      assertions: {
        sourceImported: true,
        projectSaveOpen: project,
        cancelledExportCreatedNoFile: true,
        serviceWorkerControlled: true,
        closedOriginNetworkProbeFailed: true,
        onlineZip,
        offlineZip,
      },
      screenshot: { path: path.relative(root, screenshotPath), sha256: await sha256File(screenshotPath) },
      boundary: 'One real installed browser version; other versions, families, iOS Safari, human accessibility, and target hardware remain separate rows.',
    }, null, 2)}\n`)
  } catch (error) {
    failure = error
    const runtime = driver ? await serviceWorkerDiagnostics(driver).catch((diagnosticError) => ({
      error: diagnosticError instanceof Error ? diagnosticError.message : String(diagnosticError),
    })) : null
    const failureScreenshotPath = driver ? path.join(runRoot, 'failure.png') : undefined
    if (driver && failureScreenshotPath) {
      await writeFile(failureScreenshotPath, Buffer.from(await driver.takeScreenshot(), 'base64')).catch(() => {})
    }
    await writeFailedWebDriverRun(runPath, {
      candidateId,
      releasePlan,
      family,
      versionOutput,
      executable,
      driverExecutable,
      driverSha256: safariDriverIdentity?.sha256,
      error,
      runtime,
      failureScreenshotPath,
    })
  } finally {
    if (driverSession) await driverSession.close().catch(() => {})
    if (server && !server.closed) await server.close().catch(() => {})
  }
  if (failure) throw failure
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  await main()
}

export {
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
}
