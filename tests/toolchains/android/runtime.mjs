import { spawnSync } from 'node:child_process'
import { lstat, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { inspectPng } from '../png.mjs'
import { assertSafeToolchainOutput } from '../safe-output-root.mjs'
import {
  ANDROID_ACTIVITY,
  ANDROID_LAYERS,
  ANDROID_PACKAGE,
  CANONICAL_RENDER_SIZE,
  LAUNCHER_MARKER,
  LAUNCHER_RESOURCE_MARKERS,
  compareRgba,
  parseAdbDevices,
  resolveEmulatorAvdName,
  selectOnlineEmulator,
  sha256,
  validateCanonicalSidecar,
  validateLauncherResourceMetadata,
  validateLayerRenderMetadata,
} from './runtime-evidence.mjs'

const root = process.cwd()
const evidenceRoot = process.env.ICON_ANDROID_EVIDENCE_ROOT
  ? path.resolve(root, process.env.ICON_ANDROID_EVIDENCE_ROOT)
  : path.join(root, '.tmp/toolchains/android')
const apk = process.env.ICON_ANDROID_APK
  ? path.resolve(root, process.env.ICON_ANDROID_APK)
  : path.join(evidenceRoot, 'project/app/build/outputs/apk/debug/app-debug.apk')
const productExport = process.env.ICON_EXPORT_ZIP ? path.resolve(root, process.env.ICON_EXPORT_ZIP) : undefined
const sidecarRoot = process.env.ICON_ANDROID_CANONICAL_SIDECAR
  ? path.resolve(root, process.env.ICON_ANDROID_CANONICAL_SIDECAR)
  : undefined
const androidHome = process.env.ANDROID_HOME
const adb = androidHome ? path.join(androidHome, 'platform-tools/adb') : undefined
const emulator = androidHome ? path.join(androidHome, 'emulator/emulator') : undefined
const commands = []
const evidenceFiles = []

function execute(command, args, options = {}) {
  commands.push({ command, args })
  return spawnSync(command, args, {
    cwd: root,
    encoding: options.binary ? null : 'utf8',
    env: process.env,
    maxBuffer: 64 * 1024 * 1024,
    timeout: options.timeoutMs ?? 60_000,
  })
}

async function saveEvidence(name, bytes) {
  const value = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
  await writeFile(path.join(evidenceRoot, name), value)
  evidenceFiles.push({ path: name, byteLength: value.byteLength, sha256: sha256(value) })
}

async function writeRuntime(value) {
  await writeFile(path.join(evidenceRoot, 'runtime.json'), `${JSON.stringify(value, null, 2)}\n`)
}

async function finish(status, phase, message, details = {}, exitCode = status === 'unavailable' ? 2 : 1) {
  await saveEvidence('runtime-commands.json', `${JSON.stringify(commands, null, 2)}\n`)
  await writeFile(
    path.join(evidenceRoot, 'runtime-artifact-manifest.json'),
    `${JSON.stringify([...evidenceFiles].sort((left, right) => left.path.localeCompare(right.path)), null, 2)}\n`,
  )
  await writeRuntime({ status, phase, checkedAt: new Date().toISOString(), message, ...details })
  process.stderr.write(`${message}\n`)
  process.exit(exitCode)
}

async function accessible(file) {
  if (!file) return false
  try {
    const stats = await lstat(file)
    return stats.isFile() && !stats.isSymbolicLink()
  } catch {
    return false
  }
}

function output(result) {
  return `${result.stdout ?? ''}${result.stderr ?? ''}`
}

function adbCommand(serial, args, options) {
  return execute(adb, ['-s', serial, ...args], options)
}

async function adbText(serial, evidenceName, args) {
  const result = adbCommand(serial, args)
  const text = output(result)
  if (evidenceName) await saveEvidence(evidenceName, text)
  return { result, text }
}

function expectedActivity(outputText) {
  return outputText.includes('dev.icon.toolchain/.MainActivity')
    || outputText.includes('dev.icon.toolchain/dev.icon.toolchain.MainActivity')
}

await assertSafeToolchainOutput(root, evidenceRoot)
await writeRuntime({ status: 'running', startedAt: new Date().toISOString() })

const missing = []
if (!(await accessible(apk))) missing.push('debug APK')
if (!(await accessible(adb))) missing.push('Android SDK platform-tools/adb')
if (!(await accessible(emulator))) missing.push('Android SDK emulator/emulator')
if (!productExport || !(await accessible(productExport))) missing.push('product candidate ZIP')
if (!sidecarRoot) {
  missing.push('ICON_ANDROID_CANONICAL_SIDECAR')
} else {
  try {
    const sidecarStats = await lstat(sidecarRoot)
    if (!sidecarStats.isDirectory() || sidecarStats.isSymbolicLink()) missing.push('canonical RGBA sidecar directory')
  } catch {
    missing.push('canonical RGBA sidecar directory')
  }
}
if (missing.length > 0) {
  await finish(
    'unavailable',
    'runtime-probe',
    `Android authoritative runtime unavailable: ${missing.join(', ')}.`,
    { missing },
  )
}

let sidecar
try {
  const resolvedSidecar = await realpath(sidecarRoot)
  const entries = await readdir(resolvedSidecar, { withFileTypes: true })
  const expectedNames = ['manifest.json', ...ANDROID_LAYERS.map((layer) => `${layer}.rgba`)].sort()
  const actualNames = entries.map((entry) => entry.name).sort()
  const missingNames = expectedNames.filter((name) => !actualNames.includes(name))
  if (missingNames.length > 0) {
    await finish(
      'unavailable',
      'runtime-probe',
      `Android authoritative runtime unavailable: canonical RGBA sidecar is missing ${missingNames.join(', ')}.`,
      { missing: missingNames.map((name) => `canonical sidecar ${name}`) },
    )
  }
  if (JSON.stringify(actualNames) !== JSON.stringify(expectedNames)) {
    throw new Error(`Canonical sidecar must contain exactly: ${expectedNames.join(', ')}.`)
  }
  for (const entry of entries) {
    const stats = await lstat(path.join(resolvedSidecar, entry.name))
    if (!stats.isFile() || stats.isSymbolicLink()) throw new Error(`Canonical sidecar entry is not a regular file: ${entry.name}.`)
  }
  const manifestBytes = await readFile(path.join(resolvedSidecar, 'manifest.json'))
  const manifest = JSON.parse(manifestBytes.toString('utf8'))
  const files = new Map()
  for (const layer of ANDROID_LAYERS) {
    const name = `${layer}.rgba`
    files.set(name, await readFile(path.join(resolvedSidecar, name)))
  }
  sidecar = validateCanonicalSidecar(manifest, files, sha256(await readFile(productExport)))
  const canonicalRoot = path.join(evidenceRoot, 'canonical-reference')
  await rm(canonicalRoot, { recursive: true, force: true })
  await mkdir(canonicalRoot, { recursive: true })
  await writeFile(path.join(canonicalRoot, 'manifest.json'), manifestBytes)
  for (const [name, bytes] of files) await writeFile(path.join(canonicalRoot, name), bytes)
  await saveEvidence('canonical-reference-manifest.json', manifestBytes)
} catch (error) {
  await finish(
    'failed',
    'sidecar',
    `Android canonical RGBA sidecar validation failed: ${error.message}`,
  )
}

const adbVersion = execute(adb, ['version'])
const emulatorVersion = execute(emulator, ['-version'])
await saveEvidence('adb-version.txt', output(adbVersion))
await saveEvidence('emulator-version.txt', output(emulatorVersion))
if (adbVersion.status !== 0 || emulatorVersion.status !== 0) {
  await finish(
    'unavailable',
    'runtime-probe',
    'Android adb or emulator binary could not report its version.',
  )
}

const devicesResult = execute(adb, ['devices', '-l'])
const devicesText = output(devicesResult)
await saveEvidence('adb-devices.txt', devicesText)
if (devicesResult.status !== 0) {
  await finish('unavailable', 'runtime-probe', 'adb could not enumerate Android emulators.')
}
const selection = selectOnlineEmulator(parseAdbDevices(devicesText), process.env.ICON_ANDROID_SERIAL)
if (selection.status !== 'selected') {
  await finish('unavailable', 'runtime-probe', selection.reason)
}
const serial = selection.serial

const propertyNames = [
  'ro.kernel.qemu',
  'ro.boot.qemu.avd_name',
  'ro.kernel.qemu.avd_name',
  'ro.build.version.sdk',
  'ro.build.version.sdk_minor',
  'ro.build.version.sdk_full',
  'ro.build.version.release',
  'ro.build.version.incremental',
  'ro.build.fingerprint',
  'ro.product.cpu.abi',
  'sys.boot_completed',
  'dev.bootcomplete',
]
const properties = {}
for (const name of propertyNames) {
  const probe = await adbText(serial, undefined, ['shell', 'getprop', name])
  if (probe.result.status !== 0) {
    await finish('unavailable', 'runtime-probe', `Unable to read emulator property ${name}.`)
  }
  properties[name] = probe.text.trim()
}
const avds = execute(emulator, ['-list-avds'])
await saveEvidence('emulator-avds.txt', output(avds))
await saveEvidence('emulator-properties.json', `${JSON.stringify({ serial, properties }, null, 2)}\n`)
const sdkFull = properties['ro.build.version.sdk_full']
  || `${properties['ro.build.version.sdk']}.${properties['ro.build.version.sdk_minor'] || '0'}`
const avdName = resolveEmulatorAvdName(properties)
const runtimeMismatch = []
if (properties['ro.kernel.qemu'] !== '1') runtimeMismatch.push('connected target is not an Android emulator')
if (!avdName) runtimeMismatch.push('emulator AVD name is unavailable')
if (sdkFull !== '37.0') runtimeMismatch.push(`emulator SDK is ${sdkFull || 'unknown'}, expected 37.0`)
if (properties['sys.boot_completed'] !== '1' || properties['dev.bootcomplete'] !== '1') {
  runtimeMismatch.push('emulator boot is incomplete')
}
if (runtimeMismatch.length > 0) {
  await finish(
    'unavailable',
    'runtime-probe',
    `Android authoritative runtime unavailable: ${runtimeMismatch.join(', ')}.`,
    { serial, sdkFull, missing: runtimeMismatch },
  )
}

await adbText(serial, 'adb-uninstall.txt', ['uninstall', ANDROID_PACKAGE])
const install = await adbText(serial, 'adb-install.txt', ['install', '-r', '-t', apk])
if (install.result.status !== 0 || !install.text.includes('Success')) {
  await finish('failed', 'install', 'The debug APK could not be installed on the API 37.0 emulator.')
}
const clearData = await adbText(serial, 'adb-clear-data.txt', ['shell', 'pm', 'clear', ANDROID_PACKAGE])
if (clearData.result.status !== 0 || !clearData.text.includes('Success')) {
  await finish('failed', 'install', 'The installed Android harness app data could not be reset.')
}
const packagePath = await adbText(serial, 'adb-package-path.txt', ['shell', 'pm', 'path', ANDROID_PACKAGE])
const packageDump = await adbText(serial, 'adb-package-dump.txt', ['shell', 'dumpsys', 'package', ANDROID_PACKAGE])
if (
  packagePath.result.status !== 0
  || !packagePath.text.includes(`package:`)
  || packageDump.result.status !== 0
  || !packageDump.text.includes(ANDROID_PACKAGE)
) {
  await finish('failed', 'install', 'The installed Android harness package could not be verified.')
}

// Gate 0 r11/r12 evidence: the default 320x640 AVD display clips the launcher
// harness's vertical layout below y=592, so uiautomator omits the
// ICON_ANDROID_LAUNCHER_READY marker TextView while the three resource markers
// still render (GPU mode is irrelevant: -gpu host reproduces -gpu
// swiftshader_indirect's dump exactly). Restore the historically-proven
// display geometry (dd8eaa14 AVD: 1080x2400 @ 420dpi) before the launcher
// stage; the emulator clamps the override to 1080x1920 on this AVD.
const launcherDisplaySize = await adbText(serial, 'launcher-display-size.txt', ['shell', 'wm', 'size', '1080x2400'])
const launcherDisplayDensity = await adbText(serial, 'launcher-display-density.txt', ['shell', 'wm', 'density', '420'])
if (launcherDisplaySize.result.status !== 0 || launcherDisplayDensity.result.status !== 0) {
  await finish('failed', 'launcher', 'The emulator display geometry could not be prepared for the launcher stage.')
}
const resolved = await adbText(serial, 'launcher-resolve.txt', [
  'shell',
  'cmd',
  'package',
  'resolve-activity',
  '--brief',
  '--components',
  '-a',
  'android.intent.action.MAIN',
  '-c',
  'android.intent.category.LAUNCHER',
  ANDROID_PACKAGE,
])
if (resolved.result.status !== 0 || !expectedActivity(resolved.text)) {
  await finish('failed', 'launcher', 'The installed APK does not resolve the expected MAIN/LAUNCHER activity.')
}
await adbText(serial, 'launcher-force-stop.txt', ['shell', 'am', 'force-stop', ANDROID_PACKAGE])
const launcherStart = await adbText(serial, 'launcher-start.txt', [
  'shell',
  'am',
  'start',
  '-W',
  '-a',
  'android.intent.action.MAIN',
  '-c',
  'android.intent.category.LAUNCHER',
  '-n',
  ANDROID_ACTIVITY,
])
if (launcherStart.result.status !== 0 || !launcherStart.text.includes('Status: ok')) {
  await finish('failed', 'launcher', 'The Android MAIN/LAUNCHER activity did not start successfully.')
}
const activityTop = await adbText(serial, 'launcher-activity-top.txt', ['shell', 'dumpsys', 'activity', 'top'])
if (activityTop.result.status !== 0 || !expectedActivity(activityTop.text)) {
  await finish('failed', 'launcher', 'The expected Android launcher activity is not the top activity.')
}
const uiDumpPath = '/sdcard/icon-toolchain-window.xml'
const uiDump = await adbText(serial, 'launcher-uiautomator.txt', ['shell', 'uiautomator', 'dump', uiDumpPath])
const uiXml = await adbText(serial, 'launcher-window.xml', ['exec-out', 'cat', uiDumpPath])
await adbText(serial, 'launcher-uiautomator-cleanup.txt', ['shell', 'rm', '-f', uiDumpPath])
if (
  uiDump.result.status !== 0
  || uiXml.result.status !== 0
  || !uiXml.text.includes(LAUNCHER_MARKER)
  || Object.values(LAUNCHER_RESOURCE_MARKERS).some((marker) => !uiXml.text.includes(marker))
) {
  await finish('failed', 'launcher', 'The launched Activity did not expose all normal, round, and monochrome UI markers.')
}
const launcherMetadataResult = await adbText(serial, undefined, [
  'exec-out',
  'run-as',
  ANDROID_PACKAGE,
  'cat',
  'files/launcher-resources.json',
])
let launcherMetadata
try {
  launcherMetadata = validateLauncherResourceMetadata(JSON.parse(launcherMetadataResult.text))
} catch (error) {
  await finish('failed', 'launcher', `Android launcher resource metadata is invalid: ${error.message}`)
}
if (launcherMetadataResult.result.status !== 0) {
  await finish('failed', 'launcher', 'Android launcher resource metadata does not prove normal, round, and themed monochrome framework presentation.')
}
await saveEvidence('launcher-resources.json', `${JSON.stringify(launcherMetadata, null, 2)}\n`)
const screenshot = adbCommand(serial, ['exec-out', 'screencap', '-p'], { binary: true })
if (screenshot.status !== 0 || !Buffer.isBuffer(screenshot.stdout)) {
  await finish('failed', 'launcher', 'Android launcher screenshot capture failed.')
}
try {
  const inspected = inspectPng(screenshot.stdout)
  if (inspected.width < 1 || inspected.height < 1) throw new Error('empty dimensions')
} catch (error) {
  await finish('failed', 'launcher', `Android launcher screenshot is invalid: ${error.message}`)
}
await saveEvidence('launcher-screenshot.png', screenshot.stdout)
const pid = await adbText(serial, 'launcher-pid.txt', ['shell', 'pidof', '-s', ANDROID_PACKAGE])
if (pid.result.status !== 0 || !/^[0-9]+$/.test(pid.text.trim())) {
  await finish('failed', 'launcher', 'The launched Android harness has no live process.')
}
const logcat = await adbText(serial, 'launcher-logcat.txt', [
  'logcat',
  '-d',
  '-v',
  'threadtime',
  '--pid',
  pid.text.trim(),
])
if (logcat.result.status !== 0) await finish('failed', 'launcher', 'Unable to capture launcher process logcat evidence.')

let expectedResourceTypes
try {
  expectedResourceTypes = JSON.parse(process.env.ICON_ANDROID_LAYER_RESOURCE_TYPES ?? '')
} catch {
  await finish('failed', 'runtime-input', 'ICON_ANDROID_LAYER_RESOURCE_TYPES is missing or invalid.')
}
if (
  !expectedResourceTypes
  || ANDROID_LAYERS.some((layer) => !['drawable', 'mipmap'].includes(expectedResourceTypes[layer]))
) {
  await finish('failed', 'runtime-input', 'Android layer resource type evidence is incomplete.')
}
if (ANDROID_LAYERS.some((layer) => expectedResourceTypes[layer] !== 'drawable')) {
  await finish(
    'failed',
    'runtime-input',
    'The canonical path-only candidate must package background, foreground, and monochrome as VectorDrawable resources.',
  )
}

const comparisons = {}
const renderMetadata = {}
for (const layer of ANDROID_LAYERS) {
  const render = await adbText(serial, `render-${layer}-start.txt`, [
    'shell',
    'am',
    'start',
    '-W',
    '-n',
    ANDROID_ACTIVITY,
    '--es',
    'icon_harness_action',
    'render-layer',
    '--es',
    'icon_harness_layer',
    layer,
  ])
  if (render.result.status !== 0 || !render.text.includes('Status: ok')) {
    await finish('failed', 'framework-raster', `Android framework could not start the ${layer} raster request.`)
  }

  const raw = adbCommand(serial, ['exec-out', 'run-as', ANDROID_PACKAGE, 'cat', `files/render-${layer}.rgba`], { binary: true })
  const png = adbCommand(serial, ['exec-out', 'run-as', ANDROID_PACKAGE, 'cat', `files/render-${layer}.png`], { binary: true })
  const metadataResult = await adbText(serial, undefined, [
    'exec-out',
    'run-as',
    ANDROID_PACKAGE,
    'cat',
    `files/render-${layer}.json`,
  ])
  if (
    raw.status !== 0
    || png.status !== 0
    || metadataResult.result.status !== 0
    || !Buffer.isBuffer(raw.stdout)
    || !Buffer.isBuffer(png.stdout)
  ) {
    await finish('failed', 'framework-raster', `Android framework did not persist complete ${layer} raster evidence.`)
  }
  let metadata
  try {
    metadata = JSON.parse(metadataResult.text)
  } catch (error) {
    await finish('failed', 'framework-raster', `Android ${layer} raster metadata is invalid: ${error.message}`)
  }
  try {
    metadata = validateLayerRenderMetadata(metadata, layer, expectedResourceTypes[layer])
  } catch (error) {
    await finish('failed', 'framework-raster', `Android ${layer} raster metadata is invalid: ${error.message}`)
  }
  try {
    const inspected = inspectPng(png.stdout)
    if (
      inspected.width !== CANONICAL_RENDER_SIZE
      || inspected.height !== CANONICAL_RENDER_SIZE
      || inspected.colorType !== 6
    ) {
      throw new Error('expected a 108x108 RGBA PNG')
    }
  } catch (error) {
    await finish('failed', 'framework-raster', `Android ${layer} PNG is invalid: ${error.message}`)
  }
  await saveEvidence(`render-${layer}.rgba`, raw.stdout)
  await saveEvidence(`render-${layer}.png`, png.stdout)
  await saveEvidence(`render-${layer}.json`, `${JSON.stringify(metadata, null, 2)}\n`)
  comparisons[layer] = compareRgba(
    sidecar.files.get(`${layer}.rgba`),
    raw.stdout,
    CANONICAL_RENDER_SIZE,
    CANONICAL_RENDER_SIZE,
  )
  renderMetadata[layer] = {
    resourceType: metadata.resourceType,
    drawableClass: metadata.drawableClass,
    pngSha256: sha256(png.stdout),
  }
}

const rasterComparison = {
  status: ANDROID_LAYERS.every((layer) => comparisons[layer].exact) ? 'exact-match' : 'mismatch',
  renderAuthority: 'Android framework Drawable.draw(Canvas) / Skia',
  referenceAuthority: sidecar.manifest.reference.authority,
  tolerance: { maxChannelDelta: 0, differingPixels: 0 },
  layers: Object.fromEntries(ANDROID_LAYERS.map((layer) => [layer, {
    ...comparisons[layer],
    ...renderMetadata[layer],
  }])),
}
await saveEvidence('raster-comparison.json', `${JSON.stringify(rasterComparison, null, 2)}\n`)
if (rasterComparison.status !== 'exact-match') {
  await finish(
    'failed',
    'raster-compare',
    'Android framework layer raster does not exactly match the candidate canonical RGBA sidecar.',
    { serial, sdkFull, rasterComparison },
  )
}

await finish(
  'passed',
  'launcher',
  'Android API 37.0 framework raster, exact RGBA comparison, install, and MAIN/LAUNCHER Activity resource presentation passed.',
  {
    serial,
    sdkFull,
    avdName,
    candidateZipSha256: sidecar.manifest.candidateZipSha256,
    rasterComparison,
    launcher: {
      package: ANDROID_PACKAGE,
      activity: ANDROID_ACTIVITY,
      marker: LAUNCHER_MARKER,
      resources: launcherMetadata,
      verified: true,
    },
  },
  0,
)
