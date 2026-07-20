import { createHash } from 'node:crypto'
import { lstat, readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { loadFixtureCatalog } from '../fixture-catalog.mjs'
import { inspectPng } from '../png.mjs'

function fail(ruleId, file, actual, expected, fix) {
  throw new Error(JSON.stringify({ ruleId, file, actual, expected, fix }))
}

function canonicalize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalize(value[key])}`)
    .join(',')}}`
}

function sameKeys(value, expected) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...expected].sort())
  )
}

function normalizeRelativePath(value, label) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    path.isAbsolute(value) ||
    value.includes('\\') ||
    value.split('/').some((segment) => segment.length === 0 || segment === '.' || segment === '..')
  ) {
    fail('ios.toolchain.artifact-set', label, value, 'safe POSIX relative path', 'Remove absolute, parent, empty, or backslash path segments.')
  }
  return value
}

function physicalArtifactPath(artifact, catalogPrefix) {
  const relativePath = normalizeRelativePath(artifact.pathTemplate, artifact.artifactId)
  if (catalogPrefix && relativePath.startsWith('Assets.xcassets/')) {
    return `${catalogPrefix}/${relativePath}`
  }
  return relativePath
}

function expectedDirectories(files) {
  const directories = new Set()
  for (const file of files) {
    let directory = path.posix.dirname(file)
    while (directory !== '.') {
      directories.add(directory)
      directory = path.posix.dirname(directory)
    }
  }
  return [...directories].sort()
}

async function collectTree(inputRoot) {
  let rootStats
  try {
    rootStats = await lstat(inputRoot)
  } catch {
    fail('ios.toolchain.artifact-set', inputRoot, 'missing', 'real input directory', 'Materialize the iOS artifact directory first.')
  }
  if (rootStats.isSymbolicLink() || !rootStats.isDirectory()) {
    fail(
      'ios.toolchain.artifact-set',
      inputRoot,
      { symlink: rootStats.isSymbolicLink(), directory: rootStats.isDirectory() },
      'real input directory',
      'Use a non-symlink directory containing the materialized artifacts.',
    )
  }

  const files = []
  const directories = []
  async function visit(relativeDirectory) {
    const absoluteDirectory = relativeDirectory ? path.join(inputRoot, relativeDirectory) : inputRoot
    const entries = await readdir(absoluteDirectory, { withFileTypes: true })
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      const relativePath = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name
      const absolutePath = path.join(inputRoot, relativePath)
      const stats = await lstat(absolutePath)
      if (stats.isSymbolicLink()) {
        fail('ios.toolchain.artifact-set', relativePath, 'symlink', 'real file or directory', 'Replace the symlink with the materialized artifact.')
      }
      if (stats.isDirectory()) {
        directories.push(relativePath)
        await visit(relativePath)
      } else if (stats.isFile()) {
        if (stats.size === 0) {
          fail('ios.toolchain.artifact-set', relativePath, 0, 'non-empty regular file', 'Regenerate the empty file.')
        }
        files.push(relativePath)
      } else {
        fail('ios.toolchain.artifact-set', relativePath, 'special filesystem entry', 'regular file', 'Remove the unsupported entry.')
      }
    }
  }
  await visit('')
  return { files: files.sort(), directories: directories.sort() }
}

function inspectIosPng(buffer, artifact, relativePath, requireFixedAnyOpaque) {
  let png
  try {
    png = inspectPng(buffer)
  } catch (error) {
    fail('ios.toolchain.png-structure', relativePath, error.message, 'decodable static PNG with valid chunks and CRC', 'Regenerate the PNG.')
  }
  if (!png.chunks.includes('sRGB')) {
    fail('ios.appicon.output-srgb', relativePath, png.chunks, 'PNG sRGB chunk', 'Normalize and tag the output as sRGB.')
  }
  if (png.width !== artifact.widthPx || png.height !== artifact.heightPx) {
    fail(
      'ios.appicon.single-size-1024',
      relativePath,
      { width: png.width, height: png.height },
      { width: artifact.widthPx, height: artifact.heightPx },
      'Regenerate the PNG at the contract dimensions.',
    )
  }
  if (!png.hasVisiblePixels) {
    fail('ios.appicon.visible-pixels', relativePath, 'fully transparent', 'visible pixels', 'Regenerate visible artwork.')
  }
  if (artifact.alphaPolicy === 'requires-transparency' && !png.hasTransparency) {
    fail(
      'ios.appicon.dark-has-transparency',
      relativePath,
      'opaque image',
      'at least one transparent pixel',
      'Regenerate the Dark variant with transparency.',
    )
  }
  if (requireFixedAnyOpaque && artifact.appearance === 'any' && png.hasTransparency) {
    fail(
      'ios.toolchain.sample-any-opaque',
      relativePath,
      'transparent fixed sample',
      'opaque fixed sample master',
      'Regenerate the checked-in Any sample with an opaque square background.',
    )
  }
  if (artifact.colorPolicy === 'grayscale-srgb' && !png.grayscale) {
    fail(
      'ios.appicon.tinted-grayscale',
      relativePath,
      'colored pixels',
      'grayscale pixels',
      'Regenerate the Tinted variant in grayscale sRGB.',
    )
  }
  return png
}

