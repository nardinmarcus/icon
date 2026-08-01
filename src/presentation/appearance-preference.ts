export const APPEARANCE_PREFERENCE_STORAGE_KEY = 'icon.appearance-preference.v1'
export const DEFAULT_APPEARANCE_PREFERENCE = 'system'
export const SYSTEM_APPEARANCE_QUERY = '(prefers-color-scheme: dark)'

export const appearancePreferenceOptions = ['system', 'light', 'dark'] as const

export type AppearancePreference = (typeof appearancePreferenceOptions)[number]
export type ResolvedWorkbenchAppearance = Exclude<AppearancePreference, 'system'>

type AppearanceStorage = Pick<Storage, 'getItem' | 'setItem'>
type MatchMedia = (query: string) => MediaQueryList

function getStorage(storage?: AppearanceStorage): AppearanceStorage | undefined {
  if (storage) return storage
  return typeof window === 'undefined' ? undefined : window.localStorage
}

function getMatchMedia(matchMedia?: MatchMedia): MatchMedia | undefined {
  if (matchMedia) return matchMedia
  return typeof window === 'undefined' || typeof window.matchMedia !== 'function'
    ? undefined
    : window.matchMedia.bind(window)
}

export function isAppearancePreference(value: unknown): value is AppearancePreference {
  return appearancePreferenceOptions.includes(value as AppearancePreference)
}

export function readAppearancePreference(storage?: AppearanceStorage): AppearancePreference {
  try {
    const value = getStorage(storage)?.getItem(APPEARANCE_PREFERENCE_STORAGE_KEY)
    return isAppearancePreference(value) ? value : DEFAULT_APPEARANCE_PREFERENCE
  } catch {
    return DEFAULT_APPEARANCE_PREFERENCE
  }
}

export function persistAppearancePreference(
  preference: AppearancePreference,
  storage?: AppearanceStorage,
): void {
  try {
    getStorage(storage)?.setItem(APPEARANCE_PREFERENCE_STORAGE_KEY, preference)
  } catch {
    // Appearance remains usable in memory when device-local storage is unavailable.
  }
}

export function readSystemAppearance(matchMedia?: MatchMedia): ResolvedWorkbenchAppearance {
  try {
    return getMatchMedia(matchMedia)?.(SYSTEM_APPEARANCE_QUERY).matches ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

export function resolveWorkbenchAppearance(
  preference: AppearancePreference,
  systemAppearance: ResolvedWorkbenchAppearance,
): ResolvedWorkbenchAppearance {
  return preference === 'system' ? systemAppearance : preference
}

export function subscribeToSystemAppearance(
  onChange: (appearance: ResolvedWorkbenchAppearance) => void,
  matchMedia?: MatchMedia,
): () => void {
  try {
    const resolvedMatchMedia = getMatchMedia(matchMedia)
    if (!resolvedMatchMedia) return () => undefined

    const mediaQuery = resolvedMatchMedia(SYSTEM_APPEARANCE_QUERY)
    const handleChange = (event: MediaQueryListEvent) => {
      onChange(event.matches ? 'dark' : 'light')
    }

    mediaQuery.addEventListener('change', handleChange)
    try {
      onChange(mediaQuery.matches ? 'dark' : 'light')
    } catch {
      mediaQuery.removeEventListener('change', handleChange)
      return () => undefined
    }
    return () => mediaQuery.removeEventListener('change', handleChange)
  } catch {
    return () => undefined
  }
}

export function applyWorkbenchAppearance(
  appearance: ResolvedWorkbenchAppearance,
  targetDocument?: Document,
): () => void {
  const resolvedDocument =
    targetDocument ?? (typeof document === 'undefined' ? undefined : document)
  if (!resolvedDocument) return () => undefined

  const root = resolvedDocument.documentElement
  const lightThemeColor = resolvedDocument.querySelector<HTMLMetaElement>(
    '#workbench-theme-color-light',
  )
  const darkThemeColor = resolvedDocument.querySelector<HTMLMetaElement>(
    '#workbench-theme-color-dark',
  )
  const previousAppearance = root.getAttribute('data-workbench-appearance')
  const previousLightMedia = lightThemeColor?.getAttribute('media') ?? null
  const previousDarkMedia = darkThemeColor?.getAttribute('media') ?? null

  root.setAttribute('data-workbench-appearance', appearance)
  lightThemeColor?.setAttribute('media', appearance === 'light' ? 'all' : 'not all')
  darkThemeColor?.setAttribute('media', appearance === 'dark' ? 'all' : 'not all')

  return () => {
    if (previousAppearance === null) {
      root.removeAttribute('data-workbench-appearance')
    } else {
      root.setAttribute('data-workbench-appearance', previousAppearance)
    }

    if (lightThemeColor) {
      if (previousLightMedia === null) {
        lightThemeColor.removeAttribute('media')
      } else {
        lightThemeColor.setAttribute('media', previousLightMedia)
      }
    }

    if (darkThemeColor) {
      if (previousDarkMedia === null) {
        darkThemeColor.removeAttribute('media')
      } else {
        darkThemeColor.setAttribute('media', previousDarkMedia)
      }
    }
  }
}
