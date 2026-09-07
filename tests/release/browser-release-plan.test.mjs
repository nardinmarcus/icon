import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  BROWSER_RELEASE_PLAN_RELATIVE_PATH,
  HOST_BROWSER_DETECTION_FORMAT,
  INSTALLED_BROWSER_APP_PATHS,
  OFFICIAL_BROWSER_RELEASE_SOURCES,
  assertBrowserReleaseRunBinding,
  authorizeBrowserReleaseProbe,
  buildOfficialBrowserReleasePlan,
  compareBrowserReleaseMatrices,
  createBrowserReleaseRunBinding,
  detectInstalledBrowsers,
  parseChromeReleaseAuthority,
  parseEdgeReleaseAuthority,
  parseFirefoxReleaseAuthority,
  parseSafariReleaseAuthority,
  readBrowserReleasePlan,
  readBrowserReleasePlanSnapshot,
  resolveOfficialBrowserReleasePlan,
  verifyBrowserReleasePlanFreshness,
  writeBrowserReleasePlan,
} from '../../scripts/browser-release-plan.mjs'

const retrievedAt = '2026-07-22T00:00:00.000Z'

const chromeBody = JSON.stringify({
  versions: [
    { name: 'chrome/platforms/mac/channels/stable/versions/151.0.7922.34', version: '151.0.7922.34' },
    { name: 'chrome/platforms/mac/channels/stable/versions/150.0.7871.182', version: '150.0.7871.182' },
    { name: 'chrome/platforms/mac/channels/stable/versions/150.0.7871.181', version: '150.0.7871.181' },
  ],
})

const chromeTokenChurnBodyA = readFileSync(new URL(
  './fixtures/chrome-version-history-token-a.json',
  import.meta.url,
))
const chromeTokenChurnBodyB = readFileSync(new URL(
  './fixtures/chrome-version-history-token-b.json',
  import.meta.url,
))

const edgeBody = JSON.stringify([
  {
    Product: 'Stable',
    Releases: [
      { Platform: 'MacOS', Architecture: 'universal', ProductVersion: '150.0.4078.83', PublishedTime: '2026-07-17T19:48:00', SeverityLevel: 'None' },
      { Platform: 'MacOS', Architecture: 'universal', ProductVersion: '149.0.4022.98', PublishedTime: '2026-06-26T18:08:00' },
      { Platform: 'Windows', Architecture: 'x64', ProductVersion: '150.0.4078.83', PublishedTime: '2026-07-17T19:48:00' },
    ],
  },
  { Product: 'Beta', Releases: [] },
])

const firefoxVersionsBody = JSON.stringify({
  LATEST_FIREFOX_VERSION: '153.0',
  LAST_RELEASE_DATE: '2026-07-21',
})

const firefoxPrereleaseBodyA = JSON.stringify({
  LATEST_FIREFOX_VERSION: '153.0',
  LAST_RELEASE_DATE: '2026-07-21',
  LATEST_FIREFOX_DEVEL_VERSION: '153.0b13',
  LATEST_FIREFOX_RELEASED_DEVEL_VERSION: '153.0b13',
})

const firefoxPrereleaseBodyB = JSON.stringify({
  LATEST_FIREFOX_VERSION: '153.0',
  LAST_RELEASE_DATE: '2026-07-21',
  LATEST_FIREFOX_DEVEL_VERSION: '154.0b1',
  LATEST_FIREFOX_RELEASED_DEVEL_VERSION: '154.0b1',
})

const firefoxHistoryBody = JSON.stringify({
  '151.0.4': '2026-06-09',
  '152.0': '2026-06-24',
  '152.0.6': '2026-07-14',
  '153.0': '2026-07-21',
})

const safariBody = '<table><thead><tr><th>Name and information link</th><th>Available for</th><th>Release date</th></tr></thead><tbody><tr><td><a href="https://support.apple.com/en-us/127685">Safari 26.5.2</a></td><td>macOS Sonoma and macOS Sequoia</td><td>29 Jun 2026</td></tr><tr><td><a href="https://support.apple.com/en-us/127121">Safari 26.5</a></td><td>macOS Sonoma and macOS Sequoia</td><td>13 May 2026</td></tr><tr><td><a href="https://support.apple.com/en-us/124152">Safari 18.6</a></td><td>macOS Ventura and macOS Sonoma</td><td>30 Jul 2025</td></tr><tr><td><a href="https://support.apple.com/en-us/122719">Safari 18.5</a></td><td>macOS Ventura and macOS Sonoma</td><td>12 May 2025</td></tr></tbody></table>'

function officialInputs(overrides = {}) {
  return {
    chrome: Buffer.from(chromeBody),
    edge: Buffer.from(edgeBody),
    firefoxVersions: Buffer.from(firefoxVersionsBody),
    firefoxHistory: Buffer.from(firefoxHistoryBody),
    safari: Buffer.from(safariBody),
    retrievedAt,
    host: hostInputs(),
    ...overrides,
  }
}

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

const installedVersions = Object.freeze({
  chrome: '151.0.7922.34',
  edge: '150.0.4078.83',
  firefox: '153.0',
  safari: '26.5.2',
})

function hostInputs(versionOverrides = {}) {
  const versions = { ...installedVersions, ...versionOverrides }
  return {
    detection: HOST_BROWSER_DETECTION_FORMAT,
    families: Object.fromEntries(Object.keys(installedVersions).map((family) => [family, {
      path: INSTALLED_BROWSER_APP_PATHS[family],
      version: versions[family] ?? null,
    }])),
  }
}

