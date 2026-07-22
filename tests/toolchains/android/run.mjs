import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, copyFile, cp, mkdir, readFile, realpath, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import {
  parseReleaseCandidateId,
  verifyReleaseCandidateBinding,
} from '../release-candidate-binding.mjs'
import { resetToolchainOutput } from '../safe-output-root.mjs'
import {
  configureAndroidGradleProxy,
  parseAndroidGradleProxy,
} from './gradle-proxy.mjs'

const root = process.cwd()
const {
  ICON_ANDROID_GRADLE_PROXY: androidGradleProxyInput,
  ...runnerEnvironment
} = process.env
const evidenceRoot = path.join(root, '.tmp/toolchains/android')
const workRoot = path.join(evidenceRoot, 'project')
const projectSource = path.join(root, 'tests/toolchains/android/project')
const sampleRoot = path.join(root, 'fixtures/sample-projects/android-toolchain')
const generatedRoot = path.join(evidenceRoot, 'generated-input')
const productExport = process.env.ICON_EXPORT_ZIP ? path.resolve(root, process.env.ICON_EXPORT_ZIP) : undefined
const inputProfile = productExport ? process.env.ICON_EXPECTED_PROFILE : 'mvp'
const expectsMvp = inputProfile === 'mvp'
const commands = []
let candidateId = null
let productZipSha256 = null
let layerResourceTypes = { background: 'drawable', foreground: 'drawable', monochrome: 'drawable' }

function execute(command, args, options = {}) {
  commands.push({ command, args })
  return spawnSync(command, args, {
    cwd: options.cwd ?? root,
    encoding: 'utf8',
    env: options.env ?? runnerEnvironment,
    maxBuffer: 64 * 1024 * 1024,
  })
}

function inputEvidence() {
  return productExport
    ? {
        kind: 'product-export',
        profile: inputProfile,
        zip: path.relative(root, productExport),
        ...(productZipSha256 ? { zipSha256: productZipSha256 } : {}),
      }
    : { kind: 'fixed-fixture', profile: inputProfile }
}

async function writeRun(value) {
  await writeFile(path.join(evidenceRoot, 'run.json'), `${JSON.stringify({
    schemaVersion: 1,
    candidateId,
    input: inputEvidence(),
    ...value,
  }, null, 2)}\n`)
}

async function finish(status, details, exitCode) {
  let finalStatus = status
  let finalDetails = details
  let finalExitCode = exitCode
  try {
    await verifyReleaseCandidateBinding(root, candidateId, 'Android native postflight')
  } catch (error) {
    finalStatus = 'failed'
    finalDetails = {
      phase: 'candidate-integrity',
      attemptedOutcome: { status, phase: details.phase ?? null },
      message: `Android release candidate verification failed: ${error.message}`,
    }
    finalExitCode = 1
  }
  await writeFile(path.join(evidenceRoot, 'commands.json'), `${JSON.stringify(commands, null, 2)}\n`)
  await writeRun({ status: finalStatus, checkedAt: new Date().toISOString(), ...finalDetails })
  const output = finalStatus === 'passed' ? process.stdout : process.stderr
  output.write(`${finalDetails.message}\n`)
  process.exit(finalExitCode)
}

async function download(url, destination, timeoutMs) {
  const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok || !response.body) throw new Error(`Download failed with HTTP ${response.status}.`)
  const bytes = Buffer.from(await response.arrayBuffer())
  await writeFile(destination, bytes)
  return bytes
}

async function collectFiles(directory, base = directory) {
  const results = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name)
    if (entry.isDirectory()) results.push(...(await collectFiles(absolute, base)))
    else results.push({ absolute, relative: path.relative(base, absolute) })
  }
  return results
}

