import type { MacosAppIconCompilationPlan } from './types'

export type MacosContentsDocument = Readonly<{
  images: readonly Readonly<{
    filename: string
    idiom: 'mac'
    scale: '1x' | '2x'
    size: '16x16' | '32x32' | '128x128' | '256x256' | '512x512'
  }>[]
  info: Readonly<{ author: 'icon'; version: 1 }>
}>

export function createMacosContentsDocument(
  plan: MacosAppIconCompilationPlan,
): MacosContentsDocument {
  if (plan.fixtures.spec.platform !== 'macos') throw new Error('Expected macOS AppIcon fixture.')
  const images = plan.fixtures.spec.spec.assetCatalog.slots.map((slot) => Object.freeze({
    filename: slot.filename,
    idiom: plan.fixtures.spec.spec.assetCatalog.idiom,
    scale: slot.scale,
    size: slot.size,
  }))
  return Object.freeze({
    images: Object.freeze(images),
    info: Object.freeze({
      author: plan.fixtures.spec.spec.assetCatalog.contentsAuthor,
      version: plan.fixtures.spec.spec.assetCatalog.contentsFormatVersion,
    }),
  })
}

export function serializeMacosContents(plan: MacosAppIconCompilationPlan): string {
  return `${JSON.stringify(createMacosContentsDocument(plan), null, 2)}\n`
}
