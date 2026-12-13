import { useEffect, useRef, useState } from 'react'

export const singleColumnQuery = '(max-width: 1179px)'
export const compactEditingQuery = '(max-width: 899px)'
export const compareLayoutQuery = '(min-width: 1180px)'

export type ResponsiveFocusTarget = Readonly<{
  tagName: string
  recipeNumeric?: boolean
  id?: string
  ariaLabel?: string
  section?: string
  name?: string
  value?: string
  inputType?: string
  text?: string
}>

export const workbenchSheetRevealEvent = 'icon:reveal-workbench-sheet'

/** Opens the on-demand desktop sheet holding `element` synchronously, so focus can land at once. */
export function revealInClosedSheet(element: HTMLElement): void {
  const section = element.closest<HTMLElement>('[data-workbench-sheet]')
  const host = element.closest<HTMLElement>('[data-sheet-host]')
  if (!host) return
  if (section && section.dataset.open !== 'true') {
    host.querySelectorAll<HTMLElement>('[data-workbench-sheet][data-open="true"]').forEach((open) => { delete open.dataset.open })
    section.dataset.open = 'true'
  }
  if (host.dataset.sheetOpen !== 'true') host.dataset.sheetOpen = 'true'
  window.dispatchEvent(new CustomEvent(workbenchSheetRevealEvent, {
    detail: { host: host.dataset.sheetHost, sheet: section?.dataset.workbenchSheet },
  }))
}

export function revealInClosedDetails(element: HTMLElement): void {
  revealInClosedSheet(element)
  let details = element.closest<HTMLDetailsElement>('details:not([open])')
  while (details) {
    details.open = true
    details = details.parentElement?.closest<HTMLDetailsElement>('details:not([open])') ?? null
  }
}

export function captureResponsiveFocusTarget(): ResponsiveFocusTarget | undefined {
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || active === document.body) return undefined
  const text = active.textContent?.replace(/\s+/g, ' ').trim()
  const section = active.closest<HTMLElement>('[data-workbench-section]')?.dataset.workbenchSection
  const name = active.getAttribute('name')
  const value = active instanceof HTMLInputElement ? active.value : active.getAttribute('value')
  const inputType = active instanceof HTMLInputElement ? active.type : undefined
  return {
    tagName: active.tagName,
    ...(active.dataset.recipeNumeric === 'true' ? { recipeNumeric: true } : {}),
    ...(active.id ? { id: active.id } : {}),
    ...(active.getAttribute('aria-label') ? { ariaLabel: active.getAttribute('aria-label') ?? undefined } : {}),
    ...(section ? { section } : {}),
    ...(name ? { name } : {}),
    ...(value ? { value } : {}),
    ...(inputType ? { inputType } : {}),
    ...(text ? { text } : {}),
  }
}

export function restoreResponsiveFocusTarget(target: ResponsiveFocusTarget): boolean {
  const scope = (target.section
    ? [...document.querySelectorAll<HTMLElement>('[data-workbench-section]')].find((candidate) => (
        candidate.dataset.workbenchSection === target.section
      ))
    : undefined) ?? document
  const candidates = [...scope.querySelectorAll<HTMLElement>(target.tagName.toLowerCase())]
  const byId = target.id ? document.getElementById(target.id) : null
  const byAriaLabel = target.ariaLabel
    ? candidates.find((candidate) => candidate.getAttribute('aria-label') === target.ariaLabel)
    : undefined
  const byFormIdentity = target.name
    ? candidates.find((candidate) => (
        candidate.getAttribute('name') === target.name
        && (!(candidate instanceof HTMLInputElement) || (
          candidate.value === target.value && candidate.type === target.inputType
        ))
      ))
    : undefined
  const byText = target.text
    ? candidates.find((candidate) => (
        candidate.textContent?.replace(/\s+/g, ' ').trim() === target.text
      ))
    : undefined
  const candidate = byId ?? byAriaLabel ?? byFormIdentity ?? byText
  if (!candidate || candidate.matches(':disabled')) return false
  revealInClosedDetails(candidate)
  candidate.focus({ preventScroll: true })
  return document.activeElement === candidate
}

export function useSingleColumnLayout(onBeforeChange: () => void): { singleColumn: boolean; compactEditing: boolean } {
  const readLayout = () => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return { singleColumn: false, compactEditing: false }
    }
    return {
      singleColumn: window.matchMedia(singleColumnQuery).matches,
      compactEditing: window.matchMedia(compactEditingQuery).matches,
    }
  }
  const [layout, setLayout] = useState(readLayout)
  const onBeforeChangeRef = useRef(onBeforeChange)

  useEffect(() => {
    onBeforeChangeRef.current = onBeforeChange
  }, [onBeforeChange])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const singleColumnMedia = window.matchMedia(singleColumnQuery)
    const compactEditingMedia = window.matchMedia(compactEditingQuery)
    const handleChange = () => {
      onBeforeChangeRef.current()
      setLayout(readLayout())
    }
    singleColumnMedia.addEventListener('change', handleChange)
    compactEditingMedia.addEventListener('change', handleChange)
    return () => {
      singleColumnMedia.removeEventListener('change', handleChange)
      compactEditingMedia.removeEventListener('change', handleChange)
    }
  }, [])

  return layout
}

export function useCompareLayout(onChange: (matches: boolean) => void): boolean {
  const [matches, setMatches] = useState(() => (
    typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia(compareLayoutQuery).matches
  ))
  const onChangeRef = useRef(onChange)

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const media = window.matchMedia(compareLayoutQuery)
    const handleChange = (event: MediaQueryListEvent) => {
      onChangeRef.current(event.matches)
      setMatches(event.matches)
    }
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])

  return matches
}
