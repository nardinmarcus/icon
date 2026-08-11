import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, lstatSync } from 'node:fs'
import { chmod, cp, lstat, open, readFile, readdir, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const EXPECTED_FILES = Object.freeze([
  'MacosToolchain.xcodeproj/project.pbxproj',
  'MacosToolchain.xcodeproj/xcshareddata/xcschemes/MacosToolchain.xcscheme',
  'MacosToolchain/Assets.xcassets/Contents.json',
  'MacosToolchain/MacosToolchainApp.swift',
  'README.md',
])

export const MACOS_APPICON_PROJECT_FILES = Object.freeze([
  'MacosToolchain/Assets.xcassets/AppIcon.appiconset/AppIcon-16x16@1x.png',
  'MacosToolchain/Assets.xcassets/AppIcon.appiconset/AppIcon-16x16@2x.png',
  'MacosToolchain/Assets.xcassets/AppIcon.appiconset/AppIcon-32x32@1x.png',
  'MacosToolchain/Assets.xcassets/AppIcon.appiconset/AppIcon-32x32@2x.png',
  'MacosToolchain/Assets.xcassets/AppIcon.appiconset/AppIcon-128x128@1x.png',
  'MacosToolchain/Assets.xcassets/AppIcon.appiconset/AppIcon-128x128@2x.png',
  'MacosToolchain/Assets.xcassets/AppIcon.appiconset/AppIcon-256x256@1x.png',
  'MacosToolchain/Assets.xcassets/AppIcon.appiconset/AppIcon-256x256@2x.png',
  'MacosToolchain/Assets.xcassets/AppIcon.appiconset/AppIcon-512x512@1x.png',
  'MacosToolchain/Assets.xcassets/AppIcon.appiconset/AppIcon-512x512@2x.png',
  'MacosToolchain/Assets.xcassets/AppIcon.appiconset/Contents.json',
])

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

const TARGET_RELEASE_CONFIGURATION = 'B10000000000000000000013 /* Release */ = {isa = XCBuildConfiguration; buildSettings = {'

const REQUIRED_TARGET_RELEASE_SETTINGS = Object.freeze([
  'LM_SKIP_METADATA_EXTRACTION = YES;',
  'INFOPLIST_KEY_LSApplicationCategoryType = public.app-category.graphics-design;',
])

const FROZEN_PROJECTS = new WeakMap()

function fail(message) {
  throw new Error(`macos.phase-a.NON_PASS: ${message}`)
}

function requireTargetReleaseSettings(project) {
  const configurationStart = project.indexOf(TARGET_RELEASE_CONFIGURATION)
  const configurationEnd = project.indexOf('}; name = Release; };', configurationStart)
  if (configurationStart < 0 || configurationEnd < 0) {
    fail('project target Release configuration is missing.')
  }
  const releaseSettings = project.slice(
    configurationStart + TARGET_RELEASE_CONFIGURATION.length,
    configurationEnd,
  )
  for (const setting of REQUIRED_TARGET_RELEASE_SETTINGS) {
    if (!releaseSettings.includes(setting)) fail(`target Release configuration is missing ${setting}`)
  }
  if (releaseSettings.includes('EXTRACT_APP_INTENTS_METADATA')) {
    fail('target Release configuration still uses legacy EXTRACT_APP_INTENTS_METADATA.')
  }
  return REQUIRED_TARGET_RELEASE_SETTINGS
}

function canonicalFileIdentities(files) {
  if (!Array.isArray(files)) return undefined
  return files.map(({ path: relativePath, byteLength, sha256: digest }) => ({
    path: relativePath,
    byteLength,
    sha256: digest,
  })).sort((left, right) => left.path.localeCompare(right.path))
}

function sameFileIdentities(actual, expected) {
  return JSON.stringify(canonicalFileIdentities(actual)) === JSON.stringify(canonicalFileIdentities(expected))
}

async function collectFiles(root, { allowBoundRoot = false } = {}) {
  const files = []
  async function visit(relativeDirectory) {
    const entries = await readdir(path.join(root, relativeDirectory), { withFileTypes: true })
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      const relativePath = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name
      const stats = await lstat(path.join(root, relativePath))
      if (stats.isSymbolicLink()) fail(`sample project contains symlink ${relativePath}.`)
      if (stats.isDirectory()) await visit(relativePath)
      else if (stats.isFile() && stats.size > 0) {
        const bytes = await readFile(path.join(root, relativePath))
        files.push(Object.freeze({ path: relativePath, byteLength: bytes.byteLength, sha256: sha256(bytes) }))
      }
      else fail(`sample project contains empty or special file ${relativePath}.`)
    }
  }
  try {
    const rootStats = allowBoundRoot ? await stat(root) : await lstat(root)
    if (!rootStats.isDirectory() || (!allowBoundRoot && rootStats.isSymbolicLink())) {
      fail('sample project root is not a real directory.')
    }
    await visit('')
  } catch (error) {
    if (error?.code === 'ENOENT') fail('sample project closure is missing.')
    throw error
  }
  return files.sort((left, right) => left.path.localeCompare(right.path))
}

