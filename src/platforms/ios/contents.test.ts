// @vitest-environment node

import { describe, expect, it } from 'vitest'
import { fixtureCatalog } from '../fixtures'
import { createIosContentsDocument, serializeIosContents } from './contents'

const fixtures = fixtureCatalog.get('ios')

function definitions(enabledAppearances: readonly ('dark' | 'tinted')[]) {
  return fixtureCatalog.resolveArtifacts('ios', 'mvp', { targetEnabled: true, enabledAppearances })
}

describe('iOS Contents.json serialization', () => {
  it('preserves the previous Any-only bytes', () => {
    expect(serializeIosContents(definitions([]), fixtures)).toBe(
      '{\n'
      + '  "images": [\n'
      + '    {\n'
      + '      "filename": "AppIcon-Any-1024.png",\n'
      + '      "idiom": "universal",\n'
      + '      "platform": "ios",\n'
      + '      "size": "1024x1024"\n'
      + '    }\n'
      + '  ],\n'
      + '  "info": {\n'
      + '    "author": "icon",\n'
      + '    "version": 1\n'
      + '  }\n'
      + '}\n',
    )
  })

  it('orders the dynamic selectors as Any, Dark, then Tinted', () => {
    const document = createIosContentsDocument(definitions(['tinted', 'dark']), fixtures)

    expect(document.images).toEqual([
      {
        filename: 'AppIcon-Any-1024.png',
        idiom: 'universal',
        platform: 'ios',
        size: '1024x1024',
      },
      {
        appearances: [{ appearance: 'luminosity', value: 'dark' }],
        filename: 'AppIcon-Dark-1024.png',
        idiom: 'universal',
        platform: 'ios',
        size: '1024x1024',
      },
      {
        appearances: [{ appearance: 'luminosity', value: 'tinted' }],
        filename: 'AppIcon-Tinted-1024.png',
        idiom: 'universal',
        platform: 'ios',
        size: '1024x1024',
      },
    ])
  })
})
