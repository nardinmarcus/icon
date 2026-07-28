import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import {
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyReleaseCandidate } from './release-candidate.mjs'
import {
  MVP_EVIDENCE_RELATIVE_PATH,
  MVP_REQUIREMENTS,
  verifyMvpEvidence,
} from './verify-mvp-evidence.mjs'
import { withMvpEvidenceManifestTransaction } from './mvp-evidence-lock.mjs'

export const AUTOMATED_GATE_IDS = Object.freeze([
  'atomic-download',
  'web-minimal-pwa',
  'icon-doctor',
  'project-roundtrip',
  'local-only-privacy',
  'hostile-input-safety',
  'asset-authorization',
])

export const AUTOMATED_RELEASE_STEPS = Object.freeze([
  Object.freeze({ id: 'lint', command: 'npm', args: Object.freeze(['run', 'lint']) }),
  Object.freeze({ id: 'typecheck', command: 'npm', args: Object.freeze(['run', 'typecheck']) }),
  Object.freeze({ id: 'unit', command: 'npm', args: Object.freeze(['test', '--', '--maxWorkers=1']) }),
  Object.freeze({ id: 'build', command: 'npm', args: Object.freeze(['run', 'build']) }),
  Object.freeze({ id: 'public-release', command: 'npm', args: Object.freeze(['run', 'verify:public-release']) }),
  Object.freeze({
    id: 'e2e-three-engine',
    command: 'npm',
    args: Object.freeze(['run', 'test:e2e', '--', '--workers=1', '--retries=0']),
  }),
  Object.freeze({ id: 'web-generated', command: 'npm', args: Object.freeze(['run', 'toolchain:web:generated']) }),
  Object.freeze({
    id: 'canonical-golden',
    command: 'npm',
    args: Object.freeze(['run', 'test:golden', '--', '--workers=1', '--retries=0']),
  }),
  Object.freeze({ id: 'dependency-audit', command: 'npm', args: Object.freeze(['audit', '--audit-level=low']) }),
])

const gateEvidence = Object.freeze({
  'atomic-download': Object.freeze({
    stepIds: Object.freeze(['unit', 'e2e-three-engine']),
    method: 'Atomic export unit regressions and production three-engine E2E',
    assertions: Object.freeze([
      'Cancellation, warning review, corrupt packaging, and successful download regressions completed without retry.',
      'The production Chromium, Firefox, and WebKit matrix completed with one worker and zero retries.',
    ]),
  }),
  'web-minimal-pwa': Object.freeze({
    stepIds: Object.freeze(['web-generated']),
    method: 'Generated product ZIP consumed by the minimal Web PWA project',
    assertions: Object.freeze([
      'The generated regular, maskable, ICO, and manifest-fragment artifacts passed the Web consumer project.',
    ]),
  }),
  'icon-doctor': Object.freeze({
    stepIds: Object.freeze(['unit', 'e2e-three-engine', 'web-generated']),
    method: 'Unit, production browser, and generated-consumer Doctor verification',
    assertions: Object.freeze([
      'Doctor severity, confirmation, root report, artifact coverage, and generated-consumer checks passed.',
    ]),
  }),
  'project-roundtrip': Object.freeze({
    stepIds: Object.freeze(['unit', 'e2e-three-engine']),
    method: 'Versioned project schema unit regressions and production browser flows',
    assertions: Object.freeze([
      'Current roundtrip, historical migrations, recovery, and future-schema read-only regressions passed.',
    ]),
  }),
  'local-only-privacy': Object.freeze({
    stepIds: Object.freeze(['unit', 'build', 'public-release', 'e2e-three-engine']),
    method: 'Candidate source tests plus production privacy, CSP, offline, and browser-flow verification',
    assertions: Object.freeze([
      'The candidate local processing, browser-direct official Iconify boundary, privacy disclosure, and offline flows passed their automated contracts.',
    ]),
  }),
  'hostile-input-safety': Object.freeze({
    stepIds: Object.freeze(['unit', 'e2e-three-engine']),
    method: 'Hostile SVG/raster/project unit regressions and production browser validation flows',
    assertions: Object.freeze([
      'Dangerous SVG and damaged, multi-frame, oversized, or invalid raster/project inputs passed atomic rejection regressions.',
    ]),
  }),
  'asset-authorization': Object.freeze({
    stepIds: Object.freeze(['unit', 'build', 'public-release', 'dependency-audit']),
    method: 'Versioned asset registries, notice hashes, production public-release verification, and dependency audit',
    assertions: Object.freeze([
      'Bundled samples, fonts, license texts, package notices, and production public information matched their versioned integrity contracts.',
      'The low-severity dependency audit completed successfully.',
    ]),
  }),
})

