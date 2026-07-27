import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, mkdtemp, mkdir, readFile, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { recordBrowserReleaseEvidence } from '../../scripts/record-browser-release-evidence.mjs'
import { writeReleaseCandidate } from '../../scripts/release-candidate.mjs'
import {
  AUTOMATED_GATE_IDS,
  AUTOMATED_RELEASE_STEPS,
  runAutomatedReleaseEvidence,
} from '../../scripts/run-automated-release-evidence.mjs'
import {
  resolveTestBrowserReleasePlan,
  testBrowserReleasePlan,
  writeTestBrowserReleasePlan,
} from './browser-release-plan.fixture.mjs'
import {
  MVP_EVIDENCE_RELATIVE_PATH,
  MVP_REQUIREMENTS,
  verifyMvpEvidence,
} from '../../scripts/verify-mvp-evidence.mjs'

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function releasePlanBinding(family, version) {
  const plan = testBrowserReleasePlan()
  const row = plan.matrix.find((entry) => entry.family === family && entry.version === version)
  if (!row) throw new Error(`Missing test browser plan row ${family} ${version}.`)
  return {
    planId: plan.planId,
    row,
    preflightCheckedAt: '2026-07-22T00:01:00.000Z',
    freshnessCheckedAt: '2026-07-22T00:02:00.000Z',
  }
}

function recordEvidence(repositoryRoot, runPaths, options = {}) {
  return recordBrowserReleaseEvidence(repositoryRoot, runPaths, {
    resolveOfficialPlan: resolveTestBrowserReleasePlan,
    ...options,
  })
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, reject, resolve }
}

async function assertPending(promise, message) {
  let settled = false
  promise.then(
    () => { settled = true },
    () => { settled = true },
  )
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(settled, false, message)
}

function holdBrowserCommitPostflight() {
  const entered = deferred()
  const release = deferred()
  let checks = 0
  return {
    entered: entered.promise,
    release: release.resolve,
    resolveOfficialPlan: async () => {
      checks += 1
      if (checks === 4) {
        entered.resolve()
        await release.promise
      }
      return testBrowserReleasePlan()
    },
  }
}

async function waitForAutomatedRunPassed(repositoryRoot, candidateId, {
  now = () => performance.now(),
  pollIntervalMs = 5,
  readRun = readFile,
  sleep = (delayMs) => new Promise((resolve) => setTimeout(resolve, delayMs)),
  timeoutMs = 5_000,
} = {}) {
  const match = candidateId.match(/^sha256-([0-9a-f]{64})$/)
  if (!match) throw new Error('Automated run milestone requires a valid SHA-256 candidate ID.')
  const runPath = path.join(
    repositoryRoot,
    'tasks',
    'release-evidence',
    'records',
    'automated',
    match[1],
    'run.json',
  )
  const startedAt = now()
  let lastState = 'missing'

  while (true) {
    let bytes
    try {
      bytes = await readRun(runPath)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }

    if (bytes !== undefined) {
      let run
      try {
        run = JSON.parse(bytes.toString('utf8'))
      } catch {
        throw new Error('Automated run milestone is malformed JSON.')
      }
      if (!run || Array.isArray(run) || run.schemaVersion !== 1
          || typeof run.candidateId !== 'string' || typeof run.status !== 'string') {
        throw new Error('Automated run milestone has an invalid schema.')
      }
      if (run.candidateId !== candidateId) {
        throw new Error('Automated run milestone candidate does not match the expected candidate.')
      }
      if (run.status === 'passed') return
      if (run.status === 'failed') throw new Error('Automated run milestone reached a failed terminal state.')
      if (run.status !== 'running') throw new Error('Automated run milestone has an unsupported status.')
      lastState = 'running'
    }

    const elapsedMs = now() - startedAt
    if (elapsedMs >= timeoutMs) {
      throw new Error(`Automated run milestone timed out after ${timeoutMs} ms; last state: ${lastState}.`)
    }
    await sleep(Math.min(pollIntervalMs, timeoutMs - elapsedMs))
  }
}

async function coordinateAutomatedBrowserFinalization({
  automatedPromise,
  browserPromise,
  candidateId,
  releaseBrowser,
  repositoryRoot,
  waitForMilestone = waitForAutomatedRunPassed,
}) {
  let milestoneFailure
  try {
    await waitForMilestone(repositoryRoot, candidateId)
  } catch (error) {
    milestoneFailure = error
  } finally {
    releaseBrowser()
  }

  const outcomes = await Promise.allSettled([browserPromise, automatedPromise])
  if (milestoneFailure) throw milestoneFailure
  const rejected = outcomes.find(({ status }) => status === 'rejected')
  if (rejected) throw rejected.reason
  return outcomes.map(({ value }) => value)
}

test('automated run milestone waits through missing and running before accepting the exact passed candidate', async () => {
  const candidateId = `sha256-${'a'.repeat(64)}`
  const expectedPath = path.join(
    '/test-repository',
    'tasks',
    'release-evidence',
    'records',
    'automated',
    'a'.repeat(64),
    'run.json',
  )
  const observations = [
    Object.assign(new Error('not written yet'), { code: 'ENOENT' }),
    Buffer.from(JSON.stringify({ schemaVersion: 1, candidateId, status: 'running' })),
    Buffer.from(JSON.stringify({ schemaVersion: 1, candidateId, status: 'passed' })),
  ]
  const sleeps = []

  await waitForAutomatedRunPassed('/test-repository', candidateId, {
    readRun: async (runPath) => {
      assert.equal(runPath, expectedPath)
      const observation = observations.shift()
      if (observation instanceof Error) throw observation
      return observation
    },
    sleep: async (delayMs) => { sleeps.push(delayMs) },
  })

  assert.deepEqual(sleeps, [5, 5])
  assert.deepEqual(observations, [])
})

test('automated run milestone rejects malformed, mismatched, and terminal states without exposing bytes', async (context) => {
  const candidateId = `sha256-${'b'.repeat(64)}`
  const cases = [
    ['malformed JSON', Buffer.from('{secret'), /Automated run milestone is malformed JSON\./],
    ['malformed shape', Buffer.from('[]'), /Automated run milestone has an invalid schema\./],
    ['wrong candidate', Buffer.from(JSON.stringify({ schemaVersion: 1, candidateId: `sha256-${'c'.repeat(64)}`, status: 'passed', secret: 'hidden' })), /Automated run milestone candidate does not match the expected candidate\./],
    ['terminal failure', Buffer.from(JSON.stringify({ schemaVersion: 1, candidateId, status: 'failed', secret: 'hidden' })), /Automated run milestone reached a failed terminal state\./],
    ['unsupported secret status', Buffer.from(JSON.stringify({ schemaVersion: 1, candidateId, status: `unknown\n${'secret'.repeat(20_000)}` })), /Automated run milestone has an unsupported status\./],
  ]

  for (const [name, bytes, expected] of cases) {
    await context.test(name, async () => {
      await assert.rejects(
        waitForAutomatedRunPassed('/test-repository', candidateId, {
          readRun: async () => bytes,
          sleep: async () => { assert.fail('terminal milestone state must not be retried') },
        }),
        expected,
      )
    })
  }
})

test('automated milestone failure releases the browser hold and settles both writers', async () => {
  const browser = deferred()
  const automated = deferred()
  const settled = []
  let releases = 0

  await assert.rejects(
    coordinateAutomatedBrowserFinalization({
      automatedPromise: automated.promise.finally(() => { settled.push('automated') }),
      browserPromise: browser.promise.finally(() => { settled.push('browser') }),
      candidateId: `sha256-${'e'.repeat(64)}`,
      releaseBrowser: () => {
        releases += 1
        browser.resolve('browser-result')
        automated.resolve('automated-result')
      },
      repositoryRoot: '/test-repository',
      waitForMilestone: async () => { throw new Error('fixed milestone failure') },
    }),
    /fixed milestone failure/,
  )

  assert.equal(releases, 1)
  assert.deepEqual(settled.sort(), ['automated', 'browser'])
})

