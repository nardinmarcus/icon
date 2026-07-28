import type { CatalogLicenseText } from '../model/types'

export const SOURCE_LICENSE_CORPUS_HASH = 'sha256-9f3a8a79c9179736880e91c6f3f52d7a22a3f82c810e5eb34fd97d78d575cf5c'
export const OPEN_SOURCE_LICENSE_CORPUS_HASH = 'sha256-3df2a43e4b847f9d12e207034d185c72b49db915111bfeb6bc543d3ada7cd75a'

export const sourceLicenseCorpusManifest = Object.freeze({
  corpusId: 'icon-source-licenses',
  corpusVersion: '1.0.0',
  entries: Object.freeze([
    Object.freeze({
      textId: 'apache-2.0',
      archivePath: 'LICENSES/Apache-2.0.txt',
      textSha256: '8c6db340475136df3c1201d458fa5755698eace76e510471ecc9d857d6083dac',
      sourceUrl: 'https://www.apache.org/licenses/LICENSE-2.0.txt',
    }),
    Object.freeze({
      textId: 'cc-by-4.0',
      archivePath: 'LICENSES/CC-BY-4.0.txt',
      textSha256: '9ba9550ad48438d0836ddab3da480b3b69ffa0aac7b7878b5a0039e7ab429411',
      sourceUrl: 'https://creativecommons.org/licenses/by/4.0/legalcode.txt',
    }),
  ]),
})

export const openSourceLicenseCorpusManifest = Object.freeze({
  corpusId: 'icon-open-source-licenses',
  corpusVersion: '1.0.0',
  entries: Object.freeze([
    Object.freeze({
      textId: 'lucide-1.27.0',
      archivePath: 'LICENSES/Lucide-1.27.0-ISC-MIT.txt',
      textSha256: 'b495047bd93a9b06913511076f504daba17d5bbeb3e0650f3bb53a4220329c57',
      sourceUrl: 'https://github.com/lucide-icons/lucide/blob/1.27.0/LICENSE',
    }),
    Object.freeze({
      textId: 'tabler-3.45.0',
      archivePath: 'LICENSES/Tabler-Icons-3.45.0-MIT.txt',
      textSha256: 'b740a1d46122672da62833e97f7e7c8a13fa85cbc7445b584b297cc00dde93db',
      sourceUrl: 'https://github.com/tabler/tabler-icons/blob/v3.45.0/LICENSE',
    }),
    Object.freeze({
      textId: 'phosphor-2.1.1',
      archivePath: 'LICENSES/Phosphor-Icons-2.1.1-MIT.txt',
      textSha256: 'ddbe6082ec3cf979db47e5af549d2849c5d6182b3e005ef91ce1dbb9eb122f11',
      sourceUrl: 'https://www.npmjs.com/package/@phosphor-icons/core/v/2.1.1',
    }),
    Object.freeze({
      textId: 'heroicons-2.2.0',
      archivePath: 'LICENSES/Heroicons-2.2.0-MIT.txt',
      textSha256: '60e0b68c0f35c078eef3a5d29419d0b03ff84ec1df9c3f9d6e39a519a5ae7985',
      sourceUrl: 'https://github.com/tailwindlabs/heroicons/blob/v2.2.0/LICENSE',
    }),
  ]),
})

export type SourceLicenseTextId =
  | typeof sourceLicenseCorpusManifest.entries[number]['textId']
  | typeof openSourceLicenseCorpusManifest.entries[number]['textId']

const canonicalLicenseMetadata = Object.freeze({
  'apache-2.0': Object.freeze({
    spdxId: 'Apache-2.0',
    name: 'Apache License 2.0',
    url: 'https://www.apache.org/licenses/LICENSE-2.0',
  }),
  'cc-by-4.0': Object.freeze({
    spdxId: 'CC-BY-4.0',
    name: 'Creative Commons Attribution 4.0 International',
    url: 'https://creativecommons.org/licenses/by/4.0/',
  }),
  'lucide-1.27.0': Object.freeze({
    spdxId: 'ISC',
    name: 'ISC License with bundled Feather MIT notice',
    url: 'https://github.com/lucide-icons/lucide/blob/1.27.0/LICENSE',
  }),
  'tabler-3.45.0': Object.freeze({
    spdxId: 'MIT',
    name: 'MIT License (Tabler Icons 3.45.0)',
    url: 'https://github.com/tabler/tabler-icons/blob/v3.45.0/LICENSE',
  }),
  'phosphor-2.1.1': Object.freeze({
    spdxId: 'MIT',
    name: 'MIT License (Phosphor Icons 2.1.1)',
    url: 'https://www.npmjs.com/package/@phosphor-icons/core/v/2.1.1',
  }),
  'heroicons-2.2.0': Object.freeze({
    spdxId: 'MIT',
    name: 'MIT License (Heroicons 2.2.0)',
    url: 'https://github.com/tailwindlabs/heroicons/blob/v2.2.0/LICENSE',
  }),
} satisfies Readonly<Record<SourceLicenseTextId, Readonly<{
  spdxId: string
  name: string
  url: string
}>>>)

export function catalogLicenseMetadataMatchesIncludedText(license: Readonly<{
  spdxId?: string
  name: string
  url: string
  text: CatalogLicenseText
}>): boolean {
  if (license.text.status !== 'included') {
    return !Object.values(canonicalLicenseMetadata).some((metadata) => (
      license.spdxId === metadata.spdxId
      || (license.name === metadata.name && license.url === metadata.url)
    ))
  }
  const metadata = canonicalLicenseMetadata[license.text.textId as SourceLicenseTextId]
  return Boolean(
    metadata
    && license.spdxId === metadata.spdxId
    && license.name === metadata.name
    && license.url === metadata.url,
  )
}

export function sourceLicenseBinding(
  textId: SourceLicenseTextId,
): Extract<CatalogLicenseText, { status: 'included' }> {
  const manifest = sourceLicenseCorpusManifest.entries.some((candidate) => candidate.textId === textId)
    ? sourceLicenseCorpusManifest
    : openSourceLicenseCorpusManifest
  const corpusHash = manifest === sourceLicenseCorpusManifest
    ? SOURCE_LICENSE_CORPUS_HASH
    : OPEN_SOURCE_LICENSE_CORPUS_HASH
  const entry = manifest.entries.find((candidate) => candidate.textId === textId)
  if (!entry) throw new Error(`Unknown source license text: ${textId}.`)
  return Object.freeze({
    status: 'included',
    corpusId: manifest.corpusId,
    corpusVersion: manifest.corpusVersion,
    corpusHash,
    textId: entry.textId,
    archivePath: entry.archivePath,
    textSha256: entry.textSha256,
  })
}
