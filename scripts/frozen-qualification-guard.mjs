// Public MVP Release Qualification is frozen (#297, 2026-12-11). Every frozen
// package script runs this guard first; tests/ci/frozen-qualification.test.mjs
// keeps the list complete.
if (process.env.ICON_QUALIFICATION_REVIVED !== '1') {
  process.stderr.write([
    'Refusing to run: Public MVP Release Qualification is frozen (#297).',
    'Ordinary work must not run, maintain, or repair this tier, even when a change makes its tooling stale.',
    'Reviving it needs a fresh explicit maintainer decision and starts from clean product source (ADR-0001).',
    'After such a decision, set ICON_QUALIFICATION_REVIVED=1 and recover the former tier policy and',
    'release-worktree ownership rules with: git show cb48a51:docs/agents/verification.md cb48a51:AGENTS.md',
    '',
  ].join('\n'))
  process.exit(1)
}