test('automated run milestone times out with only its last safe state', async (context) => {
  const candidateId = `sha256-${'d'.repeat(64)}`
  const cases = [
    ['missing', async () => { throw Object.assign(new Error('not written yet'), { code: 'ENOENT' }) }],
    ['running', async () => Buffer.from(JSON.stringify({ schemaVersion: 1, candidateId, status: 'running' }))],
  ]

  for (const [lastState, readRun] of cases) {
    await context.test(lastState, async () => {
      let elapsedMs = 0
      await assert.rejects(
        waitForAutomatedRunPassed('/test-repository', candidateId, {
          now: () => elapsedMs,
          pollIntervalMs: 5,
          readRun,
          sleep: async (delayMs) => { elapsedMs += delayMs },
          timeoutMs: 10,
        }),
        new RegExp(`Automated run milestone timed out after 10 ms; last state: ${lastState}\\.`),
      )
    })
  }
})

function browserEvidenceReference(manifest) {
  return manifest.requirements
    .find(({ id }) => id === 'offline-browser-matrix')
    .evidence.find(({ path: evidencePath }) => evidencePath.startsWith('tasks/release-evidence/records/browser/'))
}

const committedSourceFixtureBytes = await readFile(new URL('../e2e/fixtures/path-only.svg', import.meta.url))
const normalizedSourceFixtureBytes = strToU8('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M 50 10 a 40 40 0 1 0 0 80 a 40 40 0 1 0 0 -80 M 50 30 a 20 20 0 1 1 0 40 a 20 20 0 1 1 0 -40" fill="#ffffffff" fill-rule="evenodd" opacity="1"/></svg>')

const defaultProductArtifactPaths = [
  'android/README.md',
  'android/play_store_512.png',
  'android/res/drawable/ic_launcher_background.xml',
  'android/res/drawable/ic_launcher_foreground.xml',
  'android/res/drawable/ic_launcher_monochrome.xml',
  'android/res/mipmap-anydpi-v26/ic_launcher.xml',
  'android/res/mipmap-anydpi-v26/ic_launcher_round.xml',
  'android/res/mipmap-hdpi/ic_launcher.png',
  'android/res/mipmap-hdpi/ic_launcher_round.png',
  'android/res/mipmap-mdpi/ic_launcher.png',
  'android/res/mipmap-mdpi/ic_launcher_round.png',
  'android/res/mipmap-xhdpi/ic_launcher.png',
  'android/res/mipmap-xhdpi/ic_launcher_round.png',
  'android/res/mipmap-xxhdpi/ic_launcher.png',
  'android/res/mipmap-xxhdpi/ic_launcher_round.png',
  'android/res/mipmap-xxxhdpi/ic_launcher.png',
  'android/res/mipmap-xxxhdpi/ic_launcher_round.png',
  'ios/Assets.xcassets/AppIcon.appiconset/AppIcon-Any-1024.png',
  'ios/Assets.xcassets/AppIcon.appiconset/Contents.json',
  'ios/README.md',
  'web/README.md',
  'web/apple-touch-icon.png',
  'web/favicon.ico',
  'web/icon-192-maskable.png',
  'web/icon-192.png',
  'web/icon-512-maskable.png',
  'web/icon-512.png',
  'web/manifest-icons.fragment.json',
]

async function writeBytes(filePath, bytes) {
  await mkdir(path.dirname(filePath), { recursive: true })
  await writeFile(filePath, bytes)
}

async function writeJson(filePath, value) {
  await writeBytes(filePath, Buffer.from(`${JSON.stringify(value, null, 2)}\n`))
}

async function rewriteRuntimeZip(repositoryRoot, reference, mutate) {
  const absolutePath = path.join(repositoryRoot, ...reference.path.split('/'))
  const entries = unzipSync(await readFile(absolutePath))
  await mutate(entries)
  const bytes = zipSync(entries, { mtime: new Date(2000, 0, 1) })
  await writeBytes(absolutePath, bytes)
  reference.bytes = bytes.byteLength
  reference.sha256 = sha256(bytes)
}

function requirementEntry(requirement) {
  const isBrowser = requirement.id === 'offline-browser-matrix'
  return {
    id: requirement.id,
    planText: requirement.planText,
    status: isBrowser ? 'unsupported' : 'pending',
    commands: [`verify ${requirement.id}`],
    requiredEnvironment: ['candidate-bound release environment'],
    evidence: [],
    blockers: isBrowser ? ['Real-browser rows are unavailable.'] : [],
    note: isBrowser ? 'No real-browser evidence has been recorded.' : 'Evidence has not been recorded.',
  }
}

async function createRepository() {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-browser-evidence-'))
  const initialized = spawnSync('git', ['init', '--quiet'], { cwd: repositoryRoot, encoding: 'utf8' })
  if (initialized.status !== 0) throw new Error(initialized.stderr)
  await writeBytes(path.join(repositoryRoot, '.gitignore'), Buffer.from('.tmp/\n'))
  await writeBytes(path.join(repositoryRoot, 'src/app.js'), Buffer.from('export const icon = true\n'))
  await writeJson(path.join(repositoryRoot, 'package.json'), {
    version: '0.1.0',
    devDependencies: {
      '@playwright/test': 'test-playwright',
      vite: 'test-vite',
      vitest: 'test-vitest',
    },
  })
  await writeBytes(
    path.join(repositoryRoot, 'tests/e2e/fixtures/path-only.svg'),
    committedSourceFixtureBytes,
  )
  await writeBytes(path.join(repositoryRoot, 'PLAN.md'), Buffer.from([
    '### 17.1 公共 MVP',
    '',
    ...MVP_REQUIREMENTS.map((requirement) => `- [ ] ${requirement.planText}`),
    '',
    '### 17.2 后续里程碑',
    '',
  ].join('\n')))
  await writeTestBrowserReleasePlan(repositoryRoot)
  const candidate = await writeReleaseCandidate(repositoryRoot, '2026-07-20T00:00:00.000Z')
  await writeJson(path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')), {
    schemaVersion: 1,
    candidateId: candidate.candidateId,
    planSection: 'PLAN.md#17.1',
    generatedAt: candidate.generatedAt,
    overallStatus: 'incomplete',
    requirements: MVP_REQUIREMENTS.map(requirementEntry),
  })
  return { repositoryRoot, candidate }
}

async function writeChromiumRun(repositoryRoot, candidateId, family = 'chrome', version = '150.0.1.2') {
  const executable = path.join(repositoryRoot, '.tmp', 'browsers', `${family}-${version}`)
  const executableBytes = Buffer.from(`${family}-${version}-executable`)
  await writeBytes(executable, executableBytes)
  const reportPath = `.tmp/browser-matrix/${family}-${version}/playwright-report.json`
  const reportBytes = Buffer.from(JSON.stringify({
    stats: { duration: 123.5, expected: 38, skipped: 0, unexpected: 0, flaky: 0 },
  }))
  await writeBytes(path.join(repositoryRoot, ...reportPath.split('/')), reportBytes)
  const runPath = `.tmp/browser-matrix/${family}-${version}/run.json`
  await writeJson(path.join(repositoryRoot, ...runPath.split('/')), {
    schemaVersion: 1,
    status: 'passed',
    checkedAt: '2026-07-20T00:01:00.000Z',
    candidateId,
    releasePlan: releasePlanBinding(family, version),
    browser: {
      family,
      executable,
      executableSha256: sha256(executableBytes),
      version: `${family} ${version}`,
      versionNumber: version,
    },
    suite: {
      workers: 1,
      retries: 0,
      report: reportPath,
      sha256: sha256(reportBytes),
      expected: 38,
      skipped: 0,
      unexpected: 0,
      flaky: 0,
      durationMs: 123.5,
    },
    boundary: 'One browser row.',
  })
  return { runPath, reportPath }
}

