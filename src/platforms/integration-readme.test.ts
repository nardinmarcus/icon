import { describe, expect, it } from 'vitest'
import integrationCopy from '../../fixtures/public-info/integration-copy.v1.json'
import { serializeAndroidIntegrationReadme } from './android/integration-readme'
import { serializeIosIntegrationReadme } from './ios/integration-readme'
import { serializeMacosFormalIntegrationReadme } from './macos/integration-readme'
import { supportedTargets } from './supported-targets'
import { webIntegrationReadme } from './web/integration-readme'

const readmeByIntegrationKey = {
  android: serializeAndroidIntegrationReadme({
    foreground: 'eligible',
    background: 'eligible',
    monochrome: 'eligible',
  }, 'mvp'),
  ios: serializeIosIntegrationReadme(),
  web: webIntegrationReadme,
  macos: serializeMacosFormalIntegrationReadme(),
} satisfies Readonly<Record<(typeof supportedTargets)[number]['integrationKey'], string>>

describe('public integration copy contract', () => {
  it('keeps every supported registry target aligned with the public contract', () => {
    expect(Object.keys(integrationCopy.platforms)).toEqual(supportedTargets.map((target) => target.integrationKey))
    for (const target of supportedTargets) {
      const readme = readmeByIntegrationKey[target.integrationKey]
      const visibleReadme = readme.replaceAll('`', '')
      for (const phrase of integrationCopy.platforms[target.integrationKey]) expect(visibleReadme).toContain(phrase)
    }
  })
})
