import { describe, expect, it } from 'vitest'
import type {
  DeliveryManifestEntry,
  DeliveryManifestRevision,
} from '../export/delivery-manifest'
import {
  isBrowserDisplayableArtifact,
  projectArtifactGallery,
} from './artifact-gallery'

const identity = `sha256-${'a'.repeat(64)}`

function entry(
  target: DeliveryManifestEntry['target'],
  artifactIdentity: string,
  path: string,
  mediaType = 'image/png',
  artifactId = artifactIdentity,
): DeliveryManifestEntry {
  return {
    target,
    artifactIdentity,
    artifactId,
    path,
    mediaType,
    byteLength: 17,
    sha256: 'b'.repeat(64),
    provenanceRefs: [],
    licenseRefs: [],
    fixtureRefs: [],
    ruleRefs: ['test.rule'],
  }
}

function manifest(
  input: Partial<Pick<DeliveryManifestRevision, 'isFinal' | 'targets' | 'entries'>> = {},
): DeliveryManifestRevision {
  return {
    schemaVersion: 1,
    attemptId: 'attempt-gallery-test',
    revision: 4,
    identity,
    projectIdentity: identity,
    dependencyIdentity: identity,
    isFinal: input.isFinal ?? true,
    targets: input.targets ?? [
      { target: 'android', status: 'ready' },
      { target: 'web', status: 'ready' },
    ],
    entries: input.entries ?? [
      entry('android', 'android:launcher', 'mipmap/icon.png'),
      entry('web', 'web:favicon', 'favicon.png'),
      entry('export', 'export:licenses', 'SOURCE-LICENSES.txt', 'text/plain'),
    ],
  }
}

describe('Artifact Gallery projection', () => {
  it('projects only exact Manifest entries for the active target', () => {
    const source = manifest()
    const projection = projectArtifactGallery(source, 'web')

    expect(projection.manifest).toBe(source)
    expect(projection.targetState).toBe(source.targets[1])
    expect(projection.entries.map(({ archivePath }) => archivePath)).toEqual(['web/favicon.png'])
    expect(projection.selected?.entry).toBe(source.entries[1])
  })

  it('preserves attempt-bound pending and failed states without predicting artifacts', () => {
    const pending = projectArtifactGallery(manifest({
      isFinal: false,
      targets: [{ target: 'ios', status: 'pending' }],
      entries: [],
    }), 'ios')
    const failed = projectArtifactGallery(manifest({
      isFinal: false,
      targets: [{
        target: 'ios',
        status: 'failed',
        failure: { phase: 'render', code: 'test.render-failed' },
      }],
      entries: [],
    }), 'ios')

    expect(pending).toMatchObject({ targetState: { target: 'ios', status: 'pending' }, entries: [] })
    expect(failed).toMatchObject({
      targetState: {
        target: 'ios',
        status: 'failed',
        failure: { phase: 'render', code: 'test.render-failed' },
      },
      entries: [],
    })
  })

  it('changes inspection selection without changing Manifest facts', () => {
    const source = manifest({
      targets: [{ target: 'web', status: 'ready' }],
      entries: [
        entry('web', 'web:first', 'first.png'),
        entry('web', 'web:second', 'second.png'),
      ],
    })
    const projection = projectArtifactGallery(source, 'web', 'web:second')

    expect(projection.selected?.entry).toBe(source.entries[1])
    expect(projection.entries.map(({ entry: item }) => item)).toEqual(source.entries)
    expect(source.entries.map(({ artifactIdentity }) => artifactIdentity)).toEqual(['web:first', 'web:second'])
  })

  it('derives appearance from stable Artifact IDs without changing Manifest schema', () => {
    const source = manifest({
      targets: [
        { target: 'ios', status: 'ready' },
        { target: 'web', status: 'ready' },
      ],
      entries: [
        entry('ios', 'ios:any', 'Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png', 'image/png', 'ios-appicon-any'),
        entry('ios', 'ios:dark', 'Assets.xcassets/AppIcon.appiconset/AppIcon-1024-dark.png', 'image/png', 'ios-appicon-dark'),
        entry('ios', 'ios:tinted', 'Assets.xcassets/AppIcon.appiconset/AppIcon-1024-tinted.png', 'image/png', 'ios-appicon-tinted'),
        entry('ios', 'ios:contents', 'Assets.xcassets/AppIcon.appiconset/Contents.json', 'application/json', 'ios-contents-json'),
        entry('web', 'web:favicon', 'favicon.png', 'image/png', 'web-favicon'),
        entry('web', 'web:manifest', 'manifest-icons.json', 'application/json', 'web-manifest-icons-fragment'),
      ],
    })

    expect(projectArtifactGallery(source, 'ios').entries.map(({ appearance }) => appearance)).toEqual([
      'Any',
      'Dark',
      'Tinted',
      'N/A',
    ])
    expect(projectArtifactGallery(source, 'web').entries.map(({ appearance }) => appearance)).toEqual([
      'Default',
      'N/A',
    ])
  })

  it('permits object URLs only for browser-displayable image media', () => {
    expect(isBrowserDisplayableArtifact(entry('web', 'web:png', 'icon.png'))).toBe(true)
    expect(isBrowserDisplayableArtifact(entry('web', 'web:svg', 'icon.svg', 'image/svg+xml'))).toBe(true)
    expect(isBrowserDisplayableArtifact(entry('web', 'web:json', 'manifest.json', 'application/json'))).toBe(false)
    expect(isBrowserDisplayableArtifact(entry('web', 'web:ico', 'favicon.ico', 'image/x-icon'))).toBe(true)
  })
})
