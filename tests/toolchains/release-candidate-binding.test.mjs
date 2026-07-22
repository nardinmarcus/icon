import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { BROWSER_RELEASE_PLAN_RELATIVE_PATH } from '../../scripts/browser-release-plan.mjs'
import {
  CANDIDATE_RELATIVE_PATH,
  writeReleaseCandidate,
} from '../../scripts/release-candidate.mjs'
import { writeTestBrowserReleasePlan } from '../release/browser-release-plan.fixture.mjs'
import {
  parseReleaseCandidateId,
  verifyReleaseCandidateBinding,
} from './release-candidate-binding.mjs'

const nativeRunnerPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'run-generated-native.mjs')

async function createRepository({ prepare = async () => {}, freezeCandidate = true } = {}) {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-native-candidate-'))
  const initialized = spawnSync('git', ['init', '--quiet'], { cwd: repositoryRoot, encoding: 'utf8' })
  if (initialized.status !== 0) throw new Error(initialized.stderr)
  await mkdir(path.join(repositoryRoot, 'src'), { recursive: true })
  await mkdir(path.join(repositoryRoot, 'tasks', 'release-evidence'), { recursive: true })
  await writeFile(path.join(repositoryRoot, '.gitignore'), '.tmp/\n')
  await writeFile(path.join(repositoryRoot, 'src', 'app.js'), 'export const value = 1\n')
  await writeTestBrowserReleasePlan(repositoryRoot)
  await prepare(repositoryRoot)
  const candidate = freezeCandidate
    ? await writeReleaseCandidate(repositoryRoot, '2026-07-19T00:00:00.000Z')
    : null
  return { repositoryRoot, candidate }
}

async function prepareNativeRunnerStubs(repositoryRoot) {
  await mkdir(path.join(repositoryRoot, 'tests', 'toolchains', 'android'), { recursive: true })
  await writeFile(
    path.join(repositoryRoot, 'tests', 'toolchains', 'generate-product-export.mjs'),
    `import { mkdir, writeFile } from 'node:fs/promises'
await mkdir('.tmp/toolchains/generated', { recursive: true })
await writeFile('.tmp/toolchains/generated/path-only.zip', 'stub')
await writeFile('.tmp/toolchains/generated/generator.json', JSON.stringify({ candidateId: process.env.ICON_RELEASE_CANDIDATE_ID ?? null }))
`,
  )
  await writeFile(
    path.join(repositoryRoot, 'tests', 'toolchains', 'android', 'run.mjs'),
    `import { mkdir, writeFile } from 'node:fs/promises'
await mkdir('.tmp/toolchains/android', { recursive: true })
await writeFile('.tmp/toolchains/android/run.json', JSON.stringify({ candidateId: process.env.ICON_RELEASE_CANDIDATE_ID ?? null }))
`,
  )
}

function runNativeRunner(repositoryRoot, arguments_, candidateId) {
  const environment = { ...process.env }
  if (candidateId === undefined) delete environment.ICON_RELEASE_CANDIDATE_ID
  else environment.ICON_RELEASE_CANDIDATE_ID = candidateId
  return spawnSync(
    process.execPath,
    [nativeRunnerPath, 'android', 'default', ...arguments_],
    { cwd: repositoryRoot, env: environment, encoding: 'utf8' },
  )
}

async function readNativeCandidateIds(repositoryRoot) {
  const generated = JSON.parse(await readFile(
    path.join(repositoryRoot, '.tmp', 'toolchains', 'generated', 'generator.json'),
    'utf8',
  ))
  const native = JSON.parse(await readFile(
    path.join(repositoryRoot, '.tmp', 'toolchains', 'android', 'run.json'),
    'utf8',
  ))
  return [generated.candidateId, native.candidateId]
}

async function assertNoNativeMutation(repositoryRoot) {
  for (const relativePath of [
    '.tmp/toolchains/generated/path-only.zip',
    '.tmp/toolchains/generated/generator.json',
    '.tmp/toolchains/android/run.json',
  ]) {
    await assert.rejects(
      readFile(path.join(repositoryRoot, ...relativePath.split('/'))),
      (error) => error?.code === 'ENOENT',
      `${relativePath} must not be written before candidate authorization`,
    )
  }
}

