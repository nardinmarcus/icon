import { describe, expect, it } from 'vitest'
import { importPathOnlySvg } from '../import/svg'
import { createDefaultProject, snapshotProject } from '../model/project'
import type { ProjectDocument, TargetOverrides } from '../model/types'
import { resolveTargetDeliveryPlan } from './delivery-plan'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>'

async function project(overrides: TargetOverrides = {}): Promise<ProjectDocument> {
  const source = await importPathOnlySvg({ name: 'Delivery.svg', text: svg, byteLength: svg.length })
  return snapshotProject({ ...createDefaultProject(source), overrides })
}

function artifactIds(plan: ReturnType<typeof resolveTargetDeliveryPlan>): readonly string[] {
  return plan.definitions.map((definition) => definition.artifactId)
}

describe('TargetDeliveryPlan', () => {
  it('resolves the complete Android MVP profile, render projects, and delivered scopes once', async () => {
    const plan = resolveTargetDeliveryPlan(await project({
      android: {
        recipe: {
          background: { kind: 'solid', color: { red: 1, green: 2, blue: 3, alpha: 255 } },
          foreground: { scale: 0.8, positionY: -0.1 },
        },
        subconfigs: {
          monochrome: { recipe: { foreground: { trim: true, positionX: 0.2 } } },
          playStore: { recipe: { foreground: { scale: 0.6, positionX: -0.2 } } },
        },
      },
    }), 'android')

    expect(plan.profile).toBe('mvp')
    expect(plan.fixtures.platform).toBe('android')
    expect(plan.resolutionContext).toEqual({
      targetEnabled: true,
      vectorEligibility: { foreground: 'eligible', background: 'eligible', monochrome: 'eligible' },
    })
    expect(artifactIds(plan)).toEqual([
      'android-legacy-launcher',
      'android-round-launcher',
      'android-adaptive-foreground-vector',
      'android-adaptive-background-vector',
      'android-adaptive-monochrome-vector',
      'android-adaptive-icon-xml',
      'android-round-adaptive-icon-xml',
      'android-play-store-icon',
      'android-integration-readme',
    ])
    expect(plan.vectorEligibility).toEqual({
      foreground: 'eligible',
      background: 'eligible',
      monochrome: 'eligible',
    })
    expect(plan.legacyShape).toBe('square')
    expect(plan.renderProjects.monochrome.recipe.foreground.positionX).toBe(0.2)
    expect(plan.renderProjects.playStore.recipe.foreground.scale).toBe(0.6)
    expect(plan.scopes.map(({ scope, delivery }) => [scope, delivery])).toEqual([
      ['adaptive', 'mvp'],
      ['monochrome', 'mvp'],
      ['legacy', 'mvp'],
      ['play-store', 'mvp'],
    ])
    expect(plan.scopes.map(({ scope, overrideFields }) => [scope, overrideFields])).toEqual([
      ['adaptive', [
        'android.recipe.background',
        'android.recipe.foreground.positionY',
        'android.recipe.foreground.scale',
      ]],
      ['monochrome', [
        'android.recipe.background',
        'android.recipe.foreground.positionY',
        'android.recipe.foreground.scale',
        'android.subconfigs.monochrome.recipe.foreground.positionX',
        'android.subconfigs.monochrome.recipe.foreground.trim',
      ]],
      ['legacy', [
        'android.recipe.background',
        'android.recipe.foreground.positionY',
        'android.recipe.foreground.scale',
      ]],
      ['play-store', [
        'android.recipe.background',
        'android.recipe.foreground.positionY',
        'android.recipe.foreground.scale',
        'android.subconfigs.playStore.recipe.foreground.positionX',
        'android.subconfigs.playStore.recipe.foreground.scale',
      ]],
    ])
  })

  it('preserves an explicit Android Legacy shape while keeping square as the frozen default', async () => {
    const explicit = resolveTargetDeliveryPlan(await project({
      android: {
        subconfigs: {
          legacy: { shape: 'squircle', recipe: { foreground: { scale: 0.7 } } },
        },
      },
    }), 'android')

    expect(explicit.legacyShape).toBe('squircle')
    expect(explicit.scopes[2].shape).toBe('squircle')
    expect(explicit.scopes[2].overrideFields).toEqual([
      'android.subconfigs.legacy.shape',
      'android.subconfigs.legacy.recipe.foreground.scale',
    ])
    expect(explicit.renderProjects.legacy.recipe.foreground.scale).toBe(0.7)
  })

  it('does not report the fixture default shape as user intent for a recipe-only Legacy override', async () => {
    const plan = resolveTargetDeliveryPlan(await project({
      android: {
        subconfigs: {
          legacy: { recipe: { foreground: { scale: 0.7 } } },
        },
      },
    }), 'android')

    expect(plan.legacyShape).toBe('square')
    expect(plan.scopes[2].overrideFields).toEqual([
      'android.subconfigs.legacy.recipe.foreground.scale',
    ])
  })

  it('delivers enabled iOS appearances and carries disabled persisted scopes for editing', async () => {
    const plan = resolveTargetDeliveryPlan(await project({
      ios: {
        recipe: { foreground: { scale: 0.8 } },
        appearances: {
          dark: { enabled: true, recipe: { foreground: { positionY: 0.25 } } },
          tinted: { enabled: false, recipe: { foreground: { scale: 0.55 } } },
        },
      },
    }), 'ios')

    expect(plan.profile).toBe('mvp')
    expect(plan.fixtures.platform).toBe('ios')
    expect(plan.resolutionContext).toEqual({ targetEnabled: true, enabledAppearances: ['dark'] })
    expect(artifactIds(plan)).toEqual([
      'ios-contents-json',
      'ios-appicon-any',
      'ios-appicon-dark',
      'ios-integration-readme',
    ])
    expect(plan.renderProjects.dark?.recipe.foreground.positionY).toBe(0.25)
    expect(plan.renderProjects.tinted?.recipe.foreground.scale).toBe(0.55)
    expect(plan.scopes.map(({ scope, delivery, ...rest }) => ({
      scope,
      delivery,
      ...('enabled' in rest ? { enabled: rest.enabled } : {}),
    }))).toEqual([
      { scope: 'any', delivery: 'mvp' },
      { scope: 'dark', delivery: 'mvp', enabled: true },
      { scope: 'tinted', delivery: 'preview-only', enabled: false },
    ])
    expect(plan.scopes.map(({ scope, overrideFields }) => [scope, overrideFields])).toEqual([
      ['any', ['ios.recipe.foreground.scale']],
      ['dark', [
        'ios.recipe.foreground.scale',
        'ios.appearances.dark.enabled',
        'ios.appearances.dark.recipe.foreground.positionY',
      ]],
      ['tinted', [
        'ios.recipe.foreground.scale',
        'ios.appearances.tinted.enabled',
        'ios.appearances.tinted.recipe.foreground.scale',
      ]],
    ])
  })

  it('omits iOS appearance scopes that have no persisted node', async () => {
    const plan = resolveTargetDeliveryPlan(await project(), 'ios')

    expect(Object.keys(plan.renderProjects)).toEqual(['any'])
    expect(plan.scopes.map(({ scope }) => scope)).toEqual(['any'])
    expect(artifactIds(plan)).toEqual(['ios-contents-json', 'ios-appicon-any', 'ios-integration-readme'])
  })

  it.each([
    { enabled: ['dark'] as const, expected: ['ios-contents-json', 'ios-appicon-any', 'ios-appicon-dark', 'ios-integration-readme'] },
    { enabled: ['tinted'] as const, expected: ['ios-contents-json', 'ios-appicon-any', 'ios-appicon-tinted', 'ios-integration-readme'] },
    {
      enabled: ['dark', 'tinted'] as const,
      expected: [
        'ios-contents-json',
        'ios-appicon-any',
        'ios-appicon-dark',
        'ios-appicon-tinted',
        'ios-integration-readme',
      ],
    },
  ])('closes the iOS $enabled appearance artifact set', async ({ enabled, expected }) => {
    const enabledAppearances: readonly string[] = enabled
    const plan = resolveTargetDeliveryPlan(await project({
      ios: {
        appearances: {
          ...(enabledAppearances.includes('dark') ? { dark: { enabled: true, recipe: {} } } : {}),
          ...(enabledAppearances.includes('tinted') ? { tinted: { enabled: true, recipe: {} } } : {}),
        },
      },
    }), 'ios')

    expect(artifactIds(plan)).toEqual(expected)
  })

  it('resolves both Web scopes from the current MVP definition set', async () => {
    const plan = resolveTargetDeliveryPlan(await project({
      web: {
        recipe: { foreground: { scale: 0.75 } },
        subconfigs: {
          maskable: { recipe: { foreground: { positionX: -0.3, scale: 0.65 } } },
        },
      },
    }), 'web')

    expect(plan.profile).toBe('mvp')
    expect(plan.fixtures.platform).toBe('web')
    expect(plan.resolutionContext).toEqual({ targetEnabled: true })
    expect(artifactIds(plan)).toEqual([
      'web-favicon',
      'web-apple-touch-icon',
      'web-icon-192',
      'web-icon-512',
      'web-icon-192-maskable',
      'web-icon-512-maskable',
      'web-manifest-icons-fragment',
      'web-integration-readme',
    ])
    expect(plan.renderProjects.maskable.recipe.foreground.positionX).toBe(-0.3)
    expect(plan.scopes.map(({ scope, delivery }) => [scope, delivery])).toEqual([
      ['regular', 'mvp'],
      ['maskable', 'mvp'],
    ])
    expect(plan.scopes.map(({ scope, overrideFields }) => [scope, overrideFields])).toEqual([
      ['regular', ['web.recipe.foreground.scale']],
      ['maskable', [
        'web.recipe.foreground.scale',
        'web.subconfigs.maskable.recipe.foreground.positionX',
        'web.subconfigs.maskable.recipe.foreground.scale',
      ]],
    ])
  })
})
