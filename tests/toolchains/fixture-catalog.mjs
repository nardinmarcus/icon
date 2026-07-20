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
    const invalid = (await fixtureCatalog.verifyIntegrity()).filter((result) => !result.valid)
    if (invalid.length > 0) {
      throw new Error(`Fixture integrity failed: ${JSON.stringify(invalid)}`)
    }
    if (!includeZip) return { fixtureCatalog, validateClosedDoctorReport }
    const { unpackZip } = await server.ssrLoadModule('/src/export/zip.ts')
    return { fixtureCatalog, unpackZip, validateClosedDoctorReport }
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

export async function loadFixtureBundle(root, platform) {
  const fixtureCatalog = await loadFixtureCatalog(root)
  return fixtureCatalog.get(platform)
}
