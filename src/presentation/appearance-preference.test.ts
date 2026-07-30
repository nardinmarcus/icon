import { describe, expect, it, vi } from 'vitest'
import {
  APPEARANCE_PREFERENCE_STORAGE_KEY,
  persistAppearancePreference,
  readAppearancePreference,
  readSystemAppearance,
  resolveWorkbenchAppearance,
  subscribeToSystemAppearance,
} from './appearance-preference'

describe('Workbench Appearance preference', () => {
  it('keeps valid values device-local and fails missing, malformed, throwing, or unavailable storage to System', () => {
    const writes = new Map<string, string>()
    const storage = {
      getItem: (key: string) => writes.get(key) ?? null,
      setItem: (key: string, value: string) => { writes.set(key, value) },
    }

    expect(readAppearancePreference(storage)).toBe('system')
    persistAppearancePreference('dark', storage)
    expect([...writes]).toEqual([[APPEARANCE_PREFERENCE_STORAGE_KEY, 'dark']])
    expect(readAppearancePreference(storage)).toBe('dark')
    expect(readAppearancePreference({
      getItem: () => 'sepia',
      setItem: vi.fn(),
    })).toBe('system')
    expect(readAppearancePreference({
      getItem: () => { throw new Error('blocked') },
      setItem: vi.fn(),
    })).toBe('system')
    expect(() => persistAppearancePreference('light', {
      getItem: vi.fn(),
      setItem: () => { throw new Error('blocked') },
    })).not.toThrow()

    vi.stubGlobal('window', undefined)
    try {
      expect(readAppearancePreference()).toBe('system')
      expect(() => persistAppearancePreference('dark')).not.toThrow()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('resolves the initial OS appearance while explicit Light and Dark remain authoritative', () => {
    const lightMatchMedia = vi.fn(() => ({ matches: false }) as MediaQueryList)
    const darkMatchMedia = vi.fn(() => ({ matches: true }) as MediaQueryList)

    expect(readSystemAppearance(lightMatchMedia)).toBe('light')
    expect(readSystemAppearance(darkMatchMedia)).toBe('dark')
    expect(resolveWorkbenchAppearance('system', 'dark')).toBe('dark')
    expect(resolveWorkbenchAppearance('light', 'dark')).toBe('light')
    expect(resolveWorkbenchAppearance('dark', 'light')).toBe('dark')
  })

  it('delivers post-load OS changes and removes the exact listener without duplicates across remount', () => {
    const listeners = new Set<(event: MediaQueryListEvent) => void>()
    const addEventListener = vi.fn((
      _type: string,
      listener: (event: MediaQueryListEvent) => void,
    ) => { listeners.add(listener) })
    const removeEventListener = vi.fn((
      _type: string,
      listener: (event: MediaQueryListEvent) => void,
    ) => { listeners.delete(listener) })
    const mediaQuery = {
      matches: true,
      addEventListener,
      removeEventListener,
    } as unknown as MediaQueryList
    const onChange = vi.fn()

    const firstCleanup = subscribeToSystemAppearance(onChange, () => mediaQuery)
    expect(listeners.size).toBe(1)
    const firstListener = [...listeners][0]
    firstListener({ matches: false } as MediaQueryListEvent)
    expect(onChange).toHaveBeenLastCalledWith('light')
    firstCleanup()
    expect(listeners.size).toBe(0)
    expect(removeEventListener).toHaveBeenLastCalledWith('change', firstListener)

    const secondCleanup = subscribeToSystemAppearance(onChange, () => mediaQuery)
    expect(listeners.size).toBe(1)
    const secondListener = [...listeners][0]
    expect(secondListener).not.toBe(firstListener)
    secondListener({ matches: true } as MediaQueryListEvent)
    expect(onChange).toHaveBeenLastCalledWith('dark')
    secondCleanup()

    expect(listeners.size).toBe(0)
    expect(addEventListener).toHaveBeenCalledTimes(2)
    expect(removeEventListener).toHaveBeenCalledTimes(2)
    expect(removeEventListener).toHaveBeenLastCalledWith('change', secondListener)
  })
})
