import apache20Text from '../../fixtures/source-icons/licenses/Apache-2.0.txt?raw'
import ccBy40Text from '../../fixtures/source-icons/licenses/CC-BY-4.0.txt?raw'
import heroicons220Text from '../../fixtures/source-icons/licenses/heroicons-2.2.0-MIT.txt?raw'
import lucide1270Text from '../../fixtures/source-icons/licenses/lucide-1.27.0-ISC-MIT.txt?raw'
import phosphor211Text from '../../fixtures/source-icons/licenses/phosphor-icons-2.1.1-MIT.txt?raw'
import tabler3450Text from '../../fixtures/source-icons/licenses/tabler-icons-3.45.0-MIT.txt?raw'
import { canonicalJson } from '../core/canonical-json'
import { IconError } from '../core/IconError'
import { sha256Hex, textBytes } from '../export/artifact'
import type { CatalogLicenseText } from '../model/types'
import {
  SOURCE_LICENSE_CORPUS_HASH,
  OPEN_SOURCE_LICENSE_CORPUS_HASH,
  openSourceLicenseCorpusManifest,
  sourceLicenseCorpusManifest,
  type SourceLicenseTextId,
} from './license-corpus-manifest'

const textById: Readonly<Record<SourceLicenseTextId, string>> = Object.freeze({
  'apache-2.0': apache20Text,
  'cc-by-4.0': ccBy40Text,
  'lucide-1.27.0': lucide1270Text,
  'tabler-3.45.0': tabler3450Text,
  'phosphor-2.1.1': phosphor211Text,
  'heroicons-2.2.0': heroicons220Text,
})

function fail(message: string): never {
  throw new IconError('catalog.license-corpus-integrity', message)
}

async function verifyCorpus(
  manifest: typeof sourceLicenseCorpusManifest | typeof openSourceLicenseCorpusManifest,
  expectedHash: string,
) {
  const corpusHash = `sha256-${await sha256Hex(textBytes(canonicalJson(manifest)))}`
  if (corpusHash !== expectedHash) fail(`The ${manifest.corpusId} manifest hash changed.`)
  const registeredIds = [
    ...sourceLicenseCorpusManifest.entries,
    ...openSourceLicenseCorpusManifest.entries,
  ].map((entry) => entry.textId).sort()
  if (JSON.stringify(registeredIds) !== JSON.stringify(Object.keys(textById).sort())) {
    fail('The source license corpora contain an unregistered or missing text.')
  }
  for (const entry of manifest.entries) {
    if (await sha256Hex(textBytes(textById[entry.textId])) !== entry.textSha256) {
      fail(`Source license text changed: ${entry.textId}.`)
    }
  }
  return Object.freeze({
    corpusId: manifest.corpusId,
    corpusVersion: manifest.corpusVersion,
    corpusHash,
    entryCount: manifest.entries.length,
  })
}

export function verifySourceLicenseCorpus() {
  return verifyCorpus(sourceLicenseCorpusManifest, SOURCE_LICENSE_CORPUS_HASH)
}

export function verifyOpenSourceLicenseCorpus() {
  return verifyCorpus(openSourceLicenseCorpusManifest, OPEN_SOURCE_LICENSE_CORPUS_HASH)
}

export async function resolveSourceLicenseText(
  binding: Extract<CatalogLicenseText, { status: 'included' }>,
) {
  const manifest = binding.corpusId === sourceLicenseCorpusManifest.corpusId
    ? sourceLicenseCorpusManifest
    : binding.corpusId === openSourceLicenseCorpusManifest.corpusId
      ? openSourceLicenseCorpusManifest
      : undefined
  if (!manifest) fail(`Unknown source license corpus: ${binding.corpusId}.`)
  const expectedHash = manifest === sourceLicenseCorpusManifest
    ? SOURCE_LICENSE_CORPUS_HASH
    : OPEN_SOURCE_LICENSE_CORPUS_HASH
  await verifyCorpus(manifest, expectedHash)
  const entry = manifest.entries.find((candidate) => candidate.textId === binding.textId)
  if (
    !entry
    || binding.corpusId !== manifest.corpusId
    || binding.corpusVersion !== manifest.corpusVersion
    || binding.corpusHash !== expectedHash
    || binding.archivePath !== entry.archivePath
    || binding.textSha256 !== entry.textSha256
  ) {
    fail(`License text binding does not match the versioned corpus: ${binding.textId}.`)
  }
  return Object.freeze({ ...entry, text: textById[entry.textId] })
}
