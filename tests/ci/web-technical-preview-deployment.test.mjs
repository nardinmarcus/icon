import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rmdir,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const packageJsonUrl = new URL('../../package.json', import.meta.url)
const packageLockUrl = new URL('../../package-lock.json', import.meta.url)
const artifactManifestPath = fileURLToPath(
  new URL('../../scripts/deployment/artifact_manifest.py', import.meta.url),
)
const provenanceManifestPath = fileURLToPath(
  new URL('../../scripts/deployment/provenance_manifest.mjs', import.meta.url),
)

const limits = [
  '--max-entries', '100',
  '--max-files', '50',
  '--max-directories', '50',
  '--max-depth', '10',
  '--max-file-bytes', String(1024 * 1024),
  '--max-total-bytes', String(4 * 1024 * 1024),
  '--max-manifest-records', '100',
  '--max-manifest-bytes', String(1024 * 1024),
]

const runCli = (command, arguments_) => {
  const result = spawnSync(command, arguments_, { encoding: 'utf8', timeout: 5_000 })
  assert.equal(result.error, undefined, result.error?.message)
  return result
}

const runArtifactManifest = (arguments_) => runCli(
  'python3', [artifactManifestPath, ...arguments_],
)

const parseSummary = (output) => Object.fromEntries(
  output.trim().split('\n').map((line) => {
    const separator = line.indexOf('=')
    return [line.slice(0, separator), line.slice(separator + 1)]
  }),
)

const runProvenanceManifest = (arguments_) => runCli(
  process.execPath, [provenanceManifestPath, ...arguments_],
)

const removeOwnedTree = async (directory) => {
  await chmod(directory, 0o700)
  const entries = await readdir(directory, { withFileTypes: true })
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name)
    if (entry.isDirectory() && !entry.isSymbolicLink()) {
      await removeOwnedTree(entryPath)
    } else {
      assert.ok(entry.isFile() || entry.isSymbolicLink())
      await unlink(entryPath)
    }
  }
  await rmdir(directory)
}

test('pins the repository-local Wrangler used for Web Technical Preview delivery', async () => {
  const packageJson = JSON.parse(await readFile(packageJsonUrl, 'utf8'))
  const packageLock = JSON.parse(await readFile(packageLockUrl, 'utf8'))
  const declaredVersion = packageJson.devDependencies?.wrangler
  const lockedVersion = packageLock.packages?.['node_modules/wrangler']?.version

  assert.match(declaredVersion ?? '', /^\d+\.\d+\.\d+$/)
  assert.equal(lockedVersion, declaredVersion)
})

