import { createServer } from 'vite'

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
  const expectedZipPaths = [
    ...manifest.entries.map(runtime.deliveryManifestArchivePath),
    'icon-doctor.json',
  ].sort()
  const actualZipPaths = Object.keys(entries).sort()
  if (JSON.stringify(actualZipPaths) !== JSON.stringify(expectedZipPaths)) {
    throw new Error('Product export ZIP closure differs from the Delivery Manifest.')
  }
  return artifacts
}

export async function loadFixtureBundle(root, platform) {
  const fixtureCatalog = await loadFixtureCatalog(root)
  return fixtureCatalog.get(platform)
}
