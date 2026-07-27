import { describe, expect, it } from 'vitest'
import { sourceLicenseBinding } from './license-corpus-manifest'
import { resolveSourceLicenseText, verifySourceLicenseCorpus } from './license-corpus'

describe('versioned source license corpus', () => {
  it('verifies the exact corpus closure and resolves only a fully pinned binding', async () => {
    await expect(verifySourceLicenseCorpus()).resolves.toEqual({
      corpusId: 'icon-source-licenses',
      corpusVersion: '1.0.0',
      corpusHash: 'sha256-9f3a8a79c9179736880e91c6f3f52d7a22a3f82c810e5eb34fd97d78d575cf5c',
      entryCount: 2,
    })

    const binding = sourceLicenseBinding('apache-2.0')
    await expect(resolveSourceLicenseText(binding)).resolves.toMatchObject({
      archivePath: 'LICENSES/Apache-2.0.txt',
      textSha256: '8c6db340475136df3c1201d458fa5755698eace76e510471ecc9d857d6083dac',
    })
    await expect(resolveSourceLicenseText({ ...binding, textSha256: '0'.repeat(64) }))
      .rejects.toThrow('does not match the versioned corpus')
  })
})