test('seals and verifies the exact static Pages artifact before upload', async (context) => {
  const temporaryRoot = await realpath(
    await mkdtemp(path.join(tmpdir(), 'icon-pages-artifact.')),
  )
  const repositoryRoot = path.join(temporaryRoot, 'repository')
  const artifactRoot = path.join(repositoryRoot, 'dist')
  const evidenceRoot = path.join(temporaryRoot, 'evidence')
  const implicitRepositoryRoot = path.join(temporaryRoot, 'implicit-repository')
  const implicitArtifactRoot = path.join(implicitRepositoryRoot, 'dist')
  const implicitEvidenceRoot = path.join(temporaryRoot, 'implicit-evidence')
  const manifestName = 'artifact.pre.json'
  const snapshotName = 'artifact.sealed'
  context.after(() => removeOwnedTree(temporaryRoot))
  await mkdir(path.join(artifactRoot, 'assets'), { recursive: true })
  await mkdir(evidenceRoot, { mode: 0o700 })
  await chmod(evidenceRoot, 0o700)
  await writeFile(path.join(artifactRoot, 'index.html'), '<!doctype html>\n')
  await writeFile(path.join(artifactRoot, 'assets', 'app.js'), 'console.log("ready")\n')

  await mkdir(implicitArtifactRoot, { recursive: true })
  await mkdir(implicitEvidenceRoot, { mode: 0o700 })
  await chmod(implicitEvidenceRoot, 0o700)
  await writeFile(path.join(implicitArtifactRoot, '_routes.json'), '{"version":1}\n')
  const implicitRoutes = runArtifactManifest([
    'create',
    '--artifact-root', implicitArtifactRoot,
    '--repository-root', implicitRepositoryRoot,
    '--evidence-root', implicitEvidenceRoot,
    '--manifest-name', manifestName,
    '--snapshot-name', snapshotName,
    '--snapshot-layout', 'static',
    '--staging-profile', 'static-pages',
    ...limits,
  ])
  assert.equal(implicitRoutes.status, 78)
  assert.deepEqual(
    Object.fromEntries(Object.entries(parseSummary(implicitRoutes.stdout)).filter(([key]) => (
      key === 'artifact_manifest_status' || key === 'attempt_count'
    ))),
    { artifact_manifest_status: 'BLOCKED', attempt_count: '0' },
  )

  const createArguments = [
    'create',
    '--artifact-root', artifactRoot,
    '--repository-root', repositoryRoot,
    '--evidence-root', evidenceRoot,
    '--manifest-name', manifestName,
    '--snapshot-name', snapshotName,
    '--snapshot-layout', 'static',
    '--staging-profile', 'static-pages',
    ...limits,
  ]
  const create = runArtifactManifest(createArguments)
  assert.equal(create.status, 0, create.stdout || create.stderr)
  const created = parseSummary(create.stdout)
  assert.equal(created.artifact_manifest_status, 'CREATED')

  const verificationArguments = [
    'verify',
    '--artifact-root', path.join(evidenceRoot, snapshotName),
    '--repository-root', repositoryRoot,
    '--evidence-root', evidenceRoot,
    '--manifest-name', manifestName,
    '--snapshot-name', snapshotName,
    '--snapshot-layout', 'static',
    '--staging-profile', 'static-pages',
    '--expected-manifest-sha256', created.manifest_sha256,
    '--expected-limits-sha256', created.limits_sha256,
    ...limits,
    '--phase', 'pre',
  ]
  const verified = runArtifactManifest(verificationArguments)
  assert.equal(verified.status, 0, verified.stdout || verified.stderr)
  assert.equal(parseSummary(verified.stdout).artifact_manifest_status, 'ARTIFACT_VERIFIED')

  const sealedIndex = path.join(evidenceRoot, snapshotName, 'static', 'index.html')
  await chmod(sealedIndex, 0o600)
  await writeFile(sealedIndex, 'drifted\n')
  await chmod(sealedIndex, 0o400)
  const drifted = runArtifactManifest(verificationArguments)
  assert.equal(drifted.status, 78)
  assert.deepEqual(
    Object.fromEntries(Object.entries(parseSummary(drifted.stdout)).filter(([key]) => (
      key === 'artifact_manifest_status' || key === 'attempt_count'
    ))),
    { artifact_manifest_status: 'BLOCKED', attempt_count: '0' },
  )
})

test('creates and verifies a closed-role deployment provenance receipt', async (context) => {
  const temporaryRoot = await realpath(
    await mkdtemp(path.join(tmpdir(), 'icon-deployment-provenance.')),
  )
  context.after(() => removeOwnedTree(temporaryRoot))
  const controlledRoot = path.join(temporaryRoot, 'controlled')
  const specPath = path.join(temporaryRoot, 'spec.json')
  const manifestPath = path.join(temporaryRoot, 'manifest.json')
  await mkdir(controlledRoot)
  await writeFile(path.join(controlledRoot, 'package-lock.json'), '{"lockfileVersion":3}\n')
  await writeFile(specPath, `${JSON.stringify({
    format: 'icon-deployment-provenance-spec-v1',
    role: 'wrangler-executable-closure-v1',
    root: controlledRoot,
    records: [{ kind: 'file', path: 'package-lock.json' }],
  })}\n`, { mode: 0o600 })
  await chmod(specPath, 0o600)

  const created = runProvenanceManifest([
    'create', '--spec', specPath, '--manifest', manifestPath,
  ])
  assert.equal(created.status, 0, created.stdout || created.stderr)
  assert.equal(parseSummary(created.stdout).provenance_manifest_status, 'CREATED')

  const verified = runProvenanceManifest([
    'verify',
    '--manifest', manifestPath,
    '--root', controlledRoot,
    '--expected-role', 'wrangler-executable-closure-v1',
  ])
  assert.equal(verified.status, 0, verified.stdout || verified.stderr)
  assert.equal(verified.stdout, '')

  await writeFile(path.join(controlledRoot, 'package-lock.json'), '{"lockfileVersion":2}\n')
  const drifted = runProvenanceManifest([
    'verify',
    '--manifest', manifestPath,
    '--root', controlledRoot,
    '--expected-role', 'wrangler-executable-closure-v1',
  ])
  assert.equal(drifted.status, 78)
  assert.equal(drifted.stdout, '')
})

