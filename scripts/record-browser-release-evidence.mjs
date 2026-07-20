import { createHash } from 'node:crypto'
import {
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { summarizePlaywrightReport } from './real-browser-report.mjs'
import { verifyReleaseCandidate } from './release-candidate.mjs'
import {
  MVP_EVIDENCE_RELATIVE_PATH,
  readStoredMvpEvidence,
  verifyMvpEvidence,
} from './verify-mvp-evidence.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const candidatePattern = /^sha256-([0-9a-f]{64})$/
const hashPattern = /^sha256-[0-9a-f]{64}$/
const versionPattern = /^\d+(?:\.\d+){1,3}$/
const runtimePrefix = '.tmp/browser-matrix/'
const persistentPrefix = 'tasks/release-evidence/records/browser/'
const recordCommand = 'npm run release:evidence:browser'
const chromiumFamilies = new Set(['chrome', 'edge'])
const webdriverFamilies = new Set(['firefox', 'safari', 'ios-safari'])

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

function assertSafeRuntimePath(relativePath, label) {
  if (
    typeof relativePath !== 'string'
    || !relativePath.startsWith(runtimePrefix)
    || path.posix.isAbsolute(relativePath)
    || relativePath.includes('\\')
    || relativePath.split('/').some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new Error(`${label} must be a safe file below ${runtimePrefix}.`)
  }
}

async function readRuntimeFile(repositoryRoot, relativePath, label) {
  assertSafeRuntimePath(relativePath, label)
  const resolvedRoot = await realpath(repositoryRoot)
  const absolutePath = path.join(resolvedRoot, ...relativePath.split('/'))
  const stats = await lstat(absolutePath)
  if (!stats.isFile() || stats.isSymbolicLink()) throw new Error(`${label} must be a regular file.`)
  const resolvedPath = await realpath(absolutePath)
  if (!resolvedPath.startsWith(`${path.join(resolvedRoot, '.tmp', 'browser-matrix')}${path.sep}`)) {
    throw new Error(`${label} resolves outside the browser matrix runtime directory.`)
  }
  return { bytes: await readFile(resolvedPath), relativePath }
}

async function assertExternalFileHash(filePath, expectedHash, label) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath) || !hashPattern.test(expectedHash ?? '')) {
    throw new Error(`${label} path or hash is invalid.`)
  }
  const stats = await lstat(filePath)
  if (!stats.isFile() || stats.isSymbolicLink()) throw new Error(`${label} must be a regular file.`)
  if (sha256(await readFile(filePath)) !== expectedHash) throw new Error(`${label} hash changed after the browser run.`)
}

function assertCommonRun(run, candidateId, label) {
  if (
    !run
    || typeof run !== 'object'
    || Array.isArray(run)
    || run.schemaVersion !== 1
    || run.status !== 'passed'
    || run.candidateId !== candidateId
    || typeof run.checkedAt !== 'string'
    || Number.isNaN(Date.parse(run.checkedAt))
    || !run.browser
    || typeof run.browser !== 'object'
  ) {
    throw new Error(`${label} is not a passed current-candidate browser run.`)
  }
  const family = run.browser.family
  const version = run.browser.versionNumber ?? run.browser.version
  if (
    (!chromiumFamilies.has(family) && !webdriverFamilies.has(family))
    || typeof version !== 'string'
    || !versionPattern.test(version)
  ) {
    throw new Error(`${label} has an unsupported browser family or version.`)
  }
  return { family, version }
}

async function loadChromiumRun(repositoryRoot, source, run, identity) {
  const { browser, suite } = run
  if (
    suite?.workers !== 1
    || suite?.retries !== 0
    || !hashPattern.test(suite?.sha256 ?? '')
    || !hashPattern.test(browser.executableSha256 ?? '')
    || typeof browser.version !== 'string'
    || !browser.version.includes(identity.version)
  ) {
    throw new Error(`${identity.family} ${identity.version} run lacks closed zero-retry suite identity.`)
  }
  await assertExternalFileHash(browser.executable, browser.executableSha256, `${identity.family} executable`)
  const report = await readRuntimeFile(repositoryRoot, suite.report, `${identity.family} Playwright report`)
  if (sha256(report.bytes) !== suite.sha256) throw new Error(`${identity.family} Playwright report hash differs from the run.`)
  const summary = summarizePlaywrightReport(report.bytes)
  for (const [key, value] of Object.entries(summary)) {
    if (suite[key] !== value) throw new Error(`${identity.family} Playwright summary differs from the report.`)
  }
  return [
    { filename: `${identity.family}-${identity.version}-run.json`, bytes: source.bytes },
    { filename: `${identity.family}-${identity.version}-playwright-report.json`, bytes: report.bytes },
  ]
}

