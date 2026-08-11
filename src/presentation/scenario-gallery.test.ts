import { describe, expect, it } from 'vitest'
import { deriveScenarioGallery } from './scenario-gallery'

describe('deriveScenarioGallery', () => {
  it('projects the exact governed Supported Target scenario sets', () => {
    const gallery = deriveScenarioGallery()

    expect(gallery.map(({ target, scenarios }) => ({
      target,
      ids: scenarios.map((scenario) => scenario.id),
    }))).toEqual([
      {
        target: 'android',
        ids: ['android-adaptive', 'android-themed', 'android-legacy', 'android-play-store'],
      },
      {
        target: 'ios',
        ids: ['ios-any', 'ios-dark', 'ios-tinted'],
      },
      {
        target: 'web',
        ids: ['web-favicon', 'web-apple-touch', 'web-regular-pwa', 'web-maskable-pwa'],
      },
      {
        target: 'macos',
        ids: ['macos-appicon'],
      },
    ])

    const serialized = JSON.stringify(gallery).toLowerCase()
    for (const excluded of ['notification', 'watchos', 'tvos', 'store-card', 'open-graph', 'og-image']) {
      expect(serialized).not.toContain(excluded)
    }
  })

  it('carries Preview Context and calibration facts from the governed fixture authority', () => {
    const scenarios = deriveScenarioGallery().flatMap((group) => group.scenarios)
    const byId = Object.fromEntries(scenarios.map((scenario) => [scenario.id, scenario]))

    expect(byId['android-adaptive']).toMatchObject({
      scope: 'adaptive',
      fixtureRef: 'android-launcher-spec#spec.adaptive',
      authorityMessage: {
        id: 'scenario.authority.androidAdaptive',
        values: { layerCanvasDp: 108, maskedViewportDp: 72, safeZoneDp: 66 },
      },
    })
    expect(byId['android-themed']).toMatchObject({
      scope: 'monochrome',
      fixtureRef: 'android-launcher-spec#spec.adaptive',
      authorityMessage: {
        id: 'scenario.authority.androidThemed',
        values: { minimumApi: 33, explicitMonochrome: true },
      },
    })
    expect(byId['android-legacy']).toMatchObject({
      scope: 'legacy',
      fixtureRef: 'android-launcher-spec#spec.legacy',
      authorityMessage: {
        id: 'scenario.authority.androidLegacy',
        values: { baseSizeDp: 48, densityCount: 5 },
      },
    })
    expect(byId['android-play-store']).toMatchObject({
      scope: 'play-store',
      fixtureRef: 'android-launcher-spec#spec.playStore',
      authorityMessage: {
        id: 'scenario.authority.androidPlayStore',
        values: { widthPx: 512, heightPx: 512, maxBytes: 1_048_576 },
      },
    })

    expect(scenarios.filter(({ id }) => id.startsWith('ios-')).map((scenario) => ({
      id: scenario.id,
      scope: scenario.scope,
      fixtureRef: scenario.fixtureRef,
      authorityMessage: scenario.authorityMessage,
    }))).toEqual([
      {
        id: 'ios-any',
        scope: 'any',
        fixtureRef: 'ios-appicon-spec#spec.assetCatalog.appearances.any',
        authorityMessage: {
          kind: 'workbench-message',
          id: 'scenario.authority.iosAppearance',
          values: { widthPx: 1024, heightPx: 1024, alphaPolicy: 'xcode-validated', colorPolicy: 'srgb' },
        },
      },
      {
        id: 'ios-dark',
        scope: 'dark',
        fixtureRef: 'ios-appicon-spec#spec.assetCatalog.appearances.dark',
        authorityMessage: {
          kind: 'workbench-message',
          id: 'scenario.authority.iosAppearance',
          values: { widthPx: 1024, heightPx: 1024, alphaPolicy: 'requires-transparency', colorPolicy: 'srgb' },
        },
      },
      {
        id: 'ios-tinted',
        scope: 'tinted',
        fixtureRef: 'ios-appicon-spec#spec.assetCatalog.appearances.tinted',
        authorityMessage: {
          kind: 'workbench-message',
          id: 'scenario.authority.iosAppearance',
          values: { widthPx: 1024, heightPx: 1024, alphaPolicy: 'xcode-validated', colorPolicy: 'grayscale-srgb' },
        },
      },
    ])

    expect(byId['web-favicon']).toMatchObject({
      scope: 'base',
      fixtureRef: 'web-mvp-artifacts#web-favicon',
      authorityMessage: { id: 'scenario.authority.webSizes', values: { sizes: '16/32' } },
    })
    expect(byId['web-apple-touch']).toMatchObject({
      scope: 'base',
      fixtureRef: 'web-mvp-artifacts#web-apple-touch-icon',
      authorityMessage: { id: 'scenario.authority.webSizes', values: { sizes: '180' } },
    })
    expect(byId['web-regular-pwa']).toMatchObject({
      scope: 'base',
      fixtureRef: 'web-pwa-icons-spec#spec.manifestFragment.icons.any',
      authorityMessage: {
        id: 'scenario.authority.webPwa',
        values: { sizes: '192/512', purpose: 'any', safeZone: undefined },
      },
    })
    expect(byId['web-maskable-pwa']).toMatchObject({
      scope: 'maskable',
      fixtureRef: 'web-pwa-icons-spec#spec.manifestFragment.icons.maskable',
      authorityMessage: {
        id: 'scenario.authority.webPwa',
        values: { sizes: '192/512', purpose: 'maskable', safeZone: 80 },
      },
    })
    expect(byId['macos-appicon']).toMatchObject({
      scope: 'appicon',
      fixtureRef: 'macos-appicon-delivery#spec.assetCatalog.slots',
      authorityMessage: {
        id: 'scenario.authority.macosAppIcon',
        values: { pointSizes: '16/32/128/256/512', scales: '1x/2x', slotCount: 10 },
      },
    })
  })
})
