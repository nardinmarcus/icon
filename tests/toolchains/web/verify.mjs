import { createHash } from 'node:crypto'
import { copyFile, cp, lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { unzipSync } from 'fflate'
import { deliveryArtifactsFromManifest, loadProductExportRuntime } from '../fixture-catalog.mjs'
import { inspectPng } from '../png.mjs'

const root = process.cwd()
const fixtureRoot = path.join(root, 'fixtures/sample-projects/web-toolchain')
const evidenceRoot = path.join(root, '.tmp/toolchains/web')
const sampleRoot = path.join(evidenceRoot, 'input')

function fail(ruleId, file, actual, expected, fix) {
  throw new Error(JSON.stringify({ ruleId, file, actual, expected, fix }))
}

function canonicalize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalize(value[key])}`).join(',')}}`
}

async function readJson(base, relativePath) {
  return JSON.parse(await readFile(path.join(base, relativePath), 'utf8'))
}

function safeArtifactPath(relativePath) {
  if (
    path.isAbsolute(relativePath) ||
    relativePath.split(/[\\/]/).includes('..') ||
    /^[a-z][a-z0-9+.-]*:/i.test(relativePath) ||
    relativePath.startsWith('//')
  ) {
    fail('web.artifact.local-path', relativePath, relativePath, 'a local relative path', 'Remove absolute or parent segments.')
  }

  return path.join(sampleRoot, relativePath)
}

function parsePng(buffer, relativePath) {
  let png
  try {
    png = inspectPng(buffer)
  } catch (error) {
    fail('web.artifact.png-structure', relativePath, error.message, 'decodable static PNG', 'Regenerate the PNG.')
  }
  if (!png.hasSrgbProfile) {
    fail('web.artifact.output-srgb', relativePath, png.chunks, 'sRGB or iCCP chunk', 'Normalize and tag the output as sRGB.')
  }
  return png
}

function parseIco(buffer, relativePath) {
  if (buffer.length < 6 || buffer.readUInt16LE(0) !== 0 || buffer.readUInt16LE(2) !== 1) {
    fail('web.artifact.favicon.frames', relativePath, 'invalid ICO header', 'ICO image header', 'Regenerate favicon.ico.')
  }

  const count = buffer.readUInt16LE(4)
  if (buffer.length < 6 + count * 16) {
    fail('web.artifact.favicon.frames', relativePath, 'truncated directory', 'complete ICO directory', 'Regenerate favicon.ico.')
  }

  return Array.from({ length: count }, (_, index) => {
    const entry = 6 + index * 16
    const width = buffer[entry] || 256
    const height = buffer[entry + 1] || 256
    const byteLength = buffer.readUInt32LE(entry + 8)
    const imageOffset = buffer.readUInt32LE(entry + 12)
    if (imageOffset + byteLength > buffer.length) {
      fail('web.artifact.favicon.frames', relativePath, 'invalid frame bounds', 'frame inside ICO file', 'Regenerate favicon.ico.')
    }

    const payload = buffer.subarray(imageOffset, imageOffset + byteLength)
    let payloadDimensions
    const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    if (payload.subarray(0, pngSignature.length).equals(pngSignature)) {
      const parsed = parsePng(payload, `${relativePath}#frame-${index}`)
      payloadDimensions = { widthPx: parsed.width, heightPx: parsed.height }
    } else if (payload.length >= 40 && payload.readUInt32LE(0) >= 40) {
      const headerSize = payload.readUInt32LE(0)
      const bitCount = payload.readUInt16LE(14)
      payloadDimensions = {
        widthPx: Math.abs(payload.readInt32LE(4)),
        heightPx: Math.abs(payload.readInt32LE(8)) / 2,
      }
      const xorStride = Math.ceil((payloadDimensions.widthPx * bitCount) / 32) * 4
      const andStride = Math.ceil(payloadDimensions.widthPx / 32) * 4
      const expectedLength = headerSize +
        xorStride * payloadDimensions.heightPx +
        andStride * payloadDimensions.heightPx
      if (bitCount !== 32 || payload.length !== expectedLength) {
        fail(
          'web.artifact.favicon.frames',
          `${relativePath}#frame-${index}`,
          { bitCount, bytes: payload.length },
          { bitCount: 32, bytes: expectedLength },
          'Regenerate a complete 32-bit ICO bitmap payload.',
        )
      }
    } else {
      fail(
        'web.artifact.favicon.frames',
        `${relativePath}#frame-${index}`,
        'unknown frame payload',
        'PNG or ICO bitmap payload',
        'Regenerate favicon.ico.',
      )
    }

    if (payloadDimensions.widthPx !== width || payloadDimensions.heightPx !== height) {
      fail(
        'web.artifact.favicon.frames',
        `${relativePath}#frame-${index}`,
        payloadDimensions,
        { widthPx: width, heightPx: height },
        'Regenerate favicon.ico with matching directory and payload dimensions.',
      )
    }
    return { widthPx: width, heightPx: height }
  })
}

