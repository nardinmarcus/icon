import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { ForegroundNumericField } from './recipe-numeric'

export type CanvasManipulationMode = 'move' | 'scale'

type Foreground = Readonly<{ scale: number; positionX: number; positionY: number; padding: number }>

export type CanvasManipulation = Readonly<{
  hint: string
  /** The gesture in progress, so the stage can show a live readout next to the pointer. */
  dragging: CanvasManipulationMode | undefined
  scale: number
  /** Foreground bounds as fractions of the canvas, matching the preview render plan (safe-zone ratio 1). */
  bounds: Readonly<{ left: number; top: number; size: number }>
  onPointerDown: (event: ReactPointerEvent<HTMLElement>, mode: CanvasManipulationMode) => void
}>

export function foregroundBounds(foreground: Foreground): CanvasManipulation['bounds'] {
  const size = foreground.scale * (1 - foreground.padding * 2)
  return {
    left: 0.5 + foreground.positionX / 2 - size / 2,
    top: 0.5 + foreground.positionY / 2 - size / 2,
    size,
  }
}

type Gesture = Readonly<{
  mode: CanvasManipulationMode
  pointerId: number
  startX: number
  startY: number
  centerX: number
  centerY: number
  size: number
  startDistance: number
  foreground: Foreground
}>

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const round = (value: number) => Math.round(value * 100) / 100

export function useCanvasManipulation({
  enabled,
  foreground,
  hint,
  onChange,
  onGestureEnd,
  onGestureStart,
}: Readonly<{
  enabled: boolean
  foreground: Foreground | undefined
  hint: string
  onChange: (field: ForegroundNumericField, value: number, label: string, startedAt: number, signed?: boolean) => void
  onGestureEnd: () => void
  onGestureStart: () => void
}>): CanvasManipulation | undefined {
  const gestureRef = useRef<Gesture | undefined>(undefined)
  const [dragging, setDragging] = useState<CanvasManipulationMode | undefined>(undefined)
  const callbacksRef = useRef({ onChange, onGestureEnd })

  useEffect(() => {
    callbacksRef.current = { onChange, onGestureEnd }
  }, [onChange, onGestureEnd])

  useEffect(() => {
    let frame = 0
    let latest: PointerEvent | undefined
    const flush = () => {
      frame = 0
      const event = latest
      latest = undefined
      if (event) applyMove(event)
    }
    const handleMove = (event: PointerEvent) => {
      const gesture = gestureRef.current
      if (!gesture || event.pointerId !== gesture.pointerId) return
      latest = event
      if (!frame) frame = window.requestAnimationFrame(flush)
    }
    const applyMove = (event: PointerEvent) => {
      const gesture = gestureRef.current
      if (!gesture || event.pointerId !== gesture.pointerId) return
      const { onChange: change } = callbacksRef.current
      if (gesture.mode === 'move') {
        const dx = (event.clientX - gesture.startX) / (gesture.size / 2)
        const dy = (event.clientY - gesture.startY) / (gesture.size / 2)
        change('positionX', round(clamp(gesture.foreground.positionX + dx, -1, 1)), 'Foreground X', event.timeStamp, true)
        change('positionY', round(clamp(gesture.foreground.positionY + dy, -1, 1)), 'Foreground Y', event.timeStamp, true)
      } else {
        const distance = Math.hypot(event.clientX - gesture.centerX, event.clientY - gesture.centerY)
        const ratio = gesture.startDistance > 0 ? distance / gesture.startDistance : 1
        change('scale', round(clamp(gesture.foreground.scale * ratio, 0.25, 1.5)), 'Foreground scale', event.timeStamp)
      }
    }
    const handleEnd = (event: PointerEvent) => {
      const gesture = gestureRef.current
      if (!gesture || event.pointerId !== gesture.pointerId) return
      if (frame) window.cancelAnimationFrame(frame)
      frame = 0
      if (latest) applyMove(latest)
      latest = undefined
      gestureRef.current = undefined
      setDragging(undefined)
      callbacksRef.current.onGestureEnd()
    }
    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleEnd)
    window.addEventListener('pointercancel', handleEnd)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleEnd)
      window.removeEventListener('pointercancel', handleEnd)
    }
  }, [])

  const active = enabled && Boolean(foreground)
  useEffect(() => {
    if (active || !gestureRef.current) return
    gestureRef.current = undefined
    setDragging(undefined)
    callbacksRef.current.onGestureEnd()
  }, [active])

  if (!enabled || !foreground) return undefined

  return {
    hint,
    dragging,
    scale: foreground.scale,
    bounds: foregroundBounds(foreground),
    onPointerDown: (event, mode) => {
      if (event.button !== 0 || gestureRef.current) return
      const surface = event.currentTarget.querySelector('canvas')
        ?? event.currentTarget.parentElement?.parentElement?.querySelector('canvas')
        ?? event.currentTarget
      const bounds = surface.getBoundingClientRect()
      const centerX = bounds.left + bounds.width * (0.5 + foreground.positionX / 2)
      const centerY = bounds.top + bounds.height * (0.5 + foreground.positionY / 2)
      event.preventDefault()
      event.stopPropagation()
      try {
        event.currentTarget.setPointerCapture?.(event.pointerId)
      } catch {
        // Synthetic or already-released pointers cannot be captured; window listeners still track them.
      }
      gestureRef.current = {
        mode,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        centerX,
        centerY,
        size: Math.max(1, bounds.width),
        startDistance: Math.hypot(event.clientX - centerX, event.clientY - centerY),
        foreground,
      }
      setDragging(mode)
      onGestureStart()
    },
  }
}
