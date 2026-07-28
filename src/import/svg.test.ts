// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { IconError } from '../core/IconError'
import {
  importEmbeddedProjectPathOnlySvg,
  importPathOnlySvg,
  importVerifiedCatalogPathOnlySvg,
} from './svg'

const valid = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <path fill="#fff" fill-rule="evenodd" d="M10 10h80v80H10z M30 30v40h40V30z" />
  </svg>
`

async function importText(text: string) {
  return importPathOnlySvg({ name: 'sample.svg', text, byteLength: new TextEncoder().encode(text).byteLength })
}

describe('importPathOnlySvg', () => {
  it('normalizes a safe path-only SVG without retaining mutable DOM state', async () => {
    const imported = await importText(valid)
    expect(imported.kind).toBe('path-only-svg')
    expect(imported.name).toBe('sample')
    expect(imported.paths).toHaveLength(1)
    expect(imported.paths[0].fill).toEqual({ red: 255, green: 255, blue: 255, alpha: 255 })
    expect(imported.filledBounds).toEqual({ minX: 10, minY: 10, width: 80, height: 80 })
    expect(imported.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(Object.isFrozen(imported)).toBe(true)
    expect(Object.isFrozen(imported.paths)).toBe(true)
    expect(imported.normalizedSource).not.toContain('<script')
  })

  it.each([
    ['script', '<script>alert(1)</script>'],
    ['text', '<text>hello</text>'],
    ['image', '<image href="https://example.com/a.png"/>'],
    ['group', '<g><path d="M0 0h1v1z"/></g>'],
    ['style attribute', '<path style="fill:red" d="M0 0h1v1z"/>'],
    ['event attribute', '<path onload="alert(1)" d="M0 0h1v1z"/>'],
    ['transform', '<path transform="scale(2)" d="M0 0h1v1z"/>'],
    ['stroke', '<path stroke="#000" d="M0 0h1v1z"/>'],
  ])('rejects unsupported %s semantics instead of stripping them', async (_label, child) => {
    const input = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${child}</svg>`
    await expect(importText(input)).rejects.toBeInstanceOf(IconError)
  })

  it.each([
    ['invalid command', 'M0 0R10 10'],
    ['invalid parameter count', 'M0 0L10'],
    ['invalid arc flag', 'M0 0A10 10 0 2 0 20 20'],
    ['negative arc radius', 'M0 0A-10 10 0 0 0 20 20'],
    ['repeated comma', 'M0,,0L10 10'],
    ['leading comma', 'M,0 0L10 10'],
    ['trailing comma', 'M0 0L10 10,'],
    ['missing moveto', 'L0 0'],
  ])('rejects %s in path data', async (_label, d) => {
    const input = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${d}"/></svg>`
    await expect(importText(input)).rejects.toBeInstanceOf(IconError)
  })

  it('accepts compact arc flags while keeping arc flags grammar-strict', async () => {
    const compactArc = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M10 3a41 41 0 000 18"/></svg>'
    await expect(importText(compactArc)).resolves.toMatchObject({ kind: 'path-only-svg' })

    for (const invalidFlags of ['M10 3a41 41 0 .0 0 0 18', 'M10 3a41 41 0 0 -0 0 18']) {
      const input = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${invalidFlags}"/></svg>`
      await expect(importText(input)).rejects.toMatchObject({ code: 'svg.invalid-arc-flag' })
    }
  })

  it('rejects path data that exceeds the command and coordinate token budget', async () => {
    const d = `M0 0${'L1 1'.repeat(50_000)}`
    const input = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${d}"/></svg>`
    await expect(importText(input)).rejects.toMatchObject({ code: 'svg.path-complexity' })
  })

  it('rejects one path above the PathOps operation budget before loading it into WASM', async () => {
    const d = `M0 0${'L1 1'.repeat(256)}`
    const input = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${d}"/></svg>`
    await expect(importText(input)).rejects.toMatchObject({ code: 'svg.path-geometry-complexity' })
  })

  it('keeps the upload budget strict while admitting bounded canonical Catalog and project paths', async () => {
    const d = `M0 0${'L1 1'.repeat(347)}`
    const text = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${d}"/></svg>`
    const input = { name: 'verified-catalog.svg', text, byteLength: new TextEncoder().encode(text).byteLength }

    await expect(importPathOnlySvg(input)).rejects.toMatchObject({ code: 'svg.path-geometry-complexity' })
    await expect(importVerifiedCatalogPathOnlySvg(input)).resolves.toMatchObject({ kind: 'path-only-svg' })
    await expect(importEmbeddedProjectPathOnlySvg(input)).resolves.toMatchObject({ kind: 'path-only-svg' })

    const overBudgetData = `M0 0${'L1 1'.repeat(512)}`
    const overBudgetText = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${overBudgetData}"/></svg>`
    await expect(importVerifiedCatalogPathOnlySvg({
      name: 'oversized-catalog.svg',
      text: overBudgetText,
      byteLength: new TextEncoder().encode(overBudgetText).byteLength,
    })).rejects.toMatchObject({ code: 'svg.path-geometry-complexity' })
    await expect(importEmbeddedProjectPathOnlySvg({
      name: 'oversized-project.svg',
      text: overBudgetText,
      byteLength: new TextEncoder().encode(overBudgetText).byteLength,
    })).rejects.toMatchObject({ code: 'svg.path-geometry-complexity' })
  })

  it('handles a maximally budgeted self-intersecting path without bypassing PathOps', async () => {
    const vertexCount = 256
    const step = 127
    const points = Array.from({ length: vertexCount }, (_, index) => {
      const angle = (index * step * Math.PI * 2) / vertexCount
      return [50 + 45 * Math.cos(angle), 50 + 45 * Math.sin(angle)] as const
    })
    const d = points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x} ${y}`).join('')
    const input = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${d}"/></svg>`
    const imported = await importText(input)

    expect(imported.filledBounds).toBeDefined()
    expect(imported.filledBounds?.width).toBeGreaterThan(0)
    expect(imported.filledBounds?.height).toBeGreaterThan(0)
  })

  it('rejects aggregate path operations above the SVG geometry budget', async () => {
    const boundedPath = `<path d="M0 0${'L1 1'.repeat(255)}"/>`
    const input = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${boundedPath}${boundedPath}<path d="M0 0"/></svg>`
    await expect(importText(input)).rejects.toMatchObject({ code: 'svg.path-geometry-complexity' })
  })

  it('imports an all-empty vector but records no filled-region bounds', async () => {
    const input = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M10 10L90 90"/></svg>'
    await expect(importText(input)).resolves.toMatchObject({ filledBounds: undefined })
  })

  it('enforces the canvas dimension and pixel boundaries', async () => {
    const input = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8192 8192"><path d="M0 0h1v1z"/></svg>'
    await expect(importText(input)).rejects.toMatchObject({ code: 'svg.canvas-limit' })
  })

  it('rejects a viewBox origin outside the PathKit coordinate boundary', async () => {
    const input = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="1000000001 0 10 10"><path d="M0 0h1v1z"/></svg>'
    await expect(importText(input)).rejects.toMatchObject({ code: 'svg.coordinate-limit' })
  })

  it('preserves canonical float32 viewport edges and rejects a collapsed viewport', async () => {
    const largeOrigin = 316_693_013.0978876
    const retained = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${largeOrigin} 0 26.122701628651797 10"><path d="M316693024 0H316693056V10H316693024Z"/></svg>`
    await expect(importText(retained)).resolves.toMatchObject({
      filledBounds: { minX: 316_693_024, minY: 0, width: 32, height: 10 },
    })

    const collapsed = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${largeOrigin} 0 1 10"><path d="M316693024 0H316693056V10H316693024Z"/></svg>`
    await expect(importText(collapsed)).rejects.toMatchObject({ code: 'svg.viewport-precision' })
  })

  it('retains a microscopic non-zero viewport at canonical float32 precision', async () => {
    const input = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1e-10 1e-10"><path d="M0 0H1e-10V1e-10H0Z"/></svg>'
    const imported = await importText(input)

    expect(imported.filledBounds?.width).toBeGreaterThan(0)
    expect(imported.filledBounds?.height).toBeGreaterThan(0)
  })

  it('rejects a path-shaped element from a foreign namespace', async () => {
    const input = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><xml:path d="M0 0h10v10z"/></svg>'
    await expect(importText(input)).rejects.toMatchObject({ code: 'svg.unsupported-element' })
  })

  it('rejects XML processing instructions instead of silently dropping their semantics', async () => {
    const input = '<?xml-stylesheet href="https://example.com/icon.css"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>'
    await expect(importText(input)).rejects.toMatchObject({ code: 'svg.processing-instruction' })
  })
})
