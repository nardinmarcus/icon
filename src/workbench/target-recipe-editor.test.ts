import { describe, expect, it } from 'vitest'
import { createDefaultProject } from '../model/project'
import type { ImportedRaster, SharedRecipe } from '../model/types'
import { createTargetRecipeEditor } from './target-recipe-editor'

function source(): ImportedRaster {
  return {
    kind: 'raster',
    name: 'Target recipe editor source',
    byteLength: 1,
    originalMediaType: 'image/png',
    width: 1,
    height: 1,
    rgba: new Uint8ClampedArray([1, 2, 3, 255]),
    alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
    normalizedPng: new Uint8Array([1]),
    sha256: 'a'.repeat(64),
  }
}

const editor = createTargetRecipeEditor({ defaultAndroidLegacyShape: 'square' })

describe('target recipe editor', () => {
  it('owns the platform scope catalog and projects inherited customization through one inspection seam', () => {
    const project = createDefaultProject(source())

    expect(editor.scopeCatalogFor('android')).toEqual({
      defaultScope: 'adaptive',
      scopes: ['adaptive', 'monochrome', 'legacy', 'play-store'],
    })
    expect(editor.scopeCatalogFor('ios')).toEqual({
      defaultScope: 'any',
      scopes: ['any', 'dark', 'tinted'],
    })
    expect(editor.scopeCatalogFor('web')).toEqual({
      defaultScope: 'base',
      scopes: ['base', 'maskable'],
    })
    expect(editor.scopeCatalogFor('macos')).toEqual({ defaultScope: 'appicon', scopes: ['appicon'] })
    expect(editor.scopeCatalogFor('windows-win32')).toEqual({
      defaultScope: 'win32-appicon',
      scopes: ['win32-appicon'],
    })

    const customized = editor.update(project, {
      type: 'apply-recipe',
      target: 'android',
      scope: 'adaptive',
      recipe: {
        ...project.recipe,
        foreground: { ...project.recipe.foreground, scale: 0.9 },
      },
    })
    const inherited = editor.inspect(customized, 'android', 'monochrome')

    expect(inherited.context).toEqual({ target: 'android', subconfig: 'monochrome' })
    expect(inherited.recipe.foreground).toMatchObject({ scale: 0.9, effect: 'none' })
    expect(inherited.customized.foreground).toEqual([])
    expect(inherited.intents.foreground).toEqual({ state: 'Customized', ownerScope: 'adaptive' })
    expect(inherited.intents.background).toEqual({ state: 'Shared' })
    expect(inherited.scopeOverrideCount).toBe(0)
    expect(inherited.targetOverrideCount).toBe(1)
    expect(editor.summarize(customized)).toEqual({
      totalOverrideFields: 1,
      customScopeCount: 1,
      targetOverrideFields: {
        android: 1,
        ios: 0,
        web: 0,
        macos: 0,
        'windows-win32': 0,
      },
    })
  })

  it('persists only fields allowed by a contextual scope and removes an empty reset atomically', () => {
    const project = createDefaultProject(source())
    const monochromeRecipe: SharedRecipe = {
      background: {
        kind: 'solid',
        color: { red: 255, green: 0, blue: 0, alpha: 255 },
      },
      foreground: {
        ...project.recipe.foreground,
        scale: 0.81,
        effect: 'score',
      },
    }

    const customized = editor.update(project, {
      type: 'apply-recipe',
      target: 'android',
      scope: 'monochrome',
      recipe: monochromeRecipe,
    })

    expect(customized.overrides.android?.subconfigs?.monochrome).toEqual({
      recipe: { foreground: { scale: 0.81 } },
    })
    expect(editor.inspect(customized, 'android', 'monochrome').customized).toEqual({
      background: false,
      foreground: ['scale'],
    })

    const reset = editor.update(customized, {
      type: 'reset-scope',
      target: 'android',
      scope: 'monochrome',
    })

    expect(reset.overrides).toEqual({})
    expect(editor.summarize(reset).totalOverrideFields).toBe(0)
  })

  it('keeps legacy recipe and iOS appearance intent while their independent controls change', () => {
    const project = createDefaultProject(source())
    const legacyRecipe = editor.update(project, {
      type: 'apply-recipe',
      target: 'android',
      scope: 'legacy',
      recipe: {
        ...project.recipe,
        foreground: { ...project.recipe.foreground, scale: 0.84 },
      },
    })
    const shaped = editor.update(legacyRecipe, {
      type: 'set-android-legacy-shape',
      shape: 'circle',
    })
    const defaultShaped = editor.update(shaped, {
      type: 'set-android-legacy-shape',
      shape: 'square',
    })

    expect(editor.inspect(shaped, 'android', 'legacy').androidLegacyShape).toBe('circle')
    expect(defaultShaped.overrides.android?.subconfigs?.legacy).toEqual({
      recipe: { foreground: { scale: 0.84 } },
    })

    const darkRecipe = editor.update(defaultShaped, {
      type: 'apply-recipe',
      target: 'ios',
      scope: 'dark',
      recipe: {
        ...project.recipe,
        background: {
          kind: 'solid',
          color: { red: 11, green: 22, blue: 33, alpha: 0 },
        },
      },
    })
    const disabled = editor.update(darkRecipe, {
      type: 'set-ios-appearance',
      appearance: 'dark',
      enabled: false,
    })
    const inspection = editor.inspect(disabled, 'ios', 'dark')

    expect(inspection.iosAppearance).toEqual({ id: 'dark', configured: true, enabled: false })
    expect(disabled.overrides.ios?.appearances?.dark?.recipe).toEqual(
      darkRecipe.overrides.ios?.appearances?.dark?.recipe,
    )
  })

  it('enforces Web maskable fields and resets only the requested target', () => {
    const project = createDefaultProject(source())
    const androidCustomized = editor.update(project, {
      type: 'apply-recipe',
      target: 'android',
      scope: 'adaptive',
      recipe: {
        ...project.recipe,
        foreground: { ...project.recipe.foreground, scale: 0.9 },
      },
    })
    const webCustomized = editor.update(androidCustomized, {
      type: 'apply-recipe',
      target: 'web',
      scope: 'maskable',
      recipe: {
        background: {
          kind: 'solid',
          color: { red: 255, green: 0, blue: 0, alpha: 255 },
        },
        foreground: {
          scale: 0.8,
          positionX: 0.1,
          positionY: -0.2,
          padding: 0.3,
          trim: true,
          effect: 'score',
        },
      },
    })

    expect(webCustomized.overrides.web?.subconfigs?.maskable?.recipe).toEqual({
      background: {
        kind: 'solid',
        color: { red: 255, green: 0, blue: 0, alpha: 255 },
      },
      foreground: { scale: 0.8, positionX: 0.1, positionY: -0.2 },
    })
    expect(editor.inspect(webCustomized, 'web', 'maskable').targetOverrideCount).toBe(4)

    const reset = editor.update(webCustomized, { type: 'reset-target', target: 'web' })

    expect(reset.overrides.web).toBeUndefined()
    expect(reset.overrides.android).toEqual(androidCustomized.overrides.android)
  })
})