async function writeWebDriverRun(repositoryRoot, candidateId, family = 'firefox', version = '152.0.6') {
  const executable = path.join(repositoryRoot, '.tmp', 'browsers', `${family}-${version}`)
  const driverExecutable = path.join(repositoryRoot, '.tmp', 'browsers', `${family}-driver`)
  const executableBytes = Buffer.from(`${family}-${version}-executable`)
  const driverBytes = Buffer.from(`${family}-driver`)
  await writeBytes(executable, executableBytes)
  await writeBytes(driverExecutable, driverBytes)
  const screenshotPath = `.tmp/browser-matrix/${family}-${version}/offline.png`
  const screenshotBytes = Buffer.from('offline-screenshot')
  await writeBytes(path.join(repositoryRoot, ...screenshotPath.split('/')), screenshotBytes)
  const runPath = `.tmp/browser-matrix/${family}-${version}/run.json`
  await writeJson(path.join(repositoryRoot, ...runPath.split('/')), {
    schemaVersion: 1,
    status: 'passed',
    checkedAt: '2026-07-20T00:02:00.000Z',
    candidateId,
    releasePlan: releasePlanBinding(family, version),
    browser: {
      family,
      version,
      versionOutput: `${family} ${version}`,
      executable,
      executableSha256: sha256(executableBytes),
      driverExecutable,
      driverSha256: sha256(driverBytes),
      userAgent: `${family}/${version}`,
    },
    assertions: {
      sourceImported: true,
      projectSaveOpen: { schemaVersion: 9 },
      cancelledExportCreatedNoFile: true,
      serviceWorkerControlled: true,
      closedOriginNetworkProbeFailed: true,
      onlineZip: { entries: 29, artifacts: 28 },
      offlineZip: { entries: 29, artifacts: 28 },
    },
    screenshot: { path: screenshotPath, sha256: sha256(screenshotBytes) },
    boundary: 'One browser row.',
  })
  return { runPath, screenshotPath }
}

function defaultProductZip(seed = 0, project = {
  name: 'icon-validation',
  schemaVersion: 9,
  sourceSha256: sha256Hex(normalizedSourceFixtureBytes),
  sourceOrigin: { kind: 'upload' },
}) {
  const fixtureHash = `sha256-${'a'.repeat(64)}`
  const contractHash = `sha256-${'b'.repeat(64)}`
  const renderingHash = `sha256-${'c'.repeat(64)}`
  const recipe = {
    background: {
      kind: 'solid',
      color: { red: 11, green: 107, blue: 211, alpha: 255 },
    },
    foreground: {
      scale: 0.7272727272727273,
      positionX: 0,
      positionY: 0,
      padding: 0,
      trim: false,
      effect: 'none',
    },
  }
  const artifactBytes = Array.from({ length: 28 }, (_value, index) => new Uint8Array([(index + seed) % 256]))
  const artifacts = artifactBytes.map((bytes, index) => {
    const [target, ...relativePath] = defaultProductArtifactPaths[index].split('/')
    return {
      target,
      path: relativePath.join('/'),
      mediaType: 'application/octet-stream',
      byteLength: bytes.byteLength,
      sha256: sha256(bytes).slice('sha256-'.length),
      sourceRuleIds: [`${target}.release.default`],
    }
  })
  return zipSync({
    ...Object.fromEntries(artifacts.map((artifact, index) => [
      `${artifact.target}/${artifact.path}`,
      artifactBytes[index],
    ])),
    'icon-doctor.json': strToU8(JSON.stringify({
      schemaVersion: 7,
      exportedAt: '2026-07-20T00:05:00.000Z',
      appVersion: '0.1.0',
      rendererVersion: 'mvp-raster-vector-v5',
      status: 'passed',
      project,
      issues: [],
      vectorEligibility: { foreground: 'eligible', background: 'eligible', monochrome: 'eligible' },
      effectRendering: {
        foreground: 'none',
        androidForeground: 'none',
        monochrome: 'none',
        monochromePolicy: 'shared-effects-excluded',
      },
      artifacts,
      resolvedScopes: [
        { target: 'android', scope: 'adaptive', delivery: 'mvp', overrideFields: [], recipe },
        { target: 'ios', scope: 'any', delivery: 'mvp', overrideFields: [], recipe },
        { target: 'web', scope: 'regular', delivery: 'mvp', overrideFields: [], recipe },
      ],
      renderingFixtures: [{ id: 'foreground-effects', version: '1.0.0', hash: renderingHash }],
      fixtures: ['android', 'ios', 'web'].map((target) => ({
        target,
        profile: 'mvp',
        spec: {
          id: `${target}-mvp-spec`,
          version: '1.0.0',
          hash: fixtureHash,
          checkedAt: '2026-07-20',
          sources: [`https://example.com/${target}-spec`],
        },
        contract: {
          id: `${target}-mvp-artifacts`,
          version: '1.0.0',
          hash: contractHash,
          checkedAt: '2026-07-20',
        },
      })),
    })),
  }, { mtime: new Date(2000, 0, 1) })
}

function addDuplicateCentralDirectoryEntry(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.byteLength - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1
  assert.notEqual(end, -1)
  const centralOffset = view.getUint32(end + 16, true)
  assert.equal(view.getUint32(centralOffset, true), 0x02014b50)
  const entryLength = 46
    + view.getUint16(centralOffset + 28, true)
    + view.getUint16(centralOffset + 30, true)
    + view.getUint16(centralOffset + 32, true)
  const duplicate = bytes.subarray(centralOffset, centralOffset + entryLength)
  const result = new Uint8Array(bytes.byteLength + entryLength)
  result.set(bytes.subarray(0, end), 0)
  result.set(duplicate, end)
  result.set(bytes.subarray(end), end + entryLength)
  const resultView = new DataView(result.buffer)
  const newEnd = end + entryLength
  resultView.setUint16(newEnd + 8, view.getUint16(end + 8, true) + 1, true)
  resultView.setUint16(newEnd + 10, view.getUint16(end + 10, true) + 1, true)
  resultView.setUint32(newEnd + 12, view.getUint32(end + 12, true) + entryLength, true)
  return result
}

function addZipArchiveComment(bytes, comment) {
  const commentBytes = strToU8(comment)
  const result = new Uint8Array(bytes.byteLength + commentBytes.byteLength)
  result.set(bytes)
  result.set(commentBytes, bytes.byteLength)
  const view = new DataView(result.buffer)
  view.setUint16(bytes.byteLength - 2, commentBytes.byteLength, true)
  return result
}

async function writePhysicalIosRun(repositoryRoot, candidateId) {
  const version = '26.0'
  const runRoot = `.tmp/browser-matrix/ios-safari-${version}`
  const sourcePath = `${runRoot}/icon-validation.svg`
  const projectPath = `${runRoot}/saved.icon-project`
  const onlineZipPath = `${runRoot}/online.zip`
  const offlineZipPath = `${runRoot}/offline.zip`
  const projectBytes = zipSync({
    'project.json': strToU8(JSON.stringify({
      schemaVersion: 9,
      name: 'icon-validation',
      enabledTargets: ['android', 'ios', 'web'],
      source: {
        kind: 'path-only-svg',
        name: 'icon-validation',
        originalByteLength: committedSourceFixtureBytes.byteLength,
        asset: {
          path: 'assets/source.svg',
          mediaType: 'image/svg+xml',
          byteLength: normalizedSourceFixtureBytes.byteLength,
          sha256: sha256Hex(normalizedSourceFixtureBytes),
        },
      },
      sourceOrigin: { kind: 'upload' },
      recipe: {
        background: {
          kind: 'solid',
          color: { red: 11, green: 107, blue: 211, alpha: 255 },
        },
        foreground: {
          scale: 0.7272727272727273,
          positionX: 0,
          positionY: 0,
          padding: 0,
          trim: false,
          effect: 'none',
        },
      },
      overrides: {},
      fixtureBaselines: ['android', 'ios', 'web'].flatMap((platform) => [
        {
          fixtureId: `${platform}-mvp-spec`,
          fixtureVersion: '1.0.0',
          fixtureHash: `sha256-${'a'.repeat(64)}`,
          platform,
          kind: 'spec',
        },
        {
          fixtureId: `${platform}-mvp-artifacts`,
          fixtureVersion: '1.0.0',
          fixtureHash: `sha256-${'b'.repeat(64)}`,
          platform,
          kind: 'artifact-contract',
        },
      ]),
      renderingBaselines: [{
        fixtureId: 'foreground-effects',
        fixtureVersion: '1.0.0',
        fixtureHash: `sha256-${'c'.repeat(64)}`,
        kind: 'rendering',
      }],
      notices: [],
    })),
    'assets/source.svg': normalizedSourceFixtureBytes,
  }, { mtime: new Date(2000, 0, 1) })
  const onlineZip = defaultProductZip()
  const offlineZip = defaultProductZip(1)
  await writeBytes(path.join(repositoryRoot, ...sourcePath.split('/')), committedSourceFixtureBytes)
  await writeBytes(path.join(repositoryRoot, ...projectPath.split('/')), projectBytes)
  await writeBytes(path.join(repositoryRoot, ...onlineZipPath.split('/')), onlineZip)
  await writeBytes(path.join(repositoryRoot, ...offlineZipPath.split('/')), offlineZip)
  const runPath = `${runRoot}/run.json`
  await writeJson(path.join(repositoryRoot, ...runPath.split('/')), {
    schemaVersion: 1,
    status: 'passed',
    candidateId,
    startedAt: '2026-07-20T00:00:00.000Z',
    checkedAt: '2026-07-20T00:12:00.000Z',
    runtime: {
      kind: 'physical-ios-safari',
      captureMethod: 'manual-on-device',
      desktopWebDriver: false,
    },
    browser: { family: 'ios-safari', name: 'Safari', version },
    device: {
      class: 'iphone',
      model: 'iPhone 17 Pro',
      os: { name: 'iOS', version: '26.0', build: '23A123' },
    },
    origin: 'https://icon.namooca.com',
    workflow: {
      sourceImported: true,
      serviceWorker: { controlledOnline: true, controlledAfterOfflineReload: true },
      projectSaveOpen: {
        saved: true,
        opened: true,
        restored: true,
        schemaVersion: 9,
        foregroundScale: 0.7272727272727273,
        restoredForegroundScale: 0.7272727272727273,
      },
      onlineExport: { completed: true },
      offline: {
        originDisconnected: true,
        networkProbeFailed: true,
        reloaded: true,
        recoveredProject: true,
        edited: true,
      },
      offlineExport: { completed: true },
      cancellation: {
        attempted: true,
        beforeFileCount: 2,
        afterFileCount: 2,
        byteDelta: 0,
        noPartialFile: true,
      },
    },
    artifacts: {
      source: {
        path: sourcePath,
        bytes: committedSourceFixtureBytes.byteLength,
        sha256: sha256(committedSourceFixtureBytes),
      },
      project: { path: projectPath, bytes: projectBytes.byteLength, sha256: sha256(projectBytes) },
      onlineZip: {
        path: onlineZipPath,
        bytes: onlineZip.byteLength,
        sha256: sha256(onlineZip),
        entries: 29,
        artifactCount: 28,
      },
      offlineZip: {
        path: offlineZipPath,
        bytes: offlineZip.byteLength,
        sha256: sha256(offlineZip),
        entries: 29,
        artifactCount: 28,
      },
    },
    privacy: {
      deviceIdentifiersRetained: false,
      accountDataRetained: false,
      personalDataRetained: false,
      sourceAssetRetained: false,
      sourceFilenameRetained: false,
    },
  })
  return { runPath }
}