function historicalV2Plan(plan) {
  const historical = structuredClone(plan)
  historical.identityFormat = 'icon-browser-release-plan/v2'
  const sources = historical.sources.map((source) => {
    if (source.id !== OFFICIAL_BROWSER_RELEASE_SOURCES.chrome.id) {
      return [source.id, source.location, 'raw-sha256/v1', source.sha256]
    }
    const catalog = JSON.parse(Buffer.from(source.bodyBase64, 'base64').toString('utf8'))
    const semanticBytes = Buffer.from(`${JSON.stringify({
      identityFormat: 'icon-chrome-release-catalog/v1',
      versions: catalog.versions.map(({ name, version }) => [name, version]),
    })}\n`)
    return [source.id, source.location, 'icon-chrome-release-catalog/v1', sha256(semanticBytes)]
  })
  historical.planId = sha256(Buffer.from(`${JSON.stringify({
    identityFormat: historical.identityFormat,
    sources,
    matrix: historical.matrix.map(({ family, rank, version }) => [family, rank, version]),
  })}\n`))
  return historical
}

test('strictly derives the official current/previous desktop matrix', () => {
  assert.deepEqual(parseChromeReleaseAuthority(Buffer.from(chromeBody)), [
    { family: 'chrome', rank: 'current', version: '151.0.7922.34' },
    { family: 'chrome', rank: 'previous', version: '150.0.7871.182' },
  ])
  assert.deepEqual(parseEdgeReleaseAuthority(Buffer.from(edgeBody)), [
    { family: 'edge', rank: 'current', version: '150.0.4078.83' },
    { family: 'edge', rank: 'previous', version: '149.0.4022.98' },
  ])
  assert.deepEqual(
    parseFirefoxReleaseAuthority(Buffer.from(firefoxVersionsBody), Buffer.from(firefoxHistoryBody)),
    [
      { family: 'firefox', rank: 'current', version: '153.0' },
      { family: 'firefox', rank: 'previous', version: '152.0.6' },
    ],
  )
  assert.deepEqual(
    parseFirefoxReleaseAuthority(
      Buffer.from(firefoxVersionsBody),
      Buffer.from(JSON.stringify({
        '151.0.4': '2026-06-09',
        '152.0': '2026-06-24',
        '152.0.6': '2026-07-14',
      })),
    ),
    [
      { family: 'firefox', rank: 'current', version: '153.0' },
      { family: 'firefox', rank: 'previous', version: '152.0.6' },
    ],
  )
  assert.deepEqual(parseSafariReleaseAuthority(officialInputs().safari), [
    { family: 'safari', rank: 'current', version: '26.5.2' },
    { family: 'safari', rank: 'previous', version: '18.6' },
  ])
})

test('builds a canonical auditable plan with exact source and matrix identity', () => {
  const first = buildOfficialBrowserReleasePlan(officialInputs())
  const second = buildOfficialBrowserReleasePlan(officialInputs())

  assert.deepEqual(first, second)
  assert.match(first.planId, /^sha256-[0-9a-f]{64}$/)
  assert.deepEqual(first.matrix, [
    { family: 'chrome', rank: 'current', version: '151.0.7922.34' },
    { family: 'chrome', rank: 'previous', version: '150.0.7871.182', status: 'absent-not-installed' },
    { family: 'edge', rank: 'current', version: '150.0.4078.83' },
    { family: 'edge', rank: 'previous', version: '149.0.4022.98', status: 'absent-not-installed' },
    { family: 'firefox', rank: 'current', version: '153.0' },
    { family: 'firefox', rank: 'previous', version: '152.0.6', status: 'absent-not-installed' },
    { family: 'safari', rank: 'current', version: '26.5.2' },
    { family: 'safari', rank: 'previous', version: '18.6', status: 'absent-not-installed' },
  ])
  assert.deepEqual(first.host, {
    detection: 'canonical-applications-info-plist/v1',
    families: {
      chrome: {
        path: '/Applications/Google Chrome.app',
        version: '151.0.7922.34',
        plannedCurrent: '151.0.7922.34',
        plannedPrevious: '150.0.7871.182',
      },
      edge: {
        path: '/Applications/Microsoft Edge.app',
        version: '150.0.4078.83',
        plannedCurrent: '150.0.4078.83',
        plannedPrevious: '149.0.4022.98',
      },
      firefox: {
        path: '/Applications/Firefox.app',
        version: '153.0',
        plannedCurrent: '153.0',
        plannedPrevious: '152.0.6',
      },
      safari: {
        path: '/Applications/Safari.app',
        version: '26.5.2',
        plannedCurrent: '26.5.2',
        plannedPrevious: '18.6',
      },
    },
  })
  assert.equal(first.sources.length, 5)
  assert.ok(first.sources.every((source) => /^sha256-[0-9a-f]{64}$/.test(source.sha256)))
  assert.deepEqual(
    first.sources.map((source) => Buffer.from(source.bodyBase64, 'base64')),
    [
      officialInputs().chrome,
      officialInputs().edge,
      officialInputs().firefoxVersions,
      officialInputs().firefoxHistory,
      officialInputs().safari,
    ],
  )

  const later = buildOfficialBrowserReleasePlan(officialInputs({ retrievedAt: '2026-07-22T01:00:00.000Z' }))
  assert.equal(later.planId, first.planId)
  assert.notEqual(later.retrievedAt, first.retrievedAt)

  const changedHistory = buildOfficialBrowserReleasePlan(officialInputs({
    firefoxHistory: Buffer.from(JSON.stringify({
      '150.0': '2026-05-12',
      '151.0.4': '2026-06-09',
      '152.0': '2026-06-24',
      '152.0.6': '2026-07-14',
      '153.0': '2026-07-21',
    })),
  }))
  assert.notEqual(changedHistory.planId, first.planId)
  assert.deepEqual(changedHistory.matrix, first.matrix)
  assert.equal(changedHistory.host.families.firefox.plannedPrevious, '152.0.6')
})

