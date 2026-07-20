import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { loadFixtureCatalog } from '../fixture-catalog.mjs'
import { inspectPng } from '../png.mjs'

const root = process.cwd()
const defaultSampleRoot = path.join(root, 'fixtures/sample-projects/android-toolchain')
const projectRoot = path.join(root, 'tests/toolchains/android/project')
const evidenceRoot = path.join(root, '.tmp/toolchains/android')
const [inputArgument, profileArgument] = process.argv.slice(2)
const inputRoot = inputArgument ? path.resolve(root, inputArgument) : defaultSampleRoot
const profile = profileArgument ?? 'mvp'

function fail(ruleId, file, actual, expected, fix) {
  throw new Error(JSON.stringify({ ruleId, file, actual, expected, fix }))
}

function parsePng(buffer, relativePath) {
  let png
  try {
    png = inspectPng(buffer)
  } catch (error) {
    fail('android.artifact.png-structure', relativePath, error.message, 'decodable static PNG', 'Regenerate the PNG.')
  }
  if (!png.hasSrgbProfile) {
    fail('android.artifact.output-srgb', relativePath, png.chunks, 'sRGB or iCCP chunk', 'Normalize and tag the output as sRGB.')
  }
  return png
}

function assertBasicXml(xml, relativePath) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    fail('android.launcher.xml.reference-integrity', relativePath, 'DTD or entity', 'local resource XML', 'Remove DTD and entity declarations.')
  }
  const validation = XMLValidator.validate(xml, { allowBooleanAttributes: false })
  if (validation !== true) {
    fail('android.launcher.xml.reference-integrity', relativePath, validation.err, 'well-formed XML', 'Repair the XML structure.')
  }
  const parsed = new XMLParser({ ignoreAttributes: false, allowBooleanAttributes: false }).parse(xml)
  const roots = Object.keys(parsed).filter((key) => key !== '?xml')
  if (roots.length !== 1) {
    fail('android.launcher.xml.reference-integrity', relativePath, roots, 'one XML root element', 'Keep exactly one XML root.')
  }
  const rootElement = roots[0]
  return { rootElement, rootNode: parsed[rootElement] }
}

function directElements(node, name) {
  const value = node && typeof node === 'object' ? node[name] : undefined
  return value === undefined ? [] : Array.isArray(value) ? value : [value]
}

function nestedElements(node, name, results = []) {
  if (!node || typeof node !== 'object') return results
  if (Array.isArray(node)) {
    for (const child of node) nestedElements(child, name, results)
    return results
  }
  for (const [key, child] of Object.entries(node)) {
    if (key === name) results.push(...(Array.isArray(child) ? child : [child]))
    if (!key.startsWith('@_')) nestedElements(child, name, results)
  }
  return results
}

async function collectRelativeFiles(directory, base = directory) {
  const files = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...(await collectRelativeFiles(absolute, base)))
    else files.push(path.relative(base, absolute))
  }
  return files
}

async function isFile(relativePath) {
  try {
    const stats = await lstat(path.join(inputRoot, relativePath))
    return stats.isFile() && !stats.isSymbolicLink()
  } catch {
    return false
  }
}

const fixtureCatalog = await loadFixtureCatalog(root)
const { spec, artifacts: contract } = fixtureCatalog.get('android')
if (!contract.deliveryProfiles[profile]) {
  fail('android.toolchain.delivery-profile', path.relative(root, inputRoot), profile, Object.keys(contract.deliveryProfiles), 'Pass a committed Android delivery profile.')
}

const layerResourceTypes = {}
const vectorEligibility = {}
for (const layer of ['background', 'foreground', 'monochrome']) {
  const vectorPath = `res/drawable/ic_launcher_${layer}.xml`
  const rasterDefinition = contract.artifacts.find(
    (artifact) =>
      artifact.requiredWhen.kind === 'vector-eligibility' &&
      artifact.requiredWhen.layer === layer &&
      artifact.requiredWhen.equals === 'ineligible',
  )
  const vectorPresent = await isFile(vectorPath)
  const rasterPaths = rasterDefinition?.variants?.map((variant) => variant.path) ?? []
  const rasterPresence = await Promise.all(rasterPaths.map(isFile))
  const rasterPresent = rasterPresence.some(Boolean)
  if (vectorPresent === rasterPresent) {
    fail(
      'android.launcher.adaptive.layer-representation',
      layer,
      { vectorPresent, rasterPaths: rasterPaths.filter((_, index) => rasterPresence[index]) },
      'exactly one VectorDrawable or density-raster representation',
      'Remove the duplicate representation or regenerate the missing adaptive layer.',
    )
  }
  vectorEligibility[layer] = vectorPresent ? 'eligible' : 'ineligible'
  layerResourceTypes[layer] = vectorPresent ? 'drawable' : 'mipmap'
}

