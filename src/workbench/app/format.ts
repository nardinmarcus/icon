import type { Color } from '../../model/types'

export function colorHex(color: Color): string {
  return `#${[color.red, color.green, color.blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

export function colorFromHex(hex: string, alpha = 255): Color {
  return {
    red: Number.parseInt(hex.slice(1, 3), 16),
    green: Number.parseInt(hex.slice(3, 5), 16),
    blue: Number.parseInt(hex.slice(5, 7), 16),
    alpha,
  }
}

export function alphaPercentage(alpha: number): string {
  return `${Math.round((alpha / 255) * 100)}%`
}

export function percentage(value: number, signed = false): string {
  const rounded = Math.round(value * 100)
  return `${signed && rounded > 0 ? '+' : ''}${rounded}%`
}

export function examplePreviewUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