test('persists validated browser rows as partial candidate-bound evidence', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const chrome = await writeChromiumRun(repositoryRoot, candidate.candidateId)
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)

  const result = await recordEvidence(repositoryRoot, [chrome.runPath, firefox.runPath])
  assert.deepEqual(result.rows, ['chrome-150.0.1.2', 'firefox-152.0.6'])
  const manifest = JSON.parse(await readFile(
    path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')),
    'utf8',
  ))
  const requirement = manifest.requirements.find((entry) => entry.id === 'offline-browser-matrix')
  assert.equal(requirement.status, 'unsupported')
  assert.equal(requirement.evidence.length, 1)
  assert.match(requirement.evidence[0].path, /records\/browser\//)
  const record = JSON.parse(await readFile(path.join(repositoryRoot, ...requirement.evidence[0].path.split('/')), 'utf8'))
  assert.equal(record.status, 'passed')
  assert.equal(record.artifacts.length, 4)
  assert.match(record.assertions.at(-1), /partial matrix evidence/)
  await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
})

test('promotes a fresh Safari run bound to a resolved regular driver without editing run.json', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const safari = await writeWebDriverRun(repositoryRoot, candidate.candidateId, 'safari', '26.5.2')

  const result = await recordEvidence(repositoryRoot, [safari.runPath])

  assert.deepEqual(result.rows, ['safari-26.5.2'])
  const manifest = JSON.parse(await readFile(
    path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')),
    'utf8',
  ))
  const requirement = manifest.requirements.find((entry) => entry.id === 'offline-browser-matrix')
  const record = JSON.parse(await readFile(
    path.join(repositoryRoot, ...requirement.evidence[0].path.split('/')),
    'utf8',
  ))
  assert.deepEqual(record.environment.rows, [{
    family: 'safari',
    version: '26.5.2',
    rank: 'current',
    executableSha256: sha256(Buffer.from('safari-26.5.2-executable')),
    driverSha256: sha256(Buffer.from('safari-driver')),
  }])
})

test('rejects symlink, non-file, broken, and changed WebDriver identities before promotion', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const manifestPath = path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))
  const initialManifest = await readFile(manifestPath)
  const cases = [
    ['symlink', async (run) => {
      const link = `${run.browser.driverExecutable}-link`
      await symlink(run.browser.driverExecutable, link)
      run.browser.driverExecutable = link
    }, /must be a regular file/],
    ['non-file', async (run) => {
      const directory = `${run.browser.driverExecutable}-directory`
      await mkdir(directory)
      run.browser.driverExecutable = directory
    }, /must be a regular file/],
    ['broken', async (run) => {
      const link = `${run.browser.driverExecutable}-broken`
      await symlink(`${run.browser.driverExecutable}-missing`, link)
      run.browser.driverExecutable = link
    }, /must be a regular file/],
    ['changed bytes', async (run) => {
      await writeFile(run.browser.driverExecutable, 'changed-after-run')
    }, /hash changed after the browser run/],
  ]

  for (const [label, mutate, expected] of cases) {
    const safari = await writeWebDriverRun(repositoryRoot, candidate.candidateId, 'safari', '26.5.2')
    const runPath = path.join(repositoryRoot, ...safari.runPath.split('/'))
    const run = JSON.parse(await readFile(runPath, 'utf8'))
    await mutate(run)
    await writeJson(runPath, run)
    await assert.rejects(
      recordEvidence(repositoryRoot, [safari.runPath]),
      expected,
      label,
    )
    assert.deepEqual(await readFile(manifestPath), initialManifest, label)
  }
})

test('promotes a physical iOS Safari run without desktop WebDriver identity', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const iosSafari = await writePhysicalIosRun(repositoryRoot, candidate.candidateId)

  const result = await recordEvidence(repositoryRoot, [iosSafari.runPath])

  assert.deepEqual(result.rows, ['ios-safari-26.0'])
  const manifest = JSON.parse(await readFile(
    path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')),
    'utf8',
  ))
  const requirement = manifest.requirements.find((entry) => entry.id === 'offline-browser-matrix')
  const record = JSON.parse(await readFile(
    path.join(repositoryRoot, ...requirement.evidence[0].path.split('/')),
    'utf8',
  ))
  assert.deepEqual(record.environment.rows, [{
    family: 'ios-safari',
    version: '26.0',
    runtimeKind: 'physical-ios-safari',
    origin: 'https://icon.namooca.com',
    deviceClass: 'iphone',
    deviceModel: 'iPhone 17 Pro',
    osName: 'iOS',
    osVersion: '26.0',
    osBuild: '23A123',
  }])
  assert.equal(record.artifacts.length, 1)
  const persistedRunReference = record.artifacts.find(({ path: artifactPath }) => artifactPath.endsWith('-run.json'))
  const persistedRun = JSON.parse(await readFile(
    path.join(repositoryRoot, ...persistedRunReference.path.split('/')),
    'utf8',
  ))
  assert.equal(persistedRun.artifacts.source.retained, false)
  assert.equal(persistedRun.artifacts.source.bytes, committedSourceFixtureBytes.byteLength)
  assert.equal(persistedRun.artifacts.source.sha256, sha256(committedSourceFixtureBytes))
  assert.equal(persistedRun.artifacts.project.retained, false)
  assert.equal(Number.isSafeInteger(persistedRun.artifacts.project.bytes), true)
  assert.match(persistedRun.artifacts.project.sha256, /^sha256-[0-9a-f]{64}$/)
  for (const role of ['onlineZip', 'offlineZip']) {
    assert.equal(persistedRun.artifacts[role].retained, false)
    assert.equal(persistedRun.artifacts[role].entries, 29)
    assert.equal(persistedRun.artifacts[role].artifactCount, 28)
    assert.match(persistedRun.artifacts[role].doctorSha256, /^sha256-[0-9a-f]{64}$/)
    assert.equal(persistedRun.artifacts[role].artifacts.length, 28)
    assert.deepEqual(
      persistedRun.artifacts[role].artifacts.map(({ path: artifactPath }) => artifactPath),
      [...defaultProductArtifactPaths].sort(),
    )
  }
  assert.doesNotMatch(JSON.stringify(persistedRun), /\.tmp\/|saved\.icon-project|source\.svg/i)
  assert.deepEqual(
    (await readdir(path.dirname(path.join(repositoryRoot, ...requirement.evidence[0].path.split('/'))))).sort(),
    [
      'gate-offline-browser-matrix-partial.json',
      'ios-safari-26.0-run.json',
    ],
  )
  assert.doesNotMatch(JSON.stringify(record), /executable|driver|udid|serial|account/i)
})