async function loadWebDriverRun(repositoryRoot, source, run, identity) {
  const { browser, assertions, screenshot } = run
  if (
    !hashPattern.test(browser.executableSha256 ?? '')
    || !hashPattern.test(browser.driverSha256 ?? '')
    || typeof browser.versionOutput !== 'string'
    || !browser.versionOutput.includes(identity.version)
    || assertions?.sourceImported !== true
    || assertions?.projectSaveOpen?.schemaVersion !== 8
    || assertions?.cancelledExportCreatedNoFile !== true
    || assertions?.serviceWorkerControlled !== true
    || assertions?.closedOriginNetworkProbeFailed !== true
    || assertions?.onlineZip?.entries !== 29
    || assertions?.onlineZip?.artifacts !== 28
    || assertions?.offlineZip?.entries !== 29
    || assertions?.offlineZip?.artifacts !== 28
    || !hashPattern.test(screenshot?.sha256 ?? '')
  ) {
    throw new Error(`${identity.family} ${identity.version} run lacks the closed WebDriver artifact contract.`)
  }
  await assertExternalFileHash(browser.executable, browser.executableSha256, `${identity.family} executable`)
  await assertExternalFileHash(browser.driverExecutable, browser.driverSha256, `${identity.family} driver`)
  const screenshotSource = await readRuntimeFile(repositoryRoot, screenshot.path, `${identity.family} screenshot`)
  if (sha256(screenshotSource.bytes) !== screenshot.sha256) {
    throw new Error(`${identity.family} screenshot hash differs from the run.`)
  }
  const extension = path.posix.extname(screenshot.path)
  return [
    { filename: `${identity.family}-${identity.version}-run.json`, bytes: source.bytes },
    { filename: `${identity.family}-${identity.version}-offline${extension}`, bytes: screenshotSource.bytes },
  ]
}

async function loadBrowserRun(repositoryRoot, candidateId, runPath) {
  const source = await readRuntimeFile(repositoryRoot, runPath, 'Browser run')
  let run
  try {
    run = JSON.parse(source.bytes.toString('utf8'))
  } catch (error) {
    throw new Error(`Browser run is not valid JSON: ${error.message}`)
  }
  const identity = assertCommonRun(run, candidateId, runPath)
  const artifacts = chromiumFamilies.has(identity.family)
    ? await loadChromiumRun(repositoryRoot, source, run, identity)
    : await loadWebDriverRun(repositoryRoot, source, run, identity)
  return { ...identity, checkedAt: run.checkedAt, run, artifacts }
}

async function ensureDirectory(repositoryRoot, relativePath) {
  const resolvedRoot = await realpath(repositoryRoot)
  let current = resolvedRoot
  for (const segment of relativePath.split('/')) {
    if (!/^[a-zA-Z0-9._-]+$/.test(segment) || segment === '.' || segment === '..') {
      throw new Error(`Unsafe browser evidence directory segment: ${segment}.`)
    }
    current = path.join(current, segment)
    try {
      const stats = await lstat(current)
      if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error(`${segment} must be a real directory.`)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
      await mkdir(current)
    }
  }
  return current
}

async function writeAtomically(directory, filename, bytes) {
  if (!/^[a-zA-Z0-9._-]+$/.test(filename) || filename.startsWith('.')) {
    throw new Error(`Unsafe browser evidence filename: ${filename}.`)
  }
  const temporary = path.join(directory, `.${filename}.tmp`)
  const destination = path.join(directory, filename)
  await rm(temporary, { force: true })
  try {
    await writeFile(temporary, bytes, { flag: 'wx' })
    await rename(temporary, destination)
  } finally {
    await rm(temporary, { force: true })
  }
}

function artifactReference(relativePrefix, source) {
  return {
    path: `${relativePrefix}${source.filename}`,
    bytes: source.bytes.byteLength,
    sha256: sha256(source.bytes),
  }
}

