import { afterEach, describe, expect, it, vi } from 'vitest'
import { packageZip, unpackZip } from './zip'

afterEach(() => vi.useRealTimers())

describe('ZIP packaging', () => {
  it('keeps identical entries byte-stable across wall-clock boundaries', () => {
    vi.useFakeTimers()
    const entries = { 'project.json': new TextEncoder().encode('{"schemaVersion":8}\n') }

    vi.setSystemTime(new Date(2026, 0, 1, 0, 0, 0))
    const first = packageZip(entries)
    vi.setSystemTime(new Date(2026, 0, 1, 0, 0, 4))
    const second = packageZip(entries)

    expect(first).toEqual(second)
    const unpacked = unpackZip(first)
    expect(Object.keys(unpacked)).toEqual(['project.json'])
    expect(Array.from(unpacked['project.json'])).toEqual(Array.from(entries['project.json']))
  })
})
