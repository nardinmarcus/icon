import type { ProjectDocument, Target } from '../../model/types'
import { resolveAndroidLegacyClip } from '../../platforms/android/legacy-shape'
import { renderIosAppearancePixels } from '../../platforms/ios/appearance'
import { createRenderPlan, createRenderProject } from '../../render/plan'
import { renderPlanPixels, renderProjectPixels } from '../../render/raster'
import type { TargetScope } from '../target-recipe-editor'
import {
  androidFixtures,
  androidLegacySpec,
  targetRecipeEditor,
  iosFixtures,
} from './platform-fixtures'

export function renderPreviewCanvas(
  canvas: HTMLCanvasElement,
  project: ProjectDocument,
  target: Target,
  scope: TargetScope,
  size = 512,
): void {
  const inspection = targetRecipeEditor.inspect(project, target, scope)
  const recipe = inspection.recipe
  const legacyShape = project.overrides.android?.subconfigs?.legacy?.shape ?? androidLegacySpec.defaultShape
  const clip = target === 'android' && scope === 'legacy'
    ? resolveAndroidLegacyClip(androidFixtures, legacyShape)
    : undefined
  const renderProject = createRenderProject(project.source, recipe)
  const pixels = target === 'ios'
    ? renderIosAppearancePixels(
        renderProject,
        inspection.iosAppearance?.id ?? 'any',
        iosFixtures,
        size,
      )
    : target === 'android' && scope === 'monochrome'
      ? renderPlanPixels(createRenderPlan(renderProject, {
          size,
          safeZoneRatio: 1,
          composition: 'foreground',
          monochrome: true,
        }))
      : renderProjectPixels(renderProject, { size, safeZoneRatio: 1, clip })
  const context = canvas.getContext('2d', { colorSpace: 'srgb' })
  if (!context) throw new Error('Canvas is unavailable.')
  canvas.width = size
  canvas.height = size
  context.putImageData(
    new ImageData(Uint8ClampedArray.from(pixels), size, size, { colorSpace: 'srgb' }),
    0,
    0,
  )
}
