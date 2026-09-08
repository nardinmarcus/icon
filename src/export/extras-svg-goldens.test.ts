// @vitest-environment jsdom

/*
 * Issue #120 committed golden vectors for the Extras SVG format. Three vector
 * classes follow the existing fixture-golden conventions (see
 * fixtures/extras/webp): an eligible path-only project, an edge case at the
 * bounded-trim boundary, and an ineligible raster project. The serialized SVG
 * outputs are pure deterministic UTF-8, so byte identity holds by construction;
 * the committed bytes pin that construction and the browser spec
 * (tests/e2e/svg-extras.spec.ts) proves it through the real request path.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { importPathOnlySvg } from '../import/svg'
import { createDefaultProject } from '../model/project'
import type { ImportedRaster, ImportedSvg, ProjectDocument } from '../model/types'
import { sha256Hex } from './artifact'
import { createExtrasCompiler } from './extras-compiler'
import { unpackZip } from './zip'

const repoRoot = path.resolve(__dirname, '..', '..')
const goldenRoot = path.join(repoRoot, 'fixtures', 'extras', 'svg')
const textEncoder = new TextEncoder()

type GoldensFile = Readonly<{
  generator: string
  project: Readonly<{
    source: string
    background: { kind: 'solid', red: number, green: number, blue: number, alpha: number }
    foreground: { scale: string, positionX: number, positionY: number, padding: number, trimPerVector: true, effect: 'none' }
  }>
  request: Readonly<{ outputs: [], svg: true }>
  vectors: readonly Readonly<{
    name: string
    source: string
    sourceSha256: string
    trim?: boolean
    output?: string
    byteLength?: number
    sha256?: string
    expectedCode?: string
  }>[]
}>

const goldensFile = JSON.parse(readFileSync(path.join(goldenRoot, 'goldens.json'), 'utf8')) as GoldensFile

function sourceFile(name: string): Uint8Array {
  return new Uint8Array(readFileSync(path.join(goldenRoot, name)))
}

async function importGoldenSvg(name: string): Promise<ImportedSvg> {
  const bytes = sourceFile(name)
  const text = new TextDecoder().decode(bytes)
  return importPathOnlySvg({ name, text, byteLength: bytes.byteLength })
}

// The project is exactly the Workbench default project for a fresh upload
// (createDefaultProject), matching the goldens.json receipt, so the browser
// spec reproduces the bytes through the real user flow without editing the
// recipe.
async function projectFor(source: ImportedSvg, trim: boolean): Promise<ProjectDocument> {
  const project = createDefaultProject(source, { kind: 'upload' })
  if (!trim) return project
  return {
    ...project,
    recipe: {
      ...project.recipe,
      foreground: { ...project.recipe.foreground, trim: true },
    },
  }
}

describe('committed Extras SVG golden vectors', () => {
  const serializableVectors = goldensFile.vectors.filter((vector) => vector.output !== undefined)

  it.each(serializableVectors.map((vector) => [vector.name, vector] as const))(
    'reproduces the committed %j serialization byte-for-byte through the full request path',
    async (_name, vector) => {
      expect(vector.sha256).toMatch(/^sha256-[a-f0-9]{64}$/)
      const source = await importGoldenSvg(vector.source)
      expect(`sha256-${await sha256Hex(textEncoder.encode(new TextDecoder().decode(sourceFile(vector.source))))}`)
        .toBe(vector.sourceSha256)

      const compiler = createExtrasCompiler()
      const attempt = await compiler.createAttempt(await projectFor(source, vector.trim === true), {
        outputs: [],
        svg: true,
      })
      const bundle = await attempt.compile()
      const svgBytes = unpackZip(bundle.bytes)['svg/icon.svg']!

      const committed = sourceFile(vector.output!)
      expect(svgBytes.byteLength).toBe(vector.byteLength)
      expect(`sha256-${await sha256Hex(svgBytes)}`).toBe(vector.sha256)
      expect(svgBytes.byteLength).toBe(committed.byteLength)
      expect(svgBytes.every((byte, index) => byte === committed[index])).toBe(true)
    },
  )

  it('rejects the ineligible raster vector with the typed core reason and produces no archive', async () => {
    const vector = goldensFile.vectors.find((entry) => entry.expectedCode !== undefined)
    expect(vector?.expectedCode).toBe('extras.svg.source-raster')

    const committed = sourceFile(vector!.source)
    expect(`sha256-${await sha256Hex(committed)}`).toBe(vector!.sourceSha256)
    const normalizedPng = new Uint8Array(committed)
    const raster: ImportedRaster = {
      kind: 'raster',
      name: vector!.source,
      byteLength: normalizedPng.byteLength,
      originalMediaType: 'image/png',
      width: 1,
      height: 1,
      rgba: new Uint8ClampedArray([17, 34, 51, 255]),
      alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
      normalizedPng,
      sha256: `sha256-${await sha256Hex(normalizedPng)}`,
    }
    const project: ProjectDocument = {
      ...createDefaultProject(raster, { kind: 'upload' }),
      name: 'Extras SVG golden ineligible',
    }

    const compiler = createExtrasCompiler()
    await expect(compiler.createAttempt(project, { outputs: [], svg: true }))
      .rejects.toMatchObject({ code: vector!.expectedCode })
  })
})