const runtime = await loadProductExportRuntime(root)
const { fixtureCatalog, validateClosedDoctorReport } = runtime
const { spec, artifacts: contract } = fixtureCatalog.get('web')
await mkdir(evidenceRoot, { recursive: true })
await rm(sampleRoot, { recursive: true, force: true })
await cp(fixtureRoot, sampleRoot, { recursive: true })

const generatedPaths = []
if (process.env.ICON_EXPORT_ZIP) {
  const exportZip = path.resolve(root, process.env.ICON_EXPORT_ZIP)
  const entries = unzipSync(await readFile(exportZip))
  const report = JSON.parse(Buffer.from(entries['icon-doctor.json']).toString('utf8'))
  const webFixture = report.fixtures?.find((fixture) => fixture.target === 'web')
  let deliveryArtifacts
  try {
    await validateClosedDoctorReport(report)
    deliveryArtifacts = await deliveryArtifactsFromManifest(runtime, report, entries)
  } catch (error) {
    fail(
      'web.generated-doctor',
      exportZip,
      error instanceof Error ? error.message : 'invalid Doctor report',
      'a closed Doctor v7 report with exact warning bindings',
      'Generate the current Web MVP product ZIP.',
    )
  }
  if (
    report.schemaVersion !== 7
    || webFixture?.profile !== 'mvp'
  ) {
    fail('web.generated-profile', exportZip, { status: report.status, schemaVersion: report.schemaVersion, profile: webFixture?.profile }, 'a closed Doctor v7 Web MVP export', 'Generate the current Web MVP product ZIP.')
  }
  const webArtifacts = deliveryArtifacts.filter((artifact) => artifact.target === 'web')
  for (const artifact of webArtifacts) {
    const entryPath = `web/${artifact.path}`
    const bytes = entries[entryPath]
    const contractArtifact = contract.artifacts.find((candidate) => candidate.pathTemplate === artifact.path)
    if (
      !contractArtifact ||
      !bytes ||
      bytes.byteLength !== artifact.byteLength ||
      createHash('sha256').update(bytes).digest('hex') !== artifact.sha256
    ) {
      fail('web.generated-input-integrity', entryPath, 'missing or changed bytes', 'Doctor-verified contract artifact', 'Regenerate the product export ZIP.')
    }
    const destination = safeArtifactPath(artifact.path)
    await mkdir(path.dirname(destination), { recursive: true })
    await writeFile(destination, bytes)
    generatedPaths.push(artifact.path)
  }
  if (generatedPaths.length !== 8) {
    fail('web.generated-profile', exportZip, generatedPaths, 'the 8 Web MVP artifacts', 'Generate the current Web MVP product ZIP.')
  }
}

const fragment = await readJson(sampleRoot, 'manifest-icons.fragment.json')
const baseManifest = await readJson(root, 'tests/toolchains/web/app/manifest.base.webmanifest')

if ('icons' in baseManifest) {
  fail(
    'web.integration.partial-manifest',
    'manifest.base.webmanifest',
    'icons already present',
    'base manifest without icons',
    'Remove icons or use an explicit replacement workflow.',
  )
}

if (canonicalize(fragment.icons) !== canonicalize(spec.spec.manifestFragment.icons)) {
  fail(
    'web.manifest.image-resource',
    'manifest-icons.fragment.json',
    fragment.icons,
    spec.spec.manifestFragment.icons,
    'Regenerate the fragment from the fixture.',
  )
}

