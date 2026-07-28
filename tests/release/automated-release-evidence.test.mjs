import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { writeReleaseCandidate } from '../../scripts/release-candidate.mjs'
import { writeTestBrowserReleasePlan } from './browser-release-plan.fixture.mjs'
import {
  AUTOMATED_GATE_IDS,
  AUTOMATED_RELEASE_STEPS,
  runAutomatedReleaseEvidence,
} from '../../scripts/run-automated-release-evidence.mjs'
import {
  MVP_EVIDENCE_RELATIVE_PATH,
  MVP_REQUIREMENTS,
  verifyMvpEvidence,
} from '../../scripts/verify-mvp-evidence.mjs'

const statusByRequirement = Object.freeze({
  'native-projects-all-platforms': 'blocked',
  'atomic-download': 'pending',
  'android-artifact-contract': 'blocked',
  'ios-xcode': 'blocked',
  'web-minimal-pwa': 'pending',
  'icon-doctor': 'pending',
  'project-roundtrip': 'pending',
  'shared-rendering': 'blocked',
  'offline-browser-matrix': 'unsupported',
  'task-performance-accessibility': 'blocked',
  'local-only-privacy': 'pending',
  'hostile-input-safety': 'pending',
  'public-information': 'blocked',
  'asset-authorization': 'pending',
})

function requirementEntry(requirement) {
  const status = statusByRequirement[requirement.id]
  return {
    id: requirement.id,
    planText: requirement.planText,
    status,
    commands: [`verify ${requirement.id}`],
    requiredEnvironment: ['candidate-bound environment'],
    evidence: [],
    blockers: ['blocked', 'unsupported'].includes(status) ? [`${requirement.id} external authority is missing.`] : [],
    note: `${requirement.id} has not closed.`,
  }
}

async function createRepository() {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-automated-evidence-'))
  const initialized = spawnSync('git', ['init', '--quiet'], { cwd: repositoryRoot, encoding: 'utf8' })
  if (initialized.status !== 0) throw new Error(initialized.stderr)
  await mkdir(path.join(repositoryRoot, 'src'), { recursive: true })
  await writeFile(path.join(repositoryRoot, '.gitignore'), '.tmp/\n')
  await writeFile(path.join(repositoryRoot, 'src', 'app.js'), 'export const value = 1\n')
  await writeFile(path.join(repositoryRoot, 'package.json'), `${JSON.stringify({
    version: '0.1.0',
    devDependencies: {
      vitest: 'test-vitest',
      '@playwright/test': 'test-playwright',
      vite: 'test-vite',
    },
  }, null, 2)}\n`)
  await writeFile(path.join(repositoryRoot, 'PLAN.md'), [
    '### 17.1 公共 MVP',
    '',
    ...MVP_REQUIREMENTS.map((requirement) => `- [ ] ${requirement.planText}`),
    '',
    '### 17.2 后续里程碑',
    '',
  ].join('\n'))
  await writeTestBrowserReleasePlan(repositoryRoot)
  const candidate = await writeReleaseCandidate(repositoryRoot, '2026-07-19T00:00:00.000Z')
  const manifest = {
    schemaVersion: 1,
    candidateId: candidate.candidateId,
    planSection: 'PLAN.md#17.1',
    generatedAt: candidate.generatedAt,
    overallStatus: 'incomplete',
    requirements: MVP_REQUIREMENTS.map(requirementEntry),
  }
  await writeFile(
    path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')),
    `${JSON.stringify(manifest, null, 2)}\n`,
  )
  return { repositoryRoot, candidate }
}

async function readManifest(repositoryRoot) {
  return JSON.parse(await readFile(
    path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')),
    'utf8',
  ))
}

test('formal unit gate runs the complete Vitest suite with one worker', () => {
  assert.deepEqual(
    AUTOMATED_RELEASE_STEPS.find((step) => step.id === 'unit'),
    { id: 'unit', command: 'npm', args: ['test', '--', '--maxWorkers=1'] },
  )
})

test('serial run persists logs, passes only seven automated gates, and keeps shared rendering blocked', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const calls = []
  let active = false
  const executeStep = async (step) => {
    assert.equal(active, false, 'steps must not overlap')
    active = true
    calls.push(step.id)
    await Promise.resolve()
    active = false
    return { exitCode: 0, signal: null, output: Buffer.from(`${step.id} passed\n`) }
  }

  const result = await runAutomatedReleaseEvidence(repositoryRoot, { executeStep })
  assert.equal(result.status, 'incomplete')
  assert.equal(result.candidateId, candidate.candidateId)
  assert.deepEqual(calls, AUTOMATED_RELEASE_STEPS.map((step) => step.id))
  assert.deepEqual(result.counts, { passed: 7, blocked: 6, pending: 0, unsupported: 1 })

  const manifest = await readManifest(repositoryRoot)
  for (const requirementId of AUTOMATED_GATE_IDS) {
    const requirement = manifest.requirements.find((entry) => entry.id === requirementId)
    assert.equal(requirement.status, 'passed')
    assert.equal(requirement.evidence.length, 1)
    assert.equal(requirement.evidence[0].candidateId, candidate.candidateId)
  }
  const sharedRendering = manifest.requirements.find((entry) => entry.id === 'shared-rendering')
  assert.equal(sharedRendering.status, 'blocked')
  assert.equal(sharedRendering.evidence.length, 1)
  assert.match(sharedRendering.note, /Android framework VectorDrawable reference raster remains blocking/)
  assert.deepEqual(
    await verifyMvpEvidence(repositoryRoot, { requireComplete: false }),
    {
      status: 'incomplete',
      candidateId: candidate.candidateId,
      manifest: MVP_EVIDENCE_RELATIVE_PATH,
      counts: { passed: 7, blocked: 6, pending: 0, unsupported: 1 },
    },
  )

  const summary = JSON.parse(await readFile(path.join(repositoryRoot, result.automatedRun), 'utf8'))
  assert.equal(summary.status, 'passed')
  assert.equal(summary.steps.length, AUTOMATED_RELEASE_STEPS.length)
  assert.ok(summary.steps.every((step) => step.exitCode === 0 && step.log.sha256.startsWith('sha256-')))
})

