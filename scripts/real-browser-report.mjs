function assertNonNegativeInteger(value, label) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Playwright ${label} count must be a non-negative integer.`)
  }
}

export function summarizePlaywrightReport(bytes) {
  let report
  try {
    report = JSON.parse(Buffer.from(bytes).toString('utf8'))
  } catch (error) {
    throw new Error(`Real-browser Playwright report is not valid JSON: ${error.message}`)
  }
  const stats = report?.stats
  if (!stats || typeof stats !== 'object' || Array.isArray(stats)) {
    throw new Error('Real-browser Playwright report is missing stats.')
  }
  for (const key of ['expected', 'skipped', 'unexpected', 'flaky']) {
    assertNonNegativeInteger(stats[key], key)
  }
  if (stats.expected === 0 || stats.skipped !== 0 || stats.unexpected !== 0 || stats.flaky !== 0) {
    throw new Error('Real-browser Playwright report is not a complete zero-skip, zero-flake pass.')
  }
  if (typeof stats.duration !== 'number' || !Number.isFinite(stats.duration) || stats.duration < 0) {
    throw new Error('Playwright duration must be a finite non-negative number.')
  }
  return {
    expected: stats.expected,
    skipped: stats.skipped,
    unexpected: stats.unexpected,
    flaky: stats.flaky,
    durationMs: stats.duration,
  }
}
