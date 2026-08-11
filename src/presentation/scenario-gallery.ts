import type { Target } from '../model/types'
import { fixtureCatalog } from '../platforms/fixtures/catalog'
import { formalMacosFixture } from '../platforms/macos/formal-fixture'
import { workbenchMessage, type WorkbenchMessage } from './workbench-messages'

export type ScenarioGalleryId =
  | 'android-adaptive'
  | 'android-themed'
  | 'android-legacy'
  | 'android-play-store'
  | 'ios-any'
  | 'ios-dark'
  | 'ios-tinted'
  | 'web-favicon'
  | 'web-apple-touch'
  | 'web-regular-pwa'
  | 'web-maskable-pwa'
  | 'macos-appicon'

export type ScenarioGalleryScope =
  | 'adaptive'
  | 'monochrome'
  | 'legacy'
  | 'play-store'
  | 'any'
  | 'dark'
  | 'tinted'
  | 'base'
  | 'maskable'
  | 'appicon'

export type ScenarioGalleryLabelMessageId =
  | 'scenario.androidAdaptive'
  | 'scenario.androidThemed'
  | 'scenario.androidLegacy'
  | 'scenario.androidPlayStore'
  | 'scenario.iosAny'
  | 'scenario.iosDark'
  | 'scenario.iosTinted'
  | 'scenario.webFavicon'
  | 'scenario.webAppleTouch'
  | 'scenario.webRegularPwa'
  | 'scenario.webMaskablePwa'
  | 'scenario.macosAppIcon'

export type ScenarioGalleryItem = Readonly<{
  id: ScenarioGalleryId
  target: Target
  labelMessageId: ScenarioGalleryLabelMessageId
  scope: ScenarioGalleryScope
  fixtureRef: string
  authorityMessage: WorkbenchMessage
}>

const labelMessageIdByScenario = {
  'android-adaptive': 'scenario.androidAdaptive',
  'android-themed': 'scenario.androidThemed',
  'android-legacy': 'scenario.androidLegacy',
  'android-play-store': 'scenario.androidPlayStore',
  'ios-any': 'scenario.iosAny',
  'ios-dark': 'scenario.iosDark',
  'ios-tinted': 'scenario.iosTinted',
  'web-favicon': 'scenario.webFavicon',
  'web-apple-touch': 'scenario.webAppleTouch',
  'web-regular-pwa': 'scenario.webRegularPwa',
  'web-maskable-pwa': 'scenario.webMaskablePwa',
  'macos-appicon': 'scenario.macosAppIcon',
} as const satisfies Readonly<Record<ScenarioGalleryId, ScenarioGalleryLabelMessageId>>

export type ScenarioGalleryGroup = Readonly<{
  target: Target
  fixtureId: string
  scenarios: readonly ScenarioGalleryItem[]
}>

function freezeScenario(
  id: ScenarioGalleryId,
  target: Target,
  scope: ScenarioGalleryScope,
  fixtureRef: string,
  authorityMessage: WorkbenchMessage,
): ScenarioGalleryItem {
  return Object.freeze({
    id,
    target,
    labelMessageId: labelMessageIdByScenario[id],
    scope,
    fixtureRef,
    authorityMessage,
  })
}

