import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { summarizePlaywrightReport } from './real-browser-report.mjs'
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
const candidate = await verifyReleaseCandidate(root)
if (candidate.candidateId !== candidateId) {
  throw new Error('Real-browser candidate ID does not match the current verified release candidate.')
}
const requestedExecutable = option('--executable') ?? await firstExisting(supported[family])
if (!requestedExecutable) throw new Error(`No supported ${family} installation was found; pass --executable explicitly.`)
const executable = path.resolve(requestedExecutable)
await access(executable)

const versionProbe = execute(executable, ['--version'])
const version = `${versionProbe.stdout}${versionProbe.stderr}`.trim()
if (versionProbe.status !== 0 || !version) throw new Error(`${family} version probe failed.`)
const versionNumber = /\b(\d+\.\d+\.\d+\.\d+)\b/.exec(version)?.[1]
if (!versionNumber) throw new Error(`${family} did not report a four-part stable version.`)

const evidenceRoot = path.join(root, '.tmp/browser-matrix', `${family}-${versionNumber}`)
const reportPath = path.join(evidenceRoot, 'playwright-report.json')
const runPath = path.join(evidenceRoot, 'run.json')
await mkdir(evidenceRoot, { recursive: true })
await writeFile(runPath, `${JSON.stringify({
  schemaVersion: 1,
  status: 'running',
  startedAt: new Date().toISOString(),
  candidateId,
  family,
  executable,
  version,
}, null, 2)}\n`)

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

  const verifiedAfterTests = await verifyReleaseCandidate(root)
  if (verifiedAfterTests.candidateId !== candidateId) {
    throw new Error('Release candidate changed during real-browser testing.')
  }
  const reportBytes = await readFile(reportPath)
  const summary = summarizePlaywrightReport(reportBytes)
  await writeFile(runPath, `${JSON.stringify({
    schemaVersion: 1,
    status: 'passed',
    checkedAt: new Date().toISOString(),
    candidateId,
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
    browser: { family, executable, version, versionNumber },
    phases: { buildExitCode: build?.status ?? null, testExitCode: tests?.status ?? null },
    message: error instanceof Error ? error.message : 'Real-browser release matrix failed.',
  }, null, 2)}\n`)
}

if (failure) throw failure
