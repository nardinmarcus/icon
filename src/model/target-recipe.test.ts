import { describe, expect, it } from 'vitest'
import { createDefaultProject } from './project'
import {
  resolveMacosCandidateRecipe,
  resolveTargetRecipe,
  resolveWindowsWin32CandidateRecipe,
} from './target-recipe'
import type { ImportedRaster, ProjectDocument, TargetOverrides } from './types'

function source(): ImportedRaster {
  return {
    kind: 'raster',
    name: 'Resolver source',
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

describe('target recipe resolver', () => {
  it('keeps appearance, subconfig, and monochrome effect fields platform-strict', () => {
    const invalidAppearance: TargetOverrides = {
      android: {
        // @ts-expect-error Android targets do not accept iOS appearance overrides.
        appearances: { dark: {} },
      },
    }
    const invalidMonochromeEffect: TargetOverrides = {
      android: {
        subconfigs: {
          monochrome: {
            recipe: {
              foreground: {
                // @ts-expect-error Monochrome overrides cannot persist a foreground effect.
                effect: 'score',
              },
            },
          },
        },
      },
    }
    const invalidMonochromeBackground: TargetOverrides = {
      android: {
        subconfigs: {
          monochrome: {
            recipe: {
              // @ts-expect-error Monochrome overrides cannot persist a background.
              background: { kind: 'solid', color: { red: 0, green: 0, blue: 0, alpha: 255 } },
            },
          },
        },
      },
    }
    const invalidPlayStoreFraming: TargetOverrides = {
      android: {
        subconfigs: {
          playStore: {
            recipe: {
              foreground: {
                // @ts-expect-error Play Store overrides cannot persist padding.
                padding: 0.1,
              },
            },
          },
        },
      },
    }
    const invalidMaskableEffect: TargetOverrides = {
      web: {
        subconfigs: {
          maskable: {
            recipe: {
              foreground: {
                // @ts-expect-error Maskable overrides cannot persist effects.
                effect: 'score',
              },
            },
          },
        },
      },
    }
    const invalidMaskableTrim: TargetOverrides = {
      web: {
        subconfigs: {
          maskable: {
            recipe: {
              foreground: {
                // @ts-expect-error Maskable overrides cannot persist trim.
                trim: true,
              },
            },
          },
        },
      },
    }
    const invalidAppearanceNode: TargetOverrides = {
      ios: {
        appearances: {
          // @ts-expect-error Appearance nodes require enabled intent and a recipe patch.
          dark: { recipe: {} },
        },
      },
    }
    const invalidLegacyNode: TargetOverrides = {
      android: {
        subconfigs: {
          // @ts-expect-error Legacy nodes require a recipe container even when shape intent is absent.
          legacy: {},
        },
      },
    }
    const invalidAppearanceRecipe: TargetOverrides = {
      ios: {
        appearances: {
          // @ts-expect-error Appearance nodes require a recipe patch even when enabled.
          tinted: { enabled: true },
        },
      },
    }

    expect(invalidAppearance.android).toBeDefined()
    expect(invalidMonochromeEffect.android).toBeDefined()
    expect(invalidMonochromeBackground.android).toBeDefined()
    expect(invalidPlayStoreFraming.android).toBeDefined()
    expect(invalidMaskableEffect.web).toBeDefined()
    expect(invalidMaskableTrim.web).toBeDefined()
    expect(invalidAppearanceNode.ios).toBeDefined()
    expect(invalidLegacyNode.android).toBeDefined()
    expect(invalidAppearanceRecipe.ios).toBeDefined()
  })

  it('resolves shared, target, then appearance fields while replacing background atomically', () => {
    const base = createDefaultProject(source())
    const project: ProjectDocument = {
      ...base,
      overrides: {
        ios: {
          recipe: {
            foreground: { scale: 0.8, effect: 'drop-shadow' },
            background: {
              kind: 'linear-gradient',
              startColor: { red: 1, green: 2, blue: 3, alpha: 255 },
              endColor: { red: 4, green: 5, blue: 6, alpha: 255 },
              angleDegrees: 90,
            },
          },
          appearances: {
            dark: {
              enabled: true,
              recipe: {
                foreground: { positionX: 0.25 },
                background: { kind: 'solid', color: { red: 7, green: 8, blue: 9, alpha: 255 } },
              },
            },
          },
        },
      },
    }

    expect(resolveTargetRecipe(project, { target: 'ios' })).toEqual({
      foreground: { ...base.recipe.foreground, scale: 0.8, effect: 'drop-shadow' },
      background: project.overrides.ios?.recipe?.background,
    })
    expect(resolveTargetRecipe(project, { target: 'ios', appearance: 'dark' })).toEqual({
      foreground: { ...base.recipe.foreground, scale: 0.8, positionX: 0.25, effect: 'drop-shadow' },
      background: project.overrides.ios?.appearances?.dark?.recipe.background,
    })
    expect(resolveTargetRecipe(project, { target: 'web' })).toEqual(base.recipe)
  })

  it('resolves target before subconfig and forces Android monochrome effect-free', () => {
    const base = createDefaultProject(source())
    const project: ProjectDocument = {
      ...base,
      overrides: {
        android: {
          recipe: { foreground: { scale: 0.9, effect: 'score' } },
          subconfigs: {
            monochrome: { recipe: { foreground: { positionY: -0.25 } } },
            legacy: { shape: 'squircle', recipe: { foreground: { positionX: -0.5 } } },
            playStore: { recipe: { foreground: { scale: 0.7, positionX: 0.5 } } },
          },
        },
      },
    }

    expect(resolveTargetRecipe(project, { target: 'android', subconfig: 'monochrome' }).foreground).toEqual({
      ...base.recipe.foreground,
      scale: 0.9,
      positionY: -0.25,
      effect: 'none',
    })
    expect(resolveTargetRecipe(project, { target: 'android', subconfig: 'play-store' }).foreground).toEqual({
      ...base.recipe.foreground,
      scale: 0.7,
      positionX: 0.5,
      effect: 'score',
    })
    expect(resolveTargetRecipe(project, { target: 'android', subconfig: 'legacy' }).foreground).toEqual({
      ...base.recipe.foreground,
      scale: 0.9,
      positionX: -0.5,
      effect: 'score',
    })
  })

  it('applies only the persisted Web maskable scale, position, and background fields', () => {
    const base = createDefaultProject(source())
    const maskableBackground = { kind: 'solid' as const, color: { red: 9, green: 8, blue: 7, alpha: 255 } }
    const project: ProjectDocument = {
      ...base,
      overrides: {
        web: {
          recipe: { foreground: { padding: 0.1, trim: true, effect: 'cast-shadow' } },
          subconfigs: {
            maskable: {
              recipe: {
                foreground: { scale: 0.75, positionX: 0.2, positionY: -0.2 },
                background: maskableBackground,
              },
            },
          },
        },
      },
    }

    expect(resolveTargetRecipe(project, { target: 'web', subconfig: 'maskable' })).toEqual({
      foreground: {
        ...base.recipe.foreground,
        padding: 0.1,
        trim: true,
        effect: 'cast-shadow',
        scale: 0.75,
        positionX: 0.2,
        positionY: -0.2,
      },
      background: maskableBackground,
    })
  })

  it('returns a frozen recipe without changing the project', () => {
    const project = createDefaultProject(source())
    const before = JSON.stringify(project)
    const resolved = resolveTargetRecipe(project, { target: 'web', subconfig: 'maskable' })

    expect(Object.isFrozen(resolved)).toBe(true)
    expect(Object.isFrozen(resolved.foreground)).toBe(true)
    expect(JSON.stringify(project)).toBe(before)
  })

  it('resolves dormant macOS intent only through the candidate-specific boundary', () => {
    const base = createDefaultProject(source())
    const project: ProjectDocument = {
      ...base,
      enabledTargets: ['macos'],
      overrides: { macos: { recipe: { foreground: { scale: 0.67, positionY: 0.2 } } } },
    }

    expect(resolveMacosCandidateRecipe(project).foreground).toEqual({
      ...base.recipe.foreground,
      scale: 0.67,
      positionY: 0.2,
    })
  })

  it('resolves dormant Windows Win32 intent only through the candidate-specific boundary', () => {
    const base = createDefaultProject(source())
    const project: ProjectDocument = {
      ...base,
      enabledTargets: ['windows-win32'],
      overrides: { 'windows-win32': { recipe: { foreground: { scale: 0.62, positionX: -0.15 } } } },
    }

    expect(resolveWindowsWin32CandidateRecipe(project).foreground).toEqual({
      ...base.recipe.foreground,
      scale: 0.62,
      positionX: -0.15,
    })
  })
})