test('persists only derived ZIP identities when transient payloads contain arbitrary personal data', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const iosSafari = await writePhysicalIosRun(repositoryRoot, candidate.candidateId)
  const run = JSON.parse(await readFile(path.join(repositoryRoot, ...iosSafari.runPath.split('/')), 'utf8'))
  const personalData = 'Alice Smith, alice@example.com, +1 202 555 0199, 1 Private Lane'
  await rewriteRuntimeZip(repositoryRoot, run.artifacts.onlineZip, (entries) => {
    const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json']))
    const artifact = report.artifacts.find(({ target, path: artifactPath }) => (
      target === 'android' && artifactPath === 'README.md'
    ))
    const payload = strToU8(personalData)
    entries['android/README.md'] = payload
    artifact.byteLength = payload.byteLength
    artifact.sha256 = sha256Hex(payload)
    entries['icon-doctor.json'] = strToU8(JSON.stringify(report))
  })
  await rewriteRuntimeZip(repositoryRoot, run.artifacts.offlineZip, (entries) => {
    const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json']))
    report.fixtures[0].spec.sources[0] = personalData
    entries['icon-doctor.json'] = strToU8(JSON.stringify(report))
  })
  await writeJson(path.join(repositoryRoot, ...iosSafari.runPath.split('/')), run)

  await recordEvidence(repositoryRoot, [iosSafari.runPath])

  const manifest = JSON.parse(await readFile(path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')), 'utf8'))
  const requirement = manifest.requirements.find((entry) => entry.id === 'offline-browser-matrix')
  const durableDirectory = path.dirname(path.join(repositoryRoot, ...requirement.evidence[0].path.split('/')))
  const durableFiles = await readdir(durableDirectory)
  assert.deepEqual(durableFiles.sort(), [
    'gate-offline-browser-matrix-partial.json',
    'ios-safari-26.0-run.json',
  ])
  const durableText = (await Promise.all(durableFiles.map((filename) => readFile(path.join(durableDirectory, filename), 'utf8')))).join('\n')
  assert.doesNotMatch(durableText, /Alice Smith|alice@example\.com|Private Lane|icon-doctor|README\.md.*Alice/)
  assert.doesNotMatch(durableText, new RegExp(Buffer.from(committedSourceFixtureBytes).toString('base64')))
})

test('rejects malformed or masquerading physical iOS Safari rows before durable mutation', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const iosSafari = await writePhysicalIosRun(repositoryRoot, candidate.candidateId)
  const runAbsolutePath = path.join(repositoryRoot, ...iosSafari.runPath.split('/'))
  const validRun = JSON.parse(await readFile(runAbsolutePath, 'utf8'))
  const manifestPath = path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))
  const initialManifest = await readFile(manifestPath)
  const otherCandidateId = `sha256-${'f'.repeat(64)}`
  const cases = [
    ['missing workflow field', (run) => { delete run.workflow.offlineExport }, /fields are not closed/],
    ['extra device identifier', (run) => { run.device.udid = 'forbidden' }, /fields are not closed/],
    ['duplicate artifact path', (run) => { run.artifacts.offlineZip.path = run.artifacts.onlineZip.path }, /privacy-safe runtime path|paths must be unique/],
    ['unsafe artifact path', (run) => { run.artifacts.project.path = '../saved.icon-project' }, /privacy-safe runtime path|safe file below/],
    ['wrong artifact hash', (run) => { run.artifacts.onlineZip.sha256 = `sha256-${'0'.repeat(64)}` }, /differs from the physical-device run/],
    ['arbitrary aliased source bytes', async (run) => {
      const bytes = strToU8('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>')
      await writeBytes(path.join(repositoryRoot, ...run.artifacts.source.path.split('/')), bytes)
      run.artifacts.source.bytes = bytes.byteLength
      run.artifacts.source.sha256 = sha256(bytes)
    }, /differs from the committed clean-room fixture bytes/],
    ['arbitrary saved source with self-consistent Doctor hashes', async (run) => {
      const arbitrarySource = strToU8('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M 0 0 L 100 0 L 100 100 Z" fill="#ffffffff" fill-rule="nonzero" opacity="1"/></svg>')
      const arbitrarySha256 = sha256Hex(arbitrarySource)
      await rewriteRuntimeZip(repositoryRoot, run.artifacts.project, (entries) => {
        const project = JSON.parse(new TextDecoder().decode(entries['project.json']))
        project.source.asset.byteLength = arbitrarySource.byteLength
        project.source.asset.sha256 = arbitrarySha256
        entries['project.json'] = strToU8(JSON.stringify(project))
        entries['assets/source.svg'] = arbitrarySource
      })
      for (const role of ['onlineZip', 'offlineZip']) {
        await rewriteRuntimeZip(repositoryRoot, run.artifacts[role], async (entries) => {
          const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json']))
          report.project.sourceSha256 = arbitrarySha256
          entries['icon-doctor.json'] = strToU8(JSON.stringify(report))
        })
      }
    }, /does not preserve the aliased committed clean-room/],
    ['original repository filename in saved project', async (run) => {
      await rewriteRuntimeZip(repositoryRoot, run.artifacts.project, (entries) => {
        const project = JSON.parse(new TextDecoder().decode(entries['project.json']))
        project.name = 'path-only'
        project.source.name = 'path-only'
        entries['project.json'] = strToU8(JSON.stringify(project))
      })
    }, /does not preserve the aliased committed clean-room/],
    ['incomplete saved project envelope', async (run) => {
      await rewriteRuntimeZip(repositoryRoot, run.artifacts.project, (entries) => {
        const project = JSON.parse(new TextDecoder().decode(entries['project.json']))
        delete project.fixtureBaselines
        entries['project.json'] = strToU8(JSON.stringify(project))
      })
    }, /closed production v9 project schema/],
    ['extra saved project envelope field', async (run) => {
      await rewriteRuntimeZip(repositoryRoot, run.artifacts.project, (entries) => {
        const project = JSON.parse(new TextDecoder().decode(entries['project.json']))
        project.sourceLeak = 'path-only.svg'
        entries['project.json'] = strToU8(JSON.stringify(project))
      })
    }, /closed production v9 project schema/],
    ['semantically equivalent but byte-different saved source', async (run) => {
      await rewriteRuntimeZip(repositoryRoot, run.artifacts.project, (entries) => {
        const project = JSON.parse(new TextDecoder().decode(entries['project.json']))
        const sourceBytes = strToU8(new TextDecoder().decode(entries['assets/source.svg']).replace('><path', '>\n<path'))
        project.source.asset.byteLength = sourceBytes.byteLength
        project.source.asset.sha256 = sha256Hex(sourceBytes)
        entries['project.json'] = strToU8(JSON.stringify(project))
        entries['assets/source.svg'] = sourceBytes
      })
      for (const role of ['onlineZip', 'offlineZip']) {
        await rewriteRuntimeZip(repositoryRoot, run.artifacts[role], async (entries) => {
          const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json']))
          const projectEntries = unzipSync(await readFile(path.join(repositoryRoot, ...run.artifacts.project.path.split('/'))))
          const savedProject = JSON.parse(new TextDecoder().decode(projectEntries['project.json']))
          report.project.sourceSha256 = savedProject.source.asset.sha256
          entries['icon-doctor.json'] = strToU8(JSON.stringify(report))
        })
      }
    }, /does not preserve the aliased committed clean-room/],
    ['original repository filename in Doctor report', async (run) => {
      await rewriteRuntimeZip(repositoryRoot, run.artifacts.onlineZip, (entries) => {
        const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json']))
        report.project.name = 'path-only'
        entries['icon-doctor.json'] = strToU8(JSON.stringify(report))
      })
    }, /retained entry icon-doctor\.json contains source material|Doctor project does not bind the generic clean-room import/],
    ['arbitrary Doctor source identity', async (run) => {
      await rewriteRuntimeZip(repositoryRoot, run.artifacts.offlineZip, (entries) => {
        const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json']))
        report.project.sourceSha256 = '0'.repeat(64)
        report.project.sourceOrigin = { kind: 'sample' }
        entries['icon-doctor.json'] = strToU8(JSON.stringify(report))
      })
    }, /Doctor report does not match the closed production shape|Doctor project does not bind the generic clean-room import/],
    ['missing Doctor envelope field', async (run) => {
      await rewriteRuntimeZip(repositoryRoot, run.artifacts.onlineZip, (entries) => {
        const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json']))
        delete report.renderingFixtures
        entries['icon-doctor.json'] = strToU8(JSON.stringify(report))
      })
    }, /Doctor report does not match the closed production shape/],
    ['extra Doctor envelope source field', async (run) => {
      await rewriteRuntimeZip(repositoryRoot, run.artifacts.onlineZip, (entries) => {
        const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json']))
        report.sourceLeak = { filename: 'path-only.svg', bytes: '<svg/>' }
        entries['icon-doctor.json'] = strToU8(JSON.stringify(report))
      })
    }, /Doctor report does not match the closed production shape/],
    ['nested Doctor source field', async (run) => {
      await rewriteRuntimeZip(repositoryRoot, run.artifacts.offlineZip, (entries) => {
        const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json']))
        report.fixtures[0].spec.sourceBytes = '<svg/>'
        entries['icon-doctor.json'] = strToU8(JSON.stringify(report))
      })
    }, /Doctor report does not match the closed production shape/],
    ['extra ZIP entry', async (run) => {
      const entries = unzipSync(await readFile(path.join(repositoryRoot, ...run.artifacts.onlineZip.path.split('/'))))
      const bytes = zipSync({ ...entries, 'private-source.svg': strToU8('<svg/>') }, { mtime: new Date(2000, 0, 1) })
      await writeBytes(path.join(repositoryRoot, ...run.artifacts.onlineZip.path.split('/')), bytes)
      run.artifacts.onlineZip.bytes = bytes.byteLength
      run.artifacts.onlineZip.sha256 = sha256(bytes)
    }, /closed default three-target ZIP contract|canonical default Doctor artifact set/],
    ['substituted canonical ZIP path', async (run) => {
      const entries = unzipSync(await readFile(path.join(repositoryRoot, ...run.artifacts.onlineZip.path.split('/'))))
      const report = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json']))
      const artifact = report.artifacts.find(({ target, path: artifactPath }) => (
        target === 'android' && artifactPath === 'README.md'
      ))
      entries['android/private-source.svg'] = entries['android/README.md']
      delete entries['android/README.md']
      artifact.path = 'private-source.svg'
      entries['icon-doctor.json'] = strToU8(JSON.stringify(report))
      const bytes = zipSync(entries, { mtime: new Date(2000, 0, 1) })
      await writeBytes(path.join(repositoryRoot, ...run.artifacts.onlineZip.path.split('/')), bytes)
      run.artifacts.onlineZip.bytes = bytes.byteLength
      run.artifacts.onlineZip.sha256 = sha256(bytes)
    }, /canonical default Doctor artifact set/],
    ['duplicate ZIP directory entry', async (run) => {
      const original = await readFile(path.join(repositoryRoot, ...run.artifacts.onlineZip.path.split('/')))
      const bytes = addDuplicateCentralDirectoryEntry(original)
      await writeBytes(path.join(repositoryRoot, ...run.artifacts.onlineZip.path.split('/')), bytes)
      run.artifacts.onlineZip.bytes = bytes.byteLength
      run.artifacts.onlineZip.sha256 = sha256(bytes)
    }, /duplicate or unsafe ZIP entry|bytes outside its declared ZIP entries/],
    ['duplicate project ZIP directory entry', async (run) => {
      const original = await readFile(path.join(repositoryRoot, ...run.artifacts.project.path.split('/')))
      const bytes = addDuplicateCentralDirectoryEntry(original)
      await writeBytes(path.join(repositoryRoot, ...run.artifacts.project.path.split('/')), bytes)
      run.artifacts.project.bytes = bytes.byteLength
      run.artifacts.project.sha256 = sha256(bytes)
    }, /duplicate or unsafe ZIP entry|bytes outside its declared ZIP entries/],
    ['ZIP archive comment source leak', async (run) => {
      const absolutePath = path.join(repositoryRoot, ...run.artifacts.onlineZip.path.split('/'))
      const bytes = addZipArchiveComment(await readFile(absolutePath), 'path-only.svg')
      await writeBytes(absolutePath, bytes)
      run.artifacts.onlineZip.bytes = bytes.byteLength
      run.artifacts.onlineZip.sha256 = sha256(bytes)
    }, /ZIP comment or trailing bytes/],
    ['ZIP trailing source leak', async (run) => {
      const absolutePath = path.join(repositoryRoot, ...run.artifacts.offlineZip.path.split('/'))
      const bytes = Buffer.concat([await readFile(absolutePath), committedSourceFixtureBytes])
      await writeBytes(absolutePath, bytes)
      run.artifacts.offlineZip.bytes = bytes.byteLength
      run.artifacts.offlineZip.sha256 = sha256(bytes)
    }, /ZIP comment or trailing bytes/],
    ['ZIP artifact byte mismatch', async (run) => {
      const entries = unzipSync(await readFile(path.join(repositoryRoot, ...run.artifacts.offlineZip.path.split('/'))))
      entries['android/README.md'] = new Uint8Array([255])
      const bytes = zipSync(entries, { mtime: new Date(2000, 0, 1) })
      await writeBytes(path.join(repositoryRoot, ...run.artifacts.offlineZip.path.split('/')), bytes)
      run.artifacts.offlineZip.bytes = bytes.byteLength
      run.artifacts.offlineZip.sha256 = sha256(bytes)
    }, /artifact bytes differ from icon-doctor/],
    ['wrong origin', (run) => { run.origin = 'https://example.com' }, /canonical production origin/],
    ['wrong candidate', (run) => { run.candidateId = otherCandidateId }, /current-candidate/],
    ['reversed timestamps', (run) => { run.startedAt = '2026-07-20T00:13:00.000Z' }, /timestamps are out of order/],
    ['unsanitized device identity', (run) => { run.device.class = 'ipad' }, /sanitized iPhone\/iPad model/],
    ['personal data hidden in device model', (run) => { run.device.model = 'iPhone Alice Smith' }, /sanitized iPhone\/iPad model/],
    ['retained personal data', (run) => { run.privacy.personalDataRetained = true }, /must not retain personal identifiers/],
    ['incomplete workflow', (run) => { run.workflow.offline.originDisconnected = false }, /workflow is incomplete/],
    ['unchanged offline ZIP', async (run) => {
      const onlineBytes = await readFile(path.join(repositoryRoot, ...run.artifacts.onlineZip.path.split('/')))
      await writeBytes(path.join(repositoryRoot, ...run.artifacts.offlineZip.path.split('/')), onlineBytes)
      run.artifacts.offlineZip.bytes = onlineBytes.byteLength
      run.artifacts.offlineZip.sha256 = sha256(onlineBytes)
    }, /offline edit must produce a distinct verified ZIP/],
    ['desktop WebDriver masquerade', (run) => {
      run.runtime = { kind: 'desktop-webdriver', captureMethod: 'webdriver', desktopWebDriver: true }
      run.browser.executable = '/Applications/Safari.app/Contents/MacOS/Safari'
      run.browser.driverExecutable = '/usr/bin/safaridriver'
    }, /fields are not closed|never desktop WebDriver/],
  ]

  for (const [label, mutate, expected] of cases) {
    const freshRun = await writePhysicalIosRun(repositoryRoot, candidate.candidateId)
    const run = structuredClone(validRun)
    await mutate(run)
    await writeJson(runAbsolutePath, run)
    await assert.rejects(
      recordEvidence(repositoryRoot, [freshRun.runPath]),
      expected,
      label,
    )
    assert.deepEqual(await readFile(manifestPath), initialManifest, label)
  }
  const wrongRunPath = '.tmp/browser-matrix/ios-safari-manual/run.json'
  await writeJson(path.join(repositoryRoot, ...wrongRunPath.split('/')), validRun)
  await assert.rejects(
    recordEvidence(repositoryRoot, [wrongRunPath]),
    /must use \.tmp\/browser-matrix\/ios-safari-26\.0\/run\.json/,
  )
  assert.deepEqual(await readFile(manifestPath), initialManifest)
  await assert.rejects(
    lstat(path.join(repositoryRoot, 'tasks', 'release-evidence', 'records', 'browser')),
    /ENOENT/,
  )
})

