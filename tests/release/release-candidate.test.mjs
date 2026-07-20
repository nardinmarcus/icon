import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  CANDIDATE_RELATIVE_PATH,
  buildReleaseCandidate,
  verifyReleaseCandidate,
  writeReleaseCandidate,
} from '../../scripts/release-candidate.mjs'

async function createRepository() {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-release-candidate-'))
  const initialized = spawnSync('git', ['init', '--quiet'], { cwd: repositoryRoot, encoding: 'utf8' })
  if (initialized.status !== 0) throw new Error(initialized.stderr)
  await mkdir(path.join(repositoryRoot, 'src'), { recursive: true })
  await mkdir(path.join(repositoryRoot, 'tasks', 'release-evidence'), { recursive: true })
  await writeFile(path.join(repositoryRoot, '.gitignore'), 'ignored/\n.tmp/\n')
  await writeFile(path.join(repositoryRoot, 'src', 'app.js'), 'export const value = 1\n')
  return repositoryRoot
}

test('builds a canonical manifest from Git-visible files and exact exclusions', async (context) => {
  const repositoryRoot = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  await mkdir(path.join(repositoryRoot, 'ignored'), { recursive: true })
  await writeFile(path.join(repositoryRoot, 'ignored', 'cache.json'), '{}\n')
  await writeFile(path.join(repositoryRoot, 'tasks', 'release-evidence', 'old-record.json'), '{}\n')
  await writeFile(path.join(repositoryRoot, 'tasks', 'slice5b-accessibility-audit.md'), 'mutable evidence\n')
  await writeFile(path.join(repositoryRoot, 'tasks', 'slice5b-performance-baseline.md'), 'mutable evidence\n')
  await writeFile(path.join(repositoryRoot, 'tasks', 'slice5b-acceptance-matrix.md'), 'versioned protocol\n')

  const candidate = await buildReleaseCandidate(repositoryRoot, '2026-07-19T00:00:00.000Z')
  assert.deepEqual(candidate.files.map((file) => file.path), [
    '.gitignore',
    'src/app.js',
    'tasks/slice5b-acceptance-matrix.md',
  ])
  assert.equal(candidate.fileCount, 3)
  assert.match(candidate.candidateId, /^sha256-[0-9a-f]{64}$/)

  await writeReleaseCandidate(repositoryRoot, '2026-07-19T00:00:00.000Z')
  assert.equal((await verifyReleaseCandidate(repositoryRoot)).candidateId, candidate.candidateId)
  const stored = JSON.parse(await readFile(path.join(repositoryRoot, CANDIDATE_RELATIVE_PATH), 'utf8'))
  assert.deepEqual(stored.exclusions.exactPaths, [
    'tasks/slice5b-accessibility-audit.md',
    'tasks/slice5b-performance-baseline.md',
  ])
  assert.deepEqual(stored.exclusions.prefixes, ['tasks/release-evidence/'])
})

test('verify detects changed, added, and deleted candidate files', async (context) => {
  const repositoryRoot = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  await writeReleaseCandidate(repositoryRoot, '2026-07-19T00:00:00.000Z')

  await writeFile(path.join(repositoryRoot, 'src', 'app.js'), 'export const value = 2\n')
  await assert.rejects(verifyReleaseCandidate(repositoryRoot), /changed: src\/app\.js/)
  await writeFile(path.join(repositoryRoot, 'src', 'app.js'), 'export const value = 1\n')
  assert.equal((await verifyReleaseCandidate(repositoryRoot)).fileCount, 2)

  await writeFile(path.join(repositoryRoot, 'src', 'new.js'), 'export const added = true\n')
  await assert.rejects(verifyReleaseCandidate(repositoryRoot), /added: src\/new\.js/)
  await rm(path.join(repositoryRoot, 'src', 'new.js'))
  await rm(path.join(repositoryRoot, 'src', 'app.js'))
  await assert.rejects(verifyReleaseCandidate(repositoryRoot), /deleted: src\/app\.js/)
})

test('ignored files and post-candidate evidence do not change identity', async (context) => {
  const repositoryRoot = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const stored = await writeReleaseCandidate(repositoryRoot, '2026-07-19T00:00:00.000Z')

  await mkdir(path.join(repositoryRoot, 'ignored'), { recursive: true })
  await writeFile(path.join(repositoryRoot, 'ignored', 'runtime.json'), '{"status":"passed"}\n')
  await writeFile(path.join(repositoryRoot, 'tasks', 'release-evidence', 'mvp-evidence.json'), '{}\n')
  await writeFile(path.join(repositoryRoot, 'tasks', 'slice5b-performance-baseline.md'), 'candidate-bound result\n')
  await writeFile(path.join(repositoryRoot, 'tasks', 'slice5b-accessibility-audit.md'), 'candidate-bound result\n')

  assert.equal((await verifyReleaseCandidate(repositoryRoot)).candidateId, stored.candidateId)
})

test('create synchronizes only the existing MVP evidence candidate binding', async (context) => {
  const repositoryRoot = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const evidencePath = path.join(repositoryRoot, 'tasks', 'release-evidence', 'mvp-evidence.json')
  const originalEvidence = {
    schemaVersion: 1,
    candidateId: `sha256-${'0'.repeat(64)}`,
    generatedAt: '2026-07-18T00:00:00.000Z',
    overallStatus: 'incomplete',
    requirements: [{ id: 'gate', status: 'blocked', blockers: ['toolchain'] }],
  }
  await writeFile(evidencePath, `${JSON.stringify(originalEvidence, null, 2)}\n`)

  const candidate = await writeReleaseCandidate(repositoryRoot, '2026-07-19T00:00:00.000Z')
  const synchronized = JSON.parse(await readFile(evidencePath, 'utf8'))
  assert.deepEqual(synchronized, {
    ...originalEvidence,
    candidateId: candidate.candidateId,
    generatedAt: candidate.generatedAt,
  })
  assert.equal((await verifyReleaseCandidate(repositoryRoot)).candidateId, candidate.candidateId)
})

test('rejects symlinks instead of hashing content outside the repository', async (context) => {
  const repositoryRoot = await createRepository()
  const outsideRoot = await mkdtemp(path.join(tmpdir(), 'icon-release-outside-'))
  context.after(() => Promise.all([
    rm(repositoryRoot, { recursive: true, force: true }),
    rm(outsideRoot, { recursive: true, force: true }),
  ]))
  await writeFile(path.join(outsideRoot, 'outside.txt'), 'outside\n')
  await symlink(path.join(outsideRoot, 'outside.txt'), path.join(repositoryRoot, 'src', 'linked.txt'))

  await assert.rejects(buildReleaseCandidate(repositoryRoot), /regular file, not a symlink/)
})
