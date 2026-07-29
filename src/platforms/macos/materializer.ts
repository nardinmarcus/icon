import { IconError } from '../../core/IconError'
import { sha256Hex } from '../../export/artifact'
import { decodeCanonicalRgbaPng } from '../../export/png'
import {
  deliveryManifestArchivePath,
  type DeliveryManifestEntry,
} from '../../export/delivery-manifest'
import { unpackZip } from '../../export/zip'
import {
  validateMacosCandidateDoctorReport,
  type MacosCandidateDoctorReport,
} from '../../diagnostics/macos-candidate'
import { fixtureCatalog } from '../fixtures'
import { serializeMacosCandidateIntegrationReadme } from './integration-readme'

export type MaterializedMacosCandidate = Readonly<{
  manifestIdentity: string
  files: Readonly<Record<string, Uint8Array>>
}>

export async function materializeMacosCandidateExport(
  zipBytes: Uint8Array,
): Promise<MaterializedMacosCandidate> {
  const entries = unpackZip(zipBytes)
  const reportBytes = entries['icon-doctor.json']
  if (!reportBytes) throw new IconError('macos.materializer.doctor-missing', 'Candidate ZIP is missing icon-doctor.json.')
  let report: MacosCandidateDoctorReport
  try {
    report = JSON.parse(new TextDecoder().decode(reportBytes)) as MacosCandidateDoctorReport
  } catch {
    throw new IconError('macos.materializer.doctor-json', 'Candidate Icon Doctor JSON is invalid.')
  }
  await validateMacosCandidateDoctorReport(report)
  const fixture = fixtureCatalog.get('macos')
  if (fixture.spec.platform !== 'macos') {
    throw new IconError('macos.materializer.fixture', 'The governed macOS fixture is unavailable.')
  }
  const spec = fixture.spec
  const manifestEntries = report.deliveryManifest.entries.filter((entry) => String(entry.target) === 'macos')
  if (manifestEntries.length !== report.deliveryManifest.entries.length) {
    throw new IconError('macos.materializer.target-closure', 'Candidate Manifest contains a non-macOS Artifact.')
  }
  const expectedArchivePaths = [
    ...manifestEntries.map(deliveryManifestArchivePath),
    'icon-doctor.json',
  ].sort()
  if (JSON.stringify(Object.keys(entries).sort()) !== JSON.stringify(expectedArchivePaths)) {
    throw new IconError('macos.materializer.archive-closure', 'Candidate ZIP differs from its final Delivery Manifest.')
  }
  const files: Record<string, Uint8Array> = {}
  for (const entry of manifestEntries as readonly DeliveryManifestEntry[]) {
    const bytes = entries[deliveryManifestArchivePath(entry)]
    if (
      !bytes
      || bytes.byteLength !== entry.byteLength
      || await sha256Hex(bytes) !== entry.sha256
    ) {
      throw new IconError(
        'macos.materializer.artifact-integrity',
        `Candidate Artifact differs from the Delivery Manifest: ${entry.path}.`,
      )
    }
    const definition = fixture.artifacts.artifacts.find((candidate) => candidate.artifactId === entry.artifactId)
    const variant = definition?.variants?.find((candidate) => candidate.variantId === entry.variantId)
    if (!definition || (definition.variants && !variant)) {
      throw new IconError(
        'macos.materializer.fixture',
        `Candidate Artifact is not declared by the governed fixture: ${entry.path}.`,
      )
    }
    if (definition.artifactId === 'macos-appicon-images' && variant) {
      const decoded = decodeCanonicalRgbaPng(bytes)
      if (decoded.width !== variant.widthPx || decoded.height !== variant.heightPx) {
        throw new IconError(
          'macos.materializer.dimensions',
          `Candidate AppIcon dimensions differ from the governed fixture: ${entry.path}.`,
        )
      }
    }
    if (definition.artifactId === 'macos-appicon-contents') {
      const expectedContents = `${JSON.stringify({
        images: spec.spec.assetCatalog.slots.map((slot) => ({
          filename: slot.filename,
          idiom: spec.spec.assetCatalog.idiom,
          scale: slot.scale,
          size: slot.size,
        })),
        info: {
          author: spec.spec.assetCatalog.contentsAuthor,
          version: spec.spec.assetCatalog.contentsFormatVersion,
        },
      }, null, 2)}\n`
      if (new TextDecoder().decode(bytes) !== expectedContents) {
        throw new IconError(
          'macos.materializer.contents',
          'Candidate Contents.json differs from the governed fixture.',
        )
      }
    }
    if (
      definition.artifactId === 'macos-integration-readme'
      && new TextDecoder().decode(bytes) !== serializeMacosCandidateIntegrationReadme()
    ) {
      throw new IconError(
        'macos.materializer.integration-guidance',
        'Candidate integration guidance differs from the governed fixture-bound copy.',
      )
    }
    files[entry.path] = bytes.slice()
  }
  const orderedFiles = Object.fromEntries(
    Object.entries(files).sort(([left], [right]) => left.localeCompare(right)),
  )
  if (Object.keys(orderedFiles).some((path) => /layer|composer|\.icon$/i.test(path))) {
    throw new IconError('macos.appicon.no-layered-composer-output', 'Layered output is not materializable.')
  }
  return Object.freeze({
    manifestIdentity: report.deliveryManifest.identity,
    files: Object.freeze(orderedFiles),
  })
}
