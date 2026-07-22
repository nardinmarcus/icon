import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { writeReleaseCandidate } from '../../scripts/release-candidate.mjs'
import { writeTestBrowserReleasePlan } from './browser-release-plan.fixture.mjs'
import {
  IncompleteMvpEvidenceError,
  MVP_EVIDENCE_RELATIVE_PATH,
  MVP_REQUIREMENTS,
  verifyMvpEvidence,
} from '../../scripts/verify-mvp-evidence.mjs'

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

async function createRepository() {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-mvp-evidence-'))
  const initialized = spawnSync('git', ['init', '--quiet'], { cwd: repositoryRoot, encoding: 'utf8' })
  if (initialized.status !== 0) throw new Error(initialized.stderr)
  await mkdir(path.join(repositoryRoot, 'src'), { recursive: true })
  await writeFile(path.join(repositoryRoot, '.gitignore'), '.tmp/\n')
  await writeFile(path.join(repositoryRoot, 'src', 'app.js'), 'export const value = 1\n')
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
  return { repositoryRoot, candidate }
}

function pendingRequirement(requirement) {
  return {
    id: requirement.id,
    planText: requirement.planText,
    status: 'pending',
    commands: [`verify ${requirement.id}`],
    requiredEnvironment: ['candidate-bound test environment'],
    evidence: [],
    blockers: [],
    note: 'Candidate-bound evidence has not been recorded.',
  }
}

function evidenceManifest(candidateId, requirements = MVP_REQUIREMENTS.map(pendingRequirement)) {
  return {
    schemaVersion: 1,
    candidateId,
    planSection: 'PLAN.md#17.1',
    generatedAt: '2026-07-19T00:00:01.000Z',
    overallStatus: requirements.every((requirement) => requirement.status === 'passed') ? 'passed' : 'incomplete',
    requirements,
  }
}

async function writeManifest(repositoryRoot, manifest) {
  await writeFile(
    path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')),
    `${JSON.stringify(manifest, null, 2)}\n`,
  )
}

async function writePassedRecord(repositoryRoot, candidateId, requirementId, suffix = requirementId) {
  const relativePath = `tasks/release-evidence/records/${suffix}.json`
  const absolutePath = path.join(repositoryRoot, ...relativePath.split('/'))
  await mkdir(path.dirname(absolutePath), { recursive: true })
  const record = {
    schemaVersion: 1,
    candidateId,
    requirementId,
    status: 'passed',
    observedAt: '2026-07-19T00:00:02.000Z',
    method: 'Deterministic test evidence',
    environment: { runner: 'node:test' },
    commands: [`verify ${requirementId}`],
    assertions: ['The requirement-specific contract passed.'],
    artifacts: [],
  }
  const bytes = Buffer.from(`${JSON.stringify(record, null, 2)}\n`)
  await writeFile(absolutePath, bytes)
  return {
    path: relativePath,
    bytes: bytes.byteLength,
    sha256: sha256(bytes),
    candidateId,
  }
}

test('accepts an honest 14-item incomplete manifest without treating it as release-ready', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const requirements = MVP_REQUIREMENTS.map(pendingRequirement)
  requirements[0] = {
    ...requirements[0],
    status: 'blocked',
    blockers: ['Android and iOS authoritative native environments are unavailable.'],
    note: 'The cross-platform authority gate is blocked.',
  }
  requirements[8] = {
    ...requirements[8],
    status: 'unsupported',
    blockers: ['Playwright WebKit is not real Safari or iOS Safari evidence.'],
    note: 'This automation environment cannot establish the required browser authority.',
  }
  await writeManifest(repositoryRoot, evidenceManifest(candidate.candidateId, requirements))

  const result = await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
  assert.equal(result.status, 'incomplete')
  assert.deepEqual(result.counts, { passed: 0, blocked: 1, pending: 12, unsupported: 1 })
  await assert.rejects(
    verifyMvpEvidence(repositoryRoot),
    (error) => error instanceof IncompleteMvpEvidenceError && error.result.candidateId === candidate.candidateId,
  )
})

test('requires the exact 14 PLAN §17.1 requirements in canonical order', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const requirements = MVP_REQUIREMENTS.map(pendingRequirement)
  await writeManifest(repositoryRoot, evidenceManifest(candidate.candidateId, requirements.slice(0, -1)))
  await assert.rejects(verifyMvpEvidence(repositoryRoot, { requireComplete: false }), /metadata or candidate binding is invalid/)

  const changed = MVP_REQUIREMENTS.map(pendingRequirement)
  changed[0].planText = 'A weakened substitute.'
  await writeManifest(repositoryRoot, evidenceManifest(candidate.candidateId, changed))
  await assert.rejects(verifyMvpEvidence(repositoryRoot, { requireComplete: false }), /must exactly match PLAN\.md/)
})

