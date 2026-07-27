import { IconError } from '../core/IconError'
import type { ProjectDocument } from '../model/types'
import { catalogLicenseMetadataMatchesIncludedText } from '../source-icons/license-corpus-manifest'
import {
  artifactArchivePath,
  createAuxiliaryArtifactNode,
  sha256Hex,
  textBytes,
  type AuxiliaryArtifactNode,
} from './artifact'

function sourceLicenseManifest(project: ProjectDocument): string {
  if (project.source.kind !== 'catalog') throw new Error('Expected a Catalog Source.')
  const { intent, provenance } = project.source
  const license = provenance.license
  const licenseLabel = license.status === 'known'
    ? `${license.spdxId ?? 'SPDX unavailable'} — ${license.name}`
    : 'unavailable'
  const licenseUrl = license.status === 'known' ? license.url : 'unavailable'
  const licenseText = license.text.status === 'included'
    ? `${license.text.archivePath} (sha256:${license.text.textSha256})`
    : 'unavailable'
  return [
    'ICON CATALOG SOURCE LICENSES',
    '',
    `Provider: ${intent.provider}`,
    `Collection: ${provenance.collectionName} (${intent.collectionId})`,
    `Icon: ${project.source.name} (${intent.iconId})`,
    `Variant: ${intent.variant}`,
    `License: ${licenseLabel}`,
    `License text: ${licenseText}`,
    `Brand: ${provenance.brand ? 'Yes — trademark rights are not granted by selection.' : 'No'}`,
    `Author: ${provenance.author}`,
    `Registry: ${provenance.registryId}@${provenance.registryVersion}`,
    `Registry SHA-256: ${provenance.registryHash}`,
    `Raw asset SHA-256: ${provenance.rawAssetSha256}`,
    `Normalized asset SHA-256: ${provenance.normalizedAssetSha256}`,
    `Resolver: ${provenance.resolverId}@${provenance.resolverVersion}`,
    `Resolver SHA-256: ${provenance.resolverHash}`,
    `Source URL: ${provenance.sourceUrl}`,
    `License URL: ${licenseUrl}`,
    `Attribution: ${provenance.attribution ?? 'None recorded'}`,
    '',
  ].join('\n')
}

export async function createSourceLicenseArtifacts(
  project: ProjectDocument,
): Promise<readonly AuxiliaryArtifactNode[]> {
  if (project.source.kind !== 'catalog') return Object.freeze([])
  const license = project.source.provenance.license
  if (license.status === 'known' && !catalogLicenseMetadataMatchesIncludedText(license)) {
    throw new IconError(
      'catalog.license-metadata-binding',
      'Catalog license metadata must match its included license text.',
    )
  }
  const manifest = await createAuxiliaryArtifactNode({
    artifactId: 'catalog-source-licenses',
    relativePath: 'SOURCE-LICENSES.txt',
    mediaType: 'text/plain',
    bytes: textBytes(sourceLicenseManifest(project)),
    sourceRuleIds: ['catalog.export.source-license-manifest'],
    fixture: {
      authorityId: project.source.provenance.registryId,
      authorityVersion: project.source.provenance.registryVersion,
      authorityHash: project.source.provenance.registryHash,
      profile: 'catalog-source-license-v1',
    },
  })
  const binding = project.source.provenance.license.text
  if (binding.status !== 'included') return Object.freeze([manifest])
  const { resolveSourceLicenseText } = await import('../source-icons/license-corpus')
  const resolved = await resolveSourceLicenseText(binding)
  const licenseText = await createAuxiliaryArtifactNode({
    artifactId: `catalog-license-${binding.textId}`,
    relativePath: binding.archivePath,
    mediaType: 'text/plain',
    bytes: textBytes(resolved.text),
    sourceRuleIds: ['catalog.export.required-license-text'],
    fixture: {
      authorityId: binding.corpusId,
      authorityVersion: binding.corpusVersion,
      authorityHash: binding.corpusHash,
      profile: 'source-license-corpus-v1',
    },
  })
  return Object.freeze([manifest, licenseText])
}

export async function validateSourceLicenseArtifacts(
  project: ProjectDocument,
  nodes: readonly AuxiliaryArtifactNode[],
): Promise<void> {
  const expected = await createSourceLicenseArtifacts(project)
  const expectedPaths = expected.map(artifactArchivePath).sort()
  const actualPaths = nodes.map(artifactArchivePath).sort()
  if (JSON.stringify(actualPaths) !== JSON.stringify(expectedPaths)) {
    throw new IconError('catalog.license-artifact-closure', 'Source license artifact set does not match the Catalog Source.')
  }
  for (const expectedNode of expected) {
    const node = nodes.find((candidate) => candidate.relativePath === expectedNode.relativePath)
    if (
      !node
      || node.artifactId !== expectedNode.artifactId
      || node.mediaType !== expectedNode.mediaType
      || node.byteLength !== node.bytes.byteLength
      || node.sha256 !== await sha256Hex(node.bytes)
      || node.sha256 !== expectedNode.sha256
      || JSON.stringify(node.sourceRuleIds) !== JSON.stringify(expectedNode.sourceRuleIds)
      || JSON.stringify(node.fixture) !== JSON.stringify(expectedNode.fixture)
    ) {
      throw new IconError('catalog.license-artifact-integrity', `Source license artifact changed: ${expectedNode.relativePath}.`)
    }
  }
}
