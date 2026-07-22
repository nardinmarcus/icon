import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import {
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  rename,
  rmdir,
  unlink,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'

const lockLeaseMs = 10 * 60 * 1_000
const recoveryMarkerPrefix = '.mvp-evidence-recovery-'
const manifestRelativeSegments = ['tasks', 'release-evidence', 'mvp-evidence.json']

export async function readRegularFileNoFollow(filePath, label) {
  let handle
  try {
    handle = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW)
  } catch (error) {
    if (error?.code === 'ELOOP') throw new Error(`${label} must be a regular non-symlink file.`)
    throw error
  }
  try {
    const stats = await handle.stat()
    if (!stats.isFile()) throw new Error(`${label} must be a regular non-symlink file.`)
    return await handle.readFile()
  } finally {
    await handle.close()
  }
}

async function ensureLockParent(repositoryRoot) {
  const resolvedRoot = await realpath(repositoryRoot)
  let current = resolvedRoot
  for (const segment of ['.tmp', 'mvp-evidence-locks']) {
    current = path.join(current, segment)
    try {
      const stats = await lstat(current)
      if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error(`${segment} must be a real directory.`)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
      try {
        await mkdir(current)
      } catch (mkdirError) {
        if (mkdirError?.code !== 'EEXIST') throw mkdirError
      }
      const stats = await lstat(current)
      if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error(`${segment} must be a real directory.`)
    }
    if (await realpath(current) !== current) throw new Error(`${segment} must remain inside the real repository path.`)
  }
  return current
}

async function processIsAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code !== 'ESRCH'
  }
}

async function recoveryInProgress(parent) {
  const markers = (await readdir(parent)).filter((name) => name.startsWith(recoveryMarkerPrefix))
  let active = false
  for (const marker of markers) {
    const markerPath = path.join(parent, marker)
    try {
      const record = JSON.parse((await readRegularFileNoFollow(
        markerPath,
        'MVP evidence lock recovery marker',
      )).toString('utf8'))
      const stale = record?.schemaVersion === 1
        && Number.isInteger(record.pid)
        && typeof record.createdAt === 'string'
        && Date.now() - Date.parse(record.createdAt) > lockLeaseMs
        && !(await processIsAlive(record.pid))
      if (stale) await unlink(markerPath)
      else active = true
    } catch {
      active = true
    }
  }
  return active
}

async function quarantineStaleLock(parent, lockDirectory, expectedStats, expectedEntries, expectedOwnerBytes) {
  const markerPath = path.join(parent, `${recoveryMarkerPrefix}${randomUUID()}.json`)
  const markerBytes = Buffer.from(`${JSON.stringify({
    schemaVersion: 1,
    pid: process.pid,
    createdAt: new Date().toISOString(),
  })}\n`)
  const quarantine = path.join(parent, `.mvp-evidence-stale-${randomUUID()}`)
  await writeFile(markerPath, markerBytes, { flag: 'wx' })
  try {
    const currentStats = await lstat(lockDirectory)
    const currentEntries = (await readdir(lockDirectory)).sort()
    if (
      !currentStats.isDirectory()
      || currentStats.isSymbolicLink()
      || currentStats.dev !== expectedStats.dev
      || currentStats.ino !== expectedStats.ino
      || JSON.stringify(currentEntries) !== JSON.stringify(expectedEntries)
    ) return false
    if (expectedOwnerBytes) {
      const currentOwner = await readRegularFileNoFollow(
        path.join(lockDirectory, 'owner.json'),
        'MVP evidence manifest lock owner',
      )
      if (!currentOwner.equals(expectedOwnerBytes)) return false
    }
    await rename(lockDirectory, quarantine)
    const quarantinedStats = await lstat(quarantine)
    const quarantinedEntries = (await readdir(quarantine)).sort()
    if (
      quarantinedStats.dev !== expectedStats.dev
      || quarantinedStats.ino !== expectedStats.ino
      || JSON.stringify(quarantinedEntries) !== JSON.stringify(expectedEntries)
    ) throw new Error('MVP evidence stale lock changed during quarantine.')
    if (expectedOwnerBytes) {
      const quarantinedOwnerPath = path.join(quarantine, 'owner.json')
      if (!(await readRegularFileNoFollow(
        quarantinedOwnerPath,
        'MVP evidence manifest lock owner',
      )).equals(expectedOwnerBytes)) throw new Error('MVP evidence stale lock owner changed during quarantine.')
      await unlink(quarantinedOwnerPath)
    }
    await rmdir(quarantine)
    return true
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    try {
      await rename(quarantine, lockDirectory)
    } catch {
      // Preserve mismatched quarantined state instead of deleting another owner.
    }
    throw error
  } finally {
    await unlink(markerPath).catch(() => {})
  }
}