test('fails closed on Wrangler launcher, config absence, or dotenv collection drift', async (context) => {
  const temporaryRoot = await realpath(
    await mkdtemp(path.join(tmpdir(), 'icon-wrangler-provenance.')),
  )
  context.after(() => removeOwnedTree(temporaryRoot))
  const controlledRoot = path.join(temporaryRoot, 'controlled')
  const specPath = path.join(temporaryRoot, 'spec.json')
  const manifestPath = path.join(temporaryRoot, 'manifest.json')
  await mkdir(path.join(controlledRoot, 'node_modules', '.bin'), { recursive: true })
  await mkdir(path.join(controlledRoot, 'node_modules', 'wrangler', 'bin'), { recursive: true })
  await writeFile(
    path.join(controlledRoot, 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
    '#!/usr/bin/env node\n',
    { mode: 0o755 },
  )
  await import('node:fs/promises').then(({ symlink }) => symlink(
    '../wrangler/bin/wrangler.js',
    path.join(controlledRoot, 'node_modules', '.bin', 'wrangler'),
  ))
  await writeFile(specPath, `${JSON.stringify({
    format: 'icon-deployment-provenance-spec-v1',
    role: 'wrangler-config-target-v1',
    root: controlledRoot,
    records: [
      {
        kind: 'symlink',
        path: 'node_modules/.bin/wrangler',
        target: '../wrangler/bin/wrangler.js',
      },
      { kind: 'absent', path: 'wrangler.toml' },
      { kind: 'collection', path: '.', selector: 'dotenv', expectedNames: [] },
    ],
  })}\n`, { mode: 0o600 })
  await chmod(specPath, 0o600)

  const created = runProvenanceManifest([
    'create', '--spec', specPath, '--manifest', manifestPath,
  ])
  assert.equal(created.status, 0, created.stdout || created.stderr)
  const verifiedArguments = [
    'verify',
    '--manifest', manifestPath,
    '--root', controlledRoot,
    '--expected-role', 'wrangler-config-target-v1',
  ]
  assert.equal(runProvenanceManifest(verifiedArguments).status, 0)

  await writeFile(path.join(controlledRoot, '.env.production'), 'SECRET=not-read\n')
  const drifted = runProvenanceManifest(verifiedArguments)
  assert.equal(drifted.status, 78)
  assert.equal(drifted.stdout, '')
  assert.equal(drifted.stderr, '')
})

test('binds a bounded installed dependency tree for Wrangler execution', async (context) => {
  const temporaryRoot = await realpath(
    await mkdtemp(path.join(tmpdir(), 'icon-wrangler-tree.')),
  )
  context.after(() => removeOwnedTree(temporaryRoot))
  const controlledRoot = path.join(temporaryRoot, 'controlled')
  const wranglerRoot = path.join(controlledRoot, 'node_modules', 'wrangler')
  const specPath = path.join(temporaryRoot, 'spec.json')
  const manifestPath = path.join(temporaryRoot, 'manifest.json')
  await mkdir(path.join(wranglerRoot, 'bin'), { recursive: true })
  await writeFile(path.join(wranglerRoot, 'package.json'), '{"name":"wrangler"}\n')
  await writeFile(path.join(wranglerRoot, 'bin', 'wrangler.js'), '#!/usr/bin/env node\n')
  const treeLimits = {
    maxDepth: 8,
    maxDirectories: 20,
    maxEntries: 50,
    maxFileBytes: 1024,
    maxFiles: 20,
    maxTotalBytes: 4096,
  }
  await writeFile(specPath, `${JSON.stringify({
    format: 'icon-deployment-provenance-spec-v1',
    role: 'wrangler-executable-closure-v1',
    root: controlledRoot,
    records: [{ kind: 'tree', path: 'node_modules/wrangler', limits: treeLimits }],
  })}\n`, { mode: 0o600 })
  await chmod(specPath, 0o600)

  const created = runProvenanceManifest([
    'create', '--spec', specPath, '--manifest', manifestPath,
  ])
  assert.equal(created.status, 0, created.stdout || created.stderr)
  const verifiedArguments = [
    'verify',
    '--manifest', manifestPath,
    '--root', controlledRoot,
    '--expected-role', 'wrangler-executable-closure-v1',
  ]
  assert.equal(runProvenanceManifest(verifiedArguments).status, 0)

  await writeFile(path.join(wranglerRoot, 'bin', 'wrangler.js'), 'drifted\n')
  assert.equal(runProvenanceManifest(verifiedArguments).status, 78)
})
