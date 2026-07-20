import { lstat, mkdir, realpath, rm } from 'node:fs/promises'
import path from 'node:path'

export async function assertSafeToolchainOutput(root, outputRoot) {
  const rootRealPath = await realpath(root)
  const temporaryRoot = path.join(root, '.tmp')
  await mkdir(temporaryRoot, { recursive: true })
  const temporaryStats = await lstat(temporaryRoot)
  const temporaryRealPath = await realpath(temporaryRoot)
  if (
    temporaryStats.isSymbolicLink() ||
    !temporaryStats.isDirectory() ||
    temporaryRealPath !== path.join(rootRealPath, '.tmp')
  ) {
    throw new Error('The .tmp output directory must not be a symlink.')
  }

  const allowedOutputRoot = path.join(root, '.tmp/toolchains')
  await mkdir(allowedOutputRoot, { recursive: true })
  const allowedRealPath = await realpath(allowedOutputRoot)
  const expectedAllowedRealPath = path.join(rootRealPath, '.tmp/toolchains')
  if (allowedRealPath !== expectedAllowedRealPath) {
    throw new Error('The .tmp/toolchains output anchor must not be a symlink.')
  }

  const requestedOutputRoot = path.resolve(outputRoot)
  const relativeRequestedPath = path.relative(path.resolve(allowedOutputRoot), requestedOutputRoot)
  if (
    !relativeRequestedPath ||
    relativeRequestedPath === '..' ||
    relativeRequestedPath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativeRequestedPath)
  ) {
    throw new Error('Materialized output must be a non-root descendant of .tmp/toolchains/.')
  }

  let current = allowedOutputRoot
  for (const segment of relativeRequestedPath.split(path.sep)) {
    current = path.join(current, segment)
    try {
      const stats = await lstat(current)
      if (stats.isSymbolicLink() || !stats.isDirectory()) {
        throw new Error('Toolchain output descendants must be real directories, not symlinks or files.')
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
      await mkdir(current)
    }
  }

  const outputRealPath = await realpath(outputRoot)
  const relativeOutputPath = path.relative(allowedRealPath, outputRealPath)
  if (
    !relativeOutputPath ||
    relativeOutputPath === '..' ||
    relativeOutputPath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativeOutputPath)
  ) {
    throw new Error('Materialized output must be a non-root descendant of .tmp/toolchains/.')
  }

  return outputRealPath
}

export async function resetToolchainOutput(root, outputRoot) {
  const outputRealPath = await assertSafeToolchainOutput(root, outputRoot)
  await rm(outputRealPath, { recursive: true, force: true })
  await mkdir(outputRealPath, { recursive: true })
  return outputRealPath
}
