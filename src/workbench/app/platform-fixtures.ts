import { fixtureCatalog } from '../../platforms/fixtures/catalog'
import { createTargetRecipeEditor } from '../target-recipe-editor'

export const androidFixtures = fixtureCatalog.get('android')
if (androidFixtures.spec.platform !== 'android') throw new Error('Expected Android fixture.')
export const androidLegacySpec = androidFixtures.spec.spec.legacy
export const targetRecipeEditor = createTargetRecipeEditor({
  defaultAndroidLegacyShape: androidLegacySpec.defaultShape,
})
export const androidAdaptiveSpec = androidFixtures.spec.spec.adaptive
export const iosFixtures = fixtureCatalog.get('ios')
export const webFixtures = fixtureCatalog.get('web')
if (webFixtures.spec.platform !== 'web') throw new Error('Expected Web fixture.')
export const webMaskableSafeZone = webFixtures.spec.spec.maskableSafeZone
