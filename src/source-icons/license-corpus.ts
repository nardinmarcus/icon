import apache20Text from '../../fixtures/source-icons/licenses/Apache-2.0.txt?raw'
import ccBy40Text from '../../fixtures/source-icons/licenses/CC-BY-4.0.txt?raw'
import { canonicalJson } from '../core/canonical-json'
import { IconError } from '../core/IconError'
import { sha256Hex, textBytes } from '../export/artifact'
import type { CatalogLicenseText } from '../model/types'
import {
  SOURCE_LICENSE_CORPUS_HASH,
  sourceLicenseCorpusManifest,
  type SourceLicenseTextId,
} from './license-corpus-manifest'

const textById: Readonly<Record<SourceLicenseTextId, string>> = Object.freeze({
  'apache-2.0': apache20Text,
  'cc-by-4.0': ccBy40Text,
})

function fail(message: string): never {
  throw new IconError('catalog.license-corpus-integrity', message)
}

export async function verifySourceLicenseCorpus() {
  const corpusHash = `sha256-${await sha256Hex(textBytes(canonicalJson(sourceLicenseCorpusManifest)))}`
  if (corpusHash !== SOURCE_LICENSE_CORPUS_HASH) fail('The source license corpus manifest hash changed.')
  const registeredIds = sourceLicenseCorpusManifest.entries.map((entry) => entry.textId).sort()
  if (JSON.stringify(registeredIds) !== JSON.stringify(Object.keys(textById).sort())) {
    fail('The source license corpus contains an unregistered or missing text.')
  }
  for (const entry of sourceLicenseCorpusManifest.entries) {
    if (await sha256Hex(textBytes(textById[entry.textId])) !== entry.textSha256) {
      fail(`Source license text changed: ${entry.textId}.`)
    }
  }
  return Object.freeze({
    corpusId: sourceLicenseCorpusManifest.corpusId,
    corpusVersion: sourceLicenseCorpusManifest.corpusVersion,
    corpusHash,
    entryCount: sourceLicenseCorpusManifest.entries.length,
  })
}

export async function resolveSourceLicenseText(
  binding: Extract<CatalogLicenseText, { status: 'included' }>,
) {
  await verifySourceLicenseCorpus()
  const entry = sourceLicenseCorpusManifest.entries.find((candidate) => candidate.textId === binding.textId)
  if (
    !entry
    || binding.corpusId !== sourceLicenseCorpusManifest.corpusId
    || binding.corpusVersion !== sourceLicenseCorpusManifest.corpusVersion
    || binding.corpusHash !== SOURCE_LICENSE_CORPUS_HASH
    || binding.archivePath !== entry.archivePath
    || binding.textSha256 !== entry.textSha256
  ) {
    fail(`License text binding does not match the versioned corpus: ${binding.textId}.`)
  }
  return Object.freeze({ ...entry, text: textById[entry.textId] })
}
