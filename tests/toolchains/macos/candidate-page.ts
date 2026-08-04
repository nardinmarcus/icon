import { sha256Hex } from '../../../src/export/artifact'
import {
  macosCandidateCompilerDeclaration,
} from '../../../src/export/compiler-dependencies'
import { encodeRgbaPng } from '../../../src/export/png'
import { unpackZip } from '../../../src/export/zip'
import { createDefaultProject } from '../../../src/model/project'
import type { ImportedRaster, ProjectDocument } from '../../../src/model/types'
import { compileMacosCandidate } from '../../../src/platforms/macos/candidate-compiler'
import { materializeMacosCandidateExport } from '../../../src/platforms/macos/materializer'

declare global {
  interface Window {
    generateMacosCandidate: typeof generateMacosCandidate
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
    name: 'Issue 123 Phase A source',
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
  const base = createDefaultProject(identified)
  return {
    ...base,
    name: 'Issue 123 Phase A macOS candidate',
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

async function generateMacosCandidate() {
  const input = await project()
  const result = await compileMacosCandidate(input)
  const materialized = await materializeMacosCandidateExport(result.bytes)
  const entries = unpackZip(result.bytes)
  return {
    filename: result.filename,
    zipBytes: Array.from(result.bytes),
    report: result.report,
    manifest: result.manifest,
    inputSourceSha256: input.source.sha256,
    compilerDeclaration: macosCandidateCompilerDeclaration,
    zipEntryPaths: Object.keys(entries).sort(),
    doctorBytes: Array.from(entries['icon-doctor.json'] ?? []),
    materializedFiles: Object.fromEntries(Object.entries(materialized.files).map(([relativePath, bytes]) => [
      relativePath,
      Array.from(bytes),
    ])),
  }
}

Object.assign(window, { generateMacosCandidate })
