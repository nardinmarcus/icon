#!/usr/bin/env node
/*
 * Offline repository-source verifier for the repo-owned libwebp 1.6.0 encoder assets (issue #119).
 *
 * Proves, with no network and no Docker:
 *   - the committed codec assets byte-match the committed manifest identities;
 *   - the generated runtime manifest module matches the committed manifest;
 *   - the frozen flags, wrapper, and translation-unit list stay inside the
 *     encoder-only scalar boundary (no decode/demux/mux/SIMD/pthread TUs);
 *   - the upstream identities (tag, commit, tarball, COPYING, PATENTS) stay pinned;
 *   - the committed fixture goldens stay bound to the same artifact identity.
 *
 * Exit code 0 = verified; any drift fails closed with a diagnostic.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const codecRoot = path.join(repoRoot, 'public', 'codecs', 'libwebp-1.6.0')
const toolsRoot = path.join(repoRoot, 'tools', 'libwebp')
const goldenRoot = path.join(repoRoot, 'fixtures', 'extras', 'webp')

const REQUIRED_ASSETS = ['webp-encoder.js', 'webp-encoder.wasm', 'webp-worker.js', 'COPYING', 'PATENTS', 'manifest.json']
const FORBIDDEN_TU_PREFIXES = ['src/dec/', 'src/demux/', 'src/mux/', 'examples/', 'imageio/', 'extras/', 'webp_js/']
const FORBIDDEN_TU_SUFFIXES = ['_sse2.c', '_sse41.c', '_avx2.c', '_avx512.c', '_neon.c', '_mips32.c', '_mips_dsp_r2.c', '_msa.c']
const REQUIRED_TU_PREFIXES = ['src/enc/', 'src/dsp/', 'src/utils/', 'sharpyuv/']
const UPSTREAM_TARBALL_SHA256 = 'e4ab7009bf0629fd11982d4c2aa83964cf244cffba7347ecd39019a9e38c4564'
const UPSTREAM_COMMIT = '4fa21912338357f89e4fd51cf2368325b59e9bd9'

export function verifyLibwebpEncoderAssets(inputRoot = repoRoot) {
  const failures = []
  const root = {
    codec: path.join(inputRoot, 'public', 'codecs', 'libwebp-1.6.0'),
    tools: path.join(inputRoot, 'tools', 'libwebp'),
    golden: path.join(inputRoot, 'fixtures', 'extras', 'webp'),
    srcModule: path.join(inputRoot, 'src', 'export', 'webp-codec-manifest.ts'),
  }
  const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

  for (const asset of REQUIRED_ASSETS) {
    if (!existsSync(path.join(root.codec, asset))) failures.push(`missing codec asset: ${asset}`)
  }
  if (failures.length > 0) return { status: 'failed', failures }

  const manifest = JSON.parse(readFileSync(path.join(root.codec, 'manifest.json'), 'utf8'))
  if (manifest.codec !== 'libwebp' || manifest.version !== '1.6.0') {
    failures.push('manifest must identify libwebp 1.6.0.')
  }
  if (manifest.role !== 'encoder-only-lossless-webp') failures.push('manifest role must stay encoder-only-lossless-webp.')
  if (manifest.upstream?.tarballSha256 !== UPSTREAM_TARBALL_SHA256) failures.push('manifest upstream tarball identity drifted.')
  if (manifest.upstream?.commit !== UPSTREAM_COMMIT) failures.push('manifest upstream commit drifted.')
  for (const asset of REQUIRED_ASSETS.filter((name) => name !== 'manifest.json')) {
    const identity = manifest.assets?.[asset]
    if (!identity) {
      failures.push(`manifest is missing asset identity: ${asset}`)
      continue
    }
    const bytes = readFileSync(path.join(root.codec, asset))
    if (bytes.byteLength !== identity.byteLength || sha256(bytes) !== identity.sha256) {
      failures.push(`codec asset drifted from manifest identity: ${asset}`)
    }
  }
  if (manifest.assets?.COPYING?.sha256 !== manifest.upstream?.copyingSha256
    || manifest.assets?.PATENTS?.sha256 !== manifest.upstream?.patentsSha256) {
    failures.push('license material identities do not close against the manifest upstream block.')
  }

  const generated = readFileSync(root.srcModule, 'utf8')
  for (const [needle, label] of [
    [manifest.assets['webp-encoder.js'].sha256, 'generated module js hash'],
    [manifest.assets['webp-encoder.wasm'].sha256, 'generated module wasm hash'],
    [manifest.assets['webp-worker.js'].sha256, 'generated module worker hash'],
    [manifest.declaration.contract, 'generated module declaration contract'],
    [manifest.toolchain.image, 'generated module toolchain image'],
  ]) {
    if (!generated.includes(needle)) failures.push(`generated runtime module does not carry the ${label}.`)
  }

  const worker = readFileSync(path.join(root.codec, 'webp-worker.js'), 'utf8')
  if (!worker.includes("import createIconLibwebpEncoder from './webp-encoder.js'")) {
    failures.push('worker must import only its same-origin adjacent encoder module.')
  }
  if (/https?:\/\//.test(worker)) failures.push('worker must not reference remote URLs.')

  const sources = JSON.parse(readFileSync(path.join(root.tools, 'encoder-sources.json'), 'utf8'))
  const units = sources.translationUnits ?? []
  if (!Array.isArray(units) || units.length === 0) failures.push('encoder-sources.json has no translation units.')
  for (const unit of units) {
    if (!REQUIRED_TU_PREFIXES.some((prefix) => unit.startsWith(prefix))) {
      failures.push(`translation unit outside the encoder boundary: ${unit}`)
    }
    if (FORBIDDEN_TU_PREFIXES.some((prefix) => unit.startsWith(prefix))
      || FORBIDDEN_TU_SUFFIXES.some((suffix) => unit.endsWith(suffix))) {
      failures.push(`forbidden translation unit: ${unit}`)
    }
  }
  const manifestUnitList = manifest.build?.translationUnits
  if (manifestUnitList !== 'tools/libwebp/encoder-sources.json') failures.push('manifest must reference the committed translation-unit list.')

  const manifestFlags = manifest.build?.flags
  for (const requiredFlag of ['-sENVIRONMENT=worker', '-sFILESYSTEM=0', '-sMODULARIZE=1', '-sEXPORT_ES6=1', '-sDYNAMIC_EXECUTION=0']) {
    if (!Array.isArray(manifestFlags) || !manifestFlags.includes(requiredFlag)) {
      failures.push(`manifest flags are missing ${requiredFlag}.`)
    }
  }

  const goldens = JSON.parse(readFileSync(path.join(root.golden, 'goldens.json'), 'utf8'))
  if (goldens.wasmSha256 !== manifest.assets['webp-encoder.wasm'].sha256) {
    failures.push('goldens are not bound to the committed wasm artifact identity.')
  }
  if (goldens.declarationId !== manifest.declaration.id || goldens.upstreamCommit !== manifest.upstream.commit) {
    failures.push('goldens upstream/declaration identity drifted.')
  }
  for (const golden of goldens.goldens ?? []) {
    const bytes = readFileSync(path.join(root.golden, golden.filename))
    if (bytes.byteLength !== golden.byteLength || sha256(bytes) !== golden.sha256) {
      failures.push(`golden artifact drifted: ${golden.filename}`)
    }
  }

  return { status: failures.length === 0 ? 'verified' : 'failed', failures }
}

function main() {
  const report = verifyLibwebpEncoderAssets(repoRoot)
  if (report.status !== 'verified') {
    console.error('libwebp encoder verification FAILED:')
    for (const failure of report.failures) console.error(` - ${failure}`)
    process.exitCode = 1
    return
  }
  const manifest = JSON.parse(readFileSync(path.join(codecRoot, 'manifest.json'), 'utf8'))
  console.log(JSON.stringify({
    status: 'verified',
    codec: `${manifest.codec} ${manifest.version}`,
    wasmSha256: manifest.assets['webp-encoder.wasm'].sha256,
    assets: Object.keys(manifest.assets).length,
  }))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