test('plans host-bound executable current rows and explicitly absent previous rows on a current-only host', () => {
  const plan = buildOfficialBrowserReleasePlan(officialInputs())
  const executableRows = plan.matrix.filter((row) => !row.status).map(({ family, rank, version }) => ({ family, rank, version }))
  const absentRows = plan.matrix.filter((row) => row.status === 'absent-not-installed')

  assert.deepEqual(executableRows, [
    { family: 'chrome', rank: 'current', version: '151.0.7922.34' },
    { family: 'edge', rank: 'current', version: '150.0.4078.83' },
    { family: 'firefox', rank: 'current', version: '153.0' },
    { family: 'safari', rank: 'current', version: '26.5.2' },
  ])
  assert.deepEqual(absentRows.map(({ family, rank, version, status }) => ({ family, rank, version, status })), [
    { family: 'chrome', rank: 'previous', version: '150.0.7871.182', status: 'absent-not-installed' },
    { family: 'edge', rank: 'previous', version: '149.0.4022.98', status: 'absent-not-installed' },
    { family: 'firefox', rank: 'previous', version: '152.0.6', status: 'absent-not-installed' },
    { family: 'safari', rank: 'previous', version: '18.6', status: 'absent-not-installed' },
  ])
  for (const row of absentRows) {
    assert.throws(
      () => createBrowserReleaseRunBinding(plan, row.family, row.version, { preflightCheckedAt: retrievedAt }),
      /is not one exact executable row/,
    )
  }
  for (const row of plan.matrix.filter((entry) => !entry.status)) {
    assert.deepEqual(createBrowserReleaseRunBinding(plan, row.family, row.version, {
      preflightCheckedAt: retrievedAt,
    }).row, row)
  }
})

test('records the host browser as an explicitly absent row when a family has no canonical install', () => {
  const plan = buildOfficialBrowserReleasePlan(officialInputs({ host: hostInputs({ chrome: null }) }))

  assert.deepEqual(plan.matrix[0], {
    family: 'chrome', rank: 'current', version: '151.0.7922.34', status: 'absent-not-installed',
  })
  assert.equal(plan.host.families.chrome.version, null)
  assert.throws(
    () => createBrowserReleaseRunBinding(plan, 'chrome', '151.0.7922.34', { preflightCheckedAt: retrievedAt }),
    /chrome 151\.0\.7922\.34 is not one exact executable row/,
  )
})

test('records the authority-current divergence when the installed host browser trails the official release', () => {
  const plan = buildOfficialBrowserReleasePlan(officialInputs({ host: hostInputs({ chrome: '150.0.7871.181' }) }))

  assert.deepEqual(plan.matrix[0], { family: 'chrome', rank: 'current', version: '150.0.7871.181' })
  assert.equal(plan.host.families.chrome.plannedCurrent, '151.0.7922.34')
  assert.throws(
    () => createBrowserReleaseRunBinding(plan, 'chrome', '151.0.7922.34', { preflightCheckedAt: retrievedAt }),
    /chrome 151\.0\.7922\.34 is not one exact executable row/,
  )
  assert.doesNotThrow(
    () => createBrowserReleaseRunBinding(plan, 'chrome', '150.0.7871.181', { preflightCheckedAt: retrievedAt }),
  )
})

test('detects canonical installed browsers from Info.plist and fails closed', () => {
  const plutil = (versionByFamily, { missingFamilies = [], missingPlutil = false, garbageFamilies = [] } = {}) =>
    (command, args) => {
      assert.equal(command, '/usr/bin/plutil')
      if (missingPlutil) return { error: { code: 'ENOENT' } }
      const family = Object.keys(installedVersions).find((candidate) => args.at(-1).includes(INSTALLED_BROWSER_APP_PATHS[candidate]))
      if (missingFamilies.includes(family)) return { status: 1, stdout: '', stderr: 'Does not exist' }
      if (garbageFamilies.includes(family)) return { status: 0, stdout: '  not-a-version\n', stderr: '' }
      return { status: 0, stdout: `${versionByFamily[family]}\n`, stderr: '' }
    }

  const detected = detectInstalledBrowsers({ execute: plutil(installedVersions) })
  assert.deepEqual(detected, {
    detection: 'canonical-applications-info-plist/v1',
    families: Object.fromEntries(Object.keys(installedVersions).map((family) => [
      family,
      { path: INSTALLED_BROWSER_APP_PATHS[family], version: installedVersions[family] },
    ])),
  })

  const partial = detectInstalledBrowsers({
    execute: plutil(installedVersions, { missingFamilies: ['firefox'] }),
  })
  assert.equal(partial.families.firefox.version, null)
  assert.equal(partial.families.chrome.version, installedVersions.chrome)

  assert.throws(
    () => detectInstalledBrowsers({ execute: plutil(installedVersions, { missingPlutil: true }) }),
    /requires macOS plutil/,
  )
  assert.throws(
    () => detectInstalledBrowsers({ execute: plutil(installedVersions, { garbageFamilies: ['safari'] }) }),
    /Invalid browser release version/,
  )
})

test('fails freshness closed when the installed host browser changes between plan writes', async (context) => {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-browser-host-churn-'))
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const stored = buildOfficialBrowserReleasePlan(officialInputs())
  await writeBrowserReleasePlan(repositoryRoot, stored)
  const updated = buildOfficialBrowserReleasePlan(officialInputs({
    host: hostInputs({ chrome: '152.0.8000.1' }),
    retrievedAt: '2026-07-22T00:05:00.000Z',
  }))

  await assert.rejects(
    verifyBrowserReleasePlanFreshness(repositoryRoot, { resolveOfficialPlan: async () => updated }),
    /official browser matrix advanced.*chrome current 152\.0\.8000\.1/i,
  )
})

