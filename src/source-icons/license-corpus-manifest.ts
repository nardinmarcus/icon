import type { CatalogLicenseText } from '../model/types'

export const SOURCE_LICENSE_CORPUS_HASH = 'sha256-9f3a8a79c9179736880e91c6f3f52d7a22a3f82c810e5eb34fd97d78d575cf5c'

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

export type SourceLicenseTextId = typeof sourceLicenseCorpusManifest.entries[number]['textId']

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
  const entry = sourceLicenseCorpusManifest.entries.find((candidate) => candidate.textId === textId)
  if (!entry) throw new Error(`Unknown source license text: ${textId}.`)
  return Object.freeze({
    status: 'included',
    corpusId: sourceLicenseCorpusManifest.corpusId,
    corpusVersion: sourceLicenseCorpusManifest.corpusVersion,
    corpusHash: SOURCE_LICENSE_CORPUS_HASH,
    textId: entry.textId,
    archivePath: entry.archivePath,
    textSha256: entry.textSha256,
  })
}
