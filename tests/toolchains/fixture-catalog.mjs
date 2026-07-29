import { createServer } from 'vite'
import { createHash } from 'node:crypto'

async function loadRuntime(root, includeZip) {
  const previousNodeEnv = process.env.NODE_ENV
  let server

  try {
    server = await createServer({
      root,
      appType: 'custom',
      logLevel: 'silent',
      server: { middlewareMode: true },
    })
    const { fixtureCatalog } = await server.ssrLoadModule('/src/platforms/fixtures/catalog.ts')
    const { foregroundEffectsFixture } = await server.ssrLoadModule('/src/render/effects.ts')
    const { validateClosedDoctorReport } = await server.ssrLoadModule('/src/diagnostics/confirmation.ts')
    const {
      deliveryManifestArchivePath,
      doctorArtifactProjectionFromManifest,
      verifyDeliveryManifestRevision,
    } = await server.ssrLoadModule('/src/export/delivery-manifest.ts')
    const invalid = (await fixtureCatalog.verifyIntegrity()).filter((result) => !result.valid)
    if (invalid.length > 0) {
      throw new Error(`Fixture integrity failed: ${JSON.stringify(invalid)}`)
    }
    if (!includeZip) return { fixtureCatalog, validateClosedDoctorReport }
    const { unpackZip } = await server.ssrLoadModule('/src/export/zip.ts')
    return {
      deliveryManifestArchivePath,
      doctorArtifactProjectionFromManifest,
      fixtureCatalog,
      foregroundEffectsFixture,
      unpackZip,
      validateClosedDoctorReport,
      verifyDeliveryManifestRevision,
    }
  } finally {
    try {
      await server?.close()
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV
      else process.env.NODE_ENV = previousNodeEnv
    }
  }
}

export async function loadFixtureCatalog(root) {
  return (await loadRuntime(root, false)).fixtureCatalog
}

export async function loadProductExportRuntime(root) {
  return loadRuntime(root, true)
}

export async function deliveryArtifactsFromManifest(runtime, report, entries) {
  const manifest = report.deliveryManifest
  if (manifest === undefined) {
    throw new Error('Product export requires a final Delivery Manifest.')
  }
  await runtime.verifyDeliveryManifestRevision(manifest)
  if (!manifest.isFinal || manifest.targets.some((state) => state?.status !== 'ready')) {
    throw new Error('Product export Delivery Manifest is not a final ready revision.')
  }
  const artifacts = runtime.doctorArtifactProjectionFromManifest(manifest)
  if (JSON.stringify(artifacts) !== JSON.stringify(report.artifacts)) {
    throw new Error('doctor.manifest-projection: Doctor artifacts differ from the Delivery Manifest.')
  }
  for (const { target } of manifest.targets) {
    const fixtures = report.fixtures.filter((fixture) => fixture?.target === target)
    if (fixtures.length !== 1) {
      throw new Error(`doctor.manifest-fixture: Doctor must declare one fixture identity for ${target}.`)
    }
    const [fixture] = fixtures
    for (const entry of manifest.entries.filter((candidate) => candidate.target === target)) {
      const spec = entry.fixtureRefs.filter((reference) => reference?.kind === 'platform-spec')
      const contract = entry.fixtureRefs.filter((reference) => reference?.kind === 'artifact-contract')
      if (
        spec.length !== 1
        || contract.length !== 1
        || spec[0].id !== fixture.spec?.id
        || spec[0].version !== fixture.spec?.version
        || spec[0].hash !== fixture.spec?.hash
        || spec[0].profile !== fixture.profile
        || contract[0].id !== fixture.contract?.id
        || contract[0].version !== fixture.contract?.version
        || contract[0].hash !== fixture.contract?.hash
        || contract[0].profile !== fixture.profile
      ) {
        throw new Error(`doctor.manifest-fixture: Doctor and Manifest fixture identity differ for ${entry.artifactIdentity}.`)
      }
    }
  }
  if (report.fixtures.length !== manifest.targets.length) {
    throw new Error('doctor.manifest-fixture: Doctor and Manifest target fixture sets differ.')
  }
  const renderingFixtures = report.renderingFixtures
  const expectedRenderingFixture = runtime.foregroundEffectsFixture
  if (
    !Array.isArray(renderingFixtures)
    || renderingFixtures.length !== 1
    || renderingFixtures[0]?.id !== expectedRenderingFixture.fixtureId
    || renderingFixtures[0]?.version !== expectedRenderingFixture.fixtureVersion
    || renderingFixtures[0]?.hash !== expectedRenderingFixture.fixtureHash
  ) {
    throw new Error('doctor.manifest-fixture: Doctor rendering fixture identity differs from the compiler authority.')
  }
  const expectedZipPaths = [
    ...manifest.entries.map(runtime.deliveryManifestArchivePath),
    'icon-doctor.json',
  ].sort()
  const actualZipPaths = Object.keys(entries).sort()
  if (JSON.stringify(actualZipPaths) !== JSON.stringify(expectedZipPaths)) {
    throw new Error('Product export ZIP closure differs from the Delivery Manifest.')
  }
  const reportBytes = entries['icon-doctor.json']
  const canonicalReportBytes = Buffer.from(`${JSON.stringify(report, null, 2)}\n`)
  if (!reportBytes || !Buffer.from(reportBytes).equals(canonicalReportBytes)) {
    throw new Error('Product export Doctor envelope bytes differ from canonical serialization.')
  }
  for (const entry of manifest.entries) {
    const entryPath = runtime.deliveryManifestArchivePath(entry)
    const bytes = entries[entryPath]
    const sha256 = bytes ? createHash('sha256').update(bytes).digest('hex') : undefined
    if (!bytes || bytes.byteLength !== entry.byteLength || sha256 !== entry.sha256) {
      throw new Error(`Product export ${entryPath} differs from the Delivery Manifest.`)
    }
  }
  return artifacts
}

export async function loadFixtureBundle(root, platform) {
  const fixtureCatalog = await loadFixtureCatalog(root)
  return fixtureCatalog.get(platform)
}