test('keeps semantic plan identity stable across exact Chrome opaque-token churn while retaining each raw snapshot', () => {
  const first = buildOfficialBrowserReleasePlan(officialInputs({ chrome: chromeTokenChurnBodyA }))
  const second = buildOfficialBrowserReleasePlan(officialInputs({ chrome: chromeTokenChurnBodyB }))
  const firstChrome = first.sources[0]
  const secondChrome = second.sources[0]
  const firstPayload = JSON.parse(chromeTokenChurnBodyA.toString('utf8'))
  const secondPayload = JSON.parse(chromeTokenChurnBodyB.toString('utf8'))

  assert.equal(firstPayload.nextPageToken, '468482685')
  assert.equal(secondPayload.nextPageToken, '1106669117')
  assert.deepEqual(firstPayload.versions, secondPayload.versions)
  assert.deepEqual(parseChromeReleaseAuthority(chromeTokenChurnBodyA), parseChromeReleaseAuthority(chromeTokenChurnBodyB))
  assert.equal(firstChrome.sha256, 'sha256-788f0a88b45b38941261763954573e0d60eff1eb1915195a4c59f52dd32bc075')
  assert.equal(secondChrome.sha256, 'sha256-2db2bbda0613a54ce42e3776eef48f385bfa70b768d5087163aeb57deac6c400')
  assert.notEqual(firstChrome.bodyBase64, secondChrome.bodyBase64)
  assert.equal(firstChrome.bytes, 24929)
  assert.equal(secondChrome.bytes, 24930)
  assert.deepEqual(Buffer.from(firstChrome.bodyBase64, 'base64'), chromeTokenChurnBodyA)
  assert.deepEqual(Buffer.from(secondChrome.bodyBase64, 'base64'), chromeTokenChurnBodyB)
  assert.equal(first.planId, second.planId)
  assert.equal(first.identityFormat, 'icon-browser-release-plan/v4')
})

test('keeps semantic plan identity stable across Firefox prerelease-only churn while retaining each raw snapshot', () => {
  const first = buildOfficialBrowserReleasePlan(officialInputs({
    firefoxVersions: Buffer.from(firefoxPrereleaseBodyA),
  }))
  const second = buildOfficialBrowserReleasePlan(officialInputs({
    firefoxVersions: Buffer.from(firefoxPrereleaseBodyB),
  }))
  const firstFirefox = first.sources[2]
  const secondFirefox = second.sources[2]

  assert.deepEqual(first.matrix, second.matrix)
  assert.notEqual(firstFirefox.sha256, secondFirefox.sha256)
  assert.notEqual(firstFirefox.bodyBase64, secondFirefox.bodyBase64)
  assert.deepEqual(Buffer.from(firstFirefox.bodyBase64, 'base64'), Buffer.from(firefoxPrereleaseBodyA))
  assert.deepEqual(Buffer.from(secondFirefox.bodyBase64, 'base64'), Buffer.from(firefoxPrereleaseBodyB))
  assert.equal(first.planId, second.planId)
  assert.equal(first.identityFormat, 'icon-browser-release-plan/v4')
})

test('treats Firefox prerelease-only churn as fresh against the stored semantic plan', async (context) => {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-browser-firefox-prerelease-freshness-'))
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const stored = buildOfficialBrowserReleasePlan(officialInputs({
    firefoxVersions: Buffer.from(firefoxPrereleaseBodyA),
  }))
  const official = buildOfficialBrowserReleasePlan(officialInputs({
    firefoxVersions: Buffer.from(firefoxPrereleaseBodyB),
    retrievedAt: '2026-07-22T00:05:00.000Z',
  }))
  await writeBrowserReleasePlan(repositoryRoot, stored)

  const result = await verifyBrowserReleasePlanFreshness(repositoryRoot, {
    resolveOfficialPlan: async () => official,
  })

  assert.equal(result.plan.planId, result.official.planId)
  assert.notEqual(result.plan.sources[2].sha256, result.official.sources[2].sha256)
})

test('rotates Firefox product-details semantic identity when a stable-selection field changes', () => {
  const first = buildOfficialBrowserReleasePlan(officialInputs({
    firefoxVersions: Buffer.from(firefoxPrereleaseBodyA),
  }))
  const changedVersion = buildOfficialBrowserReleasePlan(officialInputs({
    firefoxVersions: Buffer.from(firefoxPrereleaseBodyA.replace('153.0', '153.0.1')),
  }))
  const changedDate = buildOfficialBrowserReleasePlan(officialInputs({
    firefoxVersions: Buffer.from(firefoxPrereleaseBodyA.replace('2026-07-21', '2026-07-22')),
  }))

  assert.deepEqual(changedVersion.matrix, first.matrix)
  assert.equal(changedVersion.host.families.firefox.plannedCurrent, '153.0.1')
  assert.notEqual(changedVersion.planId, first.planId)
  assert.deepEqual(changedDate.matrix, first.matrix)
  assert.notEqual(changedDate.planId, first.planId)
})

test('rejects stable Firefox semantic tampering and does not reinterpret historical v2 plans', () => {
  const plan = buildOfficialBrowserReleasePlan(officialInputs({
    firefoxVersions: Buffer.from(firefoxPrereleaseBodyA),
  }))
  const changedBody = Buffer.from(firefoxPrereleaseBodyA.replace('2026-07-21', '2026-07-22'))
  plan.sources[2] = {
    ...plan.sources[2],
    bytes: changedBody.byteLength,
    sha256: `sha256-${createHash('sha256').update(changedBody).digest('hex')}`,
    bodyBase64: changedBody.toString('base64'),
  }

  assert.throws(
    () => createBrowserReleaseRunBinding(plan, 'firefox', '153.0', {
      preflightCheckedAt: retrievedAt,
    }),
    /plan ID does not match its canonical sources and matrix/,
  )

  const historicalV2 = historicalV2Plan(buildOfficialBrowserReleasePlan(officialInputs()))
  assert.equal(historicalV2.planId, 'sha256-79004ad383d75d89cba84d71b886d365415b63d8260352839fb49fd5d22e71cf')
  assert.throws(
    () => createBrowserReleaseRunBinding(historicalV2, 'firefox', '153.0', {
      preflightCheckedAt: retrievedAt,
    }),
    /plan metadata is invalid/,
  )
})

