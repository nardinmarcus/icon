import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import styles from './CommandPalette.module.css'

export type CommandPaletteItem = Readonly<{
  id: string
  group: string
  label: string
  disabled?: boolean
  run: () => void
}>

type CommandPaletteProps = Readonly<{
  items: readonly CommandPaletteItem[]
  label: string
  placeholder: string
  emptyLabel: string
  blocked?: boolean
}>

const primaryKeyLabel = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'

export function CommandPalette({ items, label, placeholder, emptyLabel, blocked = false }: CommandPaletteProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  const matches = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase()
    return items.filter((item) => !item.disabled && (!needle
      || item.label.toLocaleLowerCase().includes(needle)
      || item.group.toLocaleLowerCase().includes(needle)))
  }, [items, query])

  useEffect(() => {
    if (blocked) return
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen((current) => !current)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [blocked])

  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false)
        setQuery('')
        setActiveIndex(0)
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [open])

  function close(restoreFocus: boolean) {
    setOpen(false)
    setQuery('')
    setActiveIndex(0)
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
  }

  function runItem(item: CommandPaletteItem) {
    close(false)
    item.run()
    // Commands that do not move focus themselves hand it back to the trigger.
    window.setTimeout(() => {
      if (document.activeElement === document.body || document.activeElement === null) {
        triggerRef.current?.focus({ preventScroll: true })
      }
    }, 0)
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      close(true)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!matches.length) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((index) => (index + step + matches.length) % matches.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const item = matches[activeIndex]
      if (item) runItem(item)
    }
  }

  const activeItem = matches[Math.min(activeIndex, matches.length - 1)]

  return (
    <div ref={rootRef} className={styles.commandPalette} data-open={open ? 'true' : undefined}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <svg className={styles.searchGlyph} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <circle cx="7" cy="7" r="4.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M10.5 10.5 14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <span className={styles.triggerText}>{placeholder}</span>
        <kbd aria-hidden="true">{primaryKeyLabel}</kbd>
        <span className={styles.visuallyHidden}>{label}</span>
      </button>
      {open ? (
        <div className={styles.popover} role="dialog" aria-label={label}>
          <input
            ref={inputRef}
            className={styles.input}
            type="text"
            role="combobox"
            aria-label={label}
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={activeItem ? `${listId}-${activeItem.id}` : undefined}
            placeholder={placeholder}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActiveIndex(0)
            }}
            onKeyDown={handleInputKeyDown}
          />
          <ul id={listId} className={styles.list} role="listbox" aria-label={label}>
            {matches.length ? matches.map((item, index) => {
              const showGroup = index === 0 || matches[index - 1].group !== item.group
              return (
                <li key={item.id} role="presentation">
                  {showGroup ? <span className={styles.group} aria-hidden="true">{item.group}</span> : null}
                  <div
                    id={`${listId}-${item.id}`}
                    role="option"
                    aria-selected={item === activeItem}
                    className={styles.option}
                    onPointerMove={() => setActiveIndex(index)}
                    onClick={() => runItem(item)}
                  >
                    {item.label}
                  </div>
                </li>
              )
            }) : <li className={styles.empty} role="presentation">{emptyLabel}</li>}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
