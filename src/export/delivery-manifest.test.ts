// @vitest-environment node

import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { canonicalJson } from '../core/canonical-json'
import {
  verifyDeliveryManifestRevision,
  type DeliveryManifestRevision,
} from './delivery-manifest'

const hash = `sha256-${'a'.repeat(64)}`

function canonicalIdentity(revision: Omit<DeliveryManifestRevision, 'identity'>): string {
  const content: Record<string, unknown> = { ...revision }
  delete content.identity
  return `sha256-${createHash('sha256').update(canonicalJson(content)).digest('hex')}`
}

function revisionWithTarget(target: unknown): DeliveryManifestRevision {
  const revision = {
    schemaVersion: 1,
    attemptId: 'candidate-boundary-test',
    revision: 0,
    identity: hash,
    projectIdentity: hash,
    dependencyIdentity: hash,
    isFinal: false,
    targets: [target],
    entries: [],
  } as DeliveryManifestRevision
  return { ...revision, identity: canonicalIdentity(revision) }
}

describe('Delivery Manifest governed candidate boundary', () => {
  it('rejects malformed historical macOS candidate status', async () => {
    await expect(verifyDeliveryManifestRevision(revisionWithTarget({
      target: 'macos',
      candidate: {
        status: 'governed-dormant',
        supported: false,
        defaultEnabled: false,
      },
      status: 'pending',
    }))).rejects.toMatchObject({ code: 'delivery.manifest-candidate-target' })
  })

  it('rejects candidate metadata on a Supported Target', async () => {
    await expect(verifyDeliveryManifestRevision(revisionWithTarget({
      target: 'ios',
      candidate: {
        status: 'governed-dormant',
        supported: false,
        defaultEnabled: false,
        officialXcodeAcceptance: 'pending',
      },
      status: 'pending',
    }))).rejects.toMatchObject({ code: 'delivery.manifest-candidate-target' })
  })

  it('rejects Windows Win32 unless its own pending toolchain status is explicit', async () => {
    await expect(verifyDeliveryManifestRevision(revisionWithTarget({
      target: 'windows-win32',
      candidate: {
        status: 'governed-dormant',
        supported: false,
        defaultEnabled: false,
        officialXcodeAcceptance: 'pending',
      },
      status: 'pending',
    }))).rejects.toMatchObject({ code: 'delivery.manifest-candidate-target' })
  })

  it('rejects cross-platform fields smuggled into the Windows candidate status', async () => {
    await expect(verifyDeliveryManifestRevision(revisionWithTarget({
      target: 'windows-win32',
      candidate: {
        status: 'governed-dormant',
        supported: false,
        defaultEnabled: false,
        officialWindowsToolchainAcceptance: 'pending',
        officialXcodeAcceptance: 'pending',
      },
      status: 'pending',
    }))).rejects.toMatchObject({ code: 'delivery.manifest-candidate-target' })
  })

  it('accepts an opted-in Windows Win32 Supported Target state without candidate status', async () => {
    await expect(verifyDeliveryManifestRevision(revisionWithTarget({
      target: 'windows-win32',
      status: 'ready',
    }))).resolves.toBeUndefined()
  })

  it('still validates the governed dormant Windows candidate status for the candidate boundary', async () => {
    await expect(verifyDeliveryManifestRevision(revisionWithTarget({
      target: 'windows-win32',
      candidate: {
        status: 'governed-dormant',
        supported: false,
        defaultEnabled: false,
        officialWindowsToolchainAcceptance: 'pending',
      },
      status: 'ready',
    }))).resolves.toBeUndefined()

    await expect(verifyDeliveryManifestRevision(revisionWithTarget({
      target: 'windows-win32',
      candidate: {
        status: 'governed-dormant',
        supported: true,
        defaultEnabled: false,
        officialWindowsToolchainAcceptance: 'pending',
      },
      status: 'ready',
    }))).rejects.toMatchObject({ code: 'delivery.manifest-candidate-target' })
  })
})