export async function acquireMvpEvidenceManifestLock(repositoryRoot) {
  const parent = await ensureLockParent(repositoryRoot)
  const lockDirectory = path.join(parent, 'mvp-evidence.lock')
  const ownerPath = path.join(lockDirectory, 'owner.json')
  const owner = Buffer.from(`${JSON.stringify({
    schemaVersion: 1,
    pid: process.pid,
    token: randomUUID(),
    createdAt: new Date().toISOString(),
  })}\n`)
  for (let attempt = 0; attempt < 3_000; attempt += 1) {
    if (await recoveryInProgress(parent)) {
      await new Promise((resolve) => setTimeout(resolve, 10))
      continue
    }
    try {
      await mkdir(lockDirectory)
      if (await recoveryInProgress(parent)) {
        await rmdir(lockDirectory)
        await new Promise((resolve) => setTimeout(resolve, 10))
        continue
      }
      await writeFile(ownerPath, owner, { flag: 'wx' })
      return async () => {
        try {
          const entries = await readdir(lockDirectory)
          if (
            entries.length !== 1
            || entries[0] !== 'owner.json'
            || !(await readRegularFileNoFollow(ownerPath, 'MVP evidence manifest lock owner')).equals(owner)
          ) return
          await unlink(ownerPath)
          await rmdir(lockDirectory)
        } catch {
          // Lock release must never change an already committed transaction outcome.
        }
      }
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error
      try {
        const lockStats = await lstat(lockDirectory)
        const lockEntries = (await readdir(lockDirectory)).sort()
        if (
          lockStats.isDirectory()
          && !lockStats.isSymbolicLink()
          && lockEntries.length === 0
          && Date.now() - lockStats.mtimeMs > lockLeaseMs
        ) {
          await quarantineStaleLock(parent, lockDirectory, lockStats, lockEntries, null)
          continue
        }
        const existingOwnerBytes = await readRegularFileNoFollow(
          ownerPath,
          'MVP evidence manifest lock owner',
        )
        const existing = JSON.parse(existingOwnerBytes.toString('utf8'))
        const stale = existing?.schemaVersion === 1
          && Number.isInteger(existing.pid)
          && typeof existing.createdAt === 'string'
          && Date.now() - Date.parse(existing.createdAt) > lockLeaseMs
          && !(await processIsAlive(existing.pid))
        if (stale && JSON.stringify(lockEntries) === JSON.stringify(['owner.json'])) {
          await quarantineStaleLock(parent, lockDirectory, lockStats, lockEntries, existingOwnerBytes)
          continue
        }
      } catch {
        // Incomplete or changing ownership is allowed to settle until the bounded timeout.
      }
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  }
  throw new Error('Timed out waiting for the MVP evidence manifest lock.')
}

async function resolveManifestPath(repositoryRoot) {
  const resolvedRoot = await realpath(repositoryRoot)
  const expectedEvidenceRoot = path.join(resolvedRoot, ...manifestRelativeSegments.slice(0, -1))
  const evidenceRoot = await realpath(expectedEvidenceRoot)
  if (evidenceRoot !== expectedEvidenceRoot) {
    throw new Error('The release-evidence directory must remain inside the real repository path.')
  }
  return path.join(evidenceRoot, manifestRelativeSegments.at(-1))
}

async function replaceManifestBytes(manifestPath, bytes) {
  const temporaryPath = path.join(
    path.dirname(manifestPath),
    `.mvp-evidence.json.${process.pid}-${randomUUID()}.tmp`,
  )
  let committed = false
  let failure
  try {
    await writeFile(temporaryPath, bytes, { flag: 'wx' })
    await rename(temporaryPath, manifestPath)
    committed = true
  } catch (error) {
    failure = error
    throw error
  } finally {
    await unlink(temporaryPath).catch((error) => {
      if (error?.code !== 'ENOENT' && !committed && !failure) throw error
    })
  }
}

export async function withMvpEvidenceManifestTransaction(repositoryRoot, callback) {
  const releaseLock = await acquireMvpEvidenceManifestLock(repositoryRoot)
  try {
    const manifestPath = await resolveManifestPath(repositoryRoot)
    const readManifestBytes = () => readRegularFileNoFollow(
      manifestPath,
      'MVP evidence manifest',
    )
    return await callback({
      manifestPath,
      readManifestBytes,
      async commit({
        expectedBytes,
        updatedBytes,
        changedMessage,
        verificationMessage,
        verify,
      }) {
        if (!(await readManifestBytes()).equals(expectedBytes)) throw new Error(changedMessage)
        await replaceManifestBytes(manifestPath, updatedBytes)
        try {
          const result = await verify()
          if (!(await readManifestBytes()).equals(updatedBytes)) throw new Error(verificationMessage)
          return result
        } catch (error) {
          try {
            if ((await readManifestBytes()).equals(updatedBytes)) {
              await replaceManifestBytes(manifestPath, expectedBytes)
            }
          } catch {
            // Preserve the primary transaction failure and never overwrite another writer.
          }
          throw error
        }
      },
    })
  } finally {
    await releaseLock()
  }
}
