/**
 * Real-browser integration check for the Icon headless compile API (issue #275).
 *
 * Drives the actual engine (Vite + Chromium + Delivery Compiler) through the
 * HTTP contract and the CLI, asserting the same delivery-closure invariants
 * as the direct-seam page: the ZIP entry set equals the final Delivery
 * Manifest entries plus icon-doctor.json, and byte closure holds per entry.
 *
 * Run locally: npm run test:headless-api (requires Chromium from Playwright).
 * Not part of the PR CI job (Tier 1 verification, see docs/agents/verification.md).
 */

import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { rm, mkdtemp, readFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { unzipSync } from 'fflate'
import { createHeadlessCompileEngine } from '../../tools/icon-api/compile-engine.mjs'
import { createHeadlessApiServer } from '../../tools/icon-api/server.mjs'

const engine = await createHeadlessCompileEngine()
const api = await createHeadlessApiServer({ engine })
const base = `http://127.0.0.1:${api.port}`

async function waitForTerminal(id, { timeoutMs = 120_000 } = {}) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const response = await fetch(`${base}/v1/compilations/${id}`)
    const body = await response.json()
    if (body.status !== 'queued' && body.status !== 'running') return body
    assert.ok(Date.now() < deadline, `compilation ${id} did not finish in time (status ${body.status})`)
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
}

function archivePath(entry) {
  return entry.target === 'export' ? entry.path : `${entry.target}/${entry.path}`
}

function assertDeliveryClosure(zipBytes, manifest, doctorStatus) {
  const entries = unzipSync(zipBytes)
  const expectedPaths = [...manifest.entries.map(archivePath), 'icon-doctor.json'].sort()
  assert.deepEqual(
    Object.keys(entries).sort(),
    expectedPaths,
    'ZIP entry set must equal final Delivery Manifest entries plus icon-doctor.json',
  )
  const doctor = JSON.parse(new TextDecoder().decode(entries['icon-doctor.json']))
  assert.equal(doctor.status, doctorStatus)
  for (const entry of manifest.entries) {
    const bytes = entries[archivePath(entry)]
    assert.ok(bytes, `missing archive bytes for ${archivePath(entry)}`)
    assert.equal(bytes.length, entry.byteLength, `byteLength closure failed for ${archivePath(entry)}`)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256.replace(/^sha256-/, ''), `sha256 closure failed for ${archivePath(entry)}`)
  }
  assert.equal(manifest.isFinal, true, 'final Delivery Manifest contract failed')
  assert.ok(manifest.entries.every((entry) => entry.path !== 'icon-doctor.json'), 'Doctor must not leak into Manifest entries')
}

