import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { summarizePlaywrightReport } from './real-browser-report.mjs'
import {
  authorizeBrowserReleaseProbe,
  finalizeBrowserReleaseExecution,
  verifyBrowserReleasePlanFreshness,
} from './browser-release-plan.mjs'
import { verifyReleaseCandidate } from './release-candidate.mjs'

const root = process.cwd()
const candidatePattern = /^sha256-[0-9a-f]{64}$/
const supported = Object.freeze({
  chrome: Object.freeze([
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Google Chrome Beta.app/Contents/MacOS/Google Chrome Beta',
  ]),
  edge: Object.freeze([
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Microsoft Edge Beta.app/Contents/MacOS/Microsoft Edge Beta',
  ]),
})

function option(name) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

function execute(command, args, env = process.env) {
  return spawnSync(command, args, {
    cwd: root,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  })
}

async function firstExisting(paths) {
  for (const candidate of paths) {
    try {
      await access(candidate)
      return candidate
    } catch {
      // Keep looking for an explicitly supported installation.
    }
  }
  return undefined
}

const family = option('--browser')
if (typeof family !== 'string' || !Object.hasOwn(supported, family)) {
  throw new Error('--browser must be chrome or edge.')
}
const candidateId = option('--candidate-id') ?? process.env.ICON_RELEASE_CANDIDATE_ID
if (!candidatePattern.test(candidateId ?? '')) throw new Error('A sha256 release candidate ID is required.')
const versionNumber = option('--version')
if (!/^\d+\.\d+\.\d+\.\d+$/.test(versionNumber ?? '')) {
  throw new Error('An exact four-part planned browser --version is required.')
}
const requestedExecutable = option('--executable') ?? await firstExisting(supported[family])
if (!requestedExecutable) throw new Error(`No supported ${family} installation was found; pass --executable explicitly.`)
const executable = path.resolve(requestedExecutable)
await access(executable)

const evidenceRoot = path.join(root, '.tmp/browser-matrix', `${family}-${versionNumber}`)
const reportPath = path.join(evidenceRoot, 'playwright-report.json')
const runPath = path.join(evidenceRoot, 'run.json')
await mkdir(evidenceRoot, { recursive: true })
const startedAt = new Date().toISOString()
let releasePlan
let version = `${family} planned ${versionNumber}`
const authorization = await authorizeBrowserReleaseProbe({
  candidateId,
  family,
  plannedVersion: versionNumber,
  verifyCandidate: () => verifyReleaseCandidate(root),
  verifyFreshness: () => verifyBrowserReleasePlanFreshness(root),
  probeVersion: async () => {
    const versionProbe = execute(executable, ['--version'])
    version = `${versionProbe.stdout}${versionProbe.stderr}`.trim()
    if (versionProbe.status !== 0 || !version) throw new Error(`${family} version probe failed.`)
    const observedVersion = /\b(\d+\.\d+\.\d+\.\d+)\b/.exec(version)?.[1]
    if (!observedVersion) throw new Error(`${family} did not report a four-part stable version.`)
    return { version: observedVersion }
  },
  writeRunning: (binding) => writeFile(runPath, `${JSON.stringify({
    schemaVersion: 1,
    status: 'running',
    startedAt,
    candidateId,
    ...(binding ? { releasePlan: binding } : {}),
    family,
    executable,
    version,
  }, null, 2)}\n`),
  writeFailed: (error, binding) => writeFile(runPath, `${JSON.stringify({
    schemaVersion: 1,
    status: 'failed',
    checkedAt: new Date().toISOString(),
    candidateId,
    ...(binding ? { releasePlan: binding } : {}),
    browser: { family, executable, version, versionNumber },
    phases: { buildExitCode: null, testExitCode: null },
    message: error instanceof Error ? error.message : 'Real-browser release matrix authorization failed.',
  }, null, 2)}\n`),
})
releasePlan = authorization.binding

let failure
let build
let tests
try {
  build = execute('npm', ['run', 'build'])
  process.stdout.write(build.stdout)
  process.stderr.write(build.stderr)
  if (build.status !== 0) throw new Error('Production build failed before real-browser testing.')

  const env = {
    ...process.env,
    ICON_REAL_BROWSER_EXECUTABLE: executable,
    ICON_REAL_BROWSER_LABEL: `${family}-${versionNumber}`,
    ICON_REAL_BROWSER_REPORT: reportPath,
  }
  tests = execute(process.execPath, [
    path.join(root, 'node_modules/@playwright/test/cli.js'),
    'test',
    '--config=playwright.real-browser.config.ts',
  ], env)
  process.stdout.write(tests.stdout)
  process.stderr.write(tests.stderr)
  if (tests.status !== 0) throw new Error(`Real ${family} release matrix failed.`)

  releasePlan = await finalizeBrowserReleaseExecution({
    candidateId,
    family,
    version: versionNumber,
    binding: releasePlan,
    verifyCandidate: () => verifyReleaseCandidate(root),
    verifyFreshness: () => verifyBrowserReleasePlanFreshness(root),
  })
  const reportBytes = await readFile(reportPath)
  const summary = summarizePlaywrightReport(reportBytes)
  await writeFile(runPath, `${JSON.stringify({
    schemaVersion: 1,
    status: 'passed',
    checkedAt: new Date().toISOString(),
    candidateId,
    releasePlan,
    browser: {
      family,
      executable,
      executableSha256: sha256(await readFile(executable)),
      version,
      versionNumber,
    },
    suite: {
      workers: 1,
      retries: 0,
      report: path.relative(root, reportPath),
      sha256: sha256(reportBytes),
      ...summary,
    },
    boundary: 'One installed Chromium-family release only; previous stable, Safari, Firefox, Edge when absent, and iOS Safari remain separate matrix rows.',
  }, null, 2)}\n`)
} catch (error) {
  failure = error
  await writeFile(runPath, `${JSON.stringify({
    schemaVersion: 1,
    status: 'failed',
    checkedAt: new Date().toISOString(),
    candidateId,
    releasePlan,
    browser: { family, executable, version, versionNumber },
    phases: { buildExitCode: build?.status ?? null, testExitCode: tests?.status ?? null },
    message: error instanceof Error ? error.message : 'Real-browser release matrix failed.',
  }, null, 2)}\n`)
}

if (failure) throw failure