const definitions = fixtureCatalog.resolveArtifacts('android', profile, {
  targetEnabled: true,
  vectorEligibility,
})
const required = definitions.flatMap((artifact) =>
  artifact.variants?.length
    ? artifact.variants.map((variant) => ({ artifact, relativePath: variant.path, variant }))
    : [{ artifact, relativePath: artifact.pathTemplate }],
)
const expectedPaths = required.map((item) => item.relativePath).sort()
const auxiliaryPaths = new Set(['.materialized.json', ...(inputArgument ? [] : ['source.svg'])])
const actualPaths = (await collectRelativeFiles(inputRoot)).filter((relativePath) => !auxiliaryPaths.has(relativePath)).sort()
if (JSON.stringify(actualPaths) !== JSON.stringify(expectedPaths)) {
  fail(
    'android.toolchain.artifact-set',
    path.relative(root, inputRoot),
    actualPaths,
    expectedPaths,
    `Regenerate the exact Android ${profile} artifact set.`,
  )
}

const files = []
for (const item of required) {
  const absolutePath = path.join(inputRoot, item.relativePath)
  const stats = await lstat(absolutePath)
  if (stats.isSymbolicLink() || !stats.isFile() || stats.size === 0) {
    fail(
      item.artifact.sourceRuleIds[0],
      item.relativePath,
      { symlink: stats.isSymbolicLink(), bytes: stats.size },
      'non-empty regular file',
      'Regenerate the fixture artifact.',
    )
  }

  const buffer = await readFile(absolutePath)
  let png
  if (item.artifact.kind === 'raster') {
    png = parsePng(buffer, item.relativePath)
    const expectedWidth = item.variant?.widthPx ?? item.artifact.widthPx
    const expectedHeight = item.variant?.heightPx ?? item.artifact.heightPx
    if (png.width !== expectedWidth || png.height !== expectedHeight) {
      fail(
        item.artifact.sourceRuleIds[0],
        item.relativePath,
        { width: png.width, height: png.height },
        { width: expectedWidth, height: expectedHeight },
        'Regenerate the PNG at the contract dimensions.',
      )
    }
    if (item.artifact.artifactId === 'android-play-store-icon') {
      if (png.colorType !== 6 || stats.size > spec.spec.playStore.maxBytes) {
        fail(
          'android.play.icon.encoding',
          item.relativePath,
          { colorType: png.colorType, bytes: stats.size },
          { colorType: 6, maxBytes: spec.spec.playStore.maxBytes },
          'Regenerate as an 8-bit-per-channel RGBA sRGB PNG within the byte limit.',
        )
      }
    }
  }

  if (item.artifact.kind === 'vector-xml' || item.artifact.kind === 'resource-xml') {
    const xml = buffer.toString('utf8')
    const { rootElement, rootNode } = assertBasicXml(xml, item.relativePath)
    if (item.artifact.kind === 'vector-xml') {
      if (
        rootElement !== 'vector' ||
        rootNode?.['@_xmlns:android'] !== 'http://schemas.android.com/apk/res/android'
      ) {
        fail('android.launcher.xml.reference-integrity', item.relativePath, rootElement, 'vector root with Android namespace', 'Restore the VectorDrawable root.')
      }
      const viewport = item.artifact.vectorViewport
      for (const [attribute, expected] of [
        ['@_android:width', `${viewport.widthDp}dp`],
        ['@_android:height', `${viewport.heightDp}dp`],
        ['@_android:viewportWidth', String(viewport.viewportWidth)],
        ['@_android:viewportHeight', String(viewport.viewportHeight)],
      ]) {
        if (rootNode?.[attribute] !== expected) {
          fail('android.launcher.adaptive.layer-canvas', item.relativePath, rootNode?.[attribute], expected, 'Restore the fixed VectorDrawable dimensions.')
        }
      }
      const paths = nestedElements(rootNode, 'path')
      if (
        paths.length === 0 ||
        paths.some((pathNode) => typeof pathNode?.['@_android:pathData'] !== 'string' || pathNode['@_android:pathData'].length === 0)
      ) {
        fail('android.launcher.adaptive.layer-canvas', item.relativePath, paths, 'one or more real path elements with pathData', 'Restore the VectorDrawable path nodes.')
      }
    } else {
      if (
        rootElement !== 'adaptive-icon' ||
        rootNode?.['@_xmlns:android'] !== 'http://schemas.android.com/apk/res/android'
      ) {
        fail('android.launcher.xml.reference-integrity', item.relativePath, rootElement, 'adaptive-icon root with Android namespace', 'Restore the adaptive icon root.')
      }
      for (const layer of ['background', 'foreground', 'monochrome']) {
        const expected = `@${layerResourceTypes[layer]}/ic_launcher_${layer}`
        const elements = directElements(rootNode, layer)
        if (elements.length !== 1 || elements[0]?.['@_android:drawable'] !== expected) {
          fail('android.launcher.xml.reference-integrity', item.relativePath, elements, expected, 'Reference the resolved adaptive layer resource type with one real child element.')
        }
      }
    }
  }

  files.push({
    path: item.relativePath,
    bytes: stats.size,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    ...(png ? { png: { width: png.width, height: png.height, bitDepth: png.bitDepth, colorType: png.colorType } } : {}),
  })
}

