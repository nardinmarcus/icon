import { describe, expect, it } from 'vitest'
import { createSafeSvgImporter, normalizeSafeSvg } from './safe-svg'
import { inspectPng } from '../export/png'

function normalize(text: string) {
  return normalizeSafeSvg({ name: 'Full.svg', text, byteLength: new TextEncoder().encode(text).byteLength })
}

const safe = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <!-- comments do not affect rendering -->
  <defs>
    <linearGradient id="paint" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="60" y2="0"><stop offset="0%" stop-color="#0b6bd3"/><stop offset="100%" stop-color="#fff"/></linearGradient>
    <clipPath id="cut" clipPathUnits="userSpaceOnUse"><circle cx="32" cy="32" r="30"/></clipPath>
    <mask id="fade" x="0" y="0" width="64" height="64" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" mask-type="alpha"><rect width="64" height="64" fill="#fff"/></mask>
  </defs>
  <g transform="translate(2 2)" clip-path="url(#cut)" mask="url(#fade)">
    <rect x="0" y="0" width="60" height="60" rx="12" fill="url(#paint)"/>
    <path d="M12 32L28 48L52 16" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/>
  </g>
</svg>`

describe('full safe SVG normalization', () => {
  it('preserves allowed geometry, gradients, transforms, clipPath, mask, and local references', () => {
    const first = normalize(safe)
    const second = normalize(first.normalizedSource)
    expect(first.viewBox).toEqual({ minX: 0, minY: 0, width: 64, height: 64 })
    expect(first.elementCount).toBe(12)
    expect(first.normalizedSource).toBe(second.normalizedSource)
    expect(first.normalizedSource).not.toContain('comments')
    expect(first.normalizedSource).toContain('fill="url(#paint)"')
  })

  it('canonicalizes equivalent whitespace and attribute order to identical XML', () => {
    const first = normalize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0,0,10,10"><rect y="0" width="10" height="10" x="0" fill="#ABC"/></svg>')
    const second = normalize('<svg viewBox="0 0 10 10" xmlns="http://www.w3.org/2000/svg"><rect fill="#aabbcc" height="10" width="10" x="0" y="0" /></svg>')
    expect(first.normalizedSource).toBe(second.normalizedSource)
  })

  it.each([
    ['script', '<script/>'],
    ['text', '<text>hello</text>'],
    ['image', '<image href="data:image/png;base64,a"/>'],
    ['foreignObject', '<foreignObject/>'],
    ['filter', '<filter id="x"/>'],
    ['animation', '<animate attributeName="x"/>'],
    ['use', '<use href="#x"/>'],
  ])('rejects unsupported %s elements without stripping them', async (_label, child) => {
    expect(() => normalize(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${child}</svg>`))
      .toThrow()
  })

  it.each([
    ['style', 'style="fill:red"'],
    ['event', 'onload="alert(1)"'],
    ['external fill', 'fill="url(https://example.com/x.svg#paint)"'],
    ['external clip', 'clip-path="url(https://example.com/x.svg#cut)"'],
  ])('rejects unsupported %s attributes and references', (_label, attribute) => {
    expect(() => normalize(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path ${attribute} d="M0 0h10v10z"/></svg>`))
      .toThrow()
  })

  it('rejects missing, duplicate, and wrong-type local references', () => {
    expect(() => normalize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path fill="url(#missing)" d="M0 0h1v1z"/></svg>'))
      .toThrow()
    expect(() => normalize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path id="same" d="M0 0h1v1z"/><path id="same" d="M1 1h1v1z"/></svg>'))
      .toThrow()
    expect(() => normalize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><clipPath id="cut"><path d="M0 0h1v1z"/></clipPath></defs><path fill="url(#cut)" d="M0 0h1v1z"/></svg>'))
      .toThrow()
  })

  it('rejects gradient template references in the minimal v1 subset', () => {
    expect(() => normalize(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
        <defs>
          <linearGradient id="a" gradientUnits="userSpaceOnUse" href="#b"><stop offset="0" stop-color="#fff"/></linearGradient>
          <radialGradient id="b" gradientUnits="userSpaceOnUse"><stop offset="1" stop-color="#000"/></radialGradient>
        </defs>
        <path fill="url(#a)" d="M0 0h10v10z"/>
      </svg>
    `)).toThrowError(/href|attribute/i)
  })

  it('rejects gradient stops outside gradient elements', () => {
    expect(() => normalize(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
        <stop offset="0%" stop-color="#fff"/>
        <path d="M0 0h1v1z"/>
      </svg>
    `)).toThrowError(/parent/i)
  })

  it.each([
    ['wrong transform arity', '<path transform="matrix(1)" d="M0 0h1v1z"/>'],
    ['overflow exponent', '<rect x="1e999" y="0" width="1" height="1"/>'],
    ['negative radius', '<circle cx="5" cy="5" r="-1"/>'],
    ['negative stroke width', '<path d="M0 0h1v1z" stroke="#fff" stroke-width="-1"/>'],
    ['CSS color function', '<path d="M0 0h1v1z" fill="rgba(1,2,3,4,5)"/>'],
    ['length stop offset', '<defs><linearGradient id="g" gradientUnits="userSpaceOnUse"><stop offset="10px" stop-color="#fff"/></linearGradient></defs><path d="M0 0h1v1z" fill="url(#g)"/>'],
    ['path inside gradient', '<defs><linearGradient id="g" gradientUnits="userSpaceOnUse"><path d="M0 0h1v1z"/></linearGradient></defs><path d="M0 0h1v1z"/>'],
    ['nested defs', '<g><defs/></g>'],
    ['implicit clip units', '<defs><clipPath id="c"><path d="M0 0h1v1z"/></clipPath></defs><path d="M0 0h1v1z" clip-path="url(#c)"/>'],
    ['implicit mask region', '<defs><mask id="m" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" mask-type="alpha"><path d="M0 0h1v1z"/></mask></defs><path d="M0 0h1v1z" mask="url(#m)"/>'],
    ['objectBoundingBox mask', '<defs><mask id="m" x="0" y="0" width="1" height="1" maskUnits="objectBoundingBox" maskContentUnits="userSpaceOnUse" mask-type="alpha"><path d="M0 0h1v1z"/></mask></defs><path d="M0 0h1v1z" mask="url(#m)"/>'],
    ['gradient transform', '<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="10" y2="0" gradientTransform="translate(1 0)"><stop offset="0" stop-color="#fff"/></linearGradient></defs><path d="M0 0h1v1z" fill="url(#g)"/>'],
    ['mask transform', '<defs><mask id="m" x="0" y="0" width="10" height="10" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" mask-type="alpha" transform="translate(1 0)"><path d="M0 0h1v1z"/></mask></defs><path d="M0 0h1v1z" mask="url(#m)"/>'],
  ])('rejects %s before rendering', (_label, child) => {
    expect(() => normalize(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${child}</svg>`)).toThrow()
  })

  it('rejects a fractional viewport instead of independently rounding and changing its aspect ratio', () => {
    expect(() => normalize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 63.2 31.1"><path d="M0 0h1v1z"/></svg>'))
      .toThrowError(/integer pixels/i)
  })

  it('rejects safe SVG work copies above the bounded base-canvas pixel budget', () => {
    expect(() => normalize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3000 2000"><path d="M0 0h1v1z"/></svg>'))
      .toThrowError(/4194304 pixels/i)
  })

  it.each([
    ['clip fill-rule', '<defs><clipPath id="c" clipPathUnits="userSpaceOnUse"><path fill-rule="evenodd" d="M0 0h10v10z"/></clipPath></defs><path clip-path="url(#c)" d="M0 0h10v10z"/>'],
    ['linear gradient with identical endpoints', '<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="1" y1="1" x2="1" y2="1"><stop offset="0" stop-color="#fff"/></linearGradient></defs><path fill="url(#g)" d="M0 0h10v10z"/>'],
    ['radial gradient with equal focal and outer radii', '<defs><radialGradient id="g" gradientUnits="userSpaceOnUse" cx="5" cy="5" r="5" fr="5"><stop offset="0" stop-color="#fff"/></radialGradient></defs><path fill="url(#g)" d="M0 0h10v10z"/>'],
  ])('rejects %s before internal rendering', (_label, child) => {
    expect(() => normalize(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${child}</svg>`)).toThrow()
  })

  it('rejects foreign namespaces, processing instructions, and DTD declarations', () => {
    expect(() => normalize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><xml:path d="M0 0h1v1z"/></svg>')).toThrow()
    expect(() => normalize('<?xml-stylesheet href="https://example.com/x.css"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h1v1z"/></svg>')).toThrow()
    expect(() => normalize('<!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h1v1z"/></svg>')).toThrow()
  })

  it('creates an sRGB raster work copy while retaining normalized safe SVG source', async () => {
    const rgba = new Uint8ClampedArray(64 * 64 * 4).fill(255)
    const imported = await createSafeSvgImporter(async () => ({ width: 64, height: 64, rgba })).importSafeSvg({
      name: 'Full.svg',
      text: safe,
      byteLength: safe.length,
    })
    expect(imported.kind).toBe('safe-svg')
    expect(imported.elementCount).toBe(12)
    expect(imported.sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(inspectPng(imported.normalizedPng)).toMatchObject({ width: 64, height: 64, bitDepth: 8, colorType: 6 })
  })

  it('rejects a renderer that returns browser-intrinsic dimensions instead of the normalized viewport', async () => {
    const rgba = new Uint8ClampedArray(150 * 150 * 4)
    await expect(createSafeSvgImporter(async () => ({ width: 150, height: 150, rgba })).importSafeSvg({
      name: 'Full.svg',
      text: safe,
      byteLength: safe.length,
    })).rejects.toMatchObject({ code: 'svg.decoded-viewport' })
  })
})
