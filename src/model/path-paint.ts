export function quantizePathAlpha(fillAlpha: number, opacity: number): number {
  return Math.round(fillAlpha * opacity)
}