await resetToolchainOutput(root, evidenceRoot)
try {
  candidateId = parseReleaseCandidateId(process.env.ICON_RELEASE_CANDIDATE_ID)
  await verifyReleaseCandidateBinding(root, candidateId, 'Android native preflight')
} catch (error) {
  await writeFile(path.join(evidenceRoot, 'commands.json'), '[]\n')
  await writeRun({
    status: 'failed',
    checkedAt: new Date().toISOString(),
    phase: 'candidate-preflight',
    message: `Android release candidate verification failed: ${error.message}`,
  })
  process.stderr.write(`Android release candidate verification failed: ${error.message}\n`)
  process.exit(1)
}
if (productExport) {
  try {
    productZipSha256 = createHash('sha256').update(await readFile(productExport)).digest('hex')
  } catch (error) {
    await finish('failed', { phase: 'input-read', message: `Android product export is unreadable: ${error.message}` }, 1)
  }
}
await writeRun({ status: 'running', startedAt: new Date().toISOString() })
try {
  parseAndroidGradleProxy(androidGradleProxyInput)
} catch (error) {
  await finish('failed', { phase: 'proxy-config', message: error.message }, 1)
}
if (productExport && inputProfile !== 'slice1' && inputProfile !== 'mvp') {
  await finish(
    'failed',
    { phase: 'input-profile', message: 'Android product export requires ICON_EXPECTED_PROFILE=slice1 or mvp.' },
    1,
  )
}

await cp(projectSource, workRoot, { recursive: true })
if (productExport) {
  const materialize = execute(process.execPath, [
    'tests/toolchains/materialize-product-export.mjs',
    'android',
    productExport,
    generatedRoot,
    inputProfile,
  ])
  process.stdout.write(materialize.stdout ?? '')
  process.stderr.write(materialize.stderr ?? '')
  if (materialize.status !== 0) {
    await finish('failed', { phase: 'generated-input', message: 'Android product export materialization failed.' }, materialize.status ?? 1)
  }
  await rm(path.join(workRoot, 'app/src/main/res'), { recursive: true, force: true })
  await cp(path.join(generatedRoot, 'res'), path.join(workRoot, 'app/src/main/res'), { recursive: true })
  await copyFile(path.join(generatedRoot, 'README.md'), path.join(evidenceRoot, 'fixture-README.md'))
  const resourceType = async (layer) => {
    try {
      await access(path.join(generatedRoot, `res/drawable/ic_launcher_${layer}.xml`))
      return 'drawable'
    } catch {
      try {
        await access(path.join(generatedRoot, `res/mipmap-mdpi/ic_launcher_${layer}.png`))
        return 'mipmap'
      } catch {
        throw new Error(`Generated Android export has no consumable ${layer} resource.`)
      }
    }
  }
  layerResourceTypes = {
    background: await resourceType('background'),
    foreground: await resourceType('foreground'),
    monochrome: await resourceType('monochrome'),
  }
  const manifestPath = path.join(workRoot, 'app/src/main/AndroidManifest.xml')
  if (!expectsMvp) {
    const manifest = await readFile(manifestPath, 'utf8')
    const preparedManifest = manifest.replace(/^\s*android:roundIcon="[^"]+"\n/m, '')
    if (preparedManifest === manifest) {
      await finish('failed', { phase: 'prepare', message: 'Android Slice 1 manifest did not contain the expected roundIcon baseline.' }, 1)
    }
    await writeFile(manifestPath, preparedManifest)
    const activityPath = path.join(workRoot, 'app/src/main/java/dev/icon/toolchain/MainActivity.java')
    const activity = await readFile(activityPath, 'utf8')
    const preparedActivity = activity.replace('R.mipmap.ic_launcher_round', 'R.mipmap.ic_launcher')
    if (preparedActivity === activity) {
      await finish('failed', { phase: 'prepare', message: 'Android Slice 1 Activity did not contain the expected round resource baseline.' }, 1)
    }
    await writeFile(activityPath, preparedActivity)
  }
  const preflight = execute(process.execPath, [
    'tests/toolchains/android/verify-structure.mjs',
    generatedRoot,
    inputProfile,
    manifestPath,
    'require-launcher-harness',
  ])
  process.stdout.write(preflight.stdout ?? '')
  process.stderr.write(preflight.stderr ?? '')
  if (preflight.status !== 0) {
    await finish('failed', { phase: 'structure', message: 'Android product export structural preflight failed.' }, preflight.status ?? 1)
  }
} else {
  const preflight = execute(process.execPath, ['tests/toolchains/android/verify-structure.mjs'])
  process.stdout.write(preflight.stdout ?? '')
  process.stderr.write(preflight.stderr ?? '')
  if (preflight.status !== 0) {
    await finish('failed', { phase: 'structure', message: 'Android structural preflight failed.' }, preflight.status ?? 1)
  }
  await cp(path.join(sampleRoot, 'res'), path.join(workRoot, 'app/src/main/res'), { recursive: true })
  await copyFile(path.join(sampleRoot, 'README.md'), path.join(evidenceRoot, 'fixture-README.md'))
}

