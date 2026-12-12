import { applyWorkbenchAppearance, persistAppearancePreference, readAppearancePreference, readSystemAppearance, resolveWorkbenchAppearance, subscribeToSystemAppearance } from '../../presentation/appearance-preference'
import { persistDisplayLocale, readDisplayLocale } from '../../presentation/display-locale'
import { useEffect, useLayoutEffect, useState } from 'react'

export function useDisplayPreferences() {
  const [displayLocale, setDisplayLocale] = useState(readDisplayLocale)
  const [appearancePreference, setAppearancePreference] = useState(readAppearancePreference)
  const [systemAppearance, setSystemAppearance] = useState(readSystemAppearance)
  const resolvedAppearance = resolveWorkbenchAppearance(
    appearancePreference,
    systemAppearance,
  )

  useLayoutEffect(() => {
    const previousLanguage = document.documentElement.lang
    persistDisplayLocale(displayLocale)
    document.documentElement.lang = displayLocale
    return () => { document.documentElement.lang = previousLanguage }
  }, [displayLocale])

  useLayoutEffect(() => {
    persistAppearancePreference(appearancePreference)
    return applyWorkbenchAppearance(resolvedAppearance)
  }, [appearancePreference, resolvedAppearance])

  useEffect(() => {
    if (appearancePreference !== 'system') return undefined
    return subscribeToSystemAppearance(setSystemAppearance)
  }, [appearancePreference])

  return {
    appearancePreference,
    displayLocale,
    setAppearancePreference,
    setDisplayLocale,
    setSystemAppearance,
  }
}
