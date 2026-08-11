// @vitest-environment node

import { describe, expect, it } from 'vitest'
import {
  verifyDeliveryManifestRevision,
  type DeliveryManifestRevision,
} from './delivery-manifest'

const hash = `sha256-${'a'.repeat(64)}`

function revisionWithTarget(target: unknown): DeliveryManifestRevision {
  return {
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
})
