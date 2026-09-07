import { buildOfficialBrowserReleasePlan, INSTALLED_BROWSER_APP_PATHS, writeBrowserReleasePlan } from '../../scripts/browser-release-plan.mjs'

const retrievedAt = '2026-07-22T00:00:00.000Z'

export const TEST_HOST_BROWSER_VERSIONS = Object.freeze({
  chrome: '150.0.1.2',
  edge: '150.0.4078.83',
  firefox: '153.0',
  safari: '26.5.2',
})

export function testHostBrowserState(overrides = {}) {
  const versions = { ...TEST_HOST_BROWSER_VERSIONS, ...overrides }
  return {
    detection: 'canonical-applications-info-plist/v1',
    families: Object.fromEntries(Object.entries(TEST_HOST_BROWSER_VERSIONS).map(([family]) => [family, {
      path: INSTALLED_BROWSER_APP_PATHS[family],
      version: versions[family] ?? null,
    }])),
  }
}

export const TEST_BROWSER_RELEASE_INPUTS = Object.freeze({
  chrome: Buffer.from(JSON.stringify({
    versions: [
      { name: 'chrome/platforms/mac/channels/stable/versions/150.0.1.2', version: '150.0.1.2' },
      { name: 'chrome/platforms/mac/channels/stable/versions/149.0.1.1', version: '149.0.1.1' },
    ],
  })),
  edge: Buffer.from(JSON.stringify([{
    Product: 'Stable',
    Releases: [
      { Platform: 'MacOS', Architecture: 'universal', ProductVersion: '150.0.4078.83', PublishedTime: '2026-07-17T19:48:00Z' },
      { Platform: 'MacOS', Architecture: 'universal', ProductVersion: '149.0.4022.98', PublishedTime: '2026-06-26T18:08:00Z' },
    ],
  }])),
  firefoxVersions: Buffer.from(JSON.stringify({
    LATEST_FIREFOX_VERSION: '153.0',
    LAST_RELEASE_DATE: '2026-07-21',
  })),
  firefoxHistory: Buffer.from(JSON.stringify({
    '152.0.6': '2026-07-14',
    '153.0': '2026-07-21',
  })),
  safari: Buffer.from('<table><thead><tr><th>Name and information link</th><th>Available for</th><th>Release date</th></tr></thead><tbody><tr><td><a href="https://support.apple.com/en-us/127685">Safari 26.5.2</a></td><td>macOS Sonoma and macOS Sequoia</td><td>29 Jun 2026</td></tr><tr><td><a href="https://support.apple.com/en-us/127121">Safari 26.5</a></td><td>macOS Sonoma and macOS Sequoia</td><td>13 May 2026</td></tr><tr><td><a href="https://support.apple.com/en-us/124152">Safari 18.6</a></td><td>macOS Ventura and macOS Sonoma</td><td>30 Jul 2025</td></tr></tbody></table>'),
  retrievedAt,
})

export function testBrowserReleasePlan(overrides = {}) {
  return buildOfficialBrowserReleasePlan({
    ...TEST_BROWSER_RELEASE_INPUTS,
    host: testHostBrowserState(),
    ...overrides,
  })
}

export async function writeTestBrowserReleasePlan(repositoryRoot, overrides = {}) {
  return writeBrowserReleasePlan(repositoryRoot, testBrowserReleasePlan(overrides))
}

export async function resolveTestBrowserReleasePlan() {
  return testBrowserReleasePlan({ retrievedAt: '2026-07-22T00:05:00.000Z' })
}
