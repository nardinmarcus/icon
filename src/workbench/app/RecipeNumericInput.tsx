import { useEffect, useRef } from 'react'
import sharedStyles from '../../App.module.css'
import styles from './RecipeNumericInput.module.css'
import type { DisplayLocale } from '../../presentation/display-locale'
import { translateStoredWorkbenchMessage, workbenchMessage } from '../../presentation/workbench-messages'
import type { RecipeNumericDraft, RecipeNumericField } from './recipe-numeric'

export type RecipeNumericInputProps = Readonly<{
  locale: DisplayLocale
  field: RecipeNumericField
  label: string
  value: number
  min: number
  max: number
  unit: '%' | '°'
  draft?: RecipeNumericDraft
  disabled: boolean
  onBegin: (field: RecipeNumericField, value: string) => void
  onDraft: (draft: RecipeNumericDraft) => void
  onValidChange: (value: number, startedAt: number) => void
  onFinish: (field: RecipeNumericField) => void
  onCancel: (field: RecipeNumericField) => void
}>

export type RecipeNumericSharedProps = Pick<
  RecipeNumericInputProps,
  'locale' | 'draft' | 'disabled' | 'onBegin' | 'onDraft' | 'onFinish' | 'onCancel'
>

export function RecipeNumericInput({
  locale,
  field,
  label,
  value,
  min,
  max,
  unit,
  draft,
  disabled,
  onBegin,
  onDraft,
  onValidChange,
  onFinish,
  onCancel,
}: RecipeNumericInputProps) {
  const displayedValue = String(Math.round(value))
  const activeDraft = draft?.field === field ? draft : undefined
  const errorId = `${field}-numeric-error`
  // Uncontrolled while editing: the DOM holds the truth, so an interleaved
  // render (async status, automation fill) can never swallow in-flight input.
  // External value changes (project load, preset, undo) sync the DOM only when
  // the field is not focused.
  const inputRef = useRef<HTMLInputElement | null>(null)
  const shownValueRef = useRef(displayedValue)
  useEffect(() => {
    const element = inputRef.current
    if (!element) return
    if (activeDraft) {
      // Editing: the DOM holds the user's draft and stays untouched.
      shownValueRef.current = element.value
      return
    }
    if (document.activeElement === element) return
    if (shownValueRef.current === displayedValue) return
    element.value = displayedValue
    shownValueRef.current = displayedValue
  })
  const writeShown = (next: string) => {
    const element = inputRef.current
    if (element) element.value = next
    shownValueRef.current = next
  }
  return (
    <div className={styles.recipeNumericControl}>
      <label className={styles.recipeNumericField}>
        <span className={sharedStyles.visuallyHidden}>{label}</span>
        <input
          ref={inputRef}
          type="text"
          role="spinbutton"
          inputMode="text"
          data-recipe-numeric="true"
          aria-label={label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={Math.round(value)}
          aria-valuetext={`${displayedValue}${unit}`}
          aria-invalid={Boolean(activeDraft?.error)}
          aria-describedby={activeDraft?.error ? errorId : undefined}
          defaultValue={displayedValue}
          disabled={disabled}
          onFocus={(event) => onBegin(field, event.currentTarget.value)}
          onChange={(event) => {
            shownValueRef.current = event.target.value
            const nextDraft = event.target.value
            const trimmed = nextDraft.trim()
            const incomplete = trimmed === ''
              || /^[+-]$/.test(trimmed)
              || /^[+-]?\.$/.test(trimmed)
              || /^[+-]?\d+\.$/.test(trimmed)
              || /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)[eE][+-]?$/.test(trimmed)
            if (incomplete) {
              onDraft({ field, value: nextDraft, error: workbenchMessage('error.numericComplete', { field }) })
              return
            }
            if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
              onDraft({ field, value: nextDraft, error: workbenchMessage('error.numericValue', { field }) })
              return
            }
            const numeric = Number(trimmed)
            if (!Number.isFinite(numeric)) {
              onDraft({ field, value: nextDraft, error: workbenchMessage('error.numericFinite', { field }) })
              return
            }
            if (numeric < min || numeric > max) {
              onDraft({
                field,
                value: nextDraft,
                error: workbenchMessage('error.numericRange', { field, min, max, unit }),
              })
              return
            }
            if (Math.abs(numeric - Math.round(numeric)) > Number.EPSILON) {
              onDraft({
                field,
                value: nextDraft,
                error: workbenchMessage('error.numericStep', { field, value: trimmed, unit }),
              })
              return
            }
            onDraft({ field, value: nextDraft })
            onValidChange(numeric, event.timeStamp)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault()
              const parsed = Number(activeDraft?.value ?? displayedValue)
              const base = Number.isFinite(parsed) && Number.isInteger(parsed) && parsed >= min && parsed <= max
                ? parsed
                : Math.round(value)
              const next = base + (event.key === 'ArrowUp' ? 1 : -1)
              if (next < min || next > max) return
              writeShown(String(next))
              onDraft({ field, value: String(next) })
              onValidChange(next, event.timeStamp)
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              onFinish(field)
              event.currentTarget.blur()
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              onCancel(field)
              event.currentTarget.blur()
            }
          }}
          onBlur={() => onFinish(field)}
        />
        <span aria-hidden="true">{unit}</span>
      </label>
      {activeDraft?.error ? (
        <p id={errorId} className={sharedStyles.fieldError} role="alert">
          {translateStoredWorkbenchMessage(locale, activeDraft.error)}
        </p>
      ) : null}
    </div>
  )
}
