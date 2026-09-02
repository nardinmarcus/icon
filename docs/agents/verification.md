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
