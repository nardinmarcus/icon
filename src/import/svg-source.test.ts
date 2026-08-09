import { describe, expect, it } from 'vitest'
import { importSvgSource } from './svg-source'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12"><path fill="#0b6bd3" d="M1 1h10v10H1z"/></svg>'

describe('SVG source transport facade', () => {
  it('gives equivalent raw SVG text and uploaded UTF-8 bytes one canonical Source identity', async () => {
    const [raw, uploaded] = await Promise.all([
      importSvgSource({ name: 'Pasted SVG.svg', text: svg }),
      importSvgSource({ name: 'Pasted SVG.svg', bytes: new TextEncoder().encode(svg) }),
    ])

    expect(raw.kind).toBe('path-only-svg')
    expect(uploaded.kind).toBe('path-only-svg')
    expect(raw.sha256).toBe(uploaded.sha256)
    expect(raw).toEqual(uploaded)
  })

  it('rejects invalid UTF-8 bytes and invalid Unicode scalar text before parsing', async () => {
    await expect(importSvgSource({ name: 'broken.svg', bytes: Uint8Array.of(0xff) }))
      .rejects.toMatchObject({ code: 'source.invalid-utf8' })
    await expect(importSvgSource({ name: 'broken.svg', text: '<svg>\ud800</svg>' }))
      .rejects.toMatchObject({ code: 'source.invalid-utf8' })
  })
})
