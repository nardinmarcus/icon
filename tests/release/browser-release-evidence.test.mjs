import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { recordBrowserReleaseEvidence } from '../../scripts/record-browser-release-evidence.mjs'
import { writeReleaseCandidate } from '../../scripts/release-candidate.mjs'
import {
  MVP_EVIDENCE_RELATIVE_PATH,
  MVP_REQUIREMENTS,
  verifyMvpEvidence,
} from '../../scripts/verify-mvp-evidence.mjs'

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

async function writeBytes(filePath, bytes) {
  await mkdir(path.dirname(filePath), { recursive: true })
  await writeFile(filePath, bytes)
}

async function writeJson(filePath, value) {
  await writeBytes(filePath, Buffer.from(`${JSON.stringify(value, null, 2)}\n`))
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
  await writeBytes(path.join(repositoryRoot, 'PLAN.md'), Buffer.from([
    '### 17.1 公共 MVP',
    '',
    ...MVP_REQUIREMENTS.map((requirement) => `- [ ] ${requirement.planText}`),
    '',
    '### 17.2 后续里程碑',
    '',
  ].join('\n')))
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
      projectSaveOpen: { schemaVersion: 8 },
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

test('persists validated browser rows as partial candidate-bound evidence', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const chrome = await writeChromiumRun(repositoryRoot, candidate.candidateId)
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)

  const result = await recordBrowserReleaseEvidence(repositoryRoot, [chrome.runPath, firefox.runPath])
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

test('rejects changed report bytes before mutating the manifest', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const chrome = await writeChromiumRun(repositoryRoot, candidate.candidateId)
  const manifestPath = path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))
  const before = await readFile(manifestPath)
  await writeBytes(path.join(repositoryRoot, ...chrome.reportPath.split('/')), Buffer.from('{}'))

  await assert.rejects(
    recordBrowserReleaseEvidence(repositoryRoot, [chrome.runPath]),
    /report hash differs/,
  )
  assert.deepEqual(await readFile(manifestPath), before)
})

test('does not overwrite a concurrently changed manifest', async (context) => {
  const { repositoryRoot, candidate } = await createRepository()
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const firefox = await writeWebDriverRun(repositoryRoot, candidate.candidateId)
  const manifestPath = path.join(repositoryRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))

  await assert.rejects(recordBrowserReleaseEvidence(repositoryRoot, [firefox.runPath], {
    beforeManifestCommit: async () => {
      const current = await readFile(manifestPath, 'utf8')
      await writeFile(manifestPath, `${current}\n`)
    },
  }), /manifest changed/)
  assert.match(await readFile(manifestPath, 'utf8'), /\n\n$/)
})
