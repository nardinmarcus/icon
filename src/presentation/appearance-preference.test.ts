import { describe, expect, it, vi } from 'vitest'
import {
  APPEARANCE_PREFERENCE_STORAGE_KEY,
  applyWorkbenchAppearance,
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

  it('registers before reading the same MediaQueryList, notifies immediately, and removes the same listener', () => {
    let registeredListener: ((event: MediaQueryListEvent) => void) | undefined
    const readMatches = vi.fn(() => {
      expect(registeredListener).toBeTypeOf('function')
      return true
    })
    const addEventListener = vi.fn((
      _type: string,
      listener: (event: MediaQueryListEvent) => void,
    ) => { registeredListener = listener })
    const removeEventListener = vi.fn()
    const mediaQuery = {
      get matches() { return readMatches() },
      addEventListener,
      removeEventListener,
    } as unknown as MediaQueryList
    const matchMedia = vi.fn(() => mediaQuery)
    const onChange = vi.fn()

    const cleanup = subscribeToSystemAppearance(onChange, matchMedia)

    expect(matchMedia).toHaveBeenCalledOnce()
    expect(addEventListener).toHaveBeenCalledWith('change', registeredListener)
    expect(readMatches).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenLastCalledWith('dark')

    const subscribedListener = registeredListener
    cleanup()
    expect(removeEventListener).toHaveBeenCalledOnce()
    expect(removeEventListener).toHaveBeenLastCalledWith('change', subscribedListener)
  })

  it('removes the exact listener when the initial MediaQueryList matches getter throws', () => {
    let registeredListener: ((event: MediaQueryListEvent) => void) | undefined
    const addEventListener = vi.fn((
      _type: string,
      listener: (event: MediaQueryListEvent) => void,
    ) => { registeredListener = listener })
    const removeEventListener = vi.fn()
    const mediaQuery = {
      get matches() { throw new Error('Matches getter failed.') },
      addEventListener,
      removeEventListener,
    } as unknown as MediaQueryList
    const onChange = vi.fn()

    const cleanup = subscribeToSystemAppearance(onChange, () => mediaQuery)

    expect(addEventListener).toHaveBeenCalledWith('change', registeredListener)
    expect(removeEventListener).toHaveBeenCalledOnce()
    expect(removeEventListener).toHaveBeenLastCalledWith('change', registeredListener)
    expect(onChange).not.toHaveBeenCalled()

    cleanup()
    expect(removeEventListener).toHaveBeenCalledOnce()
  })

  it('removes the exact listener when the initial appearance callback throws', () => {
    let registeredListener: ((event: MediaQueryListEvent) => void) | undefined
    const addEventListener = vi.fn((
      _type: string,
      listener: (event: MediaQueryListEvent) => void,
    ) => { registeredListener = listener })
    const removeEventListener = vi.fn()
    const mediaQuery = {
      matches: true,
      addEventListener,
      removeEventListener,
    } as unknown as MediaQueryList
    const onChange = vi.fn(() => { throw new Error('Initial callback failed.') })

    const cleanup = subscribeToSystemAppearance(onChange, () => mediaQuery)

    expect(addEventListener).toHaveBeenCalledWith('change', registeredListener)
    expect(onChange).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenLastCalledWith('dark')
    expect(removeEventListener).toHaveBeenCalledOnce()
    expect(removeEventListener).toHaveBeenLastCalledWith('change', registeredListener)

    cleanup()
    expect(removeEventListener).toHaveBeenCalledOnce()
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

  it.each([
    ['light', 'all', 'not all'],
    ['dark', 'not all', 'all'],
  ] as const)('selects only the %s theme-color meta, preserves content, and restores media on cleanup', (
    appearance,
    expectedLightMedia,
    expectedDarkMedia,
  ) => {
    const targetDocument = document.implementation.createHTMLDocument()
    targetDocument.documentElement.setAttribute('data-workbench-appearance', 'previous')
    targetDocument.head.innerHTML = `
      <meta id="workbench-theme-color-light" name="theme-color" content="#F4F4F2" media="(prefers-color-scheme: light)" />
      <meta id="workbench-theme-color-dark" name="theme-color" content="#171816" media="(prefers-color-scheme: dark)" />
    `
    const lightThemeColor = targetDocument.querySelector<HTMLMetaElement>('#workbench-theme-color-light')
    const darkThemeColor = targetDocument.querySelector<HTMLMetaElement>('#workbench-theme-color-dark')

    const cleanup = applyWorkbenchAppearance(appearance, targetDocument)

    expect(targetDocument.documentElement.getAttribute('data-workbench-appearance')).toBe(appearance)
    expect(lightThemeColor?.getAttribute('content')).toBe('#F4F4F2')
    expect(darkThemeColor?.getAttribute('content')).toBe('#171816')
    expect(lightThemeColor?.getAttribute('media')).toBe(expectedLightMedia)
    expect(darkThemeColor?.getAttribute('media')).toBe(expectedDarkMedia)

    cleanup()
    expect(targetDocument.documentElement.getAttribute('data-workbench-appearance')).toBe('previous')
    expect(lightThemeColor?.getAttribute('media')).toBe('(prefers-color-scheme: light)')
    expect(darkThemeColor?.getAttribute('media')).toBe('(prefers-color-scheme: dark)')
  })
})
