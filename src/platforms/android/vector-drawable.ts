import { quantizePathAlpha } from '../../model/path-paint'
import { canonicalSvgViewportEdges } from '../../model/svg-viewport'
import type { Color } from '../../model/types'
import type { RenderPlan, RenderPlanLayer } from '../../render/plan'

function formatNumber(value: number): string {
  return Number(value.toFixed(8)).toString()
}

function formatPathNumber(value: number): string {
  const floatValue = Math.fround(value)
  return Number(floatValue.toPrecision(9)).toString()
}

function androidColor(color: Color, opacity = 1): string {
  const alpha = quantizePathAlpha(color.alpha, opacity)
  return `#${[alpha, color.red, color.green, color.blue]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`
}

function escapeXml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
}

function vectorRoot(paths: string, canvas: number, usesAapt = false): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"${usesAapt ? '\n    xmlns:aapt="http://schemas.android.com/aapt"' : ''}
    android:width="${formatNumber(canvas)}dp"
    android:height="${formatNumber(canvas)}dp"
    android:viewportWidth="${formatNumber(canvas)}"
    android:viewportHeight="${formatNumber(canvas)}">
${paths}
</vector>
`
}

export function serializeForegroundVector(
  plan: RenderPlan,
): string {
  const sourceLayer = plan.layers.find((layer): layer is Extract<RenderPlanLayer, { kind: 'source' }> => layer.kind === 'source')
  if (!sourceLayer || sourceLayer.source.kind !== 'path-only-svg') {
    throw new Error('VectorDrawable serialization requires a path-only SVG source.')
  }
  if (sourceLayer.effect) throw new Error('VectorDrawable serialization does not support foreground effects.')
  const canvas = plan.viewport.width
  const { scale, translateX, translateY } = sourceLayer.transform
  const { left, top, right, bottom } = canonicalSvgViewportEdges(sourceLayer.source.viewBox)
  const clipPath = `M${formatPathNumber(left)},${formatPathNumber(top)}H${formatPathNumber(right)}V${formatPathNumber(bottom)}H${formatPathNumber(left)}Z`
  const paths = sourceLayer.source.paths
    .map((path) => {
      const fill = sourceLayer.monochrome ? { red: 0, green: 0, blue: 0, alpha: path.fill.alpha } : path.fill
      return `        <path
            android:fillColor="${androidColor(fill, path.opacity)}"
            android:fillType="${path.fillRule === 'evenodd' ? 'evenOdd' : 'nonZero'}"
            android:pathData="${escapeXml(path.d)}" />`
    })
    .join('\n')

  return vectorRoot(
    `    <group
        android:pivotX="0"
        android:pivotY="0"
        android:scaleX="${formatNumber(scale)}"
        android:scaleY="${formatNumber(scale)}"
        android:translateX="${formatNumber(translateX)}"
        android:translateY="${formatNumber(translateY)}">
        <clip-path android:pathData="${clipPath}" />
${paths}
    </group>`,
    canvas,
  )
}

export function serializeBackgroundVector(plan: RenderPlan): string {
  const background = plan.layers.find((layer) => layer.role === 'background')
  if (!background) throw new Error('VectorDrawable background serialization requires a background layer.')
  const canvas = plan.viewport.width
  if (background.kind === 'linear-gradient') {
    return vectorRoot(
      `    <path android:pathData="M0,0h${formatNumber(canvas)}v${formatNumber(canvas)}h-${formatNumber(canvas)}z">
        <aapt:attr name="android:fillColor">
            <gradient
                android:type="linear"
                android:tileMode="clamp"
                android:startX="${formatNumber(background.startX)}"
                android:startY="${formatNumber(background.startY)}"
                android:endX="${formatNumber(background.endX)}"
                android:endY="${formatNumber(background.endY)}"
                android:startColor="${androidColor(background.startColor)}"
                android:endColor="${androidColor(background.endColor)}" />
        </aapt:attr>
    </path>`,
      canvas,
      true,
    )
  }
  if (background.kind !== 'solid') throw new Error('VectorDrawable background serialization does not support image layers.')
  return vectorRoot(
    `    <path
        android:fillColor="${androidColor(background.color)}"
        android:pathData="M0,0h${formatNumber(canvas)}v${formatNumber(canvas)}h-${formatNumber(canvas)}z" />`,
    canvas,
  )
}

export function serializeAdaptiveIcon(resourceType: Readonly<{
  background: 'drawable' | 'mipmap'
  foreground: 'drawable' | 'mipmap'
  monochrome: 'drawable' | 'mipmap'
}> = { background: 'drawable', foreground: 'drawable', monochrome: 'drawable' }): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@${resourceType.background}/ic_launcher_background" />
    <foreground android:drawable="@${resourceType.foreground}/ic_launcher_foreground" />
    <monochrome android:drawable="@${resourceType.monochrome}/ic_launcher_monochrome" />
</adaptive-icon>
`
}
