## Agent skills

### Issue tracker

Issues and PRDs live in GitHub Issues for `nardinmarcus/icon`; use the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the canonical labels `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

This is a single-context repository using root `CONTEXT.md` and `docs/adr/`. See `docs/agents/domain.md`.

### Verification

Follow the tiered verification policy in `docs/agents/verification.md`. Public MVP Release Qualification is **frozen** (#297): ordinary work must not run, maintain, or repair its gates (`release:*`, `verify:mvp-evidence`, `test:release`, `test:golden`, native/real-browser/deployment qualification). The build-time honesty gates (`verify:public-release`, footer release-boundary text) stay mandatory.
Run Vitest on Node 24 (e.g. via `fnm`). Node 26's built-in `localStorage` shadows jsdom's and makes most `App.test.tsx` cases fail with `Cannot read properties of undefined (reading 'removeItem')`.

## Release worktree ownership

Applies only if the frozen qualification tier is explicitly revived.

- A release worktree has exactly one active executor from the first persisted browser release plan or candidate freeze, whichever happens first, through the final evidence commit or terminal failure cleanup. The window ends only after the terminal action completes and every command owned by that executor has stopped.
- A task waiting for approval remains the active executor, and its pending or running commands remain live writers. If Commander will perform the blocked mutation directly or appoint a successor executor, Commander must first interrupt or archive the original task and verify that it is idle with no pending or running commands.
- A stale approval or command from an old owner must never coexist with a successor executor. Only the successor may mutate the worktree after the verified handoff.
- Read-only observers may inspect files, status, and logs, but may not run commands that mutate the candidate, browser release plan, manifests, runtime output, evidence, Git state, or resource lifecycle.
- Different issues must continue in different tasks and worktrees.
