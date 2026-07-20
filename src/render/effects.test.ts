import { describe, expect, it } from 'vitest'
import {
  createForegroundEffectPlan,
  foregroundEffectsFixture,
  verifyForegroundEffectsFixture,
} from './effects'

describe('foreground effect fixture', () => {
  it('passes its committed canonical hash and rejects drift', async () => {
    await expect(verifyForegroundEffectsFixture()).resolves.toMatchObject({
      fixtureId: 'foreground-effects',
      expectedHash: foregroundEffectsFixture.fixtureHash,
      valid: true,
    })

    const changed = structuredClone(foregroundEffectsFixture)
    changed.effects.dropShadow.color.alpha += 1
    await expect(verifyForegroundEffectsFixture(changed)).resolves.toMatchObject({ valid: false })
  })

  it('resolves normalized fixture values into target pixels once', () => {
    expect(createForegroundEffectPlan('none', 100)).toBeUndefined()
    expect(createForegroundEffectPlan('drop-shadow', 100)).toEqual({
      kind: 'drop-shadow',
      offsetX: 3,
      offsetY: 5,
      blurRadius: 4,
      color: { red: 0, green: 0, blue: 0, alpha: 72 },
    })
    expect(createForegroundEffectPlan('cast-shadow', 100)).toEqual({
      kind: 'cast-shadow',
      length: 18,
      color: { red: 0, green: 0, blue: 0, alpha: 56 },
    })
    expect(createForegroundEffectPlan('score', 100)).toEqual({
      kind: 'score',
      bandThickness: 2,
      highlightColor: { red: 255, green: 255, blue: 255, alpha: 52 },
      shadowColor: { red: 0, green: 0, blue: 0, alpha: 64 },
    })
  })
})
