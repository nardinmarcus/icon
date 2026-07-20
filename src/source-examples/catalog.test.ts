import { describe, expect, it } from 'vitest'
import fixtureData from '../../fixtures/source-examples/source-examples.v1.json'
import licenseNoticeMarkdown from '../../fixtures/source-examples/NOTICE.md?raw'
import { sourceExampleCatalog } from './catalog'

async function sha256(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

describe('sourceExampleCatalog', () => {
  it('exposes fixed immutable summaries and fixture identity', () => {
    expect(sourceExampleCatalog.fixture).toEqual({
      fixtureId: 'source-examples',
      fixtureVersion: '1.0.0',
      fixtureHash: fixtureData.fixtureHash,
      checkedAt: '2026-07-18',
    })
    expect(sourceExampleCatalog.list().map(({ id, name }) => ({ id, name }))).toEqual([
      { id: 'orbit', name: 'Orbit' },
      { id: 'spark', name: 'Spark' },
      { id: 'brackets', name: 'Brackets' },
    ])
    expect(Object.isFrozen(sourceExampleCatalog.fixture)).toBe(true)
    expect(Object.isFrozen(sourceExampleCatalog.list())).toBe(true)
    expect(sourceExampleCatalog.list().every((sample) => Object.isFrozen(sample))).toBe(true)
  })

  it('verifies the registry, raw asset bytes, and normalized importer output', async () => {
    await expect(sourceExampleCatalog.verifyIntegrity()).resolves.toEqual({
      fixtureId: 'source-examples',
      expectedHash: fixtureData.fixtureHash,
      actualHash: fixtureData.fixtureHash,
      valid: true,
      issues: [],
    })
  })

  it('rejects duplicate ids and unsafe asset paths at the registry boundary', async () => {
    const duplicate = structuredClone(fixtureData)
    duplicate.samples[1].id = duplicate.samples[0].id
    await expect(sourceExampleCatalog.verifyIntegrity(duplicate)).rejects.toThrow(/Duplicate source example id/)

    const unsafe = structuredClone(fixtureData)
    unsafe.samples[0].assetPath = '../orbit.svg'
    await expect(sourceExampleCatalog.verifyIntegrity(unsafe)).rejects.toThrow()
  })

  it('reports declared hash drift without accepting the fixture', async () => {
    const changed = structuredClone(fixtureData)
    changed.samples[0].sha256 = 'f'.repeat(64)
    const result = await sourceExampleCatalog.verifyIntegrity(changed)
    expect(result.valid).toBe(false)
    expect(result.issues).toContain('Registry content does not match fixtureHash.')
    expect(result.issues).toContain('orbit: raw SVG hash does not match.')
  })

  it('runs injected assets through the real path-only importer and rejects dangerous SVG', async () => {
    const dangerous = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><script>alert(1)</script><path d="M0 0H1V1Z"/></svg>'
    const changed = structuredClone(fixtureData)
    changed.samples[0].byteLength = new TextEncoder().encode(dangerous).byteLength
    changed.samples[0].sha256 = await sha256(dangerous)
    const assets = Object.fromEntries(sourceExampleCatalog.list().map((sample) => [
      `assets/${sample.id}.svg`,
      sample.previewSvg,
    ]))
    assets['NOTICE.md'] = licenseNoticeMarkdown
    assets['assets/orbit.svg'] = dangerous

    const result = await sourceExampleCatalog.verifyIntegrity(changed, assets)
    expect(result.valid).toBe(false)
    expect(result.issues.some((issue) => issue.startsWith('orbit:') && issue.includes('path elements'))).toBe(true)
  })

  it('rejects a bundled license notice that drifts from the registry declaration', async () => {
    const resources = Object.fromEntries(sourceExampleCatalog.list().map((sample) => [
      `assets/${sample.id}.svg`,
      sample.previewSvg,
    ]))
    resources['NOTICE.md'] = `${licenseNoticeMarkdown}\nTampered.\n`

    const result = await sourceExampleCatalog.verifyIntegrity(fixtureData, resources)
    expect(result.valid).toBe(false)
    expect(result.issues).toContain('License notice byteLength does not match.')
    expect(result.issues).toContain('License notice hash does not match.')
  })

  it('selects every entry as an ordinary path-only source with stable provenance', async () => {
    for (const summary of sourceExampleCatalog.list()) {
      const selected = await sourceExampleCatalog.select(summary.id)
      expect(selected.source).toMatchObject({
        kind: 'path-only-svg',
        name: summary.name,
        sha256: summary.normalizedSha256,
      })
      expect(selected.origin).toEqual({
        kind: 'sample',
        sampleId: summary.id,
        sampleName: summary.name,
        registryId: sourceExampleCatalog.fixture.fixtureId,
        registryVersion: sourceExampleCatalog.fixture.fixtureVersion,
        registryHash: sourceExampleCatalog.fixture.fixtureHash,
        assetSha256: summary.assetSha256,
        license: 'CC0-1.0',
      })
      expect(Object.isFrozen(selected)).toBe(true)
      expect(Object.isFrozen(selected.source)).toBe(true)
      expect(Object.isFrozen(selected.origin)).toBe(true)
    }
  })

  it('does not produce a source for an unknown id', async () => {
    await expect(sourceExampleCatalog.select('missing')).rejects.toMatchObject({ code: 'source-example.unknown' })
  })
})
