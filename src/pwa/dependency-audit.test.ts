import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, test } from 'vitest'

type PackageRecord = {
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  version?: string
}

type FileListRuntime = {
  exclude(...items: string[]): FileListRuntime
  toArray(): string[]
}

const { FileList } = createRequire(import.meta.url)('filelist') as {
  FileList: new (...items: string[]) => FileListRuntime
}

const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as PackageRecord & {
  devDependencies: Record<string, string>
  overrides: Record<string, string | Record<string, string>>
}
const lockfile = JSON.parse(readFileSync('package-lock.json', 'utf8')) as {
  packages: Record<string, PackageRecord>
}
const thirdPartyNotices = readFileSync('THIRD_PARTY_NOTICES.md', 'utf8')
const unicodeSegmenterPublishedAt = Date.parse('2026-07-29T21:26:36.682Z')

describe('PWA build dependency audit closure', () => {
  test('keeps the Vite 8-compatible PWA and Workbox release contract', () => {
    expect(packageJson.devDependencies['vite-plugin-pwa']).toBe('^1.3.0')
    expect(lockfile.packages['node_modules/vite-plugin-pwa']?.version).toBe('1.3.0')
    expect(lockfile.packages['node_modules/vite-plugin-pwa']?.peerDependencies?.vite).toContain('^8.0.0')
    expect(lockfile.packages['node_modules/workbox-build']?.version).toBe('7.4.1')
    expect(lockfile.packages['node_modules/@trickfilm400/rollup-plugin-off-main-thread']?.version).toBe('3.0.0-pre1')
  })

  test('pins the reviewed build-only transitive bridge', () => {
    expect(packageJson.overrides).toEqual({
      'jake@10.9.4': { filelist: '2.0.2' },
      'minimatch@10.2.5': { '.': '10.2.6' },
      'brace-expansion@5.0.7': { '.': '5.0.8' },
    })
    expect(lockfile.packages['node_modules/ejs']?.version).toBe('3.1.10')
    expect(lockfile.packages['node_modules/jake']?.version).toBe('10.9.4')
    expect(lockfile.packages['node_modules/filelist']?.version).toBe('2.0.2')
  })

  test('resolves every vulnerable brace-expansion node to the reviewed safe closure', () => {
    expect(lockfile.packages['node_modules/filelist/node_modules/minimatch']).toBeUndefined()
    expect(lockfile.packages['node_modules/minimatch']?.version).toBe('10.2.6')
    // 5.0.8 -> 5.0.9: in-range patch applied by `npm audit fix` while
    // remediating the undici/postcss advisory batch (Gate 0 r10 blocker).
    expect(lockfile.packages['node_modules/brace-expansion']?.version).toBe('5.0.9')

    const vulnerableNodes = Object.entries(lockfile.packages)
      .filter(([path]) => path.endsWith('node_modules/brace-expansion'))
      .filter(([, entry]) => entry.version !== '5.0.9')
    expect(vulnerableNodes).toEqual([])
  })

  test('keeps the FileList runtime surface consumed by Jake compatible', () => {
    const files = new FileList('src/pwa/*.test.{ts,tsx}')
    files.exclude('src/pwa/runtime.test.tsx')

    expect(files.toArray().sort()).toEqual([
      'src/pwa/dependency-audit.test.ts',
      'src/pwa/font-cache.test.ts',
      'src/pwa/update-policy.test.ts',
    ])
  })

  test('does not claim unicode-segmenter 0.17.3 registry verification before publication', () => {
    const verificationDate = thirdPartyNotices.match(
      /License values were checked against package registry metadata on (\d{4}-\d{2}-\d{2})\./,
    )?.[1]

    expect(verificationDate).toBeDefined()
    const verificationDayEnd = Date.parse(`${verificationDate}T23:59:59.999Z`)
    expect(verificationDayEnd).toBeGreaterThanOrEqual(unicodeSegmenterPublishedAt)
    expect(thirdPartyNotices).toMatch(/^\| unicode-segmenter 0\.17\.3 \| .+ \| MIT \|$/m)
  })
})
