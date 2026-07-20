import { describe, expect, it } from 'vitest'
import { normalizeSourceText } from './coverage'

describe('normalizeSourceText', () => {
  it('accepts one through twelve printable ASCII code points', () => {
    expect(normalizeSourceText('A')).toBe('A')
    expect(normalizeSourceText('Hello World!')).toBe('Hello World!')
  })

  it.each([
    ['', 'source-text.empty'],
    [' ', 'source-text.edge-space'],
    [' hello', 'source-text.edge-space'],
    ['hello ', 'source-text.edge-space'],
    ['1234567890123', 'source-text.too-long'],
    ['line\nbreak', 'source-text.unsupported-code-point'],
    ['café', 'source-text.unsupported-code-point'],
    ['中文', 'source-text.unsupported-code-point'],
  ])('rejects unsupported input %j', (text, code) => {
    expect(() => normalizeSourceText(text)).toThrow(expect.objectContaining({ code }))
  })
})