test('rejects changed report bytes before mutating the manifest', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const chrome = await writeChromiumRun(repositoryRoot, candidate.candidateId)
  const manifestPath = path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))
  const before = await readFile(manifestPath)
  await writeBytes(path.join(repositoryRoot, ...chrome.reportPath.split('/')), Buffer.from('{}'))

  await assert.rejects(
    recordEvidence(repositoryRoot, [chrome.runPath]),
    /report hash differs/,
  )
  assert.deepEqual(await readFile(manifestPath), before)
})

test('does not overwrite a concurrently changed manifest', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)
  const manifestPath = path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))

  await assert.rejects(recordEvidence(repositoryRoot, [firefox.runPath], {
    beforeManifestCommit: async () => {
      const current = await readFile(manifestPath, 'utf8')
      await writeFile(manifestPath, `${current}\n`)
    },
  }), /manifest changed/)
  assert.match(await readFile(manifestPath, 'utf8'), /\n\n$/)
})

test('rejects an exact-name symlink inside an existing durable evidence directory', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)
  const manifestPath = path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))
  const initialManifest = await readFile(manifestPath)
  const first = await recordEvidence(repositoryRoot, [firefox.runPath])
  const durableDirectory = path.join(repositoryRoot, ...first.browserRun.split('/'))
  const artifactName = (await readdir(durableDirectory)).find((name) => name.startsWith('firefox-'))
  assert.ok(artifactName)
  const artifactPath = path.join(durableDirectory, artifactName)
  const outsidePath = path.join(repositoryRoot, '.tmp', 'outside-browser-artifact')
  await writeBytes(outsidePath, await readFile(artifactPath))
  await rm(artifactPath)
  await symlink(outsidePath, artifactPath)
  await writeFile(manifestPath, initialManifest)
  const before = await readFile(manifestPath)

  await assert.rejects(recordEvidence(repositoryRoot, [firefox.runPath]), /regular non-symlink file/)
  assert.deepEqual(await readFile(manifestPath), before)
})

