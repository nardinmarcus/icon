import { describe, expect, it } from 'vitest'
import type {
  DeliveryManifestEntry,
  DeliveryManifestRevision,
} from '../export/delivery-manifest'
import { projectDownloadReview } from './download-review'

const manifestIdentity = `sha256-${'a'.repeat(64)}`

function entry(
  target: DeliveryManifestEntry['target'],
  artifactIdentity: string,
  path: string,
): DeliveryManifestEntry {
  return {
    target,
    artifactIdentity,
    artifactId: artifactIdentity,
    path,
    mediaType: 'image/png',
    byteLength: 17,
    sha256: 'b'.repeat(64),
    provenanceRefs: [{ kind: 'renderer', id: 'skia', version: '1.0.0', hash: manifestIdentity }],
    licenseRefs: [{ status: 'declared', name: 'Test License' }],
    fixtureRefs: [],
    ruleRefs: ['test.rule'],
  }
}

function manifest(
  input: Partial<Pick<DeliveryManifestRevision, 'isFinal' | 'targets' | 'entries'>> = {},
): DeliveryManifestRevision {
  return {
    schemaVersion: 1,
    attemptId: 'attempt-review-test',
    revision: 3,
    identity: manifestIdentity,
    projectIdentity: manifestIdentity,
    dependencyIdentity: manifestIdentity,
    isFinal: input.isFinal ?? true,
    targets: input.targets ?? [
      { target: 'web', status: 'ready' },
      { target: 'android', status: 'ready' },
    ],
    entries: input.entries ?? [
      entry('web', 'web:favicon', 'favicon.png'),
      entry('android', 'android:launcher', 'mipmap/icon.png'),
      entry('export', 'export:licenses', 'SOURCE-LICENSES.txt'),
    ],
  }
}

describe('Download Review projection', () => {
  it('groups only actual Manifest entries in dynamic target order with exact counts', () => {
    const projection = projectDownloadReview(manifest())

    expect(projection.groups.map((group) => ({
      target: group.target,
      status: group.status,
      entries: group.entries.map(({ archivePath }) => archivePath),
    }))).toEqual([
      { target: 'web', status: 'ready', entries: ['web/favicon.png'] },
      { target: 'android', status: 'ready', entries: ['android/mipmap/icon.png'] },
      { target: 'export', status: undefined, entries: ['SOURCE-LICENSES.txt'] },
    ])
    expect(projection.totalEntryCount).toBe(3)
    expect(projection.isComplete).toBe(true)
  })

  it('keeps pending and failed targets explicit without inventing file nodes', () => {
    const projection = projectDownloadReview(manifest({
      isFinal: false,
      targets: [
        { target: 'web', status: 'pending' },
        {
          target: 'windows-win32',
          candidate: {
            status: 'governed-dormant',
            supported: false,
            defaultEnabled: false,
            officialWindowsToolchainAcceptance: 'pending',
          },
          status: 'failed',
          failure: { phase: 'render', code: 'test.failure' },
        },
      ],
      entries: [],
    }))

    expect(projection.groups).toEqual([
      expect.objectContaining({ target: 'web', status: 'pending', entries: [] }),
      expect.objectContaining({
        target: 'windows-win32',
        status: 'failed',
        failure: { phase: 'render', code: 'test.failure' },
        entries: [],
      }),
    ])
    expect(projection.totalEntryCount).toBe(0)
    expect(projection.selected).toBeUndefined()
    expect(projection.isComplete).toBe(false)
  })

  it('changes inspection selection without copying or changing Manifest facts', () => {
    const source = manifest()
    const projection = projectDownloadReview(source, 'android:launcher')

    expect(projection.manifest).toBe(source)
    expect(projection.selected?.entry).toBe(source.entries[1])
    expect(projection.selected?.archivePath).toBe('android/mipmap/icon.png')
    expect(projection.selected?.entry).toMatchObject({
      mediaType: 'image/png',
      byteLength: 17,
      sha256: 'b'.repeat(64),
      provenanceRefs: source.entries[1].provenanceRefs,
      licenseRefs: source.entries[1].licenseRefs,
    })
  })
})
