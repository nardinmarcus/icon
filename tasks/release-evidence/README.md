# Public MVP evidence

This directory contains release-candidate identity and durable evidence only. Runtime output under `.tmp/`, `dist/`, `playwright-report/`, or `test-results/` may help diagnose a run, but it cannot prove a release gate.

## Candidate identity

Run from the repository root:

```sh
node scripts/release-candidate.mjs create
node scripts/release-candidate.mjs verify
```

`create` also atomically updates only `candidateId` and `generatedAt` in an existing `mvp-evidence.json`; gate statuses and evidence remain untouched.

The candidate enumerates `git ls-files --cached --others --exclude-standard -z`, then records every included path, byte length, and SHA-256 in sorted order. Its ID is the SHA-256 of this UTF-8 canonical payload followed by one newline:

```json
{"identityFormat":"icon-release-candidate/v1","files":[["path",123,"sha256-…"]]}
```

Git-ignored files are excluded. The only additional exclusions are this entire `tasks/release-evidence/` directory and the post-candidate reports `tasks/slice5b-accessibility-audit.md` and `tasks/slice5b-performance-baseline.md`. Product source, contracts, fixtures, tests, release scripts, PLAN, and acceptance protocols remain part of the candidate.

`verify` fails on any included file addition, deletion, byte change, manifest tampering, unsafe path, or symlink.

## MVP gate

```sh
node scripts/verify-mvp-evidence.mjs --allow-incomplete
node scripts/verify-mvp-evidence.mjs
```

The first command validates the schema and reports the current honest state. The verifier also reads PLAN §17.1 and requires its 14 checklist lines to match the schema exactly. The second command is the release gate: exit 0 means all 14 requirements passed, exit 2 means the manifest is valid but incomplete, and exit 1 means identity, schema, or evidence integrity failed.

Statuses are deliberately narrow:

- `passed`: candidate-bound persistent evidence exists and its stored byte length and SHA-256 match.
- `blocked`: the authoritative method exists, but a named prerequisite is missing; partial passed records may be attached without closing the gate.
- `pending`: the method is available but candidate-bound evidence has not been recorded.
- `unsupported`: the named environment or method cannot establish authority; an alternate environment is required.

A `passed` requirement must cite a JSON record below `tasks/release-evidence/records/`. The record must bind the same `candidateId`, name the same `requirementId`, record environment, commands, assertions, and optionally hash persistent attachments. Adding records does not mutate candidate identity; changing candidate source invalidates every old manifest binding.

## Automated evidence

After source freeze and `create`, run:

```sh
node scripts/run-automated-release-evidence.mjs
```

The runner verifies the candidate, clears every evidence reference bound to another candidate, downgrades any now-unproven `passed` requirement, refreshes explicit `--candidate-id` command examples, and clears stale automated passes. It then serially runs lint, typecheck, unit tests, production build/public verification, three Playwright engines with one worker and zero retries, the generated Web consumer, canonical golden, and the low-severity dependency audit. Logs and records are written below `records/automated/<candidate-sha256>/` and hashed before the manifest cites them.

Only seven PLAN items owned completely by this automation can become `passed`: atomic Download, Web minimal PWA, Icon Doctor, project roundtrip, local-only/privacy, hostile-input safety, and asset authorization. The bitmap golden is attached as partial `shared-rendering` evidence, but that requirement remains `blocked` until the Android reference raster exists. A failed command or candidate drift leaves all seven at `pending` and persists a failed `run.json`; it never reuses an older pass.

## Native candidate runs

After creating the final candidate, invoke the authoritative generated-product runners with its exact ID:

```sh
npm run release:native:android -- --candidate-id sha256-…
npm run release:native:ios -- --candidate-id sha256-…
npm run release:evidence:native
```

These release entry points require a valid candidate ID. They verify it before building the product export, after export generation and before native consumption, and again after the native outcome. The Android and iOS runners independently repeat the native preflight/postflight checks. Every `run.json`, including `unavailable`, carries `candidateId` plus the exact product ZIP path and SHA-256. Candidate drift replaces the attempted outcome with `failed` / `candidate-integrity` and exit 1.

The iOS release entry point always runs the `ios-appearances` scenario: Any, Dark, and Tinted must be explicitly enabled in the materialized MVP context. The native recorder derives the exact five-file closure from that context and cross-checks the structural preflight and, for a passed Xcode run, the compiled-product inspection. Any-only remains available through the ordinary generated iOS development command, but it cannot promote candidate release evidence.

The files below `.tmp/toolchains/` are inspectable runtime output, not durable release truth. `release:evidence:native` cross-validates each candidate-bound run, materialization receipt, structural preflight, environment record, command log, exact closed artifact set, fixture/contract identity, and product ZIP SHA-256. It then writes hashed summaries below `records/native/<candidate-sha256>/<run-sha256>/` and atomically updates the manifest only if the candidate and manifest bytes are still unchanged. Ordinary `toolchain:*` development commands may record `candidateId: null` and cannot close a release requirement.

An `unavailable` run can therefore become durable partial evidence without passing a gate. Android or iOS closes its own gate only on an authoritative `passed` run. The three-platform gate additionally requires both native targets plus current Web evidence; shared rendering additionally requires an Android exact reference-raster pass plus the current automated bitmap/cross-browser records. `failed`, `incompatible`, cross-candidate, wrong-target, hash-conflicting, or concurrently superseded input is rejected before manifest promotion.

Minimal record shape:

```json
{
  "schemaVersion": 1,
  "candidateId": "sha256-…",
  "requirementId": "web-minimal-pwa",
  "status": "passed",
  "observedAt": "2026-07-19T00:00:00.000Z",
  "method": "Generated Web product project",
  "environment": { "browser": "Chromium 149" },
  "commands": ["npm run toolchain:web:generated"],
  "assertions": ["All three Web consumer checks passed."],
  "artifacts": []
}
```