test('serializes concurrent same-run recorders without deleting referenced evidence', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)
  let arrivals = 0
  let release
  const ready = new Promise((resolve) => { release = resolve })
  const rendezvous = async () => {
    arrivals += 1
    if (arrivals === 2) release()
    await ready
  }

  const results = await Promise.allSettled([
    recordEvidence(repositoryRoot, [firefox.runPath], { beforeManifestCommit: rendezvous }),
    recordEvidence(repositoryRoot, [firefox.runPath], { beforeManifestCommit: rendezvous }),
  ])
  assert.equal(results.filter(({ status }) => status === 'fulfilled').length, 1)
  assert.equal(results.filter(({ status }) => status === 'rejected').length, 1)
  assert.match(results.find(({ status }) => status === 'rejected').reason.message, /manifest changed/)
  const successful = results.find(({ status }) => status === 'fulfilled').value
  await lstat(path.join(repositoryRoot, ...successful.browserRun.split('/')))
  await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
})

test('serializes concurrent different-run recorders and binds the manifest to the returned run', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)
  const chrome = await writeChromiumRun(repositoryRoot, candidate.candidateId)
  let arrivals = 0
  let release
  const ready = new Promise((resolve) => { release = resolve })
  const rendezvous = async () => {
    arrivals += 1
    if (arrivals === 2) release()
    await ready
  }

  const results = await Promise.allSettled([
    recordEvidence(repositoryRoot, [firefox.runPath], { beforeManifestCommit: rendezvous }),
    recordEvidence(repositoryRoot, [chrome.runPath], { beforeManifestCommit: rendezvous }),
  ])
  assert.equal(results.filter(({ status }) => status === 'fulfilled').length, 1)
  assert.equal(results.filter(({ status }) => status === 'rejected').length, 1)
  const successful = results.find(({ status }) => status === 'fulfilled').value
  const manifest = JSON.parse(await readFile(
    path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')),
    'utf8',
  ))
  const browserEvidence = manifest.requirements
    .find(({ id }) => id === 'offline-browser-matrix')
    .evidence.find(({ path: evidencePath }) => evidencePath.startsWith('tasks/release-evidence/records/browser/'))
  assert.ok(browserEvidence.path.startsWith(`${successful.browserRun}/`))
  const candidateDirectory = path.dirname(path.join(repositoryRoot, ...successful.browserRun.split('/')))
  assert.deepEqual(await readdir(candidateDirectory), [path.basename(successful.browserRun)])
  await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
})

test('serializes candidate synchronization after a browser commit without losing the browser reference', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)
  const hold = holdBrowserCommitPostflight()
  const browserPromise = recordBrowserReleaseEvidence(repositoryRoot, [firefox.runPath], {
    resolveOfficialPlan: hold.resolveOfficialPlan,
  })
  await hold.entered

  const generatedAt = '2026-07-20T00:05:00.000Z'
  const candidatePromise = writeReleaseCandidate(repositoryRoot, generatedAt)
  await assertPending(candidatePromise, 'candidate synchronization must wait for the browser transaction')
  hold.release()

  const [browserResult, synchronizedCandidate] = await Promise.all([browserPromise, candidatePromise])
  assert.equal(synchronizedCandidate.candidateId, candidate.candidateId)
  const manifest = JSON.parse(await readFile(
    path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')),
    'utf8',
  ))
  assert.equal(manifest.generatedAt, generatedAt)
  assert.ok(browserEvidenceReference(manifest).path.startsWith(`${browserResult.browserRun}/`))
  await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
})

test('serializes automated reset after a browser commit and preserves both writers', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)
  const hold = holdBrowserCommitPostflight()
  const browserPromise = recordBrowserReleaseEvidence(repositoryRoot, [firefox.runPath], {
    resolveOfficialPlan: hold.resolveOfficialPlan,
  })
  await hold.entered

  const firstStepEntered = deferred()
  const automatedPromise = runAutomatedReleaseEvidence(repositoryRoot, {
    executeStep: async (step) => {
      firstStepEntered.resolve()
      return { exitCode: 0, signal: null, output: Buffer.from(`${step.id} passed\n`) }
    },
  })
  await assertPending(firstStepEntered.promise, 'automated reset must wait for the browser transaction')
  hold.release()

  const [browserResult, automatedResult] = await Promise.all([browserPromise, automatedPromise])
  assert.equal(automatedResult.status, 'incomplete')
  const manifest = JSON.parse(await readFile(
    path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')),
    'utf8',
  ))
  assert.ok(browserEvidenceReference(manifest).path.startsWith(`${browserResult.browserRun}/`))
  for (const requirementId of AUTOMATED_GATE_IDS) {
    assert.equal(manifest.requirements.find(({ id }) => id === requirementId).status, 'passed')
  }
  await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
})

test('fails automated finalization after a concurrent browser commit without losing the browser winner', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)
  const lastStep = AUTOMATED_RELEASE_STEPS.at(-1)
  const lastStepEntered = deferred()
  const releaseLastStep = deferred()
  const automatedPromise = runAutomatedReleaseEvidence(repositoryRoot, {
    executeStep: async (step) => {
      if (step.id === lastStep.id) {
        lastStepEntered.resolve()
        await releaseLastStep.promise
      }
      return { exitCode: 0, signal: null, output: Buffer.from(`${step.id} passed\n`) }
    },
  })
  await lastStepEntered.promise

  const hold = holdBrowserCommitPostflight()
  const browserPromise = recordBrowserReleaseEvidence(repositoryRoot, [firefox.runPath], {
    resolveOfficialPlan: hold.resolveOfficialPlan,
  })
  await hold.entered
  releaseLastStep.resolve()
  const [browserResult, automatedResult] = await coordinateAutomatedBrowserFinalization({
    automatedPromise,
    browserPromise,
    candidateId: candidate.candidateId,
    releaseBrowser: hold.release,
    repositoryRoot,
  })
  assert.deepEqual(automatedResult, {
    status: 'failed',
    candidateId: candidate.candidateId,
    failedStep: 'evidence-finalize',
    exitCode: 1,
  })
  const manifest = JSON.parse(await readFile(
    path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')),
    'utf8',
  ))
  assert.ok(browserEvidenceReference(manifest).path.startsWith(`${browserResult.browserRun}/`))
  for (const requirementId of AUTOMATED_GATE_IDS) {
    assert.equal(manifest.requirements.find(({ id }) => id === requirementId).status, 'pending')
  }
  await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
})

