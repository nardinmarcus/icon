import type { AndroidLegacyShape, ForegroundEffect } from '../../model/types'
import { sourceTextCatalog } from '../../source-text/catalog'

export const sourceFonts = sourceTextCatalog.list()

export const androidLegacyShapes = ['square', 'squircle', 'circle'] as const satisfies readonly AndroidLegacyShape[]

export const foregroundEffects = [
  { value: 'none', label: 'None', description: 'Use the source without an added foreground effect.' },
  { value: 'drop-shadow', label: 'Drop Shadow', description: 'Add a compact shadow behind the color foreground.' },
  { value: 'cast-shadow', label: 'Cast Shadow', description: 'Project a longer directional shadow from the color foreground.' },
  { value: 'score', label: 'Score', description: 'Add a centered horizontal crease inside the foreground.' },
] as const satisfies readonly Readonly<{ value: ForegroundEffect; label: string; description: string }>[]

export function foregroundEffectDefinition(effect: ForegroundEffect) {
  return foregroundEffects.find((candidate) => candidate.value === effect) ?? foregroundEffects[0]
}

export function sourceFontName(id: string): string {
  const font = sourceFonts.find((candidate) => candidate.id === id)
  return font ? `${font.family} · ${font.style}` : id
}