test('treats exact Chrome opaque-token churn as fresh against the stored semantic plan', async (context) => {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-browser-token-freshness-'))
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const stored = buildOfficialBrowserReleasePlan(officialInputs({ chrome: chromeTokenChurnBodyA }))
  const official = buildOfficialBrowserReleasePlan(officialInputs({
    chrome: chromeTokenChurnBodyB,
    retrievedAt: '2026-07-22T00:05:00.000Z',
  }))
  await writeBrowserReleasePlan(repositoryRoot, stored)

  const result = await verifyBrowserReleasePlanFreshness(repositoryRoot, {
    resolveOfficialPlan: async () => official,
  })

  assert.equal(result.plan.planId, result.official.planId)
  assert.notEqual(result.plan.sources[0].sha256, result.official.sources[0].sha256)
})

test('rotates semantic plan identity for a real Chrome catalog-entry change outside the derived matrix', () => {
  const first = buildOfficialBrowserReleasePlan(officialInputs({ chrome: chromeTokenChurnBodyA }))
  const changedBody = Buffer.from(chromeTokenChurnBodyB.toString('utf8')
    .replaceAll('150.0.7871.181', '150.0.7871.180'))
  const changed = buildOfficialBrowserReleasePlan(officialInputs({ chrome: changedBody }))

  assert.deepEqual(changed.matrix, first.matrix)
  assert.notEqual(changed.planId, first.planId)
})

test('fails freshness closed when the derived Chrome current and previous matrix advances', async (context) => {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-browser-chrome-advance-'))
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const stored = buildOfficialBrowserReleasePlan(officialInputs({ chrome: chromeTokenChurnBodyA }))
  const advancedBody = Buffer.from(chromeTokenChurnBodyB.toString('utf8')
    .replaceAll('151.0.7922.34', '152.0.8000.1'))
  const advanced = buildOfficialBrowserReleasePlan(officialInputs({ chrome: advancedBody }))
  await writeBrowserReleasePlan(repositoryRoot, stored)

  assert.notEqual(advanced.planId, stored.planId)
  await assert.rejects(
    verifyBrowserReleasePlanFreshness(repositoryRoot, { resolveOfficialPlan: async () => advanced }),
    /Official browser release snapshot changed; expected/,
  )
  assert.deepEqual(advanced.matrix, stored.matrix)
  assert.equal(advanced.host.families.chrome.plannedCurrent, '152.0.8000.1')
  assert.equal(stored.host.families.chrome.plannedCurrent, '151.0.7922.34')
})

test('rejects a validly rehashed Chrome catalog tamper that retains a stale semantic plan ID', () => {
  const plan = buildOfficialBrowserReleasePlan(officialInputs({ chrome: chromeTokenChurnBodyA }))
  const changedBody = Buffer.from(chromeTokenChurnBodyA.toString('utf8')
    .replaceAll('150.0.7871.181', '150.0.7871.180'))
  plan.sources[0] = {
    ...plan.sources[0],
    bytes: changedBody.byteLength,
    sha256: `sha256-${createHash('sha256').update(changedBody).digest('hex')}`,
    bodyBase64: changedBody.toString('base64'),
  }

  assert.throws(
    () => createBrowserReleaseRunBinding(plan, 'chrome', '151.0.7922.34', {
      preflightCheckedAt: retrievedAt,
    }),
    /plan ID does not match its canonical sources and matrix/,
  )
})

test('fails before invocation when the official matrix has advanced', () => {
  const current = buildOfficialBrowserReleasePlan(officialInputs())
  const stale = structuredClone(current)
  stale.matrix = stale.matrix.map((row) => row.family === 'firefox'
    ? row.rank === 'current'
      ? { ...row, version: '152.0.6' }
      : { ...row, version: '151.0.4' }
    : row)
  let invoked = false

  assert.throws(() => {
    compareBrowserReleaseMatrices(stale.matrix, current.matrix)
    invoked = true
  }, /official browser matrix advanced.*firefox current 153\.0.*firefox previous 152\.0\.6/i)
  assert.equal(invoked, false)
})