const contractByPath = new Map(contract.artifacts.map((artifact) => [artifact.pathTemplate, artifact]))
for (const [index, icon] of fragment.icons.entries()) {
  const artifact = contractByPath.get(icon.src)
  const match = /^(\d+)x(\d+)$/.exec(icon.sizes)
  const expectedPurpose = artifact?.artifactId.includes('maskable') ? 'maskable' : 'any'
  if (
    !artifact ||
    artifact.kind !== 'raster' ||
    !match ||
    artifact.widthPx !== Number(match[1]) ||
    artifact.heightPx !== Number(match[2]) ||
    artifact.mediaType !== icon.type ||
    expectedPurpose !== icon.purpose
  ) {
    fail(
      'web.manifest.image-resource',
      `manifest-icons.fragment.json#icons[${index}]`,
      icon,
      'an icon entry matching the artifact contract path, dimensions, type, and purpose',
      'Regenerate the fragment and artifacts from the same fixture bundle.',
    )
  }
}

const mergedManifest = { ...baseManifest, icons: fragment.icons }

const files = []
for (const artifact of contract.artifacts) {
  const artifactPath = safeArtifactPath(artifact.pathTemplate)
  const stats = await lstat(artifactPath)
  if (stats.isSymbolicLink() || !stats.isFile() || stats.size === 0) {
    fail(
      artifact.sourceRuleIds[0],
      artifact.pathTemplate,
      { symlink: stats.isSymbolicLink(), bytes: stats.size },
      'non-empty regular file',
      'Regenerate the artifact inside the sample directory.',
    )
  }

  const buffer = await readFile(artifactPath)
  let dimensions
  if (artifact.kind === 'raster') {
    dimensions = parsePng(buffer, artifact.pathTemplate)
    if (dimensions.width !== artifact.widthPx || dimensions.height !== artifact.heightPx) {
      fail(
        artifact.sourceRuleIds[0],
        artifact.pathTemplate,
        dimensions,
        { width: artifact.widthPx, height: artifact.heightPx },
        'Regenerate the PNG at the fixture dimensions.',
      )
    }
  }

  if (artifact.kind === 'ico') {
    const frames = parseIco(buffer, artifact.pathTemplate)
    if (canonicalize(frames) !== canonicalize(artifact.frames)) {
      fail(
        artifact.sourceRuleIds[0],
        artifact.pathTemplate,
        frames,
        artifact.frames,
        'Regenerate the ICO with the required frames.',
      )
    }
  }

  files.push({
    path: artifact.pathTemplate,
    source: generatedPaths.includes(artifact.pathTemplate) ? 'product-export' : 'fixed-full-contract-fixture',
    bytes: stats.size,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    ...(dimensions ? { dimensions } : {}),
  })
}

const publicRoot = path.join(evidenceRoot, 'public')
await rm(publicRoot, { recursive: true, force: true })
await mkdir(publicRoot, { recursive: true })
for (const publicPath of [
  'favicon.ico',
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png',
  'icon-192-maskable.png',
  'icon-512-maskable.png',
]) {
  await copyFile(path.join(sampleRoot, publicPath), path.join(publicRoot, publicPath))
}
await writeFile(path.join(publicRoot, 'manifest.webmanifest'), `${JSON.stringify(mergedManifest, null, 2)}\n`)

await writeFile(
  path.join(evidenceRoot, 'artifact-validation.json'),
  `${JSON.stringify(
    {
      status: 'passed',
      spec: { fixtureId: spec.fixtureId, fixtureVersion: spec.fixtureVersion, fixtureHash: spec.fixtureHash },
      contract: {
        fixtureId: contract.fixtureId,
        fixtureVersion: contract.fixtureVersion,
        fixtureHash: contract.fixtureHash,
      },
      files,
      generatedInput: process.env.ICON_EXPORT_ZIP ? {
        zip: path.relative(root, path.resolve(root, process.env.ICON_EXPORT_ZIP)),
        paths: generatedPaths.sort(),
      } : null,
    },
    null,
    2,
  )}\n`,
)

process.stdout.write(`Validated ${files.length} Web artifacts against ${contract.fixtureId}.\n`)
