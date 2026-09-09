#!/usr/bin/env node
/*
 * Deterministic repo-owned libwebp 1.6.0 encoder-only WASM builder (issue #119).
 *
 * Pipeline (fail closed on every step):
 *   1. acquire the official libwebp 1.6.0 tarball and verify byte length + SHA-256;
 *   2. extract the frozen allowlist twice into two fresh temporary build roots;
 *   3. run the digest-pinned emscripten/emsdk container twice with frozen flags and environment;
 *   4. require byte equality of webp-encoder.js and webp-encoder.wasm across both builds;
 *   5. execute the real codec inside the container against deterministic fixtures for both
 *      builds, require identical lossless VP8L output, and derive the committed goldens;
 *   6. publish public/codecs/libwebp-1.6.0/*, the fixture goldens, and the generated
 *      runtime manifest module.
 *
 * Ordinary app builds never invoke this script: production only consumes checked-in assets.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const toolsRoot = path.join(repoRoot, 'tools', 'libwebp')

const IMAGE = 'emscripten/emsdk@sha256:46566098d0e12a11aed071a4aaa20e6a626ab3d011a246846ae2423a21b659d9'
const TOOLCHAIN_EMSCRIPTEN = '4.0.10'
const TOOLCHAIN_NODE = '22.16.0'

const UPSTREAM_TAG = 'v1.6.0'
const UPSTREAM_COMMIT = '4fa21912338357f89e4fd51cf2368325b59e9bd9'
const TARBALL_URL = 'https://storage.googleapis.com/downloads.webmproject.org/releases/webp/libwebp-1.6.0.tar.gz'
const TARBALL_BYTES = 4296070
const TARBALL_SHA256 = 'e4ab7009bf0629fd11982d4c2aa83964cf244cffba7347ecd39019a9e38c4564'
const COPYING_SHA256 = '5aec868f669e384a22372a4e8a1a6cd7d44c64cd451f960ca69cc170d1e13acf'
const PATENTS_SHA256 = 'cc3273e0694ea5896145e0677699b53471b03ea43021ddc50e7923fbb9f5023c'

const BUILD_ENVIRONMENT = { LC_ALL: 'C', TZ: 'UTC', PYTHONHASHSEED: '0', SOURCE_DATE_EPOCH: '1751934000' }
const EMCC_FLAGS = [
  '-O3',
  '-DNDEBUG',
  '--no-entry',
  '-sSTRICT=1',
  '-sMODULARIZE=1',
  '-sEXPORT_ES6=1',
  '-sEXPORT_NAME=createIconLibwebpEncoder',
  '-sENVIRONMENT=worker',
  '-sFILESYSTEM=0',
  '-sDYNAMIC_EXECUTION=0',
  '-sALLOW_MEMORY_GROWTH=1',
  '-sINITIAL_MEMORY=134217728',
  // Issue #121 calibration: VP8L method=6 at the envelope's 4096-pixel ceiling needs
  // ~1 GiB of encoder workspace (measured: 3072 px already peaks at 447 MiB, and the
  // requirement scales superlinearly with the pixel count). The allocation CEILING is
  // not an encoder input — output bytes stay identical; the goldens prove it.
  '-sMAXIMUM_MEMORY=2147483648',
  '-sSTACK_SIZE=5242880',
  '-sMALLOC=emmalloc',
  '-sASSERTIONS=0',
  '-sEXPORTED_RUNTIME_METHODS=HEAPU8',
  '-sERROR_ON_UNDEFINED_SYMBOLS=1',
  '-sEXPORTED_FUNCTIONS=_malloc,_free,_icon_webp_encode,_icon_webp_result_ptr,_icon_webp_result_size,_icon_webp_result_clear,_icon_webp_encoder_version',
]

const EXTRACTION_ALLOWLIST_PREFIXES = ['sharpyuv/', 'src/enc/', 'src/dsp/', 'src/utils/', 'src/webp/']
const EXTRACTION_ALLOWLIST_FILES = ['AUTHORS', 'COPYING', 'PATENTS']
const EXTRACTION_DEC_HEADERS = 'src/dec/'

const MANIFEST_DECLARATION = {
  id: 'icon-repo-libwebp-webp-encoder',
  version: '1.6.0',
  contractPrefix: 'rgba8-srgb:lossless-q100-method6-graph-exact-scalar-single-thread',
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function fail(message) {
  throw new Error(`build-libwebp-encoder: ${message}`)
}

function run(command, args, options = {}) {
  return execFileSync(command, args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', ...options })
}

function containerRun(mountDir, command, args) {
  const envArgs = Object.entries(BUILD_ENVIRONMENT).flatMap(([key, value]) => ['-e', `${key}=${value}`])
  return run('docker', ['run', '--rm', ...envArgs, '-v', `${mountDir}:/src`, '-w', '/src', IMAGE, command, ...args])
}

function assertArchiveSanity(memberNames) {
  const seen = new Set()
  for (const rawName of memberNames) {
    const name = rawName.replace(/\/$/, '')
    if (name === '') continue
    if (path.isAbsolute(name) || name.split('/').includes('..')) fail(`unsafe archive member: ${rawName}`)
    if (seen.has(name)) fail(`duplicate archive member: ${rawName}`)
    seen.add(name)
  }
}

function assertExtractedTree(buildRoot) {
  const allowed = (relative) =>
    EXTRACTION_ALLOWLIST_FILES.includes(relative)
    || EXTRACTION_ALLOWLIST_PREFIXES.some((prefix) => relative.startsWith(prefix))
    || (relative.startsWith(EXTRACTION_DEC_HEADERS) && relative.endsWith('.h'))
  const visit = (current, relative) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) fail(`extracted tree contains a symbolic link: ${relative}${entry.name}`)
      const childRelative = relative ? `${relative}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        visit(path.join(current, entry.name), childRelative)
        continue
      }
      if (!entry.isFile()) fail(`extracted tree contains a non-regular file: ${childRelative}`)
      if (!allowed(childRelative)) fail(`extracted tree member outside the frozen allowlist: ${childRelative}`)
    }
  }
  visit(buildRoot, '')
  for (const required of EXTRACTION_ALLOWLIST_FILES) {
    if (!existsSync(path.join(buildRoot, required))) fail(`required allowlist member missing from extraction: ${required}`)
  }
}

function extractInto(tarballPath, destinationRoot) {
  assertArchiveSanity(run('tar', ['-tzf', tarballPath]).split('\n'))
  run('tar', [
    '-xzf', tarballPath, '--strip-components=1', '-C', destinationRoot,
    ...EXTRACTION_ALLOWLIST_FILES.map((file) => `libwebp-1.6.0/${file}`),
    ...EXTRACTION_ALLOWLIST_PREFIXES.map((prefix) => `libwebp-1.6.0/${prefix}`),
    `libwebp-1.6.0/${EXTRACTION_DEC_HEADERS}*.h`,
  ])
  assertExtractedTree(destinationRoot)
}

async function acquireTarball(tempRoot) {
  const tarballPath = path.join(tempRoot, 'libwebp-1.6.0.tar.gz')
  const cached = process.env.LIBWEBP_160_TARBALL
  if (cached) {
    if (!existsSync(cached)) fail(`LIBWEBP_160_TARBALL points at a missing file: ${cached}`)
    run('cp', [cached, tarballPath])
  } else {
    run('curl', ['-sSL', '--connect-timeout', '30', '--max-time', '300', '-o', tarballPath, TARBALL_URL])
  }
  const bytes = await readFile(tarballPath)
  if (bytes.byteLength !== TARBALL_BYTES) fail(`tarball byte length ${bytes.byteLength} != ${TARBALL_BYTES}`)
  if (sha256(bytes) !== TARBALL_SHA256) fail('tarball SHA-256 does not match the pinned upstream identity.')
  return tarballPath
}

function prepareBuildRoot(index, tarballPath, tempRoot) {
  const buildRoot = path.join(tempRoot, `build-${index}`)
  mkdirSync(buildRoot)
  extractInto(tarballPath, buildRoot)
  const copying = [
    path.join(toolsRoot, 'encoder-wrapper.c'),
    path.join(toolsRoot, 'encoder-sources.json'),
  ]
  for (const source of copying) run('cp', [source, buildRoot])
  const copyingSha = path.join(buildRoot, 'COPYING')
  if (sha256(readFileSync(copyingSha)) !== COPYING_SHA256) fail('extracted COPYING does not match the pinned identity.')
  if (sha256(readFileSync(path.join(buildRoot, 'PATENTS'))) !== PATENTS_SHA256) fail('extracted PATENTS does not match the pinned identity.')
  return buildRoot
}

function buildOnce(buildRoot) {
  const sources = JSON.parse(readFileSync(path.join(buildRoot, 'encoder-sources.json'), 'utf8'))
  if (!Array.isArray(sources.translationUnits) || sources.translationUnits.length === 0) fail('encoder-sources.json is missing its translation unit list.')
  for (const unit of sources.translationUnits) {
    if (typeof unit !== 'string' || unit.includes('..') || path.isAbsolute(unit)) fail(`unsafe translation unit: ${unit}`)
    if (!existsSync(path.join(buildRoot, unit))) fail(`translation unit missing from verified extraction: ${unit}`)
  }
  containerRun(buildRoot, 'emcc', [...EMCC_FLAGS, '-I.', ...sources.translationUnits, 'encoder-wrapper.c', '-o', 'webp-encoder.js'])
  return {
    js: readFileSync(path.join(buildRoot, 'webp-encoder.js')),
    wasm: readFileSync(path.join(buildRoot, 'webp-encoder.wasm')),
  }
}

// Deterministic versioned integer-only RGBA fixtures (no canvas, no host entropy).
function fixtureRgba(size) {
  const rgba = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const offset = (y * size + x) * 4
      const border = x === 0 || y === 0 || x === size - 1 || y === size - 1
      rgba[offset] = (x * 7 + 12) % 256
      rgba[offset + 1] = (y * 11 + 34) % 256
      rgba[offset + 2] = ((x + y) * 13 + 56) % 256
      rgba[offset + 3] = border ? 255 : 0
    }
  }
  return rgba
}

function smokeProgram(fixturePayload) {
  return `import { readFileSync } from 'node:fs'
const realFetch = globalThis.fetch
globalThis.fetch = async (url) => {
  const target = String(url)
  if (target.startsWith('file://')) {
    return new Response(readFileSync(new URL(target)), { headers: { 'Content-Type': 'application/wasm' } })
  }
  return realFetch(url)
}
const factory = (await import('./webp-encoder.js')).default
const encoder = await factory({ noInitialRun: true })
if (encoder._icon_webp_encoder_version() !== 0x010600) throw new Error('unexpected libwebp encoder version')
const fixtures = ${JSON.stringify(fixturePayload)}
const results = []
for (const fixture of fixtures) {
  const pointer = encoder._malloc(fixture.rgba.length)
  encoder.HEAPU8.set(new Uint8Array(fixture.rgba), pointer)
  try {
    if (!encoder._icon_webp_encode(pointer, fixture.size, fixture.size)) throw new Error('encode failed')
    const resultPointer = encoder._icon_webp_result_ptr()
    const resultSize = encoder._icon_webp_result_size()
    const bytes = encoder.HEAPU8.slice(resultPointer, resultPointer + resultSize)
    encoder._icon_webp_result_clear()
    results.push({ size: fixture.size, bytes: Array.from(bytes) })
  } finally {
    encoder._free(pointer)
  }
}
process.stdout.write(JSON.stringify(results))
`
}

function validateLosslessWebp(bytes, size) {
  if (bytes.byteLength < 30) fail('golden output too short for a RIFF/WEBP/VP8L closure.')
  const ascii = (offset, length) => String.fromCharCode(...bytes.subarray(offset, offset + length))
  if (ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'WEBP' || ascii(12, 4) !== 'VP8L') fail('golden output is not a lossless RIFF/WEBP/VP8L artifact.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(4, true) !== bytes.byteLength - 8) fail('RIFF size does not close.')
  const chunkSize = view.getUint32(16, true)
  const padded = chunkSize + (chunkSize % 2)
  if (20 + padded !== bytes.byteLength) fail('VP8L chunk does not close the file exactly.')
  if (chunkSize % 2 === 1 && bytes[20 + chunkSize] !== 0) fail('odd VP8L chunk padding byte is not zero.')
  if (bytes[20] !== 0x2f) fail('VP8L signature missing.')
  const header = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24)
  if (header >>> 29 !== 0) fail('VP8L version bits are not zero.')
  if ((header & 0x3fff) + 1 !== size || (((header >>> 14) & 0x3fff) + 1) !== size) fail('VP8L dimensions do not match the fixture.')
}

async function smokeAndGoldens(buildRoot) {
  const fixturePayload = [16, 64, 256].map((size) => ({ size, rgba: Array.from(fixtureRgba(size)) }))
  writeFileSync(path.join(buildRoot, 'smoke.mjs'), smokeProgram(fixturePayload))
  const output = containerRun(buildRoot, 'node', ['smoke.mjs'])
  const parsed = JSON.parse(output.trim().split('\n').at(-1))
  const goldens = parsed.map((entry) => {
    const bytes = Uint8Array.from(entry.bytes)
    validateLosslessWebp(bytes, entry.size)
    return { size: entry.size, bytes }
  })
  return goldens
}
function sameBytes(a, b, label) {
  if (a.byteLength !== b.byteLength) fail(`${label} byte length differs between builds.`)
  for (let index = 0; index < a.byteLength; index += 1) {
    if (a[index] !== b[index]) fail(`${label} bytes differ between builds at offset ${index}.`)
  }
}

async function main() {
  if (!existsSync(path.join(toolsRoot, 'encoder-sources.json'))) fail('tools/libwebp/encoder-sources.json is missing.')
  const dockerStatus = run('docker', ['version', '--format', '{{.Server.Os}}/{{.Server.Arch}}'])
  if (!dockerStatus.includes('linux/arm64')) fail(`docker server is not linux/arm64: ${dockerStatus.trim()}`)

  const tempRoot = mkdtempSync(path.join(tmpdir(), 'icon-119-libwebp-build-'))
  try {
    const tarballPath = await acquireTarball(tempRoot)
    const rootA = prepareBuildRoot('a', tarballPath, tempRoot)
    const rootB = prepareBuildRoot('b', tarballPath, tempRoot)

    const artifactA = buildOnce(rootA)
    const artifactB = buildOnce(rootB)
    sameBytes(artifactA.js, artifactB.js, 'webp-encoder.js')
    sameBytes(artifactA.wasm, artifactB.wasm, 'webp-encoder.wasm')

    const goldensA = await smokeAndGoldens(rootA)
    const goldensB = await smokeAndGoldens(rootB)
    for (let index = 0; index < goldensA.length; index += 1) {
      sameBytes(goldensA[index].bytes, goldensB[index].bytes, `golden ${goldensA[index].size}`)
    }

    const workerSource = readFileSync(path.join(repoRoot, 'public', 'codecs', 'libwebp-1.6.0', 'webp-worker.js'))
    const copyingBytes = readFileSync(path.join(rootA, 'COPYING'))
    const patentsBytes = readFileSync(path.join(rootA, 'PATENTS'))

    const codecRoot = path.join(repoRoot, 'public', 'codecs', 'libwebp-1.6.0')
    await mkdir(codecRoot, { recursive: true })
    await writeFile(path.join(codecRoot, 'webp-encoder.js'), artifactA.js)
    await writeFile(path.join(codecRoot, 'webp-encoder.wasm'), artifactA.wasm)
    await writeFile(path.join(codecRoot, 'COPYING'), copyingBytes)
    await writeFile(path.join(codecRoot, 'PATENTS'), patentsBytes)

    const goldenRoot = path.join(repoRoot, 'fixtures', 'extras', 'webp')
    await mkdir(goldenRoot, { recursive: true })
    const goldenRecords = []
    for (const golden of goldensA) {
      const filename = `golden-${golden.size}.webp`
      await writeFile(path.join(goldenRoot, filename), golden.bytes)
      goldenRecords.push({
        size: golden.size,
        filename,
        byteLength: golden.bytes.byteLength,
        sha256: sha256(golden.bytes),
        inputSha256: `sha256-${sha256(fixtureRgba(golden.size))}`,
      })
    }
    await writeFile(path.join(goldenRoot, 'goldens.json'), `${JSON.stringify({
      generator: 'scripts/build-libwebp-encoder.mjs',
      declarationId: MANIFEST_DECLARATION.id,
      declarationVersion: MANIFEST_DECLARATION.version,
      upstreamCommit: UPSTREAM_COMMIT,
      wasmSha256: sha256(artifactA.wasm),
      goldens: goldenRecords,
    }, null, 2)}\n`)

    const manifest = {
      schemaVersion: 1,
      codec: 'libwebp',
      version: '1.6.0',
      role: 'encoder-only-lossless-webp',
      declaration: {
        id: MANIFEST_DECLARATION.id,
        version: MANIFEST_DECLARATION.version,
        contract: `${MANIFEST_DECLARATION.contractPrefix}:upstream-${UPSTREAM_COMMIT}:wasm-sha256-${sha256(artifactA.wasm)}`,
      },
      frozenOptions: {
        lossless: 1, quality: 100, method: 6, imageHint: 'WEBP_HINT_GRAPH', targetSize: 0, targetPsnr: 0,
        segments: 4, snsStrength: 50, filterStrength: 60, filterSharpness: 0, filterType: 1, autofilter: 0,
        alphaCompression: 1, alphaFiltering: 1, alphaQuality: 100, pass: 1, showCompressed: 0, preprocessing: 0,
        partitions: 0, partitionLimit: 0, emulateJpegSize: 0, threadLevel: 0, lowMemory: 0, nearLossless: 100,
        exact: 1, useDeltaPalette: 0, useSharpYuv: 0, qmin: 0, qmax: 100,
      },
      upstream: {
        tag: UPSTREAM_TAG,
        commit: UPSTREAM_COMMIT,
        tarballUrl: TARBALL_URL,
        tarballByteLength: TARBALL_BYTES,
        tarballSha256: TARBALL_SHA256,
        copyingSha256: COPYING_SHA256,
        patentsSha256: PATENTS_SHA256,
      },
      toolchain: {
        emscripten: TOOLCHAIN_EMSCRIPTEN,
        image: IMAGE,
        platform: 'linux/arm64',
        node: TOOLCHAIN_NODE,
        environment: BUILD_ENVIRONMENT,
      },
      build: {
        flags: EMCC_FLAGS,
        translationUnits: 'tools/libwebp/encoder-sources.json',
        wrapper: 'tools/libwebp/encoder-wrapper.c',
        repro: 'node scripts/build-libwebp-encoder.mjs (builds twice and requires byte equality)',
      },
      assets: Object.freeze({
        'webp-encoder.js': { byteLength: artifactA.js.byteLength, sha256: sha256(artifactA.js) },
        'webp-encoder.wasm': { byteLength: artifactA.wasm.byteLength, sha256: sha256(artifactA.wasm) },
        'webp-worker.js': { byteLength: workerSource.byteLength, sha256: sha256(workerSource) },
        COPYING: { byteLength: copyingBytes.byteLength, sha256: sha256(copyingBytes) },
        PATENTS: { byteLength: patentsBytes.byteLength, sha256: sha256(patentsBytes) },
      }),
    }
    await writeFile(path.join(codecRoot, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)

    const generatedModule = `// Generated by scripts/build-libwebp-encoder.mjs from public/codecs/libwebp-1.6.0/manifest.json.
// Do not edit by hand; regenerate with \`node scripts/build-libwebp-encoder.mjs\` (requires Docker).
export const webpCodecManifest = Object.freeze({
  codec: ${JSON.stringify(manifest.codec)},
  version: ${JSON.stringify(manifest.version)},
  declarationId: ${JSON.stringify(manifest.declaration.id)},
  declarationVersion: ${JSON.stringify(manifest.declaration.version)},
  declarationContract: ${JSON.stringify(manifest.declaration.contract)},
  upstreamCommit: ${JSON.stringify(manifest.upstream.commit)},
  toolchainEmscripten: ${JSON.stringify(manifest.toolchain.emscripten)},
  toolchainImage: ${JSON.stringify(manifest.toolchain.image)},
  jsByteLength: ${manifest.assets['webp-encoder.js'].byteLength},
  jsSha256: ${JSON.stringify(manifest.assets['webp-encoder.js'].sha256)},
  wasmByteLength: ${manifest.assets['webp-encoder.wasm'].byteLength},
  wasmSha256: ${JSON.stringify(manifest.assets['webp-encoder.wasm'].sha256)},
  workerByteLength: ${manifest.assets['webp-worker.js'].byteLength},
  workerSha256: ${JSON.stringify(manifest.assets['webp-worker.js'].sha256)},
} as const)

export type WebpCodecManifest = typeof webpCodecManifest
`
    await writeFile(path.join(repoRoot, 'src', 'export', 'webp-codec-manifest.ts'), generatedModule)

    console.log('webp-encoder.js :', manifest.assets['webp-encoder.js'].sha256, `(${artifactA.js.byteLength} bytes)`)
    console.log('webp-encoder.wasm:', manifest.assets['webp-encoder.wasm'].sha256, `(${artifactA.wasm.byteLength} bytes)`)
    console.log('goldens:', goldenRecords.map((record) => `${record.size}px=${record.byteLength}B`).join(' '))
    console.log('BUILD DETERMINISTIC AND PUBLISHED')
  } finally {
    rmSync(tempRoot, { recursive: true, force: true })
  }
}

await main()
