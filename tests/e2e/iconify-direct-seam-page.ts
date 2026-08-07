import { canonicalJson } from '../../src/core/canonical-json'
import type { DoctorIssue } from '../../src/diagnostics/issues'
import { sha256Hex, textBytes } from '../../src/export/artifact'
import { createExportService } from '../../src/export/export-project'
import type { DeliveryManifestEntry, DoctorArtifactProjection } from '../../src/export/delivery-manifest'
import { unpackZip } from '../../src/export/zip'
import { createDefaultProject } from '../../src/model/project'
import { openIconProject, saveIconProject } from '../../src/project-file/icon-project'
import type { ProjectFileV10 } from '../../src/project-file/schema'
import { createCatalogSourceCompiler } from '../../src/source-icons/compiler'
import { createIconifySourceIconRegistry } from '../../src/source-icons/iconify-registry'

type Mode = 'generic' | 'brand'

type ArchiveEntry = Readonly<{
  path: string
  byteLength: number
  sha256: string
}>

type WarningReviewEntry = Readonly<{
  ruleId: string
  target: string
  confirmationKey: string
  recipeHash: string
  fixtureHash: string
}>

const reviewedWarningAllowlist: readonly WarningReviewEntry[] = Object.freeze([])

function fail(message: string): never {
  throw new Error(`R5 direct seam contract: ${message}`)
}

function assertCondition(condition: unknown, message: string): asserts condition {
  if (!condition) fail(message)
}

function warningReviewEntry(issue: DoctorIssue): WarningReviewEntry {
  const confirmation = issue.confirmation
  assertCondition(confirmation, `warning ${issue.ruleId} has no confirmation evidence`)
  return {
    ruleId: issue.ruleId,
    target: issue.target,
    confirmationKey: confirmation.key,
    recipeHash: confirmation.recipeHash,
    fixtureHash: confirmation.fixtureHash,
  }
}

async function reviewWarnings(warnings: readonly DoctorIssue[]) {
  const actual = warnings.map(warningReviewEntry)
  const identities = actual.map(({ target, ruleId }) => `${target}:${ruleId}`)
  assertCondition(new Set(identities).size === identities.length, 'warning review received a duplicate warning')
  assertCondition(canonicalJson(actual) === canonicalJson(reviewedWarningAllowlist), 'warning review set differs from fixed allowlist')
  assertCondition(actual.every((warning, index) => (
    warning.confirmationKey.length > 0
    && warning.recipeHash.length > 0
    && warning.fixtureHash.length > 0
    && canonicalJson(warning) === canonicalJson(reviewedWarningAllowlist[index])
  )), 'warning review contains an unexpected or missing confirmation binding')
  return {
    kind: 'confirm' as const,
    confirmationKeys: reviewedWarningAllowlist.map(({ confirmationKey }) => confirmationKey),
  }
}

function archiveEntries(entries: Readonly<Record<string, Uint8Array>>): ArchiveEntry[] {
  return Object.entries(entries)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([path, bytes]) => ({ path, byteLength: bytes.byteLength, sha256: '' }))
}

async function describeArchive(entries: Readonly<Record<string, Uint8Array>>): Promise<ArchiveEntry[]> {
  return Promise.all(archiveEntries(entries).map(async (entry) => ({
    ...entry,
    sha256: await sha256Hex(entries[entry.path]),
  })))
}

function expectedArchivePath(entry: Pick<DeliveryManifestEntry, 'target' | 'path'>): string {
  return entry.target === 'export' ? entry.path : `${entry.target}/${entry.path}`
}