test('a failed step writes a failed run and clears stale automated passes before execution', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const manifest = await readManifest(repositoryRoot)
  for (const requirement of manifest.requirements) {
    if (!AUTOMATED_GATE_IDS.includes(requirement.id)) continue
    requirement.status = 'passed'
    requirement.blockers = []
    requirement.evidence = [{
      path: 'tasks/release-evidence/records/stale.json',
      bytes: 1,
      sha256: `sha256-${'0'.repeat(64)}`,
      candidateId: candidate.candidateId,
    }]
  }
  await writeFile(
    path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')),
    `${JSON.stringify(manifest, null, 2)}\n`,
  )

  const calls = []
  const result = await runAutomatedReleaseEvidence(repositoryRoot, {
    executeStep: async (step) => {
      calls.push(step.id)
      return {
        exitCode: step.id === 'unit' ? 9 : 0,
        signal: null,
        output: Buffer.from(`${step.id} output\n`),
      }
    },
  })
  assert.deepEqual(calls, ['lint', 'typecheck', 'unit'])
  assert.deepEqual(result, {
    status: 'failed',
    candidateId: candidate.candidateId,
    failedStep: 'unit',
    exitCode: 9,
  })

  const reset = await readManifest(repositoryRoot)
  for (const requirementId of AUTOMATED_GATE_IDS) {
    const requirement = reset.requirements.find((entry) => entry.id === requirementId)
    assert.equal(requirement.status, 'pending')
    assert.deepEqual(requirement.evidence, [])
  }
  const candidateDirectory = candidate.candidateId.slice('sha256-'.length)
  const summary = JSON.parse(await readFile(path.join(
    repositoryRoot,
    'tasks',
    'release-evidence',
    'records',
    'automated',
    candidateDirectory,
    'run.json',
  ), 'utf8'))
  assert.equal(summary.status, 'failed')
  assert.equal(summary.failedStep, 'unit')
  assert.equal(summary.exitCode, 9)
  assert.equal((await verifyMvpEvidence(repositoryRoot, { requireComplete: false })).counts.passed, 0)
})

test('candidate drift after commands prevents passed records from reaching the manifest', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const result = await runAutomatedReleaseEvidence(repositoryRoot, {
    executeStep: async (step) => {
      if (step.id === 'dependency-audit') {
        await writeFile(path.join(repositoryRoot, 'src', 'app.js'), 'export const value = 2\n')
      }
      return { exitCode: 0, signal: null, output: Buffer.from(`${step.id} passed\n`) }
    },
  })
  assert.deepEqual(result, {
    status: 'failed',
    candidateId: candidate.candidateId,
    failedStep: 'candidate-reverify',
    exitCode: 1,
  })
  const manifest = await readManifest(repositoryRoot)
  assert.ok(AUTOMATED_GATE_IDS.every((requirementId) => (
    manifest.requirements.find((requirement) => requirement.id === requirementId).status === 'pending'
  )))
})