async function verifyProject(
  root,
  expectedFiles,
  { expectedProjectFiles, expectedInjectedFiles } = {},
  { allowBoundRoot = false, injectedProjectFiles = MACOS_APPICON_PROJECT_FILES } = {},
) {
  const files = await collectFiles(root, { allowBoundRoot })
  const filePaths = files.map(({ path: relativePath }) => relativePath)
  if (JSON.stringify(filePaths) !== JSON.stringify([...expectedFiles].sort())) {
    fail(`sample project closure differs: ${JSON.stringify(filePaths)}.`)
  }
  const injectedFiles = files.filter(({ path: relativePath }) => injectedProjectFiles.includes(relativePath))
    .map(({ path: relativePath, byteLength, sha256: digest }) => Object.freeze({
      path: relativePath.slice('MacosToolchain/'.length),
      byteLength,
      sha256: digest,
    }))
  if (expectedInjectedFiles && !sameFileIdentities(injectedFiles, expectedInjectedFiles)) {
    fail('injected AppIcon byte identity changed from the prepared receipt.')
  }
  if (expectedProjectFiles && !sameFileIdentities(files, expectedProjectFiles)) {
    fail('project byte identity changed from the prepared receipt.')
  }
  const projectPath = path.join(root, 'MacosToolchain.xcodeproj/project.pbxproj')
  const project = await readFile(projectPath, 'utf8')
  const releaseSettings = requireTargetReleaseSettings(project)
  for (const setting of [
    'ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;',
    'GENERATE_INFOPLIST_FILE = YES;',
    'MACOSX_DEPLOYMENT_TARGET = 15.0;',
    'PRODUCT_BUNDLE_IDENTIFIER = com.example.icon.macos.toolchain;',
    'SDKROOT = macosx;',
    'SUPPORTED_PLATFORMS = macosx;',
    'SWIFT_VERSION = 6.0;',
  ]) if (!project.includes(setting)) fail(`project is missing ${setting}`)
  if (project.includes('iphoneos') || project.includes('AppIcon.appiconset')) {
    fail('sample project is not a dormant macOS mount-point fixture.')
  }

  const schemePath = path.join(root, 'MacosToolchain.xcodeproj/xcshareddata/xcschemes/MacosToolchain.xcscheme')
  const scheme = await readFile(schemePath, 'utf8')
  if (!scheme.includes('BlueprintIdentifier = "B10000000000000000000008"') || !scheme.includes('<BuildAction')) {
    fail('shared scheme is not bound to the macOS target.')
  }
  if (process.platform === 'darwin') {
    const projectResult = spawnSync('plutil', ['-convert', 'json', '-o', '-', projectPath], { encoding: 'utf8' })
    const schemeResult = spawnSync('/usr/bin/xmllint', ['--noout', schemePath], { encoding: 'utf8' })
    if (projectResult.status !== 0 || schemeResult.status !== 0) fail('project or shared scheme is not parseable.')
  }
  return Object.freeze({ target: 'MacosToolchain', appIconName: 'AppIcon', platform: 'macosx', releaseSettings, files })
}

export async function verifyMacosSampleProject(root) {
  return verifyProject(root, EXPECTED_FILES)
}

export async function verifyInjectedMacosProject(
  root,
  expectedIdentity,
  injectedProjectFiles = MACOS_APPICON_PROJECT_FILES,
) {
  return verifyProject(
    root,
    [...EXPECTED_FILES, ...injectedProjectFiles],
    expectedIdentity,
    { injectedProjectFiles },
  )
}

