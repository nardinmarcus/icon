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

test('replaces stale success before authorizing one exact candidate plan row and building', async () => {
  const source = await readFile(new URL('../../scripts/run-real-browser.mjs', import.meta.url), 'utf8')
  const versionProbe = source.indexOf("const versionProbe = execute(executable, ['--version'])")
  const authorization = source.indexOf('const authorization = await authorizeBrowserReleaseProbe({')
  const build = source.indexOf("build = execute('npm', ['run', 'build'])")
  const postflight = source.indexOf('releasePlan = await finalizeBrowserReleaseExecution({')

  assert.ok(authorization >= 0 && authorization < versionProbe && versionProbe < build)
  assert.match(source, /writeRunning: \(binding\).*status: 'running'/s)
  assert.match(source, /writeFailed: \(error, binding\).*status: 'failed'/s)
  assert.ok(build < postflight)
  assert.match(source, /releasePlan = await finalizeBrowserReleaseExecution\(\{/)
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