test('a refreshed candidate clears stale partial and passed evidence before automation', async (context) => {
  const { repositoryRoot, candidate: previousCandidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const manifest = await readManifest(repositoryRoot)
  const staleReference = {
    path: 'tasks/release-evidence/records/manual/stale.json',
    bytes: 1,
    sha256: `sha256-${'0'.repeat(64)}`,
    candidateId: previousCandidate.candidateId,
  }
  const offlineMatrix = manifest.requirements.find((requirement) => requirement.id === 'offline-browser-matrix')
  offlineMatrix.commands = [`verify browser --candidate-id ${previousCandidate.candidateId}`]
  offlineMatrix.evidence = [staleReference]
  const performance = manifest.requirements.find((requirement) => requirement.id === 'task-performance-accessibility')
  performance.commands = [`ICON_RELEASE_CANDIDATE_ID=${previousCandidate.candidateId} verify performance`]
  const publicInformation = manifest.requirements.find((requirement) => requirement.id === 'public-information')
  publicInformation.commands = [
    `wrangler pages deploy dist --project-name icon --branch main --commit-dirty=true --commit-message "Release candidate ${previousCandidate.candidateId}"`,
  ]
  const nativeProjects = manifest.requirements.find((requirement) => requirement.id === 'native-projects-all-platforms')
  nativeProjects.status = 'passed'
  nativeProjects.blockers = []
  nativeProjects.evidence = [staleReference]
  const sharedRendering = manifest.requirements.find((requirement) => requirement.id === 'shared-rendering')
  sharedRendering.status = 'passed'
  sharedRendering.blockers = []
  sharedRendering.evidence = [staleReference]
  await writeFile(
    path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')),
    `${JSON.stringify(manifest, null, 2)}\n`,
  )

  await writeFile(path.join(repositoryRoot, 'src', 'app.js'), 'export const value = 2\n')
  const candidate = await writeReleaseCandidate(repositoryRoot, '2026-07-19T01:00:00.000Z')
  const result = await runAutomatedReleaseEvidence(repositoryRoot, {
    executeStep: async (step) => ({
      exitCode: 0,
      signal: null,
      output: Buffer.from(`${step.id} passed\n`),
    }),
  })

  assert.equal(result.status, 'incomplete')
  assert.equal(result.candidateId, candidate.candidateId)
  const refreshed = await readManifest(repositoryRoot)
  const refreshedOffline = refreshed.requirements.find((requirement) => requirement.id === 'offline-browser-matrix')
  assert.deepEqual(refreshedOffline.evidence, [])
  assert.deepEqual(refreshedOffline.commands, [`verify browser --candidate-id ${candidate.candidateId}`])
  const refreshedPerformance = refreshed.requirements.find((requirement) => requirement.id === 'task-performance-accessibility')
  assert.deepEqual(
    refreshedPerformance.commands,
    [`ICON_RELEASE_CANDIDATE_ID=${candidate.candidateId} verify performance`],
  )
  const refreshedPublicInformation = refreshed.requirements.find((requirement) => requirement.id === 'public-information')
  assert.deepEqual(refreshedPublicInformation.commands, [
    `wrangler pages deploy dist --project-name icon --branch main --commit-dirty=true --commit-message "Release candidate ${candidate.candidateId}"`,
  ])
  assert.equal(
    [refreshedOffline, refreshedPerformance, refreshedPublicInformation]
      .flatMap((requirement) => requirement.commands)
      .some((command) => command.includes(previousCandidate.candidateId)),
    false,
  )
  const refreshedNative = refreshed.requirements.find((requirement) => requirement.id === 'native-projects-all-platforms')
  assert.equal(refreshedNative.status, 'pending')
  assert.deepEqual(refreshedNative.evidence, [])
  const refreshedShared = refreshed.requirements.find((requirement) => requirement.id === 'shared-rendering')
  assert.equal(refreshedShared.status, 'blocked')
  assert.equal(refreshedShared.evidence.length, 1)
  assert.match(refreshedShared.blockers[0], /Android API 37\.0 framework VectorDrawable reference raster/)
})

test('candidate refresh preserves noncanonical Cloudflare text and unreferenced historical records', async (context) => {
  const { repositoryRoot, candidate: previousCandidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const manifest = await readManifest(repositoryRoot)
  const otherCandidateId = `sha256-${'f'.repeat(64)}`
  const preservedCommands = [
    `Deployment note mentions ${previousCandidate.candidateId}.`,
    `wrangler pages deploy preview --project-name icon --commit-message "Release candidate ${previousCandidate.candidateId}"`,
    `wrangler pages deploy dist --project-name icon --branch main --commit-dirty=true --commit-message "Release candidate ${previousCandidate.candidateId} and ${otherCandidateId}"`,
  ]
  const publicInformation = manifest.requirements.find((requirement) => requirement.id === 'public-information')
  publicInformation.commands = preservedCommands
  await writeFile(
    path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')),
    `${JSON.stringify(manifest, null, 2)}\n`,
  )
  const historicalDirectory = path.join(repositoryRoot, 'tasks', 'release-evidence', 'records', 'deployment', 'historical')
  const historicalPath = path.join(historicalDirectory, 'record.json')
  const historicalBytes = Buffer.from(`${JSON.stringify({
    candidateId: previousCandidate.candidateId,
    command: preservedCommands[0],
  })}\n`)
  await mkdir(historicalDirectory, { recursive: true })
  await writeFile(historicalPath, historicalBytes)

  await writeFile(path.join(repositoryRoot, 'src', 'app.js'), 'export const value = 2\n')
  const candidate = await writeReleaseCandidate(repositoryRoot, '2026-07-19T01:00:00.000Z')
  const result = await runAutomatedReleaseEvidence(repositoryRoot, {
    executeStep: async (step) => ({
      exitCode: 0,
      signal: null,
      output: Buffer.from(`${step.id} passed\n`),
    }),
  })

  assert.equal(result.candidateId, candidate.candidateId)
  const refreshed = await readManifest(repositoryRoot)
  assert.deepEqual(
    refreshed.requirements.find((requirement) => requirement.id === 'public-information').commands,
    preservedCommands,
  )
  assert.deepEqual(await readFile(historicalPath), historicalBytes)
})