test('fails closed on incomplete, duplicate, extra, and malformed authority', () => {
  assert.throws(
    () => parseChromeReleaseAuthority(Buffer.from(JSON.stringify({ versions: [{ name: 'wrong', version: '151.0' }] }))),
    /Chrome authority/,
  )
  for (const [authority, expected] of [
    [{ versions: 'not-an-array' }, /stable macOS releases/],
    [{ versions: [
      { name: 'chrome/platforms/mac/channels/stable/versions/151.0.1.1', version: '151.0.1.1' },
    ] }, /stable macOS releases/],
    [{ versions: [
      { name: 'chrome/platforms/mac/channels/stable/versions/151.0.1.1', version: '151.0.1.1' },
      { name: 'chrome/platforms/mac/channels/stable/versions/151.0.1.1', version: '151.0.1.1' },
    ] }, /duplicate release versions/],
    [{ versions: [
      { name: 'chrome/platforms/mac/channels/stable/versions/151.0.1.2', version: '151.0.1.2' },
      { name: 'chrome/platforms/mac/channels/stable/versions/151.0.1.1', version: '151.0.1.1' },
    ] }, /two distinct stable release majors/],
    [{ versions: [
      { name: 'chrome/platforms/mac/channels/stable/versions/151.0.1.1', version: '151.0.1.1', extra: true },
      { name: 'chrome/platforms/mac/channels/stable/versions/150.0.1.1', version: '150.0.1.1' },
    ] }, /unexpected or missing fields/],
    [{ versions: [
      { name: 'chrome/platforms/win/channels/stable/versions/151.0.1.1', version: '151.0.1.1' },
      { name: 'chrome/platforms/mac/channels/stable/versions/150.0.1.1', version: '150.0.1.1' },
    ] }, /release identity is invalid/],
    [{ versions: [
      { name: 'chrome/platforms/mac/channels/stable/versions/151.0.1.1', version: '151.0.1.1' },
      { name: 'chrome/platforms/mac/channels/stable/versions/150.0.1.1', version: '150.0.1.1' },
    ], extra: true }, /unexpected or missing fields/],
    [{ versions: [
      { name: 'chrome/platforms/mac/channels/stable/versions/151.0.1.1', version: '151.0.1.1' },
      { name: 'chrome/platforms/mac/channels/stable/versions/150.0.1.1', version: '150.0.1.1' },
    ], nextPageToken: '' }, /non-empty opaque string/],
    [{ versions: [
      { name: 'chrome/platforms/mac/channels/stable/versions/151.0.1.1', version: '151.0.1.1' },
      { name: 'chrome/platforms/mac/channels/stable/versions/150.0.1.1', version: '150.0.1.1' },
    ], nextPageToken: 123 }, /non-empty opaque string/],
  ]) {
    assert.throws(() => parseChromeReleaseAuthority(Buffer.from(JSON.stringify(authority))), expected)
  }
  assert.throws(
    () => parseEdgeReleaseAuthority(Buffer.from(JSON.stringify([{ Product: 'Stable', Releases: [] }]))),
    /two distinct stable Edge releases/,
  )
  assert.throws(
    () => parseEdgeReleaseAuthority(Buffer.from(JSON.stringify([{
      Product: 'Stable',
      Releases: [
        { Platform: 'MacOS', Architecture: 'universal', ProductVersion: '150.0.1.1', PublishedTime: '2026-07-17', Unknown: true },
        { Platform: 'MacOS', Architecture: 'universal', ProductVersion: '149.0.1.1', PublishedTime: '2026-06-17' },
      ],
    }]))),
    /unexpected or missing fields/,
  )
  assert.throws(
    () => parseFirefoxReleaseAuthority(
      Buffer.from(JSON.stringify({ LATEST_FIREFOX_VERSION: '153.0', EXTRA: true })),
      Buffer.from(firefoxHistoryBody),
    ),
    /Firefox versions authority has unexpected or missing fields/,
  )
  assert.throws(() => parseSafariReleaseAuthority(Buffer.from('Safari unknown')), /Safari authority/)
  assert.throws(
    () => parseSafariReleaseAuthority(Buffer.from(safariBody
      .replace('Safari 18.6', 'Safari 26.4')
      .replace('Safari 18.5', 'Safari 26.3'))),
    /two distinct stable release majors/,
  )
  assert.throws(
    () => parseSafariReleaseAuthority(Buffer.from(safariBody.replace('Safari 18.5', 'Safari 18.6'))),
    /duplicate release versions/,
  )
  assert.throws(
    () => parseSafariReleaseAuthority(Buffer.from(safariBody.replace('Safari 18.5', 'Safari Beta 18.5'))),
    /non-stable or malformed Safari release/,
  )
  assert.throws(
    () => parseSafariReleaseAuthority(Buffer.from(safariBody.replace('https://support.apple.com/en-us/124152', 'https://example.com/safari'))),
    /official credential-free Apple URL/,
  )

  const corruptedSnapshot = buildOfficialBrowserReleasePlan(officialInputs())
  corruptedSnapshot.sources[0].bodyBase64 = Buffer.from('different').toString('base64')
  assert.throws(
    () => createBrowserReleaseRunBinding(corruptedSnapshot, 'chrome', '151.0.7922.34', {
      preflightCheckedAt: retrievedAt,
    }),
    /source identity is invalid/,
  )

  const plan = buildOfficialBrowserReleasePlan(officialInputs())
  assert.throws(
    () => compareBrowserReleaseMatrices(plan.matrix, [...plan.matrix, { family: 'opera', rank: 'current', version: '1.0' }]),
    /official browser matrix advanced/,
  )
})

test('persists and rereads one exact regular-file plan atomically', async (context) => {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-browser-plan-'))
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const plan = buildOfficialBrowserReleasePlan(officialInputs())

  await writeBrowserReleasePlan(repositoryRoot, plan)
  assert.deepEqual(await readBrowserReleasePlan(repositoryRoot), plan)
  const snapshot = await readBrowserReleasePlanSnapshot(repositoryRoot)
  assert.deepEqual(snapshot.plan, plan)
  assert.equal(snapshot.byteLength, snapshot.bytes.byteLength)
  assert.equal(snapshot.sha256, `sha256-${createHash('sha256').update(snapshot.bytes).digest('hex')}`)
  assert.deepEqual(
    JSON.parse(await readFile(path.join(repositoryRoot, ...BROWSER_RELEASE_PLAN_RELATIVE_PATH.split('/')), 'utf8')),
    plan,
  )
})