const preparedInputs = await collectFiles(workRoot)
const inputManifest = []
for (const file of preparedInputs) {
  const bytes = await readFile(file.absolute)
  inputManifest.push({ path: file.relative, sha256: createHash('sha256').update(bytes).digest('hex') })
}
await writeFile(path.join(evidenceRoot, 'project-input-manifest.json'), `${JSON.stringify(inputManifest, null, 2)}\n`)

const missing = []
let javaHome = process.env.JAVA_HOME
if (!javaHome) {
  const detected = execute('/usr/libexec/java_home', ['-v', '17'])
  if (detected.status === 0) javaHome = detected.stdout.trim()
}
const java = javaHome ? path.join(javaHome, 'bin/java') : 'java'
const javaProbe = execute(java, ['-version'])
const javaOutput = `${javaProbe.stdout ?? ''}${javaProbe.stderr ?? ''}`
const javaMajor = /version "(?:1\.)?(\d+)/.exec(javaOutput)?.[1]
if (javaProbe.status !== 0 || javaMajor !== '17') missing.push('JDK 17')

const androidHome = process.env.ANDROID_HOME
if (!androidHome) missing.push('ANDROID_HOME')
if (androidHome && process.env.ANDROID_SDK_ROOT) {
  try {
    if ((await realpath(androidHome)) !== (await realpath(process.env.ANDROID_SDK_ROOT))) {
      missing.push('matching ANDROID_HOME and ANDROID_SDK_ROOT')
    }
  } catch {
    missing.push('readable Android SDK roots')
  }
}

const aapt2 = androidHome ? path.join(androidHome, 'build-tools/36.0.0/aapt2') : undefined
const androidJar = androidHome ? path.join(androidHome, 'platforms/android-37.0/android.jar') : undefined
for (const [label, file] of [
  ['Build Tools 36.0.0 AAPT2', aapt2],
  ['Android API 37.0 platform', androidJar],
]) {
  if (!file) continue
  try {
    await access(file)
  } catch {
    missing.push(label)
  }
}

await writeFile(
  path.join(evidenceRoot, 'environment.json'),
  `${JSON.stringify(
    {
      javaHome: javaHome ?? null,
      javaProbe: { exitCode: javaProbe.status, output: javaOutput.trim(), major: javaMajor ?? null },
      androidHome: androidHome ?? null,
      androidSdkRoot: process.env.ANDROID_SDK_ROOT ?? null,
      candidateId,
      required: {
        compileSdk: '37.0',
        buildTools: '36.0.0',
        aapt2: aapt2 ?? null,
        androidJar: androidJar ?? null,
        adb: androidHome ? path.join(androidHome, 'platform-tools/adb') : null,
        emulator: androidHome ? path.join(androidHome, 'emulator/emulator') : null,
        canonicalSidecar: process.env.ICON_ANDROID_CANONICAL_SIDECAR ?? null,
      },
      input: inputEvidence(),
      missing,
    },
    null,
    2,
  )}\n`,
)
if (missing.length > 0) {
  await finish(
    'unavailable',
    { phase: 'probe', missing, message: `Android toolchain unavailable: ${missing.join(', ')}.` },
    2,
  )
}

const wrapperProperties = await readFile(path.join(projectSource, 'gradle/wrapper/gradle-wrapper.properties'), 'utf8')
const distributionUrl = wrapperProperties.match(/^distributionUrl=(.+)$/m)?.[1].replace('https\\://', 'https://')
const expectedDistributionHash = wrapperProperties.match(/^distributionSha256Sum=([0-9a-f]+)$/m)?.[1]
const networkTimeout = Number(wrapperProperties.match(/^networkTimeout=(\d+)$/m)?.[1] ?? 10000)
if (!distributionUrl || !expectedDistributionHash) {
  await finish('failed', { phase: 'prepare', message: 'The Gradle distribution pin is incomplete.' }, 1)
}

