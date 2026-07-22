import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import {
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'
import {
  readRegularFileNoFollow,
  withMvpEvidenceManifestTransaction,
} from './mvp-evidence-lock.mjs'
import { fileURLToPath } from 'node:url'
import {
  BROWSER_RELEASE_PLAN_RELATIVE_PATH,
  readBrowserReleasePlanSnapshot,
} from './browser-release-plan.mjs'

export const CANDIDATE_RELATIVE_PATH = 'tasks/release-evidence/release-candidate.json'
export const CANDIDATE_IDENTITY_FORMAT = 'icon-release-candidate/v2'

export const CANDIDATE_EXCLUSIONS = Object.freeze({
  ignoredByGit: true,
  exactPaths: Object.freeze([
    'tasks/slice5b-accessibility-audit.md',
    'tasks/slice5b-performance-baseline.md',
  ]),
  prefixes: Object.freeze([
    'tasks/release-evidence/',
  ]),
})

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const temporaryCandidateName = '.release-candidate.json.tmp'
const evidenceManifestName = 'mvp-evidence.json'
const sha256Pattern = /^sha256-[0-9a-f]{64}$/

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

function comparePaths(left, right) {
  return left < right ? -1 : left > right ? 1 : 0
}

function isExcluded(relativePath) {
  return CANDIDATE_EXCLUSIONS.exactPaths.includes(relativePath)
    || CANDIDATE_EXCLUSIONS.prefixes.some((prefix) => relativePath.startsWith(prefix))
}

function assertRepositoryRelativePath(relativePath) {
  if (
    !relativePath
    || path.posix.isAbsolute(relativePath)
    || relativePath.includes('\\')
    || relativePath.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
  ) {
    throw new Error(`Git returned an unsafe repository path: ${JSON.stringify(relativePath)}.`)
  }
}

function listCandidatePaths(repositoryRoot) {
  const listing = spawnSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { cwd: repositoryRoot, encoding: 'buffer' },
  )
  if (listing.error) throw listing.error
  if (listing.status !== 0) {
    throw new Error(`Unable to enumerate candidate files with Git: ${listing.stderr.toString('utf8').trim()}`)
  }

  const decoder = new TextDecoder('utf-8', { fatal: true })
  let decoded
  try {
    decoded = decoder.decode(listing.stdout)
  } catch {
    throw new Error('Candidate paths must be valid UTF-8.')
  }

  const paths = decoded.split('\0').filter(Boolean)
  for (const relativePath of paths) assertRepositoryRelativePath(relativePath)
  const uniquePaths = new Set(paths)
  if (uniquePaths.size !== paths.length) throw new Error('Git returned duplicate candidate paths.')
  return [...uniquePaths].filter((relativePath) => !isExcluded(relativePath)).sort(comparePaths)
}

function candidateIdentityBytes(files, browserReleasePlan) {
  return Buffer.from(`${JSON.stringify({
    identityFormat: CANDIDATE_IDENTITY_FORMAT,
    browserReleasePlan: [
      browserReleasePlan.path,
      browserReleasePlan.bytes,
      browserReleasePlan.sha256,
      browserReleasePlan.planId,
    ],
    files: files.map((file) => [file.path, file.bytes, file.sha256]),
  })}\n`, 'utf8')
}

async function readCandidateFile(repositoryRoot, relativePath) {
  const absolutePath = path.join(repositoryRoot, ...relativePath.split('/'))
  const stats = await lstat(absolutePath)
  if (!stats.isFile() || stats.isSymbolicLink()) {
    throw new Error(`Candidate entry must be a regular file, not a symlink: ${relativePath}.`)
  }
  const bytes = await readFile(absolutePath)
  return {
    path: relativePath,
    bytes: bytes.byteLength,
    sha256: sha256(bytes),
  }
}