function requireExpectedIdentities(expectedProjectFiles, expectedInjectedFiles) {
  const projectFiles = canonicalFileIdentities(expectedProjectFiles)
  const injectedFiles = canonicalFileIdentities(expectedInjectedFiles)
  if (!projectFiles?.length || !injectedFiles?.length) {
    fail('frozen project requires independently expected project and injected AppIcon identities.')
  }
  return Object.freeze({
    expectedProjectFiles: Object.freeze(projectFiles.map((file) => Object.freeze(file))),
    expectedInjectedFiles: Object.freeze(injectedFiles.map((file) => Object.freeze(file))),
  })
}

async function requireCanonicalDirectory(root, label) {
  if (!path.isAbsolute(root) || path.normalize(root) !== root) {
    fail(`${label} is not a normalized absolute path.`)
  }
  const stats = await lstat(root)
  const resolved = await realpath(root)
  if (!stats.isDirectory() || stats.isSymbolicLink() || resolved !== root) {
    fail(`${label} is not a real canonical directory.`)
  }
  return stats
}

async function requireAvailableFrozenRoot(sourceRoot, frozenRoot) {
  if (!path.isAbsolute(frozenRoot) || path.normalize(frozenRoot) !== frozenRoot) {
    fail('frozen project root is not a normalized absolute path.')
  }
  const relative = path.relative(sourceRoot, frozenRoot)
  if (!relative || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
    fail('frozen project root overlaps the prepared project.')
  }
  await requireCanonicalDirectory(path.dirname(frozenRoot), 'frozen project container')
  try {
    await lstat(frozenRoot)
    fail('frozen project root already exists.')
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
}

async function makeSnapshotReadOnly(root) {
  const entries = await readdir(root, { withFileTypes: true })
  for (const entry of entries) {
    const child = path.join(root, entry.name)
    const stats = await lstat(child)
    if (stats.isSymbolicLink()) fail(`frozen project contains symlink ${entry.name}.`)
    if (stats.isDirectory()) await makeSnapshotReadOnly(child)
    else if (stats.isFile()) await chmod(child, 0o444)
    else fail(`frozen project contains special entry ${entry.name}.`)
  }
  await chmod(root, 0o555)
}

function objectIdentity(stats) {
  return Object.freeze({ device: String(stats.dev), inode: String(stats.ino) })
}

function sameObjectIdentity(left, right) {
  return left.device === right.device && left.inode === right.inode
}

async function verifyBoundFrozenProject(rootHandle, state) {
  const stats = await rootHandle.stat()
  if (!sameObjectIdentity(objectIdentity(stats), state.rootIdentity)) {
    fail('frozen project object identity changed.')
  }
}

async function verifyCanonicalFrozenProject(frozenProject, state) {
  const stats = await lstat(frozenProject.root)
  if (
    !stats.isDirectory()
    || stats.isSymbolicLink()
    || !sameObjectIdentity(objectIdentity(stats), state.rootIdentity)
  ) fail('frozen project canonical path identity changed.')
  await verifyInjectedMacosProject(frozenProject.root, state.expectedIdentity, state.injectedProjectFiles)
}

function consumeFromBoundParentCwd({ frozenProject, state, binding, consumer, label }) {
  const runnerCwd = process.cwd()
  try {
    process.chdir(frozenProject.root)
    const dotStats = lstatSync('.')
    if (
      !dotStats.isDirectory()
      || dotStats.isSymbolicLink()
      || !sameObjectIdentity(objectIdentity(dotStats), state.rootIdentity)
    ) fail(`frozen project object identity changed before ${label}.`)

    const result = consumer(binding)
    if (result && typeof result.then === 'function') {
      fail(`${label} consumer must be synchronous.`)
    }
    return result
  } finally {
    process.chdir(runnerCwd)
    if (process.cwd() !== runnerCwd) fail('runner cwd restoration failed.')
  }
}

async function cleanupFrozenProjectResources({ containerHandle, rootHandle, containerMode, operationError }) {
  const cleanupErrors = []
  if (containerMode !== undefined) {
    try {
      await containerHandle.chmod(containerMode)
    } catch (error) {
      cleanupErrors.push(error)
    }
  }
  if (rootHandle) {
    try {
      await rootHandle.close()
    } catch (error) {
      cleanupErrors.push(error)
    }
  }
  try {
    await containerHandle.close()
  } catch (error) {
    cleanupErrors.push(error)
  }
  if (cleanupErrors.length === 0) return operationError
  return new AggregateError(
    operationError ? [operationError, ...cleanupErrors] : cleanupErrors,
    'macos.phase-a.NON_PASS: frozen project resource cleanup failed.',
    operationError ? { cause: operationError } : undefined,
  )
}

export async function freezeInjectedMacosProject({
  sourceRoot,
  frozenRoot,
  expectedProjectFiles,
  expectedInjectedFiles,
  injectedProjectFiles = MACOS_APPICON_PROJECT_FILES,
}) {
  const expectedIdentity = requireExpectedIdentities(expectedProjectFiles, expectedInjectedFiles)
  await requireCanonicalDirectory(sourceRoot, 'prepared project root')
  await requireAvailableFrozenRoot(sourceRoot, frozenRoot)
  await verifyInjectedMacosProject(sourceRoot, expectedIdentity, injectedProjectFiles)
  await cp(sourceRoot, frozenRoot, { recursive: true, errorOnExist: true, force: false })
  const frozenIdentity = await verifyInjectedMacosProject(frozenRoot, expectedIdentity, injectedProjectFiles)
  await makeSnapshotReadOnly(frozenRoot)
  const rootStats = await requireCanonicalDirectory(frozenRoot, 'frozen project root')
  const containerStats = await requireCanonicalDirectory(path.dirname(frozenRoot), 'frozen project container')

  let frozenProject
  frozenProject = Object.freeze({
    root: frozenRoot,
    files: frozenIdentity.files,
    get consumption() {
      return FROZEN_PROJECTS.get(frozenProject)?.consumption
    },
  })
  FROZEN_PROJECTS.set(frozenProject, {
    consumed: false,
    consumption: undefined,
    containerIdentity: objectIdentity(containerStats),
    expectedIdentity,
    injectedProjectFiles: Object.freeze([...injectedProjectFiles]),
    rootIdentity: objectIdentity(rootStats),
  })
  return frozenProject
}

export async function consumeFrozenMacosProject({ frozenProject, showBuildSettings, build }) {
  const state = FROZEN_PROJECTS.get(frozenProject)
  if (!state || state.consumed) fail('frozen project authority is missing or already consumed.')
  if (typeof showBuildSettings !== 'function' || typeof build !== 'function') {
    fail('frozen project consumers are missing.')
  }
  state.consumed = true

  const containerRoot = path.dirname(frozenProject.root)
  const containerHandle = await open(containerRoot, constants.O_RDONLY)
  let rootHandle
  let containerMode
  let operationError
  let consumption
  try {
    const containerStats = await containerHandle.stat()
    if (!sameObjectIdentity(objectIdentity(containerStats), state.containerIdentity)) {
      fail('frozen project container identity changed.')
    }
    containerMode = containerStats.mode & 0o7777
    rootHandle = await open(frozenProject.root, constants.O_RDONLY)
    await verifyBoundFrozenProject(rootHandle, state)
    await verifyCanonicalFrozenProject(frozenProject, state)

    const childOptions = Object.freeze({ cwd: undefined })
    const binding = pathToFileURL(frozenProject.root)
    Object.defineProperty(binding, 'childOptions', { value: childOptions })
    Object.freeze(binding)

    let showBuildSettingsResult
    try {
      showBuildSettingsResult = consumeFromBoundParentCwd({
        frozenProject,
        state,
        binding,
        consumer: showBuildSettings,
        label: 'showBuildSettings',
      })
    } catch (error) {
      await verifyBoundFrozenProject(rootHandle, state)
      throw error
    }
    await verifyBoundFrozenProject(rootHandle, state)
    await verifyCanonicalFrozenProject(frozenProject, state)
    let buildResult
    try {
      buildResult = consumeFromBoundParentCwd({
        frozenProject,
        state,
        binding,
        consumer: build,
        label: 'build',
      })
    } catch (error) {
      await verifyBoundFrozenProject(rootHandle, state)
      throw error
    }
    await verifyBoundFrozenProject(rootHandle, state)
    await verifyCanonicalFrozenProject(frozenProject, state)
    consumption = Object.freeze({ showBuildSettings: showBuildSettingsResult, build: buildResult })
    state.consumption = consumption
  } catch (error) {
    operationError = error
  } finally {
    operationError = await cleanupFrozenProjectResources({
      containerHandle,
      rootHandle,
      containerMode,
      operationError,
    })
  }
  if (operationError) throw operationError
  return consumption
}