const gradleZip = path.join(evidenceRoot, 'gradle-9.5.0-bin.zip')
let distributionBytes
try {
  distributionBytes = await download(distributionUrl, gradleZip, networkTimeout)
} catch (error) {
  await finish('failed', { phase: 'gradle-bootstrap', message: `Gradle download failed: ${error.message}` }, 1)
}
const actualDistributionHash = createHash('sha256').update(distributionBytes).digest('hex')
if (actualDistributionHash !== expectedDistributionHash) {
  await finish(
    'failed',
    {
      phase: 'gradle-bootstrap',
      expectedDistributionHash,
      actualDistributionHash,
      message: 'The downloaded Gradle distribution checksum does not match.',
    },
    1,
  )
}

const gradleHome = path.join(evidenceRoot, 'gradle-home')
await mkdir(gradleHome, { recursive: true })
const unzip = execute('/usr/bin/unzip', ['-q', gradleZip, '-d', gradleHome])
if (unzip.status !== 0) {
  await finish('failed', { phase: 'gradle-bootstrap', message: 'The Gradle distribution could not be extracted.' }, 1)
}

const gradle = path.join(gradleHome, 'gradle-9.5.0/bin/gradle')
const baseBuildEnv = {
  ...runnerEnvironment,
  JAVA_HOME: javaHome,
  ANDROID_HOME: androidHome,
  GRADLE_USER_HOME: path.join(evidenceRoot, 'gradle-user-home'),
}
const gradleProxyConfiguration = configureAndroidGradleProxy(baseBuildEnv, androidGradleProxyInput)
const buildEnv = gradleProxyConfiguration.environment
const gradleVersion = execute(gradle, ['--version'], { cwd: workRoot, env: buildEnv })
await writeFile(
  path.join(evidenceRoot, 'gradle-version.log'),
  gradleProxyConfiguration.redact(`${gradleVersion.stdout}${gradleVersion.stderr}`),
)
if (gradleVersion.status !== 0 || !gradleVersion.stdout.includes('Gradle 9.5.0') || !gradleVersion.stdout.match(/Launcher JVM:\s+17/)) {
  await finish('failed', { phase: 'gradle-bootstrap', message: 'Gradle 9.5.0 did not start on JDK 17.' }, 1)
}

const build = execute(
  gradle,
  ['--no-daemon', '--stacktrace', '--warning-mode=all', 'clean', ':app:assembleDebug', ':app:lintDebug'],
  { cwd: workRoot, env: buildEnv },
)
await writeFile(
  path.join(evidenceRoot, 'gradle.log'),
  gradleProxyConfiguration.redact(`${build.stdout}${build.stderr}`),
)
if (build.status !== 0) {
  await finish('failed', { phase: 'gradle', exitCode: build.status, message: 'The Android Gradle build failed.' }, build.status ?? 1)
}

const apk = path.join(workRoot, 'app/build/outputs/apk/debug/app-debug.apk')
try {
  await access(apk)
} catch {
  await finish('failed', { phase: 'inspect', message: 'Gradle produced no debug APK.' }, 1)
}

const inspections = [
  { id: 'badging', args: ['dump', 'badging', apk] },
  { id: 'resources', args: ['dump', 'resources', apk] },
  { id: 'manifest', args: ['dump', 'xmltree', apk, '--file', 'AndroidManifest.xml'] },
]
const inspectionOutputs = new Map()
for (const inspection of inspections) {
  const result = execute(aapt2, inspection.args)
  const output = `${result.stdout}${result.stderr}`
  inspectionOutputs.set(inspection.id, output)
  await writeFile(path.join(evidenceRoot, `aapt2-${inspection.id}.txt`), output)
  if (result.status !== 0 || output.trim().length === 0) {
    await finish('failed', { phase: 'inspect', message: `AAPT2 ${inspection.id} inspection failed.` }, result.status ?? 1)
  }
}

const resources = inspectionOutputs.get('resources')
for (const resource of [
  'mipmap/ic_launcher',
  ...(expectsMvp ? ['mipmap/ic_launcher_round'] : []),
  `${layerResourceTypes.background}/ic_launcher_background`,
  `${layerResourceTypes.foreground}/ic_launcher_foreground`,
  `${layerResourceTypes.monochrome}/ic_launcher_monochrome`,
]) {
  if (!resources.includes(resource)) {
    await finish('failed', { phase: 'inspect', message: `The APK resource table is missing ${resource}.` }, 1)
  }
}
const mergedManifest = inspectionOutputs.get('manifest')
if (!mergedManifest.includes('android:icon') || (expectsMvp && !mergedManifest.includes('android:roundIcon'))) {
  await finish('failed', { phase: 'inspect', message: 'The merged AndroidManifest is missing required launcher icon references.' }, 1)
}

