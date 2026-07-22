import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { writeReleaseCandidate } from '../../scripts/release-candidate.mjs'
import { writeTestBrowserReleasePlan } from '../release/browser-release-plan.fixture.mjs'
import {
  parseReleaseCandidateId,
  verifyReleaseCandidateBinding,
} from './release-candidate-binding.mjs'

async function createRepository() {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-native-candidate-'))
  const initialized = spawnSync('git', ['init', '--quiet'], { cwd: repositoryRoot, encoding: 'utf8' })
  if (initialized.status !== 0) throw new Error(initialized.stderr)
  await mkdir(path.join(repositoryRoot, 'src'), { recursive: true })
  await mkdir(path.join(repositoryRoot, 'tasks', 'release-evidence'), { recursive: true })
  await writeFile(path.join(repositoryRoot, '.gitignore'), '.tmp/\n')
  await writeFile(path.join(repositoryRoot, 'src', 'app.js'), 'export const value = 1\n')
  await writeTestBrowserReleasePlan(repositoryRoot)
  const candidate = await writeReleaseCandidate(repositoryRoot, '2026-07-19T00:00:00.000Z')
  return { repositoryRoot, candidate }
}

test('parses optional and required release candidate IDs', () => {
  const candidateId = `sha256-${'a'.repeat(64)}`
  assert.equal(parseReleaseCandidateId(undefined), null)
  assert.equal(parseReleaseCandidateId(candidateId), candidateId)
  assert.throws(() => parseReleaseCandidateId(undefined, { required: true }), /required/)
  assert.throws(() => parseReleaseCandidateId('sha256-not-a-digest'), /64-hex digest/)
})

test('verifies the requested native candidate and detects source drift', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))

  const verified = await verifyReleaseCandidateBinding(repositoryRoot, candidate.candidateId, 'Native preflight')
  assert.equal(verified.candidateId, candidate.candidateId)
  await assert.rejects(
    verifyReleaseCandidateBinding(repositoryRoot, `sha256-${'b'.repeat(64)}`, 'Native preflight'),
    /does not match the current verified release candidate/,
  )

  await writeFile(path.join(repositoryRoot, 'src', 'app.js'), 'export const value = 2\n')
  await assert.rejects(
    verifyReleaseCandidateBinding(repositoryRoot, candidate.candidateId, 'Native postflight'),
    /Release candidate no longer matches the repository/,
  )
})