for (const artifactId of ['android-legacy-launcher', 'android-round-launcher']) {
  const artifact = contract.artifacts.find((candidate) => candidate.artifactId === artifactId)
  for (const [index, density] of spec.spec.legacy.densities.entries()) {
    const variant = artifact.variants[index]
    const pixels = spec.spec.legacy.baseSizeDp * density.scale
    if (variant.variantId !== density.qualifier || variant.widthPx !== pixels || variant.heightPx !== pixels) {
      fail('android.launcher.legacy.pixel-size', artifactId, variant, { qualifier: density.qualifier, pixels }, 'Regenerate the artifact contract from the platform spec.')
    }
  }
}

for (const artifact of contract.artifacts.filter((candidate) => candidate.kind === 'vector-xml')) {
  if (
    artifact.vectorViewport.widthDp !== spec.spec.adaptive.layerCanvasDp ||
    artifact.vectorViewport.heightDp !== spec.spec.adaptive.layerCanvasDp ||
    artifact.vectorViewport.viewportWidth !== spec.spec.adaptive.layerCanvasDp ||
    artifact.vectorViewport.viewportHeight !== spec.spec.adaptive.layerCanvasDp
  ) {
    fail('android.launcher.adaptive.layer-canvas', artifact.artifactId, artifact.vectorViewport, spec.spec.adaptive.layerCanvasDp, 'Keep spec and artifact contract dimensions identical.')
  }
}

const resourceFiles = actualPaths.filter((relativePath) => relativePath.startsWith('res/')).map((relativePath) => relativePath.slice(4))
const lowerCasePaths = new Set()
for (const relativePath of resourceFiles) {
  if (!/^(?:drawable|mipmap-(?:anydpi-v26|mdpi|hdpi|xhdpi|xxhdpi|xxxhdpi))\/[a-z][a-z0-9_]*\.(?:png|xml)$/.test(relativePath)) {
    fail('android.toolchain.resource-name', relativePath, relativePath, 'supported lowercase Android resource path', 'Remove unsupported files or rename the resource.')
  }
  const normalized = relativePath.toLowerCase()
  if (lowerCasePaths.has(normalized)) {
    fail('android.toolchain.resource-case', relativePath, 'case collision', 'unique resource path', 'Rename the conflicting resource.')
  }
  lowerCasePaths.add(normalized)
}

const buildFile = await readFile(path.join(projectRoot, 'app/build.gradle.kts'), 'utf8')
const rootBuildFile = await readFile(path.join(projectRoot, 'build.gradle.kts'), 'utf8')
const wrapper = await readFile(path.join(projectRoot, 'gradle/wrapper/gradle-wrapper.properties'), 'utf8')
const activity = await readFile(path.join(projectRoot, 'app/src/main/java/dev/icon/toolchain/MainActivity.java'), 'utf8')
for (const [file, content, expected] of [
  ['build.gradle.kts', rootBuildFile, 'version "9.3.0"'],
  ['app/build.gradle.kts', buildFile, 'version = release(37)'],
  ['app/build.gradle.kts', buildFile, 'minorApiLevel = 0'],
  ['app/build.gradle.kts', buildFile, 'targetSdk = 37'],
  ['app/build.gradle.kts', buildFile, 'minSdk = 21'],
  ['app/build.gradle.kts', buildFile, 'buildToolsVersion = "36.0.0"'],
  ['gradle-wrapper.properties', wrapper, 'gradle-9.5.0-bin.zip'],
  ['gradle-wrapper.properties', wrapper, '553c78f50dafcd54d65b9a444649057857469edf836431389695608536d6b746'],
  ['app/src/main/java/dev/icon/toolchain/MainActivity.java', activity, 'ICON_ANDROID_LAUNCHER_READY'],
  ['app/src/main/java/dev/icon/toolchain/MainActivity.java', activity, 'R.mipmap.ic_launcher_round'],
  ['app/src/main/java/dev/icon/toolchain/MainActivity.java', activity, 'getMonochrome()'],
  ['app/src/main/java/dev/icon/toolchain/MainActivity.java', activity, '#FF6750A4'],
  ['app/src/main/java/dev/icon/toolchain/MainActivity.java', activity, 'drawable.draw(canvas)'],
  ['app/src/main/java/dev/icon/toolchain/MainActivity.java', activity, 'Bitmap.CompressFormat.PNG'],
]) {
  if (!content.includes(expected)) {
    fail('android.toolchain.project-wiring', file, content, expected, 'Restore the pinned Android toolchain setting.')
  }
}