const sharedRenderingEvidence = Object.freeze({
  stepIds: Object.freeze(['e2e-three-engine', 'canonical-golden']),
  method: 'Production cross-browser structure and canonical Chromium bitmap golden',
  assertions: Object.freeze([
    'The production three-engine structural matrix and canonical bitmap golden passed with zero retries.',
    'This is partial evidence only; it does not establish Android framework VectorDrawable reference rasterization.',
  ]),
})
const sharedRenderingBlocker = 'Android API 37.0 framework VectorDrawable reference raster evidence has not been recorded for this candidate.'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const recordsPrefix = 'tasks/release-evidence/records/automated/'
const sha256Pattern = /^sha256-([0-9a-f]{64})$/
const candidateArgumentPattern = /(--candidate-id(?:=|\s+)|ICON_RELEASE_CANDIDATE_ID=)sha256-[0-9a-f]{64}\b/g
const cloudflareDeploymentCandidatePrefix = 'wrangler pages deploy dist --project-name icon --branch main --commit-dirty=true --commit-message "Release candidate '
const cloudflareDeploymentCandidateSuffix = '"'

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

function formatCommand(step) {
  return [step.command, ...step.args].join(' ')
}

async function ensureRealDirectory(repositoryRoot, relativeSegments) {
  const resolvedRoot = await realpath(repositoryRoot)
  let current = resolvedRoot
  for (const segment of relativeSegments) {
    if (!/^[a-zA-Z0-9._-]+$/.test(segment) || segment === '.' || segment === '..') {
      throw new Error(`Unsafe automated evidence directory segment: ${segment}.`)
    }
    current = path.join(current, segment)
    try {
      const stats = await lstat(current)
      if (!stats.isDirectory() || stats.isSymbolicLink()) {
        throw new Error(`${path.relative(resolvedRoot, current)} must be a real directory, not a symlink.`)
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
      await mkdir(current)
    }
  }
  const resolvedDirectory = await realpath(current)
  if (resolvedDirectory !== path.join(resolvedRoot, ...relativeSegments)) {
    throw new Error('Automated evidence directory resolves outside the repository.')
  }
  return resolvedDirectory
}

async function writeAtomically(directory, filename, bytes) {
  if (!/^[a-zA-Z0-9._-]+$/.test(filename) || filename.startsWith('.')) {
    throw new Error(`Unsafe automated evidence filename: ${filename}.`)
  }
  const temporaryPath = path.join(directory, `.${filename}.tmp`)
  const outputPath = path.join(directory, filename)
  await rm(temporaryPath, { force: true })
  try {
    await writeFile(temporaryPath, bytes, { flag: 'wx' })
    await rename(temporaryPath, outputPath)
  } finally {
    await rm(temporaryPath, { force: true })
  }
  return outputPath
}

async function writeJsonAtomically(directory, filename, value) {
  const bytes = Buffer.from(`${JSON.stringify(value, null, 2)}\n`)
  await writeAtomically(directory, filename, bytes)
  return bytes
}

function assertRunnableManifest(manifest, candidateId) {
  if (
    !manifest
    || typeof manifest !== 'object'
    || Array.isArray(manifest)
    || manifest.schemaVersion !== 1
    || manifest.candidateId !== candidateId
    || !Array.isArray(manifest.requirements)
    || manifest.requirements.length !== MVP_REQUIREMENTS.length
  ) {
    throw new Error('MVP evidence manifest must be synchronized to the verified candidate before automation.')
  }
  for (let index = 0; index < MVP_REQUIREMENTS.length; index += 1) {
    if (manifest.requirements[index]?.id !== MVP_REQUIREMENTS[index].id) {
      throw new Error('MVP evidence manifest requirement order does not match PLAN §17.1.')
    }
  }
}

function refreshCommandCandidate(command, candidateId) {
  const refreshedArguments = command.replace(candidateArgumentPattern, `$1${candidateId}`)
  if (
    !refreshedArguments.startsWith(cloudflareDeploymentCandidatePrefix)
    || !refreshedArguments.endsWith(cloudflareDeploymentCandidateSuffix)
  ) {
    return refreshedArguments
  }
  const embeddedCandidate = refreshedArguments.slice(
    cloudflareDeploymentCandidatePrefix.length,
    -cloudflareDeploymentCandidateSuffix.length,
  )
  if (!sha256Pattern.test(embeddedCandidate)) return refreshedArguments
  return `${cloudflareDeploymentCandidatePrefix}${candidateId}${cloudflareDeploymentCandidateSuffix}`
}

function prepareManifestForRun(manifest, candidateId) {
  return {
    ...manifest,
    overallStatus: 'incomplete',
    requirements: manifest.requirements.map((requirement) => {
      const candidateEvidence = requirement.evidence.filter((reference) => reference?.candidateId === candidateId)
      const clearedPreviousCandidate = candidateEvidence.length !== requirement.evidence.length
      const candidateRequirement = {
        ...requirement,
        commands: requirement.commands.map((command) => refreshCommandCandidate(command, candidateId)),
        evidence: candidateEvidence,
        ...(clearedPreviousCandidate
          ? {
              note: requirement.status === 'passed'
                ? 'Previous-candidate passed evidence was cleared; this requirement is pending current-candidate evidence.'
                : 'Previous-candidate partial evidence was cleared; the listed current environment blockers still apply.',
            }
          : {}),
      }
      if (AUTOMATED_GATE_IDS.includes(requirement.id)) {
        return {
          ...candidateRequirement,
          status: 'pending',
          evidence: [],
          blockers: [],
          note: 'Automated candidate-bound evidence was cleared before the current run.',
        }
      }
      if (requirement.id === 'shared-rendering') {
        const retainedEvidence = candidateEvidence.filter((reference) => !reference.path.startsWith(recordsPrefix))
        return {
          ...candidateRequirement,
          ...(candidateRequirement.status === 'passed' && retainedEvidence.length === 0
            ? {
                status: 'pending',
                blockers: [],
                note: 'Previous automated rendering evidence was cleared; this requirement is pending current-candidate authority.',
              }
            : {}),
          evidence: retainedEvidence,
        }
      }
      if (candidateRequirement.status === 'passed' && candidateEvidence.length === 0) {
        return {
          ...candidateRequirement,
          status: 'pending',
          blockers: [],
        }
      }
      return candidateRequirement
    }),
  }
}

async function resetCandidateRunDirectory(repositoryRoot, candidateId) {
  const match = candidateId.match(sha256Pattern)
  if (!match) throw new Error('Automated evidence requires a valid SHA-256 candidate ID.')
  const automatedRoot = await ensureRealDirectory(
    repositoryRoot,
    ['tasks', 'release-evidence', 'records', 'automated'],
  )
  const runRoot = path.join(automatedRoot, match[1])
  try {
    const stats = await lstat(runRoot)
    if (!stats.isDirectory() || stats.isSymbolicLink() || await realpath(runRoot) !== runRoot) {
      throw new Error('Candidate automated evidence path must be a real repository directory.')
    }
    await rm(runRoot, { recursive: true })
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  await mkdir(runRoot)
  return {
    absolutePath: runRoot,
    relativePrefix: `${recordsPrefix}${match[1]}/`,
  }
}

function defaultExecuteStep(step, repositoryRoot) {
  const command = process.platform === 'win32' && step.command === 'npm' ? 'npm.cmd' : step.command
  return new Promise((resolve) => {
    const child = spawn(command, [...step.args], {
      cwd: repositoryRoot,
      env: { ...process.env, CI: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const output = []
    child.stdout.on('data', (chunk) => {
      output.push(Buffer.from(chunk))
      process.stdout.write(chunk)
    })
    child.stderr.on('data', (chunk) => {
      output.push(Buffer.from(chunk))
      process.stderr.write(chunk)
    })
    child.on('error', (error) => {
      output.push(Buffer.from(`\nUnable to start command: ${error.message}\n`))
      resolve({ exitCode: 1, signal: null, output: Buffer.concat(output) })
    })
    child.on('close', (exitCode, signal) => {
      resolve({ exitCode: exitCode ?? 1, signal, output: Buffer.concat(output) })
    })
  })
}

function artifactReference(relativePath, bytes) {
  return { path: relativePath, bytes: bytes.byteLength, sha256: sha256(bytes) }
}

function evidenceReference(relativePath, bytes, candidateId) {
  return { ...artifactReference(relativePath, bytes), candidateId }
}

async function readEnvironment(repositoryRoot) {
  const packageMetadata = JSON.parse(await readFile(path.join(repositoryRoot, 'package.json'), 'utf8'))
  return {
    os: `${process.platform} ${process.arch}`,
    node: process.version,
    packageVersion: packageMetadata.version,
    vitest: packageMetadata.devDependencies?.vitest,
    playwright: packageMetadata.devDependencies?.['@playwright/test'],
    vite: packageMetadata.devDependencies?.vite,
    ci: true,
    workers: 1,
    retries: 0,
  }
}

async function writeGateRecord({
  runRoot,
  relativePrefix,
  candidateId,
  requirementId,
  definition,
  environment,
  summaryArtifact,
  stepArtifacts,
  observedAt,
}) {
  const filename = `gate-${requirementId}.json`
  const relativePath = `${relativePrefix}${filename}`
  const record = {
    schemaVersion: 1,
    candidateId,
    requirementId,
    status: 'passed',
    observedAt,
    method: definition.method,
    environment,
    commands: definition.stepIds.map((stepId) => formatCommand(
      AUTOMATED_RELEASE_STEPS.find((step) => step.id === stepId),
    )),
    assertions: [...definition.assertions],
    artifacts: [
      summaryArtifact,
      ...definition.stepIds.map((stepId) => stepArtifacts.get(stepId)),
    ],
  }
  const bytes = await writeJsonAtomically(runRoot, filename, record)
  return evidenceReference(relativePath, bytes, candidateId)
}

function finishFailedRun(summary, failedStep, message, exitCode = 1) {
  return {
    ...summary,
    status: 'failed',
    failedStep,
    failure: message,
    finishedAt: new Date().toISOString(),
    exitCode,
  }
}

export async function runAutomatedReleaseEvidence(
  repositoryRoot,
  { executeStep = defaultExecuteStep } = {},
) {
  const candidate = await verifyReleaseCandidate(repositoryRoot)
  let resetManifest
  let resetManifestBytes
  await withMvpEvidenceManifestTransaction(repositoryRoot, async ({ commit, readManifestBytes }) => {
    const existingManifestBytes = await readManifestBytes()
    let existingManifest
    try {
      existingManifest = JSON.parse(existingManifestBytes.toString('utf8'))
    } catch (error) {
      throw new Error(`MVP evidence manifest is not valid JSON: ${error.message}`)
    }
    assertRunnableManifest(existingManifest, candidate.candidateId)
    resetManifest = prepareManifestForRun(existingManifest, candidate.candidateId)
    resetManifestBytes = Buffer.from(`${JSON.stringify(resetManifest, null, 2)}\n`)
    await commit({
      expectedBytes: existingManifestBytes,
      updatedBytes: resetManifestBytes,
      changedMessage: 'MVP evidence manifest changed before automated evidence reset.',
      verificationMessage: 'MVP evidence manifest changed before the automated evidence reset was verified.',
      verify: () => verifyMvpEvidence(repositoryRoot, { requireComplete: false }),
    })
  })

  const runDirectory = await resetCandidateRunDirectory(repositoryRoot, candidate.candidateId)
  const startedAt = new Date().toISOString()
  let summary = {
    schemaVersion: 1,
    candidateId: candidate.candidateId,
    status: 'running',
    startedAt,
    finishedAt: null,
    exitCode: null,
    failedStep: null,
    failure: null,
    steps: [],
  }
  await writeJsonAtomically(runDirectory.absolutePath, 'run.json', summary)
  const stepArtifacts = new Map()

  for (let index = 0; index < AUTOMATED_RELEASE_STEPS.length; index += 1) {
    const step = AUTOMATED_RELEASE_STEPS[index]
    const stepStartedAt = new Date().toISOString()
    const started = performance.now()
    process.stdout.write(`\n[release-evidence] ${formatCommand(step)}\n`)
    let execution
    try {
      execution = await executeStep(step, repositoryRoot)
    } catch (error) {
      execution = { exitCode: 1, signal: null, output: Buffer.from(`${error.stack ?? error.message}\n`) }
    }
    const stepFinishedAt = new Date().toISOString()
    const output = Buffer.isBuffer(execution.output) ? execution.output : Buffer.from(String(execution.output ?? ''))
    const header = Buffer.from([
      `$ ${formatCommand(step)}`,
      `startedAt=${stepStartedAt}`,
      '',
    ].join('\n'))
    const footer = Buffer.from([
      '',
      `finishedAt=${stepFinishedAt}`,
      `exitCode=${execution.exitCode}`,
      `signal=${execution.signal ?? ''}`,
      '',
    ].join('\n'))
    const logBytes = Buffer.concat([header, output, footer])
    const logFilename = `${String(index + 1).padStart(2, '0')}-${step.id}.log`
    await writeAtomically(runDirectory.absolutePath, logFilename, logBytes)
    const logReference = artifactReference(`${runDirectory.relativePrefix}${logFilename}`, logBytes)
    stepArtifacts.set(step.id, logReference)
    summary = {
      ...summary,
      steps: [...summary.steps, {
        id: step.id,
        command: formatCommand(step),
        startedAt: stepStartedAt,
        finishedAt: stepFinishedAt,
        durationMs: Number((performance.now() - started).toFixed(2)),
        exitCode: execution.exitCode,
        signal: execution.signal ?? null,
        log: logReference,
      }],
    }
    await writeJsonAtomically(runDirectory.absolutePath, 'run.json', summary)
    if (execution.exitCode !== 0) {
      summary = finishFailedRun(
        summary,
        step.id,
        `${formatCommand(step)} exited with ${execution.exitCode}.`,
        execution.exitCode,
      )
      await writeJsonAtomically(runDirectory.absolutePath, 'run.json', summary)
      return { status: 'failed', candidateId: candidate.candidateId, failedStep: step.id, exitCode: execution.exitCode }
    }
  }

  try {
    await verifyReleaseCandidate(repositoryRoot)
    const currentManifestBytes = await readFile(path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')))
    if (!currentManifestBytes.equals(resetManifestBytes)) {
      throw new Error('MVP evidence manifest changed while automated gates were running.')
    }
  } catch (error) {
    summary = finishFailedRun(summary, 'candidate-reverify', error.message)
    await writeJsonAtomically(runDirectory.absolutePath, 'run.json', summary)
    return { status: 'failed', candidateId: candidate.candidateId, failedStep: 'candidate-reverify', exitCode: 1 }
  }

  const finishedAt = new Date().toISOString()
  summary = { ...summary, status: 'passed', finishedAt, exitCode: 0 }
  const summaryBytes = await writeJsonAtomically(runDirectory.absolutePath, 'run.json', summary)
  const summaryArtifact = artifactReference(`${runDirectory.relativePrefix}run.json`, summaryBytes)
  const environment = await readEnvironment(repositoryRoot)
  const references = new Map()

  for (const requirementId of AUTOMATED_GATE_IDS) {
    references.set(requirementId, await writeGateRecord({
      runRoot: runDirectory.absolutePath,
      relativePrefix: runDirectory.relativePrefix,
      candidateId: candidate.candidateId,
      requirementId,
      definition: gateEvidence[requirementId],
      environment,
      summaryArtifact,
      stepArtifacts,
      observedAt: finishedAt,
    }))
  }
  const sharedReference = await writeGateRecord({
    runRoot: runDirectory.absolutePath,
    relativePrefix: runDirectory.relativePrefix,
    candidateId: candidate.candidateId,
    requirementId: 'shared-rendering',
    definition: sharedRenderingEvidence,
    environment,
    summaryArtifact,
    stepArtifacts,
    observedAt: finishedAt,
  })

  const passedManifest = {
    ...resetManifest,
    overallStatus: 'incomplete',
    requirements: resetManifest.requirements.map((requirement) => {
      if (AUTOMATED_GATE_IDS.includes(requirement.id)) {
        return {
          ...requirement,
          status: 'passed',
          evidence: [references.get(requirement.id)],
          blockers: [],
          note: 'Candidate-bound automated release gates passed; see the hashed persistent record.',
        }
      }
      if (requirement.id === 'shared-rendering') {
        return {
          ...requirement,
          status: 'blocked',
          evidence: [...requirement.evidence, sharedReference],
          blockers: [sharedRenderingBlocker],
          note: 'Cross-browser structure and the canonical bitmap golden passed; Android framework VectorDrawable reference raster remains blocking.',
        }
      }
      return requirement
    }),
  }

  try {
    const result = await withMvpEvidenceManifestTransaction(repositoryRoot, async ({ commit }) => {
      await verifyReleaseCandidate(repositoryRoot)
      const passedManifestBytes = Buffer.from(`${JSON.stringify(passedManifest, null, 2)}\n`)
      return commit({
        expectedBytes: resetManifestBytes,
        updatedBytes: passedManifestBytes,
        changedMessage: 'MVP evidence manifest changed before automated evidence finalization.',
        verificationMessage: 'MVP evidence manifest changed before automated evidence finalization was verified.',
        verify: () => verifyMvpEvidence(repositoryRoot, { requireComplete: false }),
      })
    })
    return { ...result, automatedRun: `${runDirectory.relativePrefix}run.json` }
  } catch (error) {
    summary = finishFailedRun(summary, 'evidence-finalize', error.message)
    await writeJsonAtomically(runDirectory.absolutePath, 'run.json', summary)
    return { status: 'failed', candidateId: candidate.candidateId, failedStep: 'evidence-finalize', exitCode: 1 }
  }
}

async function main() {
  if (process.argv.length !== 2) {
    throw new Error('Usage: node scripts/run-automated-release-evidence.mjs')
  }
  const result = await runAutomatedReleaseEvidence(root)
  console.log(JSON.stringify(result, null, 2))
  if (result.status === 'failed') process.exitCode = result.exitCode || 1
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