async function capture(mode: Mode) {
  const modeConfig = mode === 'brand'
    ? { query: 'github', category: 'brands' as const, collectionId: 'simple-icons', iconId: 'github', brand: true }
    : { query: 'home', category: 'all' as const, collectionId: 'mdi', iconId: 'home', brand: false }
  const canvasContext = document.createElement('canvas').getContext('2d')
  assertCondition(canvasContext, 'native Canvas 2D context is unavailable')
  const nativeDocument = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg"/>', 'image/svg+xml')
  assertCondition(nativeDocument.documentElement.localName === 'svg', 'native DOMParser is unavailable')

  const trace: string[] = ['createIconifySourceIconRegistry']
  const registry = createIconifySourceIconRegistry()
  const search = await registry.search({ query: `  ${modeConfig.query.toUpperCase()}  `, category: modeConfig.category, limit: 32 })
  trace.push('registry.search')
  const entry = search.entries.find((candidate) => (
    candidate.provider === 'iconify'
    && candidate.collectionId === modeConfig.collectionId
    && candidate.iconId === modeConfig.iconId
    && candidate.brand === modeConfig.brand
  ))
  assertCondition(entry, `expected ${mode} Iconify result was not discovered`)
  const identity = {
    provider: entry.provider,
    collectionId: entry.collectionId,
    iconId: entry.iconId,
    variant: entry.variants[0].id,
  } as const
  assertCondition(identity.variant === 'default', 'selected Iconify variant is not default')
  assertCondition(entry.brand === modeConfig.brand, `${mode} Brand identity mismatch`)
  const record = await registry.resolve(identity)
  trace.push('registry.resolve')
  assertCondition(record.provider === 'iconify', 'resolved provider identity mismatch')
  assertCondition(record.collectionId === modeConfig.collectionId, 'resolved collection identity mismatch')
  assertCondition(record.iconId === modeConfig.iconId, 'resolved icon identity mismatch')
  assertCondition(record.variant === 'default', 'resolved variant identity mismatch')

  const compiler = createCatalogSourceCompiler()
  const catalog = await compiler.compileCatalogSource(record, {})
  trace.push('compileCatalogSource')
  assertCondition(catalog.kind === 'catalog', 'compiled source is not Catalog')
  assertCondition(catalog.canonicalAsset.kind === 'safe-svg', 'Catalog canonical asset is not safe SVG')
  const canonicalSourceSha256 = await sha256Hex(textBytes(catalog.canonicalAsset.normalizedSource))
  const rawSourceSha256 = await sha256Hex(textBytes(record.rawSvg))
  assertCondition(canonicalSourceSha256 === catalog.sha256, 'canonical source bytes do not match source SHA')
  assertCondition(rawSourceSha256 === record.rawAssetSha256, 'raw source bytes do not match raw asset SHA')

  const project = createDefaultProject(catalog, { kind: 'catalog' })
  trace.push('createDefaultProject')
  assertCondition(project.schemaVersion === 10, 'ProjectDocument schema is not 10')
  assertCondition(project.sourceOrigin.kind === 'catalog', 'ProjectDocument sourceOrigin is not catalog')
  assertCondition(project.source.kind === 'catalog', 'ProjectDocument source is not catalog')
  assertCondition(project.source.sha256 === project.source.canonicalAsset.sha256, 'source/canonical SHA linkage failed')
  assertCondition(project.source.sha256 === project.source.provenance.normalizedAssetSha256, 'source/normalized SHA linkage failed')
  assertCondition(project.source.provenance.rawAssetSha256 === record.rawAssetSha256, 'source/raw SHA linkage failed')

  const saved = await saveIconProject(project)
  trace.push('saveIconProject')
  const opened = await openIconProject(saved.bytes)
  assertCondition(opened.mode === 'editable', 'saved Project did not reopen as editable')
  const roundTripExact = JSON.stringify(opened.project) === JSON.stringify(project)
  assertCondition(roundTripExact, 'save/open ProjectDocument round-trip changed bytes or facts')
  const projectZip = unpackZip(saved.bytes)
  const projectJsonBytes = projectZip['project.json']
  assertCondition(projectJsonBytes, 'saved Project is missing project.json')
  const projectJsonText = new TextDecoder().decode(projectJsonBytes)
  const projectJson = JSON.parse(projectJsonText) as ProjectFileV10
  assertCondition(projectJson.schemaVersion === 10, 'embedded Project schema is not 10')
  assertCondition(projectJsonText.endsWith('\n'), 'embedded Project JSON is missing canonical newline')
  assertCondition(canonicalJson(projectJson) === projectJsonText, 'embedded Project JSON is not canonical JSON')

  const exportService = createExportService()
  const exported = await exportService.exportProject(project, { reviewWarnings })
  trace.push('createExportService().exportProject')
  const report = exported.report
  const manifest = report.deliveryManifest
  const finalWarnings = report.issues.filter((issue) => issue.severity === 'warning')
  assertCondition(canonicalJson(finalWarnings.map(warningReviewEntry)) === canonicalJson(reviewedWarningAllowlist), 'final warning set differs from fixed allowlist')
  assertCondition(report.status === (reviewedWarningAllowlist.length > 0 ? 'passed-with-warnings' : 'passed'), 'Doctor status differs from fixed warning set')
  assertCondition(finalWarnings.every((issue) => issue.confirmation?.acknowledged === true), 'Doctor warning confirmation was not acknowledged')
  assertCondition(report.schemaVersion === 7, 'Doctor schema is not 7')
  assertCondition(manifest.schemaVersion === 1 && manifest.isFinal === true, 'final Delivery Manifest contract failed')
  assertCondition(manifest.targets.every((target: Record<string, unknown>) => target.status === 'ready'), 'final Manifest has a non-ready target')
  assertCondition(JSON.stringify(manifest.targets.map((target: Record<string, unknown>) => target.target).sort()) === JSON.stringify([...project.enabledTargets].sort()), 'Manifest target closure differs from Project targets')
  assertCondition(project.sourceOrigin.kind === 'catalog' && report.project.sourceOrigin.kind === 'catalog', 'Doctor sourceOrigin linkage failed')
  assertCondition(report.project.schemaVersion === 10, 'Doctor Project schema is not 10')
  const projection: DoctorArtifactProjection[] = manifest.entries.map((entry) => ({
    target: entry.target,
    path: entry.path,
    mediaType: entry.mediaType,
    byteLength: entry.byteLength,
    sha256: entry.sha256,
    sourceRuleIds: entry.ruleRefs,
  }))
  assertCondition(JSON.stringify(report.artifacts) === JSON.stringify(projection), 'Doctor artifact projection differs from Manifest')
  assertCondition(manifest.entries.every((entry) => entry.path !== 'icon-doctor.json'), 'Doctor leaked into Manifest entries')

  const exportZip = unpackZip(exported.bytes)
  const entries = await describeArchive(exportZip)
  const expectedPaths = [...manifest.entries.map((entry) => expectedArchivePath(entry)), 'icon-doctor.json'].sort()
  assertCondition(JSON.stringify(entries.map(({ path }) => path).sort()) === JSON.stringify(expectedPaths), 'ZIP entry set differs from final Manifest plus Doctor')
  const entryByPath = new Map(entries.map((entry) => [entry.path, entry]))
  for (const entry of manifest.entries) {
    const archivePath = expectedArchivePath(entry)
    const actual = entryByPath.get(archivePath)
    assertCondition(actual?.byteLength === entry.byteLength && actual.sha256 === entry.sha256, `ZIP Artifact closure failed for ${archivePath}`)
  }
  const licenseBytes = exportZip['SOURCE-LICENSES.txt']
  assertCondition(licenseBytes, 'ZIP is missing source license metadata')
  const licenseText = new TextDecoder().decode(licenseBytes)
  assertCondition(licenseText.includes('Provider: iconify'), 'source license Provider metadata is missing')
  assertCondition(licenseText.includes(`Brand: ${modeConfig.brand ? 'Yes' : 'No'}`), 'source license Brand metadata is missing')
  assertCondition(licenseText.includes(modeConfig.brand
    ? 'Attribution: Simple Icons by Simple Icons Collaborators'
    : 'Attribution: Material Design Icons by Pictogrammers'), 'source license attribution metadata is missing')
  const sourceLicense = project.source.provenance.license
  assertCondition(manifest.entries.every((entry) => entry.licenseRefs.some((license) => canonicalJson(license) === canonicalJson(sourceLicense))), 'Manifest license metadata is not bound to the source')

  const doctorBytes = exportZip['icon-doctor.json']
  assertCondition(doctorBytes, 'ZIP is missing icon-doctor.json')
  const packagedDoctor = JSON.parse(new TextDecoder().decode(doctorBytes)) as {
    deliveryManifest?: { identity?: string }
  }
  assertCondition(JSON.stringify(packagedDoctor) === JSON.stringify(report), 'packaged Doctor differs from validated Doctor')
  assertCondition(new TextDecoder().decode(doctorBytes).endsWith('\n'), 'packaged Doctor JSON is missing newline')

  return {
    mode,
    nowIso: new Date().toISOString(),
    trace,
    selected: identity,
    selectedBrand: entry.brand,
    record: {
      provider: record.provider,
      registryId: record.registryId,
      registryVersion: record.registryVersion,
      registryHash: record.registryHash,
      resolverId: record.resolverId,
      resolverVersion: record.resolverVersion,
      resolverHash: record.resolverHash,
      rawAssetSha256: record.rawAssetSha256,
      sourceUrl: record.sourceUrl,
      author: record.author,
      license: record.license,
      brand: record.brand,
    },
    source: {
      kind: catalog.canonicalAsset.kind,
      sha256: catalog.sha256,
      canonicalAssetSha256: project.source.canonicalAsset.sha256,
      normalizedAssetSha256: project.source.provenance.normalizedAssetSha256,
      rawAssetSha256: project.source.provenance.rawAssetSha256,
      canonicalSourceSha256,
      rawSourceSha256,
    },
    project: {
      filename: saved.filename,
      byteLength: saved.bytes.byteLength,
      sha256: await sha256Hex(saved.bytes),
      document: projectJson,
      entrySet: Object.keys(projectZip).sort(),
      canonicalJsonNewline: projectJsonText.endsWith('\n'),
      roundTripExact,
    },
    export: {
      filename: exported.filename,
      byteLength: exported.bytes.byteLength,
      sha256: await sha256Hex(exported.bytes),
      report,
      manifest,
      artifactProjection: projection,
      entries,
      nonDoctorEntries: entries.filter(({ path }) => path !== 'icon-doctor.json'),
      doctor: {
        byteLength: doctorBytes.byteLength,
        sha256: await sha256Hex(doctorBytes),
        exportedAt: report.exportedAt,
      },
      licenseText,
    },
  }
}

const directSeamWindow = window as typeof window & {
  __icon109DirectSeam?: { capture: (mode: Mode) => Promise<unknown> }
}
directSeamWindow.__icon109DirectSeam = Object.freeze({ capture })
