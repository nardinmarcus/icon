# Verification policy

Use the smallest verification tier that proves the claim being made. A higher tier does not belong in ordinary issue development merely because its scripts are available.

## 1. Focused development verification

This is the inner loop for an implementation issue:

1. Establish a focused RED test at the public seam being changed.
2. Make that test GREEN.
3. Run affected tests and targeted lint or typecheck checks.
4. Complete one Standards review and one Spec review before closeout.

An issue checkpoint is part of this tier. It does not require the full repository, browser matrix, or release evidence suite.

## 2. Pull-request verification

Pull requests and pushes to `main` run the repository workflow. It performs lint, typecheck, the complete Vitest suite, one production build, and the same bounded smoke journeys in Chromium, Firefox, and WebKit against the uploaded `dist` artifact. The smoke journeys cover the accessible entry point, production startup/theme behavior, and the core SVG-to-atomic-ZIP path. The stable aggregate check name is `PR verification`.

Run the full repository verification once at the end of local implementation when practical; CI remains the canonical PR result. The complete three-engine E2E suite remains Public MVP Release Qualification because it is deliberately serial and candidate-grade. Do not invoke `test:e2e`, `test:golden`, or `test:performance` from PR CI because each rebuilds the application.

## 3. Public MVP Release Qualification

This tier is reserved for an issue that explicitly declares qualification or candidate scope. It includes candidate and evidence commands, native toolchains, real-browser or device checks, deployment qualification, and human task gates.

The `test:release` wrapper runs serially by policy (`--test-concurrency=1`). Load-sensitive real-child fixtures are proven in this mode; concurrent stability of the release wrapper is a documented non-goal unless a fresh decision approves the parent-parser initial-byte acknowledgement seam.

Ordinary Product MVP issues must not run or mutate:

- `release:candidate*`, `release:evidence*`, `release:browser*`, or `release:native*`
- `verify:mvp-evidence`
- deployment, physical-device, human, or real-browser qualification

Release worktree ownership rules in `AGENTS.md` apply only after work has explicitly entered this tier.

### Bounded in-gate retry (maintainer decision 2026-09-05)

Within Public MVP Release Qualification, the `e2e-three-engine` step may be retried **once** inside a single gate attempt, and only when all of the following hold:

1. Exactly one test failed in the first run.
2. The same test's Chromium and Firefox legs passed in the same run.
3. The failure belongs to a documented load-sensitive family (recorded in `tasks/lessons.md` or a receipt), and a same-tree gate-identical run passed within the preceding hour.

The retry is not hidden: the original failure and the retry result are both recorded in the run evidence (`run.json` and step logs). Every other step and every other situation remains fail-closed: first failure stops the attempt. This amendment exists because a 16 GB machine running three engines serially for ~20 minutes exhibits a residual single-test WebKit flake that migrates between timing/alert polls; each such test passes standalone and the failing tree passes the identical command within the hour.

### Pre-verification tolerance (maintainer decision 2026-09-05, extension of the above)

The mandatory gate-identical pre-verification before a candidate freeze exists to filter hopeless trees, not to prove the tree — the gate itself proves it. The pre-verification therefore may proceed to freeze with **at most one recorded failure** when all of the following hold:

1. The failing test belongs to the documented load-sensitive family (`tasks/lessons.md` / receipts).
2. Its other-engine legs passed in the same run.
3. Immediately after the run, the failing test passes standalone 3/3.

The tolerance is recorded in the pre-verification evidence (failure, standalone proof, and rationale). A pre-verification with zero failures needs no tolerance record. Anything beyond one failure, or a failure outside the family, blocks the freeze as before.
