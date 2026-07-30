import { IconError } from '../../core/IconError'
import {
  serializeWindowsWin32CandidateDoctorReport,
  validateWindowsWin32CandidateDoctorReport,
  type WindowsWin32CandidateDoctorReport,
} from '../../diagnostics/windows-win32-candidate'
import { sha256Hex, textBytes } from '../../export/artifact'
import { deliveryManifestArchivePath, type DeliveryManifestEntry } from '../../export/delivery-manifest'
import { fixtureCatalog } from '../fixtures'
import { inspectWindowsWin32Ico } from './ico-structure'
import {
  serializeWindowsWin32IntegrationReadme,
  serializeWindowsWin32ResourceHeader,
  serializeWindowsWin32ResourceScript,
} from './integration-files'
import type { WindowsWin32CandidateFixtureBundle } from './types'
import { extractWindowsWin32CandidateArchive } from './archive-preflight'

export type MaterializedWindowsWin32Candidate = Readonly<{
  manifestIdentity: string
  files: Readonly<Record<string, Uint8Array>>
}>

const maximumWindowsWin32DoctorBytes = 64 * 1024

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && left.every((byte, index) => byte === right[index])
}

export async function materializeWindowsWin32CandidateExport(
  zipBytes: Uint8Array,
): Promise<MaterializedWindowsWin32Candidate> {
  const entries = extractWindowsWin32CandidateArchive(zipBytes)
  const reportBytes = entries['icon-doctor.json']
  if (!reportBytes) {
    throw new IconError('windows-win32.materializer.doctor-missing', 'Candidate ZIP is missing icon-doctor.json.')
  }
  if (reportBytes.byteLength > maximumWindowsWin32DoctorBytes) {
    throw new IconError(
      'windows-win32.materializer.doctor-envelope',
      'Candidate Icon Doctor envelope exceeds the closed Windows Win32 report bound.',
    )
  }
  let report: WindowsWin32CandidateDoctorReport
  try {
    report = JSON.parse(new TextDecoder().decode(reportBytes)) as WindowsWin32CandidateDoctorReport
  } catch {
    throw new IconError('windows-win32.materializer.doctor-json', 'Candidate Icon Doctor JSON is invalid.')
  }
  const canonicalReportBytes = serializeWindowsWin32CandidateDoctorReport(report)
  if (!equalBytes(reportBytes, canonicalReportBytes)) {
    throw new IconError(
      'windows-win32.materializer.doctor-envelope',
      'Candidate Icon Doctor envelope is not the canonical serialized report.',
    )
  }
  await validateWindowsWin32CandidateDoctorReport(report)
  const fixture = fixtureCatalog.get('windows-win32')
  if (fixture.spec.platform !== 'windows-win32') {
    throw new IconError('windows-win32.materializer.fixture', 'The governed Windows Win32 fixture is unavailable.')
  }
  const windowsFixture = fixture as WindowsWin32CandidateFixtureBundle
  const manifestEntries = report.deliveryManifest.entries.filter((entry) => entry.target === 'windows-win32')
  if (manifestEntries.length !== report.deliveryManifest.entries.length) {
    throw new IconError('windows-win32.materializer.target-closure', 'Candidate Manifest contains a non-Windows Artifact.')
  }
  const expectedArchivePaths = [
    ...manifestEntries.map(deliveryManifestArchivePath),
    'icon-doctor.json',
  ].sort()
  if (JSON.stringify(Object.keys(entries).sort()) !== JSON.stringify(expectedArchivePaths)) {
    throw new IconError('windows-win32.materializer.archive-closure', 'Candidate ZIP differs from its final Delivery Manifest.')
  }

  const plan = { fixtures: windowsFixture }
  const files: Record<string, Uint8Array> = {}
  for (const entry of manifestEntries as readonly DeliveryManifestEntry[]) {
    const bytes = entries[deliveryManifestArchivePath(entry)]
    if (!bytes || bytes.byteLength !== entry.byteLength || await sha256Hex(bytes) !== entry.sha256) {
      throw new IconError(
        'windows-win32.materializer.artifact-integrity',
        `Candidate Artifact differs from the Delivery Manifest: ${entry.path}.`,
      )
    }
    const definition = fixture.artifacts.artifacts.find((candidate) => candidate.artifactId === entry.artifactId)
    if (!definition || definition.pathTemplate !== entry.path) {
      throw new IconError(
        'windows-win32.materializer.fixture',
        `Candidate Artifact is not declared by the governed fixture: ${entry.path}.`,
      )
    }
    if (definition.artifactId === 'windows-win32-ico') {
      inspectWindowsWin32Ico(bytes, fixture.spec.spec.ico.entries)
    }
    const expectedText = definition.artifactId === 'windows-win32-resource-header'
      ? serializeWindowsWin32ResourceHeader(plan)
      : definition.artifactId === 'windows-win32-resource-script'
        ? serializeWindowsWin32ResourceScript(plan)
        : definition.artifactId === 'windows-win32-integration-readme'
          ? serializeWindowsWin32IntegrationReadme(plan)
          : undefined
    if (expectedText !== undefined) {
      const expectedBytes = textBytes(expectedText)
      if (!equalBytes(bytes, expectedBytes)) {
        throw new IconError(
          'windows-win32.materializer.integration-guidance',
          `Candidate integration file differs from the governed fixture: ${entry.path}.`,
        )
      }
    }
    files[entry.path] = bytes.slice()
  }
  const orderedFiles = Object.fromEntries(
    Object.entries(files).sort(([left], [right]) => left.localeCompare(right)),
  )
  if (Object.keys(orderedFiles).some((path) => /msix|winui/i.test(path))) {
    throw new IconError('windows-win32.no-msix-winui-assets', 'MSIX or WinUI output is not materializable.')
  }
  return Object.freeze({
    manifestIdentity: report.deliveryManifest.identity,
    files: Object.freeze(orderedFiles),
  })
}