export async function buildReleaseCandidate(repositoryRoot, generatedAt = new Date().toISOString()) {
  const resolvedRoot = await realpath(repositoryRoot)
  const browserPlanSnapshot = await readBrowserReleasePlanSnapshot(resolvedRoot)
  const browserReleasePlan = {
    path: BROWSER_RELEASE_PLAN_RELATIVE_PATH,
    bytes: browserPlanSnapshot.byteLength,
    sha256: browserPlanSnapshot.sha256,
    planId: browserPlanSnapshot.plan.planId,
  }
  const paths = listCandidatePaths(resolvedRoot)
  const files = []
  for (const relativePath of paths) files.push(await readCandidateFile(resolvedRoot, relativePath))

  return {
    schemaVersion: 2,
    identityFormat: CANDIDATE_IDENTITY_FORMAT,
    hashAlgorithm: 'sha256',
    candidateId: sha256(candidateIdentityBytes(files, browserReleasePlan)),
    generatedAt,
    fileCount: files.length,
    totalBytes: files.reduce((total, file) => total + file.bytes, 0),
    exclusions: {
      ignoredByGit: CANDIDATE_EXCLUSIONS.ignoredByGit,
      exactPaths: [...CANDIDATE_EXCLUSIONS.exactPaths],
      prefixes: [...CANDIDATE_EXCLUSIONS.prefixes],
    },
    browserReleasePlan,
    files,
  }
}