export function deriveScenarioGallery(): readonly ScenarioGalleryGroup[] {
  const android = fixtureCatalog.get('android')
  const ios = fixtureCatalog.get('ios')
  const web = fixtureCatalog.get('web')
  if (android.spec.platform !== 'android') throw new Error('Expected Android scenario fixture.')
  if (ios.spec.platform !== 'ios') throw new Error('Expected iOS scenario fixture.')
  if (web.spec.platform !== 'web') throw new Error('Expected Web scenario fixture.')

  const androidSpec = android.spec.spec
  const iosSpec = ios.spec.spec.assetCatalog
  const webSpec = web.spec.spec
  const macosSpec = formalMacosFixture.spec.spec.assetCatalog
  const iosScenarios = iosSpec.appearances.map((appearance) => freezeScenario(
    `ios-${appearance.appearance}`,
    'ios',
    appearance.appearance,
    `${ios.spec.fixtureId}#spec.assetCatalog.appearances.${appearance.appearance}`,
    workbenchMessage('scenario.authority.iosAppearance', {
      widthPx: iosSpec.masterWidthPx,
      heightPx: iosSpec.masterHeightPx,
      alphaPolicy: appearance.alphaPolicy,
      colorPolicy: appearance.colorPolicy,
    }),
  ))

  const favicon = web.artifacts.artifacts.find(({ artifactId }) => artifactId === 'web-favicon')
  const appleTouch = web.artifacts.artifacts.find(({ artifactId }) => artifactId === 'web-apple-touch-icon')
  if (!favicon?.frames) throw new Error('Missing governed Web favicon frames.')
  if (!appleTouch?.widthPx) throw new Error('Missing governed Apple Touch icon size.')
  const manifestSizes = (purpose: 'any' | 'maskable') => webSpec.manifestFragment.icons
    .filter((icon) => icon.purpose === purpose)
    .map((icon) => Number.parseInt(icon.sizes, 10))

  return Object.freeze([
    Object.freeze({
      target: 'android' as const,
      fixtureId: android.spec.fixtureId,
      scenarios: Object.freeze([
        freezeScenario(
          'android-adaptive',
          'android',
          'adaptive',
          `${android.spec.fixtureId}#spec.adaptive`,
          workbenchMessage('scenario.authority.androidAdaptive', {
            layerCanvasDp: androidSpec.adaptive.layerCanvasDp,
            maskedViewportDp: androidSpec.adaptive.maskedViewportDp,
            safeZoneDp: androidSpec.adaptive.guaranteedSafeZoneDp,
          }),
        ),
        freezeScenario(
          'android-themed',
          'android',
          'monochrome',
          `${android.spec.fixtureId}#spec.adaptive`,
          workbenchMessage('scenario.authority.androidThemed', {
            minimumApi: androidSpec.adaptive.themedMinimumApi,
            explicitMonochrome: androidSpec.adaptive.requireExplicitMonochrome,
          }),
        ),
        freezeScenario(
          'android-legacy',
          'android',
          'legacy',
          `${android.spec.fixtureId}#spec.legacy`,
          workbenchMessage('scenario.authority.androidLegacy', {
            baseSizeDp: androidSpec.legacy.baseSizeDp,
            densityCount: androidSpec.legacy.densities.length,
          }),
        ),
        freezeScenario(
          'android-play-store',
          'android',
          'play-store',
          `${android.spec.fixtureId}#spec.playStore`,
          workbenchMessage('scenario.authority.androidPlayStore', {
            widthPx: androidSpec.playStore.widthPx,
            heightPx: androidSpec.playStore.heightPx,
            maxBytes: androidSpec.playStore.maxBytes,
          }),
        ),
      ]),
    }),
    Object.freeze({
      target: 'ios' as const,
      fixtureId: ios.spec.fixtureId,
      scenarios: Object.freeze(iosScenarios),
    }),
    Object.freeze({
      target: 'web' as const,
      fixtureId: web.spec.fixtureId,
      scenarios: Object.freeze([
        freezeScenario(
          'web-favicon',
          'web',
          'base',
          `${web.artifacts.fixtureId}#${favicon.artifactId}`,
          workbenchMessage('scenario.authority.webSizes', {
            sizes: favicon.frames.map(({ widthPx }) => widthPx).join('/'),
          }),
        ),
        freezeScenario(
          'web-apple-touch',
          'web',
          'base',
          `${web.artifacts.fixtureId}#${appleTouch.artifactId}`,
          workbenchMessage('scenario.authority.webSizes', { sizes: String(appleTouch.widthPx) }),
        ),
        freezeScenario(
          'web-regular-pwa',
          'web',
          'base',
          `${web.spec.fixtureId}#spec.manifestFragment.icons.any`,
          workbenchMessage('scenario.authority.webPwa', {
            sizes: manifestSizes('any').join('/'),
            purpose: 'any',
            safeZone: undefined,
          }),
        ),
        freezeScenario(
          'web-maskable-pwa',
          'web',
          'maskable',
          `${web.spec.fixtureId}#spec.manifestFragment.icons.maskable`,
          workbenchMessage('scenario.authority.webPwa', {
            sizes: manifestSizes('maskable').join('/'),
            purpose: 'maskable',
            safeZone: webSpec.maskableSafeZone.radiusOfMinimumDimensionRatio * 200,
          }),
        ),
      ]),
    }),
    Object.freeze({
      target: 'macos' as const,
      fixtureId: formalMacosFixture.spec.fixtureId,
      scenarios: Object.freeze([
        freezeScenario(
          'macos-appicon',
          'macos',
          'appicon',
          `${formalMacosFixture.spec.fixtureId}#spec.assetCatalog.slots`,
          workbenchMessage('scenario.authority.macosAppIcon', {
            pointSizes: [...new Set(macosSpec.slots.map(({ size }) => Number.parseInt(size, 10)))].join('/'),
            scales: [...new Set(macosSpec.slots.map(({ scale }) => scale))].join('/'),
            slotCount: macosSpec.slots.length,
          }),
        ),
      ]),
    }),
  ])
}
