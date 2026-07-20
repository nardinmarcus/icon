import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { summarizePlaywrightReport } from '../../scripts/real-browser-report.mjs'

test('keeps each real Chromium-family version in a distinct evidence directory', async () => {
  const source = await readFile(new URL('../../scripts/run-real-browser.mjs', import.meta.url), 'utf8')

  assert.match(
    source,
    /path\.join\(root, '\.tmp\/browser-matrix', `\$\{family\}-\$\{versionNumber\}`\)/,
  )
  assert.doesNotMatch(source, /path\.join\(root, '\.tmp\/browser-matrix', family\)/)
})

test('accepts only a complete zero-skip, zero-flake Playwright report', () => {
  const report = (stats) => Buffer.from(JSON.stringify({ stats }))
  assert.deepEqual(summarizePlaywrightReport(report({
    duration: 123.5,
    expected: 38,
    skipped: 0,
    unexpected: 0,
    flaky: 0,
  })), {
    expected: 38,
    skipped: 0,
    unexpected: 0,
    flaky: 0,
    durationMs: 123.5,
  })
  assert.throws(
    () => summarizePlaywrightReport(report({ duration: 1, expected: 37, skipped: 1, unexpected: 0, flaky: 0 })),
    /complete zero-skip, zero-flake pass/,
  )
  assert.throws(
    () => summarizePlaywrightReport(Buffer.from('{')),
    /not valid JSON/,
  )
})