async function ensureEvidenceDirectory(repositoryRoot) {
  const resolvedRoot = await realpath(repositoryRoot)
  let current = resolvedRoot
  for (const segment of ['tasks', 'release-evidence']) {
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
  const evidenceRoot = await realpath(current)
  const expectedRoot = path.join(resolvedRoot, 'tasks', 'release-evidence')
  if (evidenceRoot !== expectedRoot) {
    throw new Error('The release-evidence directory must remain inside the repository.')
  }
  return evidenceRoot
}

export async function writeReleaseCandidate(
  repositoryRoot,
  generatedAt,
  { beforeManifestTransaction = async () => {} } = {},
) {
  const candidate = await buildReleaseCandidate(repositoryRoot, generatedAt)
  const candidateBytes = Buffer.from(`${JSON.stringify(candidate, null, 2)}\n`)
  const evidenceRoot = await ensureEvidenceDirectory(repositoryRoot)
  const outputPath = path.join(evidenceRoot, path.basename(CANDIDATE_RELATIVE_PATH))
  const temporaryPath = path.join(evidenceRoot, temporaryCandidateName)
  const evidencePath = path.join(evidenceRoot, evidenceManifestName)
  let synchronizedEvidence = null
  let initialEvidenceBytes = null
  await beforeManifestTransaction()
  await withMvpEvidenceManifestTransaction(repositoryRoot, async ({ commit, readManifestBytes }) => {
    let initialCandidateBytes = null
    try {
      initialCandidateBytes = await readRegularFileNoFollow(outputPath, 'Release candidate manifest')
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    try {
      const evidenceStats = await lstat(evidencePath)
      if (!evidenceStats.isFile() || evidenceStats.isSymbolicLink()) {
        throw new Error('MVP evidence manifest must be a regular file before candidate synchronization.')
      }
      let evidence
      try {
        initialEvidenceBytes = await readManifestBytes()
        evidence = JSON.parse(initialEvidenceBytes.toString('utf8'))
      } catch (error) {
        throw new Error(`Cannot synchronize invalid MVP evidence JSON: ${error.message}`)
      }
      if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) {
        throw new Error('Cannot synchronize an MVP evidence manifest that is not a JSON object.')
      }
      synchronizedEvidence = {
        ...evidence,
        candidateId: candidate.candidateId,
        generatedAt: candidate.generatedAt,
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    let candidateWritten = false
    try {
      await rm(temporaryPath, { force: true })
      await writeFile(temporaryPath, candidateBytes, { flag: 'wx' })
      await rename(temporaryPath, outputPath)
      candidateWritten = true
      if (synchronizedEvidence) {
        await commit({
          expectedBytes: initialEvidenceBytes,
          updatedBytes: Buffer.from(`${JSON.stringify(synchronizedEvidence, null, 2)}\n`),
          changedMessage: 'MVP evidence manifest changed before candidate synchronization.',
          verificationMessage: 'MVP evidence manifest changed before candidate synchronization was verified.',
          verify: () => verifyReleaseCandidate(repositoryRoot),
        })
      } else {
        await verifyReleaseCandidate(repositoryRoot)
      }
    } catch (error) {
      if (candidateWritten) {
        try {
          const liveCandidateBytes = await readRegularFileNoFollow(outputPath, 'Release candidate manifest')
          if (liveCandidateBytes.equals(candidateBytes)) {
            if (initialCandidateBytes) {
              await writeFile(temporaryPath, initialCandidateBytes, { flag: 'wx' })
              await rename(temporaryPath, outputPath)
            } else {
              await unlink(outputPath)
            }
          }
        } catch {
          // Preserve the primary transaction failure and never overwrite another writer.
        }
      }
      throw error
    }
  }).finally(async () => {
    await rm(temporaryPath, { force: true })
  })
  return candidate
}

function assertCandidateShape(candidate) {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    throw new Error('Release candidate manifest must be a JSON object.')
  }
  const expectedKeys = [
    'browserReleasePlan',
    'candidateId',
    'exclusions',
    'fileCount',
    'files',
    'generatedAt',
    'hashAlgorithm',
    'identityFormat',
    'schemaVersion',
    'totalBytes',
  ]
  if (Object.keys(candidate).sort().join('\0') !== expectedKeys.sort().join('\0')) {
    throw new Error('Release candidate manifest has unexpected or missing fields.')
  }
  if (
    candidate.schemaVersion !== 2
    || candidate.identityFormat !== CANDIDATE_IDENTITY_FORMAT
    || candidate.hashAlgorithm !== 'sha256'
    || !sha256Pattern.test(candidate.candidateId)
    || !Number.isInteger(candidate.fileCount)
    || candidate.fileCount < 0
    || !Number.isInteger(candidate.totalBytes)
    || candidate.totalBytes < 0
    || typeof candidate.generatedAt !== 'string'
    || Number.isNaN(Date.parse(candidate.generatedAt))
    || !Array.isArray(candidate.files)
  ) {
    throw new Error('Release candidate manifest fields are invalid.')
  }
  if (
    !candidate.browserReleasePlan
    || typeof candidate.browserReleasePlan !== 'object'
    || Array.isArray(candidate.browserReleasePlan)
    || Object.keys(candidate.browserReleasePlan).sort().join('\0') !== ['bytes', 'path', 'planId', 'sha256'].join('\0')
    || candidate.browserReleasePlan.path !== BROWSER_RELEASE_PLAN_RELATIVE_PATH
    || !Number.isInteger(candidate.browserReleasePlan.bytes)
    || candidate.browserReleasePlan.bytes <= 0
    || !sha256Pattern.test(candidate.browserReleasePlan.sha256 ?? '')
    || !sha256Pattern.test(candidate.browserReleasePlan.planId ?? '')
  ) {
    throw new Error('Release candidate browser plan binding is invalid.')
  }
  if (JSON.stringify(candidate.exclusions) !== JSON.stringify({
    ignoredByGit: CANDIDATE_EXCLUSIONS.ignoredByGit,
    exactPaths: [...CANDIDATE_EXCLUSIONS.exactPaths],
    prefixes: [...CANDIDATE_EXCLUSIONS.prefixes],
  })) {
    throw new Error('Release candidate exclusion rules do not match the versioned policy.')
  }
  for (const file of candidate.files) {
    if (
      !file
      || typeof file !== 'object'
      || Array.isArray(file)
      || Object.keys(file).sort().join('\0') !== ['bytes', 'path', 'sha256'].join('\0')
      || typeof file.path !== 'string'
      || !Number.isInteger(file.bytes)
      || file.bytes < 0
      || typeof file.sha256 !== 'string'
      || !sha256Pattern.test(file.sha256)
    ) {
      throw new Error('Release candidate contains an invalid file entry.')
    }
    assertRepositoryRelativePath(file.path)
    if (isExcluded(file.path)) throw new Error(`Release candidate includes excluded path ${file.path}.`)
  }
  const sortedPaths = candidate.files.map((file) => file.path).sort(comparePaths)
  if (new Set(sortedPaths).size !== sortedPaths.length || sortedPaths.some((value, index) => value !== candidate.files[index].path)) {
    throw new Error('Release candidate file entries must be unique and canonically sorted.')
  }
}

function diffCandidateFiles(expectedFiles, actualFiles) {
  const expected = new Map(expectedFiles.map((file) => [file.path, file]))
  const actual = new Map(actualFiles.map((file) => [file.path, file]))
  const added = actualFiles.filter((file) => !expected.has(file.path)).map((file) => file.path)
  const deleted = expectedFiles.filter((file) => !actual.has(file.path)).map((file) => file.path)
  const changed = actualFiles
    .filter((file) => {
      const previous = expected.get(file.path)
      return previous && (previous.bytes !== file.bytes || previous.sha256 !== file.sha256)
    })
    .map((file) => file.path)
  return { added, deleted, changed }
}

export async function readStoredReleaseCandidate(repositoryRoot) {
  const resolvedRoot = await realpath(repositoryRoot)
  const candidatePath = path.join(resolvedRoot, ...CANDIDATE_RELATIVE_PATH.split('/'))
  const stats = await lstat(candidatePath)
  if (!stats.isFile() || stats.isSymbolicLink()) {
    throw new Error('Release candidate manifest must be a regular repository file.')
  }
  let candidate
  try {
    candidate = JSON.parse(await readFile(candidatePath, 'utf8'))
  } catch (error) {
    throw new Error(`Release candidate manifest is not valid JSON: ${error.message}`)
  }
  assertCandidateShape(candidate)
  return candidate
}

export async function verifyReleaseCandidate(repositoryRoot) {
  const stored = await readStoredReleaseCandidate(repositoryRoot)
  const actual = await buildReleaseCandidate(repositoryRoot, stored.generatedAt)
  const expectedTotalBytes = stored.files.reduce((total, file) => total + file.bytes, 0)
  const expectedCandidateId = sha256(candidateIdentityBytes(stored.files, stored.browserReleasePlan))
  if (
    stored.fileCount !== stored.files.length
    || stored.totalBytes !== expectedTotalBytes
    || stored.candidateId !== expectedCandidateId
  ) {
    throw new Error('Stored release candidate metadata does not match its canonical file manifest.')
  }

  const differences = diffCandidateFiles(stored.files, actual.files)
  if (differences.added.length || differences.deleted.length || differences.changed.length) {
    const descriptions = []
    if (differences.added.length) descriptions.push(`added: ${differences.added.join(', ')}`)
    if (differences.deleted.length) descriptions.push(`deleted: ${differences.deleted.join(', ')}`)
    if (differences.changed.length) descriptions.push(`changed: ${differences.changed.join(', ')}`)
    throw new Error(`Release candidate no longer matches the repository (${descriptions.join('; ')}).`)
  }
  if (JSON.stringify(stored.browserReleasePlan) !== JSON.stringify(actual.browserReleasePlan)) {
    throw new Error('Release candidate browser release plan bytes or ID changed after candidate creation.')
  }
  if (stored.candidateId !== actual.candidateId) {
    throw new Error('Release candidate identity does not match the current repository.')
  }
  return stored
}

async function main() {
  const [command, ...extraArguments] = process.argv.slice(2)
  if (extraArguments.length || !['create', 'verify'].includes(command)) {
    throw new Error('Usage: node scripts/release-candidate.mjs <create|verify>')
  }
  const candidate = command === 'create'
    ? await writeReleaseCandidate(root)
    : await verifyReleaseCandidate(root)
  console.log(JSON.stringify({
    status: 'passed',
    operation: command,
    candidateId: candidate.candidateId,
    fileCount: candidate.fileCount,
    totalBytes: candidate.totalBytes,
    manifest: CANDIDATE_RELATIVE_PATH,
  }, null, 2))
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