export async function recordBrowserReleaseEvidence(
  repositoryRoot,
  runPaths,
  { beforeManifestCommit = async () => {} } = {},
) {
  if (!Array.isArray(runPaths) || runPaths.length === 0) throw new Error('At least one browser --run path is required.')
  const initialResult = await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
  const candidate = await verifyReleaseCandidate(repositoryRoot)
  const candidateHash = candidatePattern.exec(candidate.candidateId)?.[1]
  if (!candidateHash || initialResult.candidateId !== candidate.candidateId) {
    throw new Error('Browser evidence requires a synchronized verified release candidate.')
  }
  const manifestPath = path.join(await realpath(repositoryRoot), ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))
  const initialManifestBytes = await readFile(manifestPath)
  const manifest = await readStoredMvpEvidence(repositoryRoot)
  const runs = []
  const identities = new Set()
  for (const runPath of runPaths) {
    const evidence = await loadBrowserRun(repositoryRoot, candidate.candidateId, runPath)
    const key = `${evidence.family}-${evidence.version}`
    if (identities.has(key)) throw new Error(`Duplicate browser evidence row: ${key}.`)
    identities.add(key)
    runs.push(evidence)
  }
  runs.sort((left, right) => `${left.family}-${left.version}`.localeCompare(`${right.family}-${right.version}`))

  const runHash = createHash('sha256')
  for (const evidence of runs) {
    for (const artifact of evidence.artifacts) {
      runHash.update(artifact.filename).update('\0').update(artifact.bytes).update('\0')
    }
  }
  const runId = runHash.digest('hex')
  const relativePrefix = `${persistentPrefix}${candidateHash}/${runId}/`
  const directory = await ensureDirectory(repositoryRoot, relativePrefix.slice(0, -1))
  const artifacts = []
  for (const evidence of runs) {
    for (const source of evidence.artifacts) {
      await writeAtomically(directory, source.filename, source.bytes)
      artifacts.push(artifactReference(relativePrefix, source))
    }
  }

  const gateRecord = {
    schemaVersion: 1,
    candidateId: candidate.candidateId,
    requirementId: 'offline-browser-matrix',
    status: 'passed',
    observedAt: new Date(Math.max(...runs.map((run) => Date.parse(run.checkedAt)))).toISOString(),
    method: 'Candidate-bound real-browser online, Save/Open, atomic export, and offline export matrix',
    environment: {
      os: `${os.platform()} ${os.release()}`,
      architecture: os.arch(),
      node: process.version,
      rows: runs.map(({ family, version, run }) => ({
        family,
        version,
        executableSha256: run.browser.executableSha256,
        driverSha256: run.browser.driverSha256 ?? null,
      })),
    },
    commands: [
      ...runPaths.map((runPath) => `Run the candidate-bound browser command that produced ${runPath}`),
      recordCommand,
    ],
    assertions: [
      ...runs.map(({ family, version }) => `${family} ${version} passed its complete candidate-bound real-browser row.`),
      'These rows are partial matrix evidence only; missing Safari, iOS Safari, or release-freshness authority remains explicit in the requirement blockers.',
    ],
    artifacts,
  }
  const recordBytes = Buffer.from(`${JSON.stringify(gateRecord, null, 2)}\n`)
  const recordFilename = 'gate-offline-browser-matrix-partial.json'
  await writeAtomically(directory, recordFilename, recordBytes)
  const recordReference = {
    path: `${relativePrefix}${recordFilename}`,
    bytes: recordBytes.byteLength,
    sha256: sha256(recordBytes),
    candidateId: candidate.candidateId,
  }

  const requirement = manifest.requirements.find((entry) => entry.id === 'offline-browser-matrix')
  if (!requirement) throw new Error('MVP evidence manifest is missing offline-browser-matrix.')
  const rowSummary = runs.map(({ family, version }) => `${family} ${version}`).join(', ')
  const requirements = manifest.requirements.map((entry) => entry.id === requirement.id ? {
    ...entry,
    status: 'unsupported',
    commands: entry.commands.includes(recordCommand) ? entry.commands : [...entry.commands, recordCommand],
    evidence: [
      ...entry.evidence.filter((reference) => (
        reference.candidateId === candidate.candidateId && !reference.path.startsWith(persistentPrefix)
      )),
      recordReference,
    ],
    blockers: [
      'The complete current release matrix still requires real Safari and real iOS Safari authority plus a current official release catalog for every row.',
    ],
    note: `Candidate-bound partial real-browser rows recorded: ${rowSummary}.`,
  } : entry)
  const updatedManifest = {
    ...manifest,
    overallStatus: requirements.every((entry) => entry.status === 'passed') ? 'passed' : 'incomplete',
    requirements,
  }
  const updatedManifestBytes = Buffer.from(`${JSON.stringify(updatedManifest, null, 2)}\n`)

  await verifyReleaseCandidate(repositoryRoot)
  await beforeManifestCommit()
  if (!(await readFile(manifestPath)).equals(initialManifestBytes)) {
    throw new Error('MVP evidence manifest changed while browser evidence was being recorded.')
  }
  await writeAtomically(path.dirname(manifestPath), path.basename(manifestPath), updatedManifestBytes)
  try {
    const result = await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
    return { ...result, browserRun: relativePrefix.slice(0, -1), rows: [...identities].sort() }
  } catch (error) {
    if ((await readFile(manifestPath)).equals(updatedManifestBytes)) {
      await writeAtomically(path.dirname(manifestPath), path.basename(manifestPath), initialManifestBytes)
    }
    throw error
  }
}

function runArguments(arguments_) {
  if (arguments_.length === 0 || arguments_.length % 2 !== 0) {
    throw new Error('Usage: node scripts/record-browser-release-evidence.mjs --run <path> [--run <path> ...]')
  }
  const paths = []
  for (let index = 0; index < arguments_.length; index += 2) {
    if (arguments_[index] !== '--run' || !arguments_[index + 1]) {
      throw new Error('Usage: node scripts/record-browser-release-evidence.mjs --run <path> [--run <path> ...]')
    }
    paths.push(arguments_[index + 1])
  }
  return paths
}

async function main() {
  const paths = runArguments(process.argv.slice(2))
  console.log(JSON.stringify(await recordBrowserReleaseEvidence(root, paths), null, 2))
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
