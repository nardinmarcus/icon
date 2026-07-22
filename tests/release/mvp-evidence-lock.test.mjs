import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { withMvpEvidenceManifestTransaction } from '../../scripts/mvp-evidence-lock.mjs'

const productionWriters = Object.freeze([
  'release-candidate.mjs',
  'run-automated-release-evidence.mjs',
  'record-native-release-evidence.mjs',
  'record-browser-release-evidence.mjs',
])

test('all production manifest writers use the shared repository transaction', async () => {
  for (const filename of productionWriters) {
    const source = await readFile(new URL(`../../scripts/${filename}`, import.meta.url), 'utf8')
    assert.match(source, /withMvpEvidenceManifestTransaction/)
    assert.match(source, /\bcommit\b/)
  }
})

test('serializes candidate, automated, native, and browser updates without losing an entry', async (context) => {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-mvp-evidence-lock-'))
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const evidenceRoot = path.join(repositoryRoot, 'tasks', 'release-evidence')
  const manifestPath = path.join(evidenceRoot, 'mvp-evidence.json')
  await mkdir(evidenceRoot, { recursive: true })
  await writeFile(manifestPath, `${JSON.stringify({ writers: [] }, null, 2)}\n`)

  await Promise.all(['candidate', 'automated', 'native', 'browser'].map((writer) => (
    withMvpEvidenceManifestTransaction(repositoryRoot, async ({ commit, readManifestBytes }) => {
      const expectedBytes = await readManifestBytes()
      const manifest = JSON.parse(expectedBytes.toString('utf8'))
      await new Promise((resolve) => setImmediate(resolve))
      const updatedBytes = Buffer.from(`${JSON.stringify({
        writers: [...manifest.writers, writer],
      }, null, 2)}\n`)
      await commit({
        expectedBytes,
        updatedBytes,
        changedMessage: `${writer} lost its manifest snapshot.`,
        verificationMessage: `${writer} could not verify its manifest commit.`,
        verify: async () => writer,
      })
    })
  )))

  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  assert.deepEqual(manifest.writers.toSorted(), ['automated', 'browser', 'candidate', 'native'])
})

test('rolls back only its own bytes when transaction verification fails', async (context) => {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-mvp-evidence-rollback-'))
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const evidenceRoot = path.join(repositoryRoot, 'tasks', 'release-evidence')
  const manifestPath = path.join(evidenceRoot, 'mvp-evidence.json')
  const expectedBytes = Buffer.from('{"status":"before"}\n')
  const updatedBytes = Buffer.from('{"status":"after"}\n')
  await mkdir(evidenceRoot, { recursive: true })
  await writeFile(manifestPath, expectedBytes)

  await assert.rejects(
    withMvpEvidenceManifestTransaction(repositoryRoot, ({ commit }) => commit({
      expectedBytes,
      updatedBytes,
      changedMessage: 'manifest changed',
      verificationMessage: 'manifest verification changed',
      verify: async () => { throw new Error('verification failed') },
    })),
    /verification failed/,
  )
  assert.deepEqual(await readFile(manifestPath), expectedBytes)
})