test('uses unique atomic temporaries for concurrent valid plan writers', async (context) => {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-browser-plan-concurrent-'))
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const first = buildOfficialBrowserReleasePlan(officialInputs())
  const second = buildOfficialBrowserReleasePlan(officialInputs({ retrievedAt: '2026-07-22T01:00:00.000Z' }))

  await Promise.all([
    writeBrowserReleasePlan(repositoryRoot, first),
    writeBrowserReleasePlan(repositoryRoot, second),
  ])
  const stored = await readBrowserReleasePlan(repositoryRoot)
  assert.ok([first.retrievedAt, second.retrievedAt].includes(stored.retrievedAt))
  assert.deepEqual(
    (await readdir(path.join(repositoryRoot, 'tasks', 'release-evidence'))).filter((name) => name.startsWith('.')),
    [],
  )
})

test('rejects a stored plan reached through a symlinked repository parent', async (context) => {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-browser-plan-parent-link-'))
  const outsideRoot = await mkdtemp(path.join(tmpdir(), 'icon-browser-plan-outside-'))
  context.after(() => Promise.all([
    rm(repositoryRoot, { recursive: true, force: true }),
    rm(outsideRoot, { recursive: true, force: true }),
  ]))
  await writeBrowserReleasePlan(outsideRoot, buildOfficialBrowserReleasePlan(officialInputs()))
  await symlink(path.join(outsideRoot, 'tasks'), path.join(repositoryRoot, 'tasks'))

  await assert.rejects(readBrowserReleasePlanSnapshot(repositoryRoot), /tasks must be a real directory/)
})

test('resolves all credential-free official authorities and fails closed on transport errors', async () => {
  const bodies = new Map([
    [OFFICIAL_BROWSER_RELEASE_SOURCES.chrome.location, Buffer.from(chromeBody)],
    [OFFICIAL_BROWSER_RELEASE_SOURCES.edge.location, Buffer.from(edgeBody)],
    [OFFICIAL_BROWSER_RELEASE_SOURCES.firefoxVersions.location, Buffer.from(firefoxVersionsBody)],
    [OFFICIAL_BROWSER_RELEASE_SOURCES.firefoxHistory.location, Buffer.from(firefoxHistoryBody)],
    [OFFICIAL_BROWSER_RELEASE_SOURCES.safari.location, Buffer.from(safariBody)],
  ])
  const requested = []
  const plan = await resolveOfficialBrowserReleasePlan({
    retrievedAt,
    detectInstalled: () => hostInputs(),
    fetchImpl: async (url, options) => {
      requested.push({ url, options })
      const bytes = bodies.get(url)
      return { ok: true, status: 200, arrayBuffer: async () => bytes }
    },
  })
  assert.deepEqual(plan, buildOfficialBrowserReleasePlan(officialInputs()))
  assert.deepEqual(requested.map(({ url }) => url), [...bodies.keys()])
  assert.ok(requested.every(({ url, options }) => (
    options.headers.accept === (url === OFFICIAL_BROWSER_RELEASE_SOURCES.safari.location ? 'text/html' : 'application/json')
    && options.redirect === 'error'
  )))

  await assert.rejects(
    resolveOfficialBrowserReleasePlan({ fetchImpl: async () => { throw new Error('offline') } }),
    /official browser authority request failed/,
  )
  await assert.rejects(
    resolveOfficialBrowserReleasePlan({
      fetchImpl: async () => ({ ok: false, status: 503, arrayBuffer: async () => new ArrayBuffer(0) }),
    }),
    /non-200 response/,
  )
})

test('uses only a strict credential-free macOS HTTPS proxy for the default curl transport', async () => {
  const bodies = new Map([
    [OFFICIAL_BROWSER_RELEASE_SOURCES.chrome.location, Buffer.from(chromeBody)],
    [OFFICIAL_BROWSER_RELEASE_SOURCES.edge.location, Buffer.from(edgeBody)],
    [OFFICIAL_BROWSER_RELEASE_SOURCES.firefoxVersions.location, Buffer.from(firefoxVersionsBody)],
    [OFFICIAL_BROWSER_RELEASE_SOURCES.firefoxHistory.location, Buffer.from(firefoxHistoryBody)],
    [OFFICIAL_BROWSER_RELEASE_SOURCES.safari.location, Buffer.from(safariBody)],
  ])
  const curlCalls = []
  const execute = (command, args, options) => {
    if (command === '/usr/sbin/scutil') {
      return {
        status: 0,
        stdout: '<dictionary> {\n  HTTPSEnable : 1\n  HTTPSPort : 1082\n  HTTPSProxy : 127.0.0.1\n}\n',
        stderr: '',
      }
    }
    if (command === '/usr/bin/curl') {
      curlCalls.push({ args, options })
      return { status: 0, stdout: bodies.get(args.at(-1)), stderr: Buffer.alloc(0) }
    }
    throw new Error(`Unexpected command ${command}`)
  }
  const plan = await resolveOfficialBrowserReleasePlan({ execute, detectInstalled: () => hostInputs(), retrievedAt })
  assert.deepEqual(plan, buildOfficialBrowserReleasePlan(officialInputs()))
  assert.equal(curlCalls.length, 5)
  assert.ok(curlCalls.every(({ args, options }) => {
    const proxyIndex = args.indexOf('--proxy')
    const noProxyIndex = args.indexOf('--noproxy')
    return args[0] === '--disable'
      && proxyIndex >= 0
      && args[proxyIndex + 1] === 'http://127.0.0.1:1082'
      && noProxyIndex >= 0
      && args[noProxyIndex + 1] === ''
      && !args.some((argument) => /@/.test(argument))
      && ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy']
        .every((name) => !Object.hasOwn(options.env, name))
  }))

  await assert.rejects(
    resolveOfficialBrowserReleasePlan({
      execute(command) {
        if (command === '/usr/sbin/scutil') {
          return {
            status: 0,
            stdout: '<dictionary> {\n HTTPSEnable : 1\n HTTPSProxy : user@example.test\n HTTPSPort : 443\n}\n',
          }
        }
        throw new Error('transport must not start')
      },
    }),
    /proxy authority is incomplete or unsafe/,
  )
})