test('parses optional and required release candidate IDs', () => {
  const candidateId = `sha256-${'a'.repeat(64)}`
  assert.equal(parseReleaseCandidateId(undefined), null)
  assert.equal(parseReleaseCandidateId(candidateId), candidateId)
  assert.throws(() => parseReleaseCandidateId(undefined, { required: true }), /required/)
  assert.throws(() => parseReleaseCandidateId('sha256-not-a-digest'), /64-hex digest/)
})

test('candidate-required native entry automatically binds the current verified candidate', async (context) => {
  const { repositoryRoot, candidate } = await createRepository({ prepare: prepareNativeRunnerStubs })
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const result = runNativeRunner(repositoryRoot, ['--require-candidate'])

  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(await readNativeCandidateIds(repositoryRoot), [candidate.candidateId, candidate.candidateId])
})

test('explicit CLI and environment candidate bindings retain exact match behavior', async () => {
  const mismatchCandidateId = `sha256-${'b'.repeat(64)}`
  for (const binding of ['cli', 'environment']) {
    const { repositoryRoot, candidate } = await createRepository({ prepare: prepareNativeRunnerStubs })
    try {
      const result = binding === 'cli'
        ? runNativeRunner(
            repositoryRoot,
            ['--require-candidate', '--candidate-id', candidate.candidateId],
            mismatchCandidateId,
          )
        : runNativeRunner(repositoryRoot, ['--require-candidate'], candidate.candidateId)
      assert.equal(result.status, 0, result.stderr)
      assert.deepEqual(await readNativeCandidateIds(repositoryRoot), [candidate.candidateId, candidate.candidateId])
    } finally {
      await rm(repositoryRoot, { recursive: true, force: true })
    }
  }
})

test('explicit candidate mismatches fail before native mutations', async () => {
  const mismatchCandidateId = `sha256-${'b'.repeat(64)}`
  for (const binding of ['cli', 'environment']) {
    const { repositoryRoot } = await createRepository({ prepare: prepareNativeRunnerStubs })
    try {
      const result = binding === 'cli'
        ? runNativeRunner(repositoryRoot, ['--require-candidate', '--candidate-id', mismatchCandidateId])
        : runNativeRunner(repositoryRoot, ['--require-candidate'], mismatchCandidateId)
      assert.equal(result.status, 1)
      assert.match(result.stderr, /does not match the current verified release candidate/)
      await assertNoNativeMutation(repositoryRoot)
    } finally {
      await rm(repositoryRoot, { recursive: true, force: true })
    }
  }
})

test('candidate-required entry rejects missing, invalid, stale, and unverifiable candidates before mutation', async () => {
  const failureCases = [
    {
      name: 'missing',
      setup: async () => createRepository({ prepare: prepareNativeRunnerStubs, freezeCandidate: false }),
      error: /ENOENT/,
    },
    {
      name: 'invalid',
      setup: async () => {
        const fixture = await createRepository({ prepare: prepareNativeRunnerStubs })
        await writeFile(path.join(fixture.repositoryRoot, ...CANDIDATE_RELATIVE_PATH.split('/')), '{}\n')
        return fixture
      },
      error: /unexpected or missing fields/,
    },
    {
      name: 'stale',
      setup: async () => {
        const fixture = await createRepository({ prepare: prepareNativeRunnerStubs })
        await writeFile(path.join(fixture.repositoryRoot, 'src', 'app.js'), 'export const value = 2\n')
        return fixture
      },
      error: /no longer matches the repository/,
    },
    {
      name: 'unverifiable',
      setup: async () => {
        const fixture = await createRepository({ prepare: prepareNativeRunnerStubs })
        await unlink(path.join(fixture.repositoryRoot, ...BROWSER_RELEASE_PLAN_RELATIVE_PATH.split('/')))
        return fixture
      },
      error: /ENOENT/,
    },
  ]

  for (const failureCase of failureCases) {
    const { repositoryRoot } = await failureCase.setup()
    try {
      const result = runNativeRunner(repositoryRoot, ['--require-candidate'])
      assert.equal(result.status, 1, `${failureCase.name}: ${result.stderr}`)
      assert.match(result.stderr, failureCase.error, failureCase.name)
      await assertNoNativeMutation(repositoryRoot)
    } finally {
      await rm(repositoryRoot, { recursive: true, force: true })
    }
  }
})

test('development native entry remains candidate-optional', async (context) => {
  const { repositoryRoot } = await createRepository({
    prepare: prepareNativeRunnerStubs,
    freezeCandidate: false,
  })
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))

  const result = runNativeRunner(repositoryRoot, [])

  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(await readNativeCandidateIds(repositoryRoot), [null, null])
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