const manifestPath = process.argv[4]
  ? path.resolve(root, process.argv[4])
  : path.join(projectRoot, 'app/src/main/AndroidManifest.xml')
const requireLauncherHarness = !process.argv[4] || process.argv[5] === 'require-launcher-harness'
if (process.argv[5] && process.argv[5] !== 'require-launcher-harness') {
  fail(
    'android.toolchain.launcher-harness',
    process.argv[5],
    process.argv[5],
    'require-launcher-harness',
    'Pass the committed launcher harness mode or omit the optional argument.',
  )
}
const manifestLabel = path.relative(root, manifestPath)
const manifest = await readFile(manifestPath, 'utf8')
const { rootElement: manifestRoot, rootNode: manifestNode } = assertBasicXml(manifest, manifestLabel)
if (
  manifestRoot !== 'manifest' ||
  manifestNode?.['@_xmlns:android'] !== 'http://schemas.android.com/apk/res/android'
) {
  fail('android.toolchain.project-wiring', 'app/src/main/AndroidManifest.xml', 'invalid root', 'manifest root', 'Restore the Android manifest root.')
}
const applications = directElements(manifestNode, 'application')
const application = applications[0]
if (applications.length !== 1 || application?.['@_android:icon'] !== '@mipmap/ic_launcher') {
  fail('android.toolchain.project-wiring', manifestLabel, applications, 'one application with @mipmap/ic_launcher', 'Restore the launcher icon reference.')
}
const expectedRoundIcon = profile === 'mvp' ? '@mipmap/ic_launcher_round' : undefined
if (application?.['@_android:roundIcon'] !== expectedRoundIcon) {
  fail('android.launcher.round.resource-complete', manifestLabel, application?.['@_android:roundIcon'], expectedRoundIcon ?? 'no roundIcon attribute', 'Align the real application roundIcon attribute with the delivery profile.')
}
if (requireLauncherHarness) {
  const activities = directElements(application, 'activity')
  const launcherActivity = activities.find((candidate) => candidate?.['@_android:name'] === '.MainActivity')
  const intentFilters = directElements(launcherActivity, 'intent-filter')
  const launcherFilter = intentFilters.find((candidate) => (
    directElements(candidate, 'action').some((action) => action?.['@_android:name'] === 'android.intent.action.MAIN')
    && directElements(candidate, 'category').some((category) => category?.['@_android:name'] === 'android.intent.category.LAUNCHER')
  ))
  if (
    launcherActivity?.['@_android:exported'] !== 'true'
    || launcherActivity?.['@_android:launchMode'] !== 'singleTop'
    || !launcherFilter
  ) {
    fail(
      'android.toolchain.launcher-harness',
      manifestLabel,
      launcherActivity,
      'exported singleTop MainActivity with MAIN/LAUNCHER intent',
      'Restore the auditable launcher activity wiring.',
    )
  }
}

await mkdir(evidenceRoot, { recursive: true })
await writeFile(
  path.join(evidenceRoot, 'structural-preflight.json'),
  `${JSON.stringify(
    {
      status: 'structural-preflight-passed',
      checkedAt: new Date().toISOString(),
      input: {
        kind: inputArgument ? 'artifact-directory' : 'fixed-fixture',
        root: path.relative(root, inputRoot),
        manifest: manifestLabel,
        profile,
        requireLauncherHarness,
        vectorEligibility,
        layerResourceTypes,
      },
      spec: { fixtureId: spec.fixtureId, fixtureVersion: spec.fixtureVersion, fixtureHash: spec.fixtureHash },
      contract: {
        fixtureId: contract.fixtureId,
        fixtureVersion: contract.fixtureVersion,
        fixtureHash: contract.fixtureHash,
      },
      projectBaseline: { agp: '9.3.0', gradle: '9.5.0', jdk: '17', compileSdk: '37.0', buildTools: '36.0.0' },
      files,
      note: 'This result does not prove AAPT2, AGP, APK, Emulator, or Launcher behavior.',
    },
    null,
    2,
  )}\n`,
)

process.stdout.write(
  `Validated ${files.length} Android ${profile} fixture artifacts (${Object.values(layerResourceTypes).join('/')}). Status: structural-preflight-passed.\n`,
)