function expectedSelector(artifact, spec) {
  const selector = {
    filename: path.posix.basename(artifact.pathTemplate),
    idiom: spec.spec.assetCatalog.idiom,
    platform: spec.spec.assetCatalog.platform,
    size: `${artifact.widthPx}x${artifact.heightPx}`,
  }
  if (artifact.appearance !== 'any') {
    selector.appearances = [{ appearance: 'luminosity', value: artifact.appearance }]
  }
  return selector
}

function validateContents(contents, rasterArtifacts, spec, relativePath) {
  const expectedImages = rasterArtifacts.map((artifact) => expectedSelector(artifact, spec))
  if (!sameKeys(contents, ['images', 'info']) || !Array.isArray(contents.images) || !sameKeys(contents.info, ['author', 'version'])) {
    fail(
      'ios.appicon.contents-file-reference',
      relativePath,
      contents,
      { images: 'selector array', info: { author: 'non-empty string', version: spec.spec.assetCatalog.contentsFormatVersion } },
      'Restore the closed Contents.json structure.',
    )
  }
  if (typeof contents.info.author !== 'string' || contents.info.author.trim().length === 0) {
    fail('ios.appicon.contents-file-reference', relativePath, contents.info.author, 'non-empty author', 'Restore the Contents.json author.')
  }
  if (contents.info.version !== spec.spec.assetCatalog.contentsFormatVersion) {
    fail(
      'ios.appicon.contents-version-1',
      relativePath,
      contents.info.version,
      spec.spec.assetCatalog.contentsFormatVersion,
      'Restore the contract Contents.json version.',
    )
  }

  const filenames = contents.images.map((image) => image?.filename)
  if (
    filenames.some(
      (filename) =>
        typeof filename !== 'string' ||
        filename.length === 0 ||
        filename.includes('/') ||
        filename.includes('\\') ||
        path.posix.basename(filename) !== filename,
    ) ||
    new Set(filenames).size !== filenames.length ||
    canonicalize(contents.images) !== canonicalize(expectedImages)
  ) {
    fail(
      'ios.appicon.contents-file-reference',
      relativePath,
      contents.images,
      expectedImages,
      'Reference each delivered AppIcon PNG exactly once with the resolved platform selector.',
    )
  }
  return expectedImages
}

