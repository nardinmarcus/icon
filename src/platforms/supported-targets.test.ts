import { describe, expect, it } from 'vitest'
import {
  defaultEnabledTargets,
  governedTargetIds,
  isSupportedTarget,
  supportedTargetRegistry,
  supportedTargets,
} from './supported-targets'

describe('governed Supported Target registry', () => {
  it('separates governed identities from earned support and default enablement', () => {
    expect(supportedTargetRegistry.map((target) => ({
      id: target.id,
      status: target.status,
      defaultEnabled: target.defaultEnabled,
      deliveryProfile: 'deliveryProfile' in target ? target.deliveryProfile : undefined,
      integrationKey: 'integrationKey' in target ? target.integrationKey : undefined,
    }))).toEqual([
      { id: 'android', status: 'supported', defaultEnabled: true, deliveryProfile: 'mvp', integrationKey: 'android' },
      { id: 'ios', status: 'supported', defaultEnabled: true, deliveryProfile: 'mvp', integrationKey: 'ios' },
      { id: 'web', status: 'supported', defaultEnabled: true, deliveryProfile: 'mvp', integrationKey: 'web' },
      { id: 'macos', status: 'supported', defaultEnabled: false, deliveryProfile: 'mvp', integrationKey: 'macos' },
      { id: 'windows-win32', status: 'supported', defaultEnabled: false, deliveryProfile: 'mvp', integrationKey: 'windows-win32' },
    ])
    expect(governedTargetIds).toEqual(['android', 'ios', 'web', 'macos', 'windows-win32'])
    expect(supportedTargets.map((target) => target.id)).toEqual(['android', 'ios', 'web', 'macos', 'windows-win32'])
    expect(defaultEnabledTargets).toEqual(['android', 'ios', 'web'])
    expect(isSupportedTarget('macos')).toBe(true)
    expect(isSupportedTarget('windows-win32')).toBe(true)
    expect(Object.isFrozen(supportedTargetRegistry)).toBe(true)
    expect(supportedTargetRegistry.every(Object.isFrozen)).toBe(true)
  })
})