describe('headless compile API integration (real engine)', { timeout: 300_000 }, () => {
  let sample

  before(async () => {
    sample = await engine.createSampleProject({ mode: 'generic' })
    assert.equal(sample.project.schemaVersion, 11)
  })

  after(async () => {
    await api.close().catch(() => {})
    await engine.close()
  })

  it('compiles a catalog-sourced project through the HTTP contract to a verified atomic ZIP', async () => {
    const created = await (await fetch(`${base}/v1/compilations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectBase64: sample.projectBase64 }),
    })).json()
    assert.equal(created.status, 'queued')

    const final = await waitForTerminal(created.id)
    assert.equal(final.status, 'passed', `expected passed, got ${final.status}: ${JSON.stringify(final.error ?? final.warnings ?? '')}`)

    const manifest = await (await fetch(`${base}/v1/compilations/${created.id}/manifest`)).json()
    assert.equal(manifest.schemaVersion, 1)
    const doctor = await (await fetch(`${base}/v1/compilations/${created.id}/doctor`)).json()
    assert.equal(doctor.schemaVersion, 7)
    assert.equal(doctor.status, 'passed')

    const zipResponse = await fetch(`${base}/v1/compilations/${created.id}/artifacts.zip`)
    assert.equal(zipResponse.status, 200)
    assertDeliveryClosure(new Uint8Array(await zipResponse.arrayBuffer()), manifest, 'passed')
  })

  it('rejects unmatched acknowledgments and passes the clean retry', async () => {
    const created = await (await fetch(`${base}/v1/compilations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        projectBase64: sample.projectBase64,
        acknowledgedWarnings: [{ target: 'web', ruleId: 'web.maskable.transparency' }],
      }),
    })).json()
    const rejected = await waitForTerminal(created.id)
    assert.equal(rejected.status, 'rejected')
    assert.equal(rejected.error?.code, 'warnings.unmatched-acknowledgment')

    const retry = await (await fetch(`${base}/v1/compilations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectBase64: sample.projectBase64 }),
    })).json()
    const final = await waitForTerminal(retry.id)
    assert.equal(final.status, 'passed', `clean retry should pass: ${JSON.stringify(final.error ?? '')}`)
  })

  it('compiles a raw SVG source and returns a re-compilable project document', async () => {
    const svgBytes = new Uint8Array(await readFile(path.resolve(import.meta.dirname, '../e2e/fixtures/path-only.svg')))
    const created = await (await fetch(`${base}/v1/compilations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sourceBase64: Buffer.from(svgBytes).toString('base64'),
        filename: 'path-only.svg',
      }),
    })).json()
    const final = await waitForTerminal(created.id)
    assert.equal(final.status, 'passed', `expected passed, got ${final.status}: ${JSON.stringify(final.error ?? final.warnings ?? '')}`)
    assert.equal(final.projectAvailable, true)

    const manifest = await (await fetch(`${base}/v1/compilations/${created.id}/manifest`)).json()
    const zipResponse = await fetch(`${base}/v1/compilations/${created.id}/artifacts.zip`)
    assertDeliveryClosure(new Uint8Array(await zipResponse.arrayBuffer()), manifest, 'passed')

    const projectResponse = await fetch(`${base}/v1/compilations/${created.id}/project`)
    assert.equal(projectResponse.status, 200)
    const authoredProjectBytes = new Uint8Array(await projectResponse.arrayBuffer())
    const projectEntries = unzipSync(authoredProjectBytes)
    const projectJson = JSON.parse(new TextDecoder().decode(projectEntries['project.json']))
    assert.equal(projectJson.schemaVersion, 11)
    assert.equal(projectJson.sourceOrigin.kind, 'upload')

    // The authored project must itself be a valid, re-compilable input.
    const recompiled = await (await fetch(`${base}/v1/compilations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectBase64: Buffer.from(authoredProjectBytes).toString('base64') }),
    })).json()
    const recompiledFinal = await waitForTerminal(recompiled.id)
    assert.equal(recompiledFinal.status, 'passed', `authored project did not recompile: ${JSON.stringify(recompiledFinal.error ?? '')}`)
  })

  it('compiles a raster PNG source through the warning-decision loop', async () => {
    const pngBytes = new Uint8Array(await readFile(path.resolve(import.meta.dirname, '../../fixtures/sample-projects/android-toolchain/res/mipmap-xxxhdpi/ic_launcher.png')))
    let payload = {
      sourceBase64: Buffer.from(pngBytes).toString('base64'),
      filename: 'ic_launcher.png',
    }
    let final
    let jobId
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const created = await (await fetch(`${base}/v1/compilations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })).json()
      jobId = created.id
      final = await waitForTerminal(created.id)
      if (final.status !== 'warning-review-required') break
      // Agent-style retry: acknowledge exactly the reported identities.
      payload = { ...payload, acknowledgedWarnings: final.warnings }
    }
    assert.ok(final.status === 'passed' || final.status === 'passed-with-warnings', `raster source did not deliver: ${JSON.stringify(final.error ?? final.warnings ?? final.status)}`)
    const manifest = await (await fetch(`${base}/v1/compilations/${jobId}/manifest`)).json()
    const zipResponse = await fetch(`${base}/v1/compilations/${jobId}/artifacts.zip`)
    assertDeliveryClosure(new Uint8Array(await zipResponse.arrayBuffer()), manifest, final.status === 'passed' ? 'passed' : 'passed-with-warnings')
  })

  it('rejects garbage SVG and unsupported extensions with importer codes', async () => {
    const garbage = await (await fetch(`${base}/v1/compilations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sourceBase64: Buffer.from('this is not an svg at all').toString('base64'), filename: 'logo.svg' }),
    })).json()
    const garbageFinal = await waitForTerminal(garbage.id)
    assert.equal(garbageFinal.status, 'rejected')
    assert.match(String(garbageFinal.error?.code ?? ''), /^svg\./, `expected an svg.* importer code, got ${garbageFinal.error?.code}`)

    const unsupported = await (await fetch(`${base}/v1/compilations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sourceBase64: Buffer.from('x').toString('base64'), filename: 'logo.tiff' }),
    })).json()
    const unsupportedFinal = await waitForTerminal(unsupported.id)
    assert.equal(unsupportedFinal.status, 'rejected')
    assert.equal(unsupportedFinal.error?.code, 'source.unsupported')
  })

  it('compiles end to end through the CLI with artifact files on disk', async () => {
    const { execFile } = await import('node:child_process')
    const outDir = await mkdtemp(path.join(tmpdir(), 'icon-api-cli-'))
    const projectPath = path.join(outDir, 'sample.icon-project')
    const { writeFileSync } = await import('node:fs')
    writeFileSync(projectPath, Buffer.from(sample.projectBase64, 'base64'))
    try {
      await new Promise((resolve, reject) => {
        execFile(
          process.execPath,
          ['tools/icon-api/cli.mjs', 'compile', '--project', projectPath, '--out', path.join(outDir, 'dist-icons')],
          { cwd: path.resolve(import.meta.dirname, '../..'), timeout: 300_000 },
          (error, stdout, stderr) => {
            if (error) {
              reject(new Error(`CLI failed: ${error.message}\nstdout: ${stdout}\nstderr: ${stderr}`))
              return
            }
            resolve()
          },
        )
      })
      const files = (await readdir(path.join(outDir, 'dist-icons'))).sort()
      assert.deepEqual(files, ['delivery-manifest.json', 'icon-doctor.json', 'icons.zip'])
      const manifest = JSON.parse(await readFile(path.join(outDir, 'dist-icons', 'delivery-manifest.json'), 'utf8'))
      const zipBytes = new Uint8Array(await readFile(path.join(outDir, 'dist-icons', 'icons.zip')))
      assertDeliveryClosure(zipBytes, manifest, 'passed')
    } finally {
      await rm(outDir, { recursive: true, force: true })
    }
  })
})
