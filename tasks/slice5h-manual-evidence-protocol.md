# Slice 5H manual release evidence protocol

This protocol turns the remaining human and real-environment MVP gates into repeatable evidence. It does not itself close any gate. Every record must name the exact release-candidate ID produced by `scripts/release-candidate.mjs`; a result for another candidate is historical evidence only.

## Shared record header

Every run records:

- `candidateId`, candidate manifest SHA-256, app version, production bundle SHA-256, and default product ZIP SHA-256;
- UTC start/end time, operator or pseudonymous participant ID, machine/device model, OS build, browser or assistive-technology exact version, viewport, DPR, color scheme, and network state;
- one of `passed`, `failed`, `blocked`, or `not-run`; failed step, observable result, and artifact paths;
- screenshots, screen recordings, exported ZIPs, logs, and notes only when they contain no source asset or personal information that the participant did not consent to retain.

A changed candidate, unrecorded exact version, retry that hides the first failure, or evidence stored only in `.tmp` invalidates a pass. Runtime caches are never the source of truth.

## Real browser matrix

Required rows are the current and previous stable Chrome, Edge, Firefox, and Safari releases plus current iOS Safari. Playwright Chromium, Firefox, and WebKit remain regression engines and cannot fill these rows.

For each row, use a clean browser profile and the production HTTPS origin:

1. Load the empty workbench online and record the response headers and exact browser version.
2. Import `tests/e2e/fixtures/path-only.svg`; confirm Android, iOS, and Web are enabled and Preview is visible.
3. Change Foreground scale, Undo, Redo, Save the project, clear it, and Open the saved project.
4. Download the default ZIP; retain its SHA-256 and verify Doctor `passed`, 28 artifacts, and 29 entries.
5. Wait for an active Service Worker controller, close the origin server connection or enable the browser's genuine offline mode, reload, reopen the recovered project, edit, and download another valid three-target ZIP.
6. Exercise one rejected unsafe SVG and confirm the valid project remains unchanged.

Pass requires every step without console-level blocking errors, lost project state, partial downloads, or page-level horizontal overflow at 1440×900 and 390×844. A browser-family row is not complete until both required stable versions pass.

For an installed Chrome or Edge release on macOS, the candidate-bound local regression helper is:

```bash
npm run release:browser:real -- --browser chrome --candidate-id sha256-CANDIDATE
```

The helper verifies the repository candidate before and after the zero-retry suite and records the exact installed executable/version. It closes only that single release row; it cannot stand in for another version, Firefox, Safari, or iOS Safari.

For installed Safari, use `npm run release:browser:webdriver -- --browser safari --candidate-id sha256-CANDIDATE`. Safari WebDriver does not configure a download folder: `--download-dir`, when supplied, is only the folder observed by the runner and must already match Safari's configured download location. The default observes `~/Downloads`. Safari receives a 120-second download-finalization boundary because a complete file can remain inside its `.download` package after the network transfer; Firefox retains the 60-second boundary. The runner also reselects Safari's current window and waits for a visible document after each completed download because the WebDriver page can otherwise remain hidden and reject the next user-gesture download.

## Human accessibility

Run the critical task with keyboard only at 100% and 200% zoom, then with reduced motion and the platform's forced-colors/high-contrast mode. Separately run:

- VoiceOver with Safari on macOS and Safari on iOS;
- NVDA with Edge and Firefox on Windows;
- JAWS with Edge on Windows.

The evaluator must be a person using the named assistive technology, not an accessibility-tree dump. They record the announcement and comprehension of Source tabs, target selection/inclusion, current source, editor fields and validation, Preview, Doctor issue review, Download/Cancel, update blocking, recovery, Save/Open, and Clear.

Pass requires logical reading and focus order, understandable names/state/error recovery, no keyboard trap, visible focus, operable controls at 200% zoom, no essential motion, and successful completion without sighted assistance. Automated axe results are attached only as supporting evidence.

## Five-to-ten-person task observation

Recruit 5–10 participants who did not implement the product. Use pseudonymous IDs and obtain consent for any recording. Do not coach after the task starts.

Standard task: “Starting from the empty workbench, use the supplied SVG, make the foreground slightly smaller, keep Android/iOS/Web, inspect any Doctor result, and download assets ready for the three platforms.”

Record start at the first product interaction and stop when a valid ZIP is saved. For each participant record success/failure, duration, wrong turns, questions, warning comprehension, and whether the fixed Download action or mobile target rail caused confusion. Record interventions separately; an intervened attempt is not an unassisted success.

Pass requires at least five completed observations, every participant able to finish without a blocking defect, and median unassisted successful duration at or below three minutes. Findings may trigger a new candidate; if so, repeat the affected observations against that candidate.

## Target-hardware performance

The release record must justify why the machine represents a mainstream laptop from the target release years; the current 2021 M1 Pro development Mac does not satisfy that requirement by itself. Record CPU, memory, storage, power mode, OS build, thermal state, browser exact version, and whether the run is headless.

Run `npm run test:performance` from the exact candidate with no concurrent build, browser, or package-manager activity. Preserve the emitted `SLICE5B_PERFORMANCE` JSON and production bundle budget output. Pass requires preview P95 at or below 300 ms, default three-target export P95 at or below 3,000 ms, source identity unchanged before/after the samples, and every sampled ZIP structurally valid.

## Current status

No real-browser-family row, human screen-reader row, participant cohort, or target-hardware run is marked passed by this document. Results become authoritative only after they are persisted, hashed, and referenced by the candidate's MVP evidence manifest.
