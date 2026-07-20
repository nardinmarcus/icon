import { describe, expect, it } from 'vitest'
import integrationCopy from '../../fixtures/public-info/integration-copy.v1.json'
import { serializeAndroidIntegrationReadme } from './android/integration-readme'
import { serializeIosIntegrationReadme } from './ios/integration-readme'
import { webIntegrationReadme } from './web/integration-readme'

describe('public integration copy contract', () => {
  it.each([
    ['android', serializeAndroidIntegrationReadme({
      foreground: 'eligible',
      background: 'eligible',
      monochrome: 'eligible',
    }, 'mvp')],
    ['ios', serializeIosIntegrationReadme()],
    ['web', webIntegrationReadme],
  ] as const)('keeps %s ZIP instructions aligned with the public contract', (platform, readme) => {
    for (const phrase of integrationCopy.platforms[platform]) expect(readme).toContain(phrase)
  })
})
