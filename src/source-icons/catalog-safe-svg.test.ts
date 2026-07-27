// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { normalizeSafeSvg } from '../import/safe-svg'
import { canonicalizeVerifiedTwemojiSvg } from './catalog-safe-svg'

function normalize(text: string) {
  const canonical = canonicalizeVerifiedTwemojiSvg(text)
  return {
    canonical,
    normalized: normalizeSafeSvg({
      name: 'Twemoji fixture',
      text: canonical,
      byteLength: new TextEncoder().encode(canonical).byteLength,
    }),
  }
}

describe('verified Twemoji safe-SVG compatibility', () => {
  it('removes whitespace-only metadata and irrelevant clip-rule while canonicalizing named colors', () => {
    const { canonical, normalized } = normalize(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" xml:space="preserve"><path fill="green" fill-rule="evenodd" clip-rule="evenodd" d="M0 0h36v36z"/></svg>',
    )

    expect(canonical).not.toContain('xml:space')
    expect(canonical).not.toContain('clip-rule')
    expect(canonical).toContain('fill="#008000"')
    expect(normalized.normalizedSource).toContain('fill-rule="evenodd"')
  })

  it('makes the SVG-default clipPath coordinate system explicit', () => {
    const { canonical, normalized } = normalize(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><defs><clipPath id="a"><path d="M0 0h36v36z"/></clipPath></defs><g clip-path="url(#a)"><path d="M0 0h36v36z"/></g></svg>',
    )

    expect(canonical).toContain('<clipPath clipPathUnits="userSpaceOnUse" id="a">')
    expect(normalized.normalizedSource).toContain('clipPathUnits="userSpaceOnUse"')
  })

  it('drops redundant descendant SVG namespaces without changing element identity', () => {
    const { canonical, normalized } = normalize(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><path xmlns="http://www.w3.org/2000/svg" fill="#90603E" d="M0 0h36v36z"/></svg>',
    )

    expect(canonical.match(/xmlns=/g)).toHaveLength(1)
    expect(normalized.elementCount).toBe(2)
  })

  it('materializes the frozen fractional Twemoji viewport at its exact rational aspect ratio', () => {
    const { canonical, normalized } = normalize(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 25.22"><path fill="#5c913b" d="M0 0h36v25.22z"/></svg>',
    )

    expect(canonical).toContain('width="1800" height="1261"')
    expect(normalized).toMatchObject({ width: 1800, height: 1261 })
    expect(normalized.width / normalized.height).toBe(36 / 25.22)
  })
})