const archiveList = execute('/usr/bin/unzip', ['-Z1', apk])
await writeFile(path.join(evidenceRoot, 'apk-files.txt'), archiveList.stdout)
if (archiveList.status !== 0 || !archiveList.stdout.includes('AndroidManifest.xml') || !archiveList.stdout.includes('resources.arsc')) {
  await finish('failed', { phase: 'inspect', message: 'The APK archive is missing its compiled manifest or resources table.' }, 1)
}

const artifactFiles = await collectFiles(path.join(workRoot, 'app/src/main/res'))
const artifactManifest = []
artifactManifest.push({
  path: 'project-input-manifest.json',
  sha256: createHash('sha256').update(await readFile(path.join(evidenceRoot, 'project-input-manifest.json'))).digest('hex'),
})
for (const file of artifactFiles) {
  const bytes = await readFile(file.absolute)
  artifactManifest.push({ path: file.relative, sha256: createHash('sha256').update(bytes).digest('hex') })
}
const apkBytes = await readFile(apk)
await copyFile(apk, path.join(evidenceRoot, 'app-debug.apk'))
artifactManifest.push({ path: 'app-debug.apk', sha256: createHash('sha256').update(apkBytes).digest('hex') })
for (const evidenceFile of [
  'gradle-version.log',
  'gradle.log',
  'aapt2-badging.txt',
  'aapt2-resources.txt',
  'aapt2-manifest.txt',
  'apk-files.txt',
]) {
  const bytes = await readFile(path.join(evidenceRoot, evidenceFile))
  artifactManifest.push({ path: evidenceFile, sha256: createHash('sha256').update(bytes).digest('hex') })
}
await writeFile(path.join(evidenceRoot, 'artifact-manifest.json'), `${JSON.stringify(artifactManifest, null, 2)}\n`)
const buildEvidence = Object.freeze({
  status: 'passed',
  agp: '9.3.0',
  gradle: '9.5.0',
  jdk: '17',
  compileSdk: '37.0',
  buildTools: '36.0.0',
  apkSha256: createHash('sha256').update(apkBytes).digest('hex'),
})
const runtime = execute(process.execPath, ['tests/toolchains/android/runtime.mjs'], {
  env: {
    ...baseBuildEnv,
    ICON_ANDROID_APK: apk,
    ICON_ANDROID_EVIDENCE_ROOT: evidenceRoot,
    ICON_ANDROID_LAYER_RESOURCE_TYPES: JSON.stringify(layerResourceTypes),
  },
})
process.stdout.write(runtime.stdout ?? '')
process.stderr.write(runtime.stderr ?? '')
let runtimeEvidence
try {
  runtimeEvidence = JSON.parse(await readFile(path.join(evidenceRoot, 'runtime.json'), 'utf8'))
} catch (error) {
  await finish(
    'failed',
    { phase: 'runtime-evidence', build: buildEvidence, message: `Android runtime evidence is unreadable: ${error.message}` },
    1,
  )
}
if (runtime.status !== 0 || runtimeEvidence.status !== 'passed') {
  const runtimeStatus = runtimeEvidence.status === 'unavailable' ? 'unavailable' : 'failed'
  await finish(
    runtimeStatus,
    {
      phase: runtimeEvidence.phase ?? 'runtime',
      build: buildEvidence,
      runtime: runtimeEvidence,
      message: runtimeEvidence.message ?? 'Android authoritative runtime did not pass.',
    },
    runtimeStatus === 'unavailable' ? 2 : 1,
  )
}

await finish('passed', {
  phase: 'launcher',
  build: buildEvidence,
  runtime: runtimeEvidence,
  note: 'Passed requires Gradle/AAPT2, API 37.0 Android framework layer rasterization, exact candidate-bound RGBA comparison, APK install, and framework-rendered normal/round/themed resources in a visible MAIN/LAUNCHER Activity; it does not claim an OEM launcher-grid mask.',
  message: 'Android authoritative toolchain, framework raster, and Launcher verification passed.',
}, 0)
