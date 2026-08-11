import { sha256Hex } from '../../../src/export/artifact'
import { createDeliveryCompiler } from '../../../src/export/delivery-compiler'
import { encodeRgbaPng } from '../../../src/export/png'
import { unpackZip } from '../../../src/export/zip'
import { createDefaultProject } from '../../../src/model/project'
import type { ImportedRaster, ProjectDocument } from '../../../src/model/types'

declare global {
  const __APP_VERSION__: string

  interface Window {
    generateFormalMacosDelivery: typeof generateFormalMacosDelivery
  }
}

function source(): ImportedRaster {
  const rgba = new Uint8ClampedArray([
    244, 92, 67, 255,
    36, 140, 214, 255,
    99, 201, 121, 255,
    252, 211, 77, 255,
  ])
  const normalizedPng = encodeRgbaPng(2, 2, rgba)
  return {
    kind: 'raster',
    name: 'Issue 123 formal native source',
    byteLength: normalizedPng.byteLength,
    originalMediaType: 'image/png',
    width: 2,
    height: 2,
    rgba,
    alphaBounds: { minX: 0, minY: 0, width: 2, height: 2 },
    normalizedPng,
    sha256: '',
  }
}

async function project(): Promise<ProjectDocument> {
  const input = source()
  const identified = { ...input, sha256: await sha256Hex(input.normalizedPng) }
  return {
    ...createDefaultProject(identified),
    name: 'Issue 123 formal macOS native acceptance',
    enabledTargets: ['macos'],
    overrides: {
      macos: {
        recipe: {
          foreground: { scale: 0.82, positionX: 0.1, positionY: -0.06 },
        },
      },
    },
  }
}

async function generateFormalMacosDelivery() {
  const input = await project()
  const compiler = createDeliveryCompiler()
  const attempt = await compiler.createAttempt(input)
  await attempt.prepare()
  const finalized = await attempt.finalize()
  const manifest = attempt.manifest
  const entries = manifest.entries.filter(({ target }) => target === 'macos')
  const files = Object.fromEntries(entries.map((entry) => {
    const bytes = attempt.readArtifactBytes(entry.artifactIdentity)
    if (!bytes) throw new Error(`Missing retained formal Artifact bytes for ${entry.path}.`)
    return [entry.path, Array.from(bytes)]
  }))
  const zipEntries = unpackZip(finalized.bytes)
  return {
    filename: finalized.filename,
    zipBytes: Array.from(finalized.bytes),
    report: finalized.report,
    manifest,
    attemptId: attempt.attemptId,
    projectIdentity: attempt.projectIdentity,
    dependencyIdentity: attempt.dependencies.identity,
    inputSourceSha256: input.source.sha256,
    zipEntryPaths: Object.keys(zipEntries).sort(),
    zipFiles: Object.fromEntries(Object.entries(zipEntries)
      .filter(([relativePath]) => relativePath.startsWith('macos/'))
      .map(([relativePath, bytes]) => [relativePath, Array.from(bytes)])),
    doctorBytes: Array.from(zipEntries['icon-doctor.json'] ?? []),
    materializedFiles: files,
  }
}

Object.assign(window, { generateFormalMacosDelivery })