test('revalidates the same stored plan and exact run row at preflight and postflight', async (context) => {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-browser-freshness-'))
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const plan = buildOfficialBrowserReleasePlan(officialInputs())
  await writeBrowserReleasePlan(repositoryRoot, plan)

  const fresh = buildOfficialBrowserReleasePlan(officialInputs({ retrievedAt: '2026-07-22T00:05:00.000Z' }))
  assert.equal((await verifyBrowserReleasePlanFreshness(repositoryRoot, {
    resolveOfficialPlan: async () => fresh,
  })).plan.planId, plan.planId)

  const binding = createBrowserReleaseRunBinding(plan, 'firefox', '153.0', {
    preflightCheckedAt: '2026-07-22T00:01:00.000Z',
    freshnessCheckedAt: '2026-07-22T00:02:00.000Z',
  })
  assert.deepEqual(assertBrowserReleaseRunBinding(binding, plan, 'firefox', '153.0'), {
    family: 'firefox', rank: 'current', version: '153.0',
  })
  assert.throws(
    () => assertBrowserReleaseRunBinding({ ...binding, freshnessCheckedAt: null }, plan, 'firefox', '153.0'),
    /lacks post-run official release freshness/,
  )

  const advanced = buildOfficialBrowserReleasePlan(officialInputs({
    firefoxVersions: Buffer.from(JSON.stringify({
      LATEST_FIREFOX_VERSION: '154.0',
      LAST_RELEASE_DATE: '2026-08-18',
    })),
    firefoxHistory: Buffer.from(JSON.stringify({
      '153.0': '2026-07-21',
      '154.0': '2026-08-18',
    })),
  }))
  await assert.rejects(
    verifyBrowserReleasePlanFreshness(repositoryRoot, { resolveOfficialPlan: async () => advanced }),
    /official browser matrix advanced/i,
  )
  await assert.rejects(
    verifyBrowserReleasePlanFreshness(repositoryRoot, {
      resolveOfficialPlan: async () => { throw new Error('network unavailable') },
    }),
    /freshness check failed closed.*network unavailable/i,
  )
})

test('records running then failed and never reaches execution when the official matrix advances', async (context) => {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-browser-authorization-'))
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const current = buildOfficialBrowserReleasePlan(officialInputs())
  const stale = buildOfficialBrowserReleasePlan(officialInputs({
    firefoxVersions: Buffer.from(JSON.stringify({
      LATEST_FIREFOX_VERSION: '152.0.6',
      LAST_RELEASE_DATE: '2026-07-14',
    })),
    firefoxHistory: Buffer.from(JSON.stringify({
      '151.0.4': '2026-06-09',
      '152.0.6': '2026-07-14',
    })),
  }))
  await writeBrowserReleasePlan(repositoryRoot, stale)
  const events = []
  let browserExecutionStarted = false

  await assert.rejects(async () => {
    await authorizeBrowserReleaseProbe({
      candidateId: `sha256-${'a'.repeat(64)}`,
      family: 'firefox',
      plannedVersion: '152.0.6',
      verifyCandidate: async () => ({
        candidateId: `sha256-${'a'.repeat(64)}`,
        browserReleasePlan: { planId: stale.planId },
      }),
      verifyFreshness: () => verifyBrowserReleasePlanFreshness(repositoryRoot, {
        resolveOfficialPlan: async () => current,
      }),
      writeRunning: async (binding) => { events.push({ status: 'running', binding }) },
      writeFailed: async (error) => { events.push({ status: 'failed', message: error.message }) },
      probeVersion: async () => {
        browserExecutionStarted = true
        return { version: '152.0.6' }
      },
      checkedAt: () => retrievedAt,
    })
  }, /official browser matrix advanced/i)

  assert.equal(browserExecutionStarted, false)
  assert.deepEqual(events.map(({ status }) => status), ['running', 'failed'])
  assert.equal(events[0].binding, null)
  assert.match(events[1].message, /firefox previous 151\.0\.4.*firefox previous 152\.0\.6/i)
})

test('blocks both Chromium and W3C executable probes behind fresh candidate authorization', async (context) => {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), 'icon-browser-probe-authorization-'))
  context.after(() => rm(repositoryRoot, { recursive: true, force: true }))
  const current = buildOfficialBrowserReleasePlan(officialInputs())
  const stale = buildOfficialBrowserReleasePlan(officialInputs({
    firefoxVersions: Buffer.from(JSON.stringify({
      LATEST_FIREFOX_VERSION: '152.0.6',
      LAST_RELEASE_DATE: '2026-07-14',
    })),
    firefoxHistory: Buffer.from(JSON.stringify({
      '151.0.4': '2026-06-09',
      '152.0.6': '2026-07-14',
    })),
  }))
  await writeBrowserReleasePlan(repositoryRoot, stale)

  for (const [family, plannedVersion] of [['chrome', '151.0.7922.34'], ['firefox', '152.0.6']]) {
    let executableCalls = 0
    await assert.rejects(authorizeBrowserReleaseProbe({
      candidateId: `sha256-${'a'.repeat(64)}`,
      family,
      plannedVersion,
      verifyCandidate: async () => ({
        candidateId: `sha256-${'a'.repeat(64)}`,
        browserReleasePlan: { planId: stale.planId },
      }),
      verifyFreshness: () => verifyBrowserReleasePlanFreshness(repositoryRoot, {
        resolveOfficialPlan: async () => current,
      }),
      writeRunning: async () => {},
      writeFailed: async () => {},
      probeVersion: async () => {
        executableCalls += 1
        return { version: plannedVersion }
      },
    }), /official browser matrix advanced/i)
    assert.equal(executableCalls, 0, family)
  }
})