test('rejects drift between PLAN §17.1 and the evidence schema', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  await writeManifest(repositoryRoot, evidenceManifest(candidate.candidateId))
  const planPath = path.join(repositoryRoot, 'PLAN.md')
  const plan = await readFile(planPath, 'utf8')
  await writeFile(planPath, plan.replace(MVP_REQUIREMENTS[0].planText, 'A weakened release requirement.'))

  await assert.rejects(
    verifyMvpEvidence(repositoryRoot, { requireComplete: false }),
    /Release candidate no longer matches the repository/,
  )
  await writeReleaseCandidate(repositoryRoot, '2026-07-19T00:00:03.000Z')
  const refreshedCandidate = await readFile(
    path.join(repositoryRoot, 'tasks', 'release-evidence', 'release-candidate.json'),
    'utf8',
  ).then(JSON.parse)
  const refreshedManifest = evidenceManifest(refreshedCandidate.candidateId)
  await writeManifest(repositoryRoot, refreshedManifest)
  await assert.rejects(
    verifyMvpEvidence(repositoryRoot, { requireComplete: false }),
    /requirements drifted from the machine-verifiable evidence schema/,
  )
})

test('passed status requires a hashed candidate-bound persistent JSON record', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const requirements = MVP_REQUIREMENTS.map(pendingRequirement)
  requirements[0] = { ...requirements[0], status: 'passed', note: 'Claimed without a record.' }
  await writeManifest(repositoryRoot, evidenceManifest(candidate.candidateId, requirements))
  await assert.rejects(verifyMvpEvidence(repositoryRoot, { requireComplete: false }), /passed status requires evidence/)

  requirements[0].evidence = [{
    path: '.tmp/toolchains/android/run.json',
    bytes: 1,
    sha256: `sha256-${'0'.repeat(64)}`,
    candidateId: candidate.candidateId,
  }]
  await writeManifest(repositoryRoot, evidenceManifest(candidate.candidateId, requirements))
  await assert.rejects(verifyMvpEvidence(repositoryRoot, { requireComplete: false }), /runtime caches are not evidence/)
})

test('verifies record bytes, record candidate identity, and valid passed evidence', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const requirements = MVP_REQUIREMENTS.map(pendingRequirement)
  const reference = await writePassedRecord(repositoryRoot, candidate.candidateId, requirements[0].id)
  requirements[0] = {
    ...requirements[0],
    status: 'passed',
    evidence: [reference],
    note: 'Candidate-bound record exists.',
  }
  await writeManifest(repositoryRoot, evidenceManifest(candidate.candidateId, requirements))
  assert.equal((await verifyMvpEvidence(repositoryRoot, { requireComplete: false })).counts.passed, 1)

  const tampered = JSON.parse(await readFile(path.join(repositoryRoot, reference.path), 'utf8'))
  tampered.assertions.push('Tampered after hashing.')
  await writeFile(path.join(repositoryRoot, reference.path), `${JSON.stringify(tampered, null, 2)}\n`)
  await assert.rejects(verifyMvpEvidence(repositoryRoot, { requireComplete: false }), /hash or byte length does not match/)

  const wrongCandidate = `sha256-${'f'.repeat(64)}`
  const wrongReference = await writePassedRecord(repositoryRoot, wrongCandidate, requirements[0].id, 'wrong-candidate')
  wrongReference.candidateId = candidate.candidateId
  requirements[0].evidence = [wrongReference]
  await writeManifest(repositoryRoot, evidenceManifest(candidate.candidateId, requirements))
  await assert.rejects(verifyMvpEvidence(repositoryRoot, { requireComplete: false }), /candidate-bound passed record schema/)
})

test('returns passed only when all 14 requirements have valid records', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const requirements = []
  for (const requirement of MVP_REQUIREMENTS) {
    requirements.push({
      ...pendingRequirement(requirement),
      status: 'passed',
      evidence: [await writePassedRecord(repositoryRoot, candidate.candidateId, requirement.id)],
      note: 'Candidate-bound record exists.',
    })
  }
  await writeManifest(repositoryRoot, evidenceManifest(candidate.candidateId, requirements))

  const result = await verifyMvpEvidence(repositoryRoot)
  assert.equal(result.status, 'passed')
  assert.deepEqual(result.counts, { passed: 14, blocked: 0, pending: 0, unsupported: 0 })
})