test('does not report a committed transaction as failed when lock release is obstructed', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)
  let freshnessChecks = 0
  const result = await recordBrowserReleaseEvidence(repositoryRoot, [firefox.runPath], {
    resolveOfficialPlan: async () => {
      freshnessChecks += 1
      if (freshnessChecks === 4) {
        await writeBytes(
          path.join(repositoryRoot, '.tmp', 'mvp-evidence-locks', 'mvp-evidence.lock', 'external-owner-marker'),
          Buffer.from('external interference'),
        )
      }
      return testBrowserReleasePlan()
    },
  })

  assert.deepEqual(result.rows, ['firefox-152.0.6'])
  await lstat(path.join(repositoryRoot, ...result.browserRun.split('/')))
  await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
})

test('recovers a bounded stale empty manifest lock orphan', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)
  const orphan = path.join(repositoryRoot, '.tmp', 'mvp-evidence-locks', 'mvp-evidence.lock')
  await mkdir(orphan, { recursive: true })
  const staleTime = new Date(Date.now() - 11 * 60 * 1_000)
  await utimes(orphan, staleTime, staleTime)

  const result = await recordEvidence(repositoryRoot, [firefox.runPath])
  assert.deepEqual(result.rows, ['firefox-152.0.6'])
  await lstat(path.join(repositoryRoot, ...result.browserRun.split('/')))
  await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
})

test('quarantines one stale owner without deleting a concurrent recorder lock', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)
  const staleLock = path.join(repositoryRoot, '.tmp', 'mvp-evidence-locks', 'mvp-evidence.lock')
  await mkdir(staleLock, { recursive: true })
  await writeJson(path.join(staleLock, 'owner.json'), {
    schemaVersion: 1,
    pid: 999_999,
    token: 'stale-owner',
    createdAt: new Date(Date.now() - 11 * 60 * 1_000).toISOString(),
  })
  let arrivals = 0
  let release
  const ready = new Promise((resolve) => { release = resolve })
  const rendezvous = async () => {
    arrivals += 1
    if (arrivals === 2) release()
    await ready
  }

  const results = await Promise.allSettled([
    recordEvidence(repositoryRoot, [firefox.runPath], { beforeManifestCommit: rendezvous }),
    recordEvidence(repositoryRoot, [firefox.runPath], { beforeManifestCommit: rendezvous }),
  ])
  assert.equal(results.filter(({ status }) => status === 'fulfilled').length, 1)
  assert.equal(results.filter(({ status }) => status === 'rejected').length, 1)
  const successful = results.find(({ status }) => status === 'fulfilled').value
  await lstat(path.join(repositoryRoot, ...successful.browserRun.split('/')))
  await verifyMvpEvidence(repositoryRoot, { requireComplete: false })
})

test('rejects candidate-plan, exact-row, and post-run freshness drift before durable mutation', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)
  const runPath = path.join(repositoryRoot, ...firefox.runPath.split('/'))
  const validRun = JSON.parse(await readFile(runPath, 'utf8'))
  const manifestPath = path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))
  const initialManifest = await readFile(manifestPath)

  const cases = [
    ['wrong plan ID', (run) => { run.releasePlan.planId = `sha256-${'f'.repeat(64)}` }, /exact browser release plan row|plan ID/],
    ['wrong rank', (run) => { run.releasePlan.row.rank = 'current' }, /exact browser release plan row/],
    ['wrong version', (run) => { run.releasePlan.row.version = '151.0.4' }, /exact browser release plan row/],
    ['missing freshness', (run) => { run.releasePlan.freshnessCheckedAt = null }, /lacks post-run official release freshness/],
  ]
  for (const [label, mutate, expected] of cases) {
    const run = structuredClone(validRun)
    mutate(run)
    await writeJson(runPath, run)
    await assert.rejects(recordEvidence(repositoryRoot, [firefox.runPath]), expected, label)
    assert.deepEqual(await readFile(manifestPath), initialManifest, label)
  }
})

test('fails closed on official catalog advancement and authority outage before durable mutation', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)
  const manifestPath = path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))
  const initialManifest = await readFile(manifestPath)

  const advanced = testBrowserReleasePlan({
    firefoxVersions: Buffer.from(JSON.stringify({
      LATEST_FIREFOX_VERSION: '154.0',
      LAST_RELEASE_DATE: '2026-08-18',
    })),
    firefoxHistory: Buffer.from(JSON.stringify({
      '153.0': '2026-07-21',
      '154.0': '2026-08-18',
    })),
    retrievedAt: '2026-08-18T00:00:00.000Z',
  })
  await assert.rejects(
    recordBrowserReleaseEvidence(repositoryRoot, [firefox.runPath], {
      resolveOfficialPlan: async () => advanced,
    }),
    /official browser matrix advanced/i,
  )
  assert.deepEqual(await readFile(manifestPath), initialManifest)

  await assert.rejects(
    recordBrowserReleaseEvidence(repositoryRoot, [firefox.runPath], {
      resolveOfficialPlan: async () => { throw new Error('network unavailable') },
    }),
    /freshness check failed closed.*network unavailable/i,
  )
  assert.deepEqual(await readFile(manifestPath), initialManifest)
})

test('rechecks official freshness after concurrent work immediately before manifest commit', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)
  const manifestPath = path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))
  const initialManifest = await readFile(manifestPath)
  const advanced = testBrowserReleasePlan({
    firefoxVersions: Buffer.from(JSON.stringify({
      LATEST_FIREFOX_VERSION: '154.0',
      LAST_RELEASE_DATE: '2026-08-18',
    })),
    firefoxHistory: Buffer.from(JSON.stringify({
      '153.0': '2026-07-21',
      '154.0': '2026-08-18',
    })),
    retrievedAt: '2026-08-18T00:00:00.000Z',
  })
  let concurrentWorkFinished = false

  await assert.rejects(
    recordBrowserReleaseEvidence(repositoryRoot, [firefox.runPath], {
      resolveOfficialPlan: async () => concurrentWorkFinished ? advanced : testBrowserReleasePlan(),
      beforeManifestCommit: async () => { concurrentWorkFinished = true },
    }),
    /official browser matrix advanced/i,
  )
  assert.deepEqual(await readFile(manifestPath), initialManifest)
  const recordsRoot = path.join(repositoryRoot, 'tasks', 'release-evidence', 'records')
  await assert.rejects(lstat(recordsRoot), { code: 'ENOENT' })
})

test('removes only the exact promoted run when freshness changes before manifest commit', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)
  const initialManifest = await readFile(path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/')))
  const advanced = testBrowserReleasePlan({
    firefoxVersions: Buffer.from(JSON.stringify({
      LATEST_FIREFOX_VERSION: '154.0',
      LAST_RELEASE_DATE: '2026-08-18',
    })),
    firefoxHistory: Buffer.from(JSON.stringify({
      '153.0': '2026-07-21',
      '154.0': '2026-08-18',
    })),
    retrievedAt: '2026-08-18T00:00:00.000Z',
  })
  let freshnessChecks = 0

  await assert.rejects(recordBrowserReleaseEvidence(repositoryRoot, [firefox.runPath], {
    resolveOfficialPlan: async () => {
      freshnessChecks += 1
      return freshnessChecks >= 4 ? advanced : testBrowserReleasePlan()
    },
  }), /official browser matrix advanced/i)

  assert.deepEqual(
    await readFile(path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))),
    initialManifest,
  )
  const candidateHash = candidate.candidateId.slice('sha256-'.length)
  assert.deepEqual(
    await readdir(path.join(repositoryRoot, 'tasks', 'release-evidence', 'records', 'browser', candidateHash)),
    [],
  )
  assert.deepEqual(
    await readdir(path.join(repositoryRoot, '.tmp', 'browser-evidence-promotion', candidateHash)),
    [],
  )
})
