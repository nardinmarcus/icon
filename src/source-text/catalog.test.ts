/// <reference types="node" />

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import registryData from '../../fixtures/source-text/font-registry.v2.json'
import { FONT_ASSET_CACHE_NAME } from '../pwa/font-cache'
import { sourceTextCatalog, type SourceTextFontSummary } from './catalog'

const fontFiles: Readonly<Record<string, string>> = Object.fromEntries(
  registryData.fonts.map((font) => [font.id, font.assetPath]),
)

async function loadFixtureFont(_url: string, summary: SourceTextFontSummary): Promise<Uint8Array> {
  return new Uint8Array(await readFile(resolve('fixtures/source-text', fontFiles[summary.id])))
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('sourceTextCatalog', () => {
  it('exposes exactly the seventeen immutable pinned font summaries', () => {
    expect(sourceTextCatalog.list().map((font) => font.id)).toEqual([
      'abeezee',
      'anton',
      'bungee',
      'crimson-text',
      'dm-serif-display',
      'pacifico',
      'press-start-2p',
      'space-mono',
      'unifrakturcook',
      'righteous',
      'saira-stencil-one',
      'rubik-mono-one',
      'noto-sans-sc-regular',
      'noto-sans-sc-bold',
      'noto-sans-kr-regular',
      'zcool-kuaile-regular',
      'dotgothic16-regular',
    ])
    expect(sourceTextCatalog.list()).toHaveLength(17)
    expect(Object.isFrozen(sourceTextCatalog.list())).toBe(true)
    expect(sourceTextCatalog.list().every(Object.isFrozen)).toBe(true)
  })

  it('exposes each bundled asset URL without changing the summary contract', () => {
    for (const summary of sourceTextCatalog.list()) {
      expect(sourceTextCatalog.assetUrl(summary.id)).toMatch(/\.ttf(?:$|\?)/)
      expect(summary).not.toHaveProperty('assetUrl')
    }
    expect(() => sourceTextCatalog.assetUrl('missing')).toThrow('Unknown built-in font: missing.')
  })

  it('verifies every registered weight of the CJK package with real glyphs', async () => {
    const kr = await sourceTextCatalog.load('noto-sans-kr-regular', { loadFontBytes: loadFixtureFont })
    expect(kr.font.charToGlyph('가').index).toBeGreaterThan(0)
    expect(kr.summary.version).toBe('2.004')
    const bold = await sourceTextCatalog.load('noto-sans-sc-bold', { loadFontBytes: loadFixtureFont })
    expect(bold.summary.style).toBe('Bold')
    expect(bold.font.charToGlyph('中').index).toBeGreaterThan(0)
    for (const id of ['zcool-kuaile-regular', 'dotgothic16-regular']) {
      await expect(sourceTextCatalog.load(id, { loadFontBytes: loadFixtureFont }))
        .resolves.toMatchObject({ summary: { id } })
    }
  })

  it('verifies registry, renderer, NOTICE, every OFL, font hash, metadata, and cmap', async () => {
    await expect(sourceTextCatalog.verifyIntegrity(undefined, { loadFontBytes: loadFixtureFont })).resolves.toEqual({
      fixtureId: 'source-text-fonts',
      expectedHash: registryData.fixtureHash,
      actualHash: registryData.fixtureHash,
      valid: true,
      issues: [],
    })
  })

  it('does not populate the current-font cache during a full default integrity audit', async () => {
    const put = vi.fn()
    const open = vi.fn().mockResolvedValue({ put })
    const fetchFont = vi.fn(async (url: string) => {
      const summary = sourceTextCatalog.list().find((font) => sourceTextCatalog.assetUrl(font.id) === url)
      if (!summary) return new Response(undefined, { status: 404 })
      return new Response(Uint8Array.from(await loadFixtureFont(url, summary)), { status: 200 })
    })
    vi.stubGlobal('caches', { open })
    vi.stubGlobal('fetch', fetchFont)

    await expect(sourceTextCatalog.verifyIntegrity()).resolves.toMatchObject({ valid: true, issues: [] })
    expect(fetchFont).toHaveBeenCalledTimes(17)
    expect(open).not.toHaveBeenCalled()
    expect(put).not.toHaveBeenCalled()
  })

  it('loads every real font without freezing the foreign OpenType graph', async () => {
    for (const summary of sourceTextCatalog.list()) {
      const loaded = await sourceTextCatalog.load(summary.id, { loadFontBytes: loadFixtureFont })
      expect(loaded.summary).toEqual(summary)
      expect(loaded.font.charToGlyph('A').index).toBeGreaterThan(0)
      expect(loaded.bytes.byteLength).toBe(summary.byteLength)
      expect(Object.isFrozen(loaded)).toBe(true)
      expect(Object.isFrozen(loaded.font)).toBe(false)
      expect(loaded.bytes).not.toBeInstanceOf(ArrayBuffer)
    }
  })

  it('puts the same default-loader bytes into the shared cache only after verification', async () => {
    const summary = sourceTextCatalog.list()[0]
    const fixtureBytes = await loadFixtureFont('', summary)
    const put = vi.fn().mockResolvedValue(undefined)
    const open = vi.fn().mockResolvedValue({ put })
    const fetchFont = vi.fn().mockResolvedValue(new Response(Uint8Array.from(fixtureBytes), { status: 200 }))
    vi.stubGlobal('caches', { open })
    vi.stubGlobal('fetch', fetchFont)

    const loaded = await sourceTextCatalog.load(summary.id)

    expect(fetchFont).toHaveBeenCalledOnce()
    expect(fetchFont).toHaveBeenCalledWith(sourceTextCatalog.assetUrl(summary.id))
    expect(open).toHaveBeenCalledWith(FONT_ASSET_CACHE_NAME)
    expect(put).toHaveBeenCalledOnce()
    expect(put.mock.calls[0][0]).toBe(sourceTextCatalog.assetUrl(summary.id))
    const cachedResponse = put.mock.calls[0][1] as Response
    expect(cachedResponse.status).toBe(200)
    expect(cachedResponse.headers.get('Content-Type')).toBe('font/ttf')
    expect(new Uint8Array(await cachedResponse.arrayBuffer())).toEqual(fixtureBytes)
    expect(loaded.bytes).toEqual(fixtureBytes)
  })

  it('keeps a verified default font usable when CacheStorage fails', async () => {
    const summary = sourceTextCatalog.list()[0]
    const fixtureBytes = await loadFixtureFont('', summary)
    const fetchFont = vi.fn().mockResolvedValue(new Response(Uint8Array.from(fixtureBytes), { status: 200 }))
    vi.stubGlobal('caches', { open: vi.fn().mockRejectedValue(new Error('quota unavailable')) })
    vi.stubGlobal('fetch', fetchFont)

    await expect(sourceTextCatalog.load(summary.id)).resolves.toMatchObject({ summary })
    expect(fetchFont).toHaveBeenCalledOnce()
  })

  it('never writes unverified default-loader bytes to CacheStorage', async () => {
    const summary = sourceTextCatalog.list()[0]
    const tampered = await loadFixtureFont('', summary)
    tampered[0] ^= 0xff
    const put = vi.fn()
    const open = vi.fn().mockResolvedValue({ put })
    vi.stubGlobal('caches', { open })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(Uint8Array.from(tampered), { status: 200 })))

    await expect(sourceTextCatalog.load(summary.id)).rejects.toMatchObject({ code: 'source-text.integrity' })
    expect(open).not.toHaveBeenCalled()
    expect(put).not.toHaveBeenCalled()
  })

  it('rejects unknown, tampered, and truncated font assets before parse/use', async () => {
    await expect(sourceTextCatalog.load('missing', { loadFontBytes: loadFixtureFont })).rejects.toMatchObject({
      code: 'source-text.unknown-font',
    })
    await expect(sourceTextCatalog.load('abeezee', {
      loadFontBytes: async (url, summary) => {
        const bytes = await loadFixtureFont(url, summary)
        bytes[0] ^= 0xff
        return bytes
      },
    })).rejects.toMatchObject({ code: 'source-text.integrity' })
    await expect(sourceTextCatalog.load('abeezee', {
      loadFontBytes: async (url, summary) => (await loadFixtureFont(url, summary)).subarray(0, 20),
    })).rejects.toMatchObject({ code: 'source-text.integrity' })
  })

  it('reports registry hash drift and bundled license drift', async () => {
    const changed = structuredClone(registryData)
    changed.fonts[0].copyright = `${changed.fonts[0].copyright} changed`
    const registryResult = await sourceTextCatalog.verifyIntegrity(changed, { loadFontBytes: loadFixtureFont })
    expect(registryResult.valid).toBe(false)
    expect(registryResult.issues).toContain('Font registry content does not match fixtureHash.')

    const licenseResult = await sourceTextCatalog.verifyIntegrity(undefined, {
      loadFontBytes: loadFixtureFont,
      textResources: { 'NOTICE.md': 'tampered' },
    })
    expect(licenseResult.valid).toBe(false)
    expect(licenseResult.issues).toContain('Registered licenses do not match the bundled text resource set.')
    expect(licenseResult.issues).toContain('NOTICE.md: byteLength does not match.')
    expect(licenseResult.issues).toContain('NOTICE.md: hash does not match.')
  })
})
