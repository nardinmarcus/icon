import type { ImportedText } from '../model/types'

export function textSource(text: string, fontId = 'abeezee', letterSpacing = 0): ImportedText {
  const sha256 = 'd'.repeat(64)
  return {
    kind: 'text',
    name: text,
    intent: {
      text,
      letterSpacing,
      font: { id: fontId, version: '1.0.0', fingerprint: `sha256-${'a'.repeat(64)}` },
    },
    compilation: {
      registryId: 'builtin-fonts',
      registryVersion: '1.0.0',
      registryHash: `sha256-${'b'.repeat(64)}`,
      rendererId: 'text-renderer',
      rendererVersion: '1.0.0',
      rendererHash: `sha256-${'c'.repeat(64)}`,
    },
    canonicalAsset: {
      kind: 'raster',
      name: `${text}.png`,
      byteLength: 1,
      originalMediaType: 'image/png',
      width: 2,
      height: 1,
      rgba: new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 0]),
      alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
      normalizedPng: new Uint8Array([1]),
      sha256,
    },
    sha256,
  }
}