export async function verifyIosAppIconDelivery({
  repositoryRoot,
  inputRoot,
  catalogPrefix = '',
  profile,
  enabledAppearances,
  allowedAuxiliaryPaths = [],
  requireFixedAnyOpaque = false,
  inputKind,
}) {
  const fixtureCatalog = await loadFixtureCatalog(repositoryRoot)
  const { spec, artifacts: contract } = fixtureCatalog.get('ios')
  const deliveryProfile = contract.deliveryProfiles[profile]
  if (!deliveryProfile) {
    fail('ios.toolchain.delivery-profile', profile, profile, Object.keys(contract.deliveryProfiles), 'Pass a committed iOS delivery profile.')
  }

  const optionalAppearances = new Set(
    spec.spec.assetCatalog.appearances.filter((appearance) => appearance.appearance !== 'any').map((appearance) => appearance.appearance),
  )
  if (
    !Array.isArray(enabledAppearances) ||
    new Set(enabledAppearances).size !== enabledAppearances.length ||
    enabledAppearances.some((appearance) => !optionalAppearances.has(appearance))
  ) {
    fail(
      'ios.toolchain.delivery-profile',
      profile,
      enabledAppearances,
      [...optionalAppearances],
      'Declare each supported optional appearance at most once.',
    )
  }

  const definitions = fixtureCatalog.resolveArtifacts('ios', profile, {
    targetEnabled: true,
    enabledAppearances,
  })
  const deliveredAppearances = new Set(definitions.filter((artifact) => artifact.kind === 'raster').map((artifact) => artifact.appearance))
  if (enabledAppearances.some((appearance) => !deliveredAppearances.has(appearance))) {
    fail(
      'ios.toolchain.delivery-profile',
      profile,
      enabledAppearances,
      [...deliveredAppearances],
      'Use a profile that includes every declared appearance.',
    )
  }

  const normalizedCatalogPrefix = catalogPrefix ? normalizeRelativePath(catalogPrefix, 'catalogPrefix') : ''
  const normalizedAuxiliaryPaths = allowedAuxiliaryPaths.map((relativePath) =>
    normalizeRelativePath(relativePath, 'allowedAuxiliaryPaths'),
  )
  const required = definitions.map((artifact) => ({
    artifact,
    relativePath: physicalArtifactPath(artifact, normalizedCatalogPrefix),
  }))
  const expectedFiles = [...required.map((item) => item.relativePath), ...normalizedAuxiliaryPaths].sort()
  if (new Set(expectedFiles).size !== expectedFiles.length) {
    fail('ios.toolchain.artifact-set', path.relative(repositoryRoot, inputRoot), expectedFiles, 'unique artifact paths', 'Remove the duplicate path declaration.')
  }

  const actual = await collectTree(inputRoot)
  const expected = { files: expectedFiles, directories: expectedDirectories(expectedFiles) }
  if (canonicalize(actual) !== canonicalize(expected)) {
    fail(
      'ios.toolchain.artifact-set',
      path.relative(repositoryRoot, inputRoot),
      actual,
      expected,
      `Regenerate the exact iOS ${profile} artifact set.`,
    )
  }

  const files = []
  let contents
  let contentsRelativePath
  const rasterArtifacts = definitions.filter((artifact) => artifact.kind === 'raster')
  for (const item of required) {
    const absolutePath = path.join(inputRoot, item.relativePath)
    const stats = await lstat(absolutePath)
    const buffer = await readFile(absolutePath)
    let png
    if (item.artifact.kind === 'raster') {
      png = inspectIosPng(buffer, item.artifact, item.relativePath, requireFixedAnyOpaque)
    } else if (item.artifact.artifactId === 'ios-contents-json') {
      contentsRelativePath = item.relativePath
      try {
        contents = JSON.parse(buffer.toString('utf8'))
      } catch (error) {
        fail(
          'ios.appicon.contents-json-required',
          item.relativePath,
          error.message,
          'parseable Contents.json',
          'Regenerate valid JSON.',
        )
      }
    }

    files.push({
      path: item.artifact.pathTemplate,
      physicalPath: item.relativePath,
      artifactId: item.artifact.artifactId,
      bytes: stats.size,
      sha256: createHash('sha256').update(buffer).digest('hex'),
      ...(png
        ? {
            png: {
              width: png.width,
              height: png.height,
              bitDepth: png.bitDepth,
              colorType: png.colorType,
              hasTransparency: png.hasTransparency,
              hasVisiblePixels: png.hasVisiblePixels,
              grayscale: png.grayscale,
            },
          }
        : {}),
    })
  }

  if (!contents || !contentsRelativePath) {
    fail('ios.appicon.contents-json-required', path.relative(repositoryRoot, inputRoot), 'missing', 'resolved Contents.json', 'Restore the required artifact.')
  }
  const selectors = validateContents(contents, rasterArtifacts, spec, contentsRelativePath)

  return {
    status: 'structural-preflight-passed',
    checkedAt: new Date().toISOString(),
    input: {
      kind: inputKind,
      root: path.relative(repositoryRoot, inputRoot),
      profile,
      enabledAppearances,
      requireFixedAnyOpaque,
    },
    spec: { fixtureId: spec.fixtureId, fixtureVersion: spec.fixtureVersion, fixtureHash: spec.fixtureHash },
    contract: {
      fixtureId: contract.fixtureId,
      fixtureVersion: contract.fixtureVersion,
      fixtureHash: contract.fixtureHash,
    },
    selectorStatus: spec.spec.assetCatalog.modernSelectorStatus,
    selectors,
    files,
    note: 'This result does not prove actool, Xcode, App Store Connect, or App Review acceptance.',
  }
}
