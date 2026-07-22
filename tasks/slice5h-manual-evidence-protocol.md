# Slice 5H manual release evidence protocol

This protocol turns the remaining human and real-environment MVP gates into repeatable evidence. It does not itself close any gate. Every record must name the exact release-candidate ID produced by `scripts/release-candidate.mjs`; a result for another candidate is historical evidence only.

## Shared record header

Every run records:

- `candidateId`, candidate manifest SHA-256, app version, production bundle SHA-256, and default product ZIP SHA-256;
- UTC start/end time and the environment details required by the relevant gate; operator and machine/device details apply only to the real-browser, accessibility, and target-hardware runs that need them;
- one of `passed`, `failed`, `blocked`, or `not-run`; failed step, observable result, and artifact paths;
- screenshots, screen recordings, exported ZIPs, logs, and notes only when they contain no source asset or personal information that the participant did not consent to retain.

Five-to-ten-person study attempts use the anonymous raw-record schema below instead of operator, participant, or device identity fields from another gate.

A changed candidate, unrecorded exact version, retry that hides the first failure, or evidence stored only in `.tmp` invalidates a pass. Runtime caches are never the source of truth.

## Real browser matrix

Required rows are the current and previous stable Chrome, Edge, Firefox, and Safari releases plus current iOS Safari. Playwright Chromium, Firefox, and WebKit remain regression engines and cannot fill these rows.

Before freezing a release candidate, resolve the credential-free official desktop authority plan:

```bash
npm run release:browser:plan
npm run release:candidate
```

The first command reads Chrome VersionHistory for macOS Stable, the Edge Enterprise macOS Stable catalog, Mozilla Product Details plus the Firefox stability history, and Apple's official Security Releases table for stable macOS Safari releases. It atomically writes `tasks/release-evidence/browser-release-plan.json`, including the exact base64 authority bodies, byte counts, and hashes needed for offline replay. The plan remains candidate-excluded to avoid hash recursion. The candidate manifest binds that exact plan's path, byte count, SHA-256, and `planId`; changing either the plan bytes or its canonical ID invalidates candidate verification. All four desktop families use distinct-major current/previous semantics; the current Apple authority rows are Safari 26.5.2 and Safari 18.6. Availability of an executable environment for either row remains a separate gate.

Do not reverse these two steps. Every desktop runner performs a fresh official resolution before probing or invoking the browser, authorizes only one exact family/version/rank row from the candidate-bound plan, and repeats the freshness check after the browser work. `release:evidence:browser` repeats the same official check before reading the run and immediately before manifest commit. A catalog advance, unknown or duplicate row, malformed response, network failure, candidate drift, plan drift, or missing post-run freshness fails closed; historical rows cannot be relabelled as current evidence.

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
npm run release:browser:real -- --browser chrome --version PLANNED-VERSION --candidate-id sha256-CANDIDATE
```

The helper verifies the repository candidate before and after the zero-retry suite and records the exact installed executable/version. It closes only that single release row; it cannot stand in for another version, Firefox, Safari, or iOS Safari.

For installed Safari, use `npm run release:browser:webdriver -- --browser safari --version PLANNED-VERSION --candidate-id sha256-CANDIDATE [--executable /path/to/Safari]`. Safari WebDriver does not configure a download folder: `--download-dir`, when supplied, is only the folder observed by the runner and must already match Safari's configured download location. The default observes `~/Downloads`. Safari receives a 120-second download-finalization boundary because a complete file can remain inside its `.download` package after the network transfer; Firefox retains the 60-second boundary. The runner also reselects Safari's current window and waits for a visible document after each completed download because the WebDriver page can otherwise remain hidden and reject the next user-gesture download.

### Physical iOS Safari

Physical iPhone/iPad Safari is never produced by `release:browser:webdriver`; that command remains desktop Firefox/Safari only. The source of truth is the exact committed bytes of `tests/e2e/fixtures/path-only.svg`, but that repository filename must never be imported on the device. First make a byte-for-byte copy named `icon-validation.svg`, transfer and import only that generic alias, and delete the device copy after the run. Perform the row manually on the supported physical device against the canonical production origin `https://icon.namooca.com`, then place only these generic transient inputs below `.tmp/browser-matrix/ios-safari-VERSION/`:

- `run.json`: the exact closed record described below;
- `icon-validation.svg`: the byte-exact aliased clean-room fixture, used only to bind the imported source and excluded from durable evidence;
- `saved.icon-project`: used only to verify the Save/Open round trip and excluded from durable evidence because it embeds the clean-room source;
- `online.zip` and `offline.zip`: the two default three-target exports used transiently to verify bytes, hashes, the 29-entry set, 28-artifact Doctor set, and three resolved targets; neither ZIP is retained.

The row must use the repository-owned clean-room fixture without recording its filename. Do not add free-text notes, screenshots, recordings, UDIDs, serial numbers, device names, Apple IDs, account/email fields, participant identity, source bytes, or original source filenames. Device identity is limited to the public retail class/model, OS version/build, and Safari version. The recorder accepts only closed retail-model forms such as `iPhone 17 Pro`, `iPhone SE (3rd generation)`, `iPad Air 13-inch (M3)`, or `iPad (10th generation)`; never append a device name, owner, inventory tag, or other annotation. Use an accepted `iPhone …` model with `iOS`, or an accepted `iPad …` model with `iPadOS`.

`run.json` has no optional or extension fields. Its exact shape is:

```json
{
  "schemaVersion": 1,
  "status": "passed",
  "candidateId": "sha256-CANDIDATE",
  "startedAt": "2026-07-21T00:00:00.000Z",
  "checkedAt": "2026-07-21T00:12:00.000Z",
  "runtime": {
    "kind": "physical-ios-safari",
    "captureMethod": "manual-on-device",
    "desktopWebDriver": false
  },
  "browser": { "family": "ios-safari", "name": "Safari", "version": "26.0" },
  "device": {
    "class": "iphone",
    "model": "iPhone 17 Pro",
    "os": { "name": "iOS", "version": "26.0", "build": "23A123" }
  },
  "origin": "https://icon.namooca.com",
  "workflow": {
    "sourceImported": true,
    "serviceWorker": { "controlledOnline": true, "controlledAfterOfflineReload": true },
    "projectSaveOpen": {
      "saved": true,
      "opened": true,
      "restored": true,
      "schemaVersion": 8,
      "foregroundScale": 0.7272727272727273,
      "restoredForegroundScale": 0.7272727272727273
    },
    "onlineExport": { "completed": true },
    "offline": {
      "originDisconnected": true,
      "networkProbeFailed": true,
      "reloaded": true,
      "recoveredProject": true,
      "edited": true
    },
    "offlineExport": { "completed": true },
    "cancellation": {
      "attempted": true,
      "beforeFileCount": 2,
      "afterFileCount": 2,
      "byteDelta": 0,
      "noPartialFile": true
    }
  },
  "artifacts": {
    "source": { "path": ".tmp/browser-matrix/ios-safari-26.0/icon-validation.svg", "bytes": 1, "sha256": "sha256-64_HEX" },
    "project": { "path": ".tmp/browser-matrix/ios-safari-26.0/saved.icon-project", "bytes": 1, "sha256": "sha256-64_HEX" },
    "onlineZip": { "path": ".tmp/browser-matrix/ios-safari-26.0/online.zip", "bytes": 1, "sha256": "sha256-64_HEX", "entries": 29, "artifactCount": 28 },
    "offlineZip": { "path": ".tmp/browser-matrix/ios-safari-26.0/offline.zip", "bytes": 1, "sha256": "sha256-64_HEX", "entries": 29, "artifactCount": 28 }
  },
  "privacy": {
    "deviceIdentifiersRetained": false,
    "accountDataRetained": false,
    "personalDataRetained": false,
    "sourceAssetRetained": false,
    "sourceFilenameRetained": false
  }
}
```

Replace timestamps, sanitized device/browser fields, byte counts, and hashes with observed values; never invent a passed device run. The saved project and both transient Doctor reports must show the generic project/source name `icon-validation`, upload origin, schema v8, and the same normalized source SHA derived from the exact aliased fixture. After all four transient artifacts and `run.json` agree, promote only this row with:

```bash
npm run release:evidence:browser -- --run .tmp/browser-matrix/ios-safari-VERSION/run.json
```

Promotion rereads every transient file, verifies candidate and canonical origin, rejects missing/extra fields and duplicate/unsafe paths, and proves the aliased source bytes equal the committed clean-room fixture without trusting a declared hash. It derives the production-normalized SVG bytes from that fixture, requires the saved project to pass the repository's complete strict v8 schema and embed those exact bytes/hash, and requires each complete Doctor report to match the closed production shape and bind the same generic alias, upload origin, schema and normalized source hash. Each transient ZIP must be byte-identical to the repository's canonical wire encoding; Doctor artifacts must also match the exact canonical default 28-path allowlist and their declared bytes/hash. It requires the offline edit to produce a distinct ZIP, then atomically records only a derived path-free sanitized run: original ZIP byte identity and 29/28 counts, Doctor hash, and the canonical artifact path/bytes/hash manifest. The alias, source bytes, saved project, both ZIP payloads, Doctor free text, and product payload bytes are never copied into durable evidence; all four artifacts are marked `retained:false`. Any mismatch fails before the durable manifest changes.

## Human accessibility

Run the critical task with keyboard only at 100% and 200% zoom, then with reduced motion and the platform's forced-colors/high-contrast mode. Separately run:

- VoiceOver with Safari on macOS and Safari on iOS;
- NVDA with Edge and Firefox on Windows;
- JAWS with Edge on Windows.

The evaluator must be a person using the named assistive technology, not an accessibility-tree dump. They record the announcement and comprehension of Source tabs, target selection/inclusion, current source, editor fields and validation, Preview, Doctor issue review, Download/Cancel, update blocking, recovery, Save/Open, and Clear.

Pass requires logical reading and focus order, understandable names/state/error recovery, no keyboard trap, visible focus, operable controls at 200% zoom, no essential motion, and successful completion without sighted assistance. Automated axe results are attached only as supporting evidence.

## Five-to-ten-person task observation

Recruit 5–10 real first-time target users who did not implement the product. Every participant uses the same exact candidate, production desktop origin, task script, starting state, standard source asset, and success definition. Do not create placeholder attempts or use a product walkthrough as a participant result.

Before each timed attempt, prepare a clean desktop browser profile with no project, recovery data, or source loaded. Keep the default Android, iOS, and Web targets enabled, and supply `tests/e2e/fixtures/path-only.svg` without preloading it. The production page must not already be open. Read this task verbatim before the participant declares they are ready:

> “Starting from the empty workbench, use the supplied SVG, make the foreground slightly smaller, keep Android/iOS/Web, inspect any Doctor result, and download assets ready for the three platforms.”

The task starts at the timed page open. Start the timer when the observer opens the production page; do not wait for page load, the empty workbench to render, or the first product interaction. Do not coach after the timed page open. Questions may be answered before that boundary; after it, any task-specific answer, UI direction, suggested action, or observer action is an intervention.

Stop the timer only after the operating system has finalized the downloaded file and that file is confirmed to be a valid default Android, iOS, and Web atomic ZIP: Doctor passed, all three default targets are present, all 28 artifacts validate, and the ZIP contains 29 entries. Record the file-finalization instant as the end time after validity is confirmed. A Try a sample result, single-target export, partial or invalid ZIP, browser download still in progress, or click on Download does not stop the timer.

Use these outcome definitions consistently:

- **Abandonment**: the participant ends the attempt without a qualifying ZIP. Record the instant they stop as the end time; the 180-second threshold is not itself an abandonment cutoff.
- **Intervention**: any task-specific answer, UI direction, suggested action, or action performed by the observer after the timed page open. Record every intervention separately; an intervened completion may be complete but is not unassisted.
- **Unassisted success**: the participant completes the task with no interventions and a final ZIP whose validity is `valid`. Invalid, abandoned, or intervened attempts are never included in the unassisted-success median.

Persist one anonymous raw record per attempt. The cohort-level record binds the shared candidate and environment; each attempt contains:

- `attemptId`: a study-local random label that cannot be linked back to a person;
- `startUtc` and `endUtc`: ISO 8601 UTC timestamps for the page-open and completion-or-abandonment boundaries;
- `rawSeconds`: `(endUtc - startUtc) / 1000` without threshold rounding;
- `outcome`: exactly `complete` or `abandonment`;
- `interventions`: an ordered array of timestamped intervention descriptions, empty when none occurred;
- `wrongTurns`: an ordered array of timestamped actions that did not advance the task or had to be reversed;
- `blockingDefects`: an ordered array of product defects that prevented the qualifying result, empty when none occurred;
- `observedConfusion`, questions, warning comprehension, and any confusion involving the fixed Download action or target rail;
- `finalZipSha256`: the saved ZIP's SHA-256, or `null` when no final ZIP was produced;
- `finalZipValidity`: exactly `valid`, `invalid`, or `not-produced`, with the validator result attached for produced files.

These records must not contain participant names, pseudonyms linked to recruitment records, contact details, account identifiers, recordings without consent, or device identifiers such as serial numbers, hostnames, or advertising IDs. Do not retain participant identity or contact data in a separate lookup that can re-identify `attemptId`.

The study gate requires 5–10 attempts from 5–10 real first-time target users against one unchanged candidate. Derive the median from `rawSeconds` of unassisted successful attempts only, preserving the sorted input values and calculation; for an even count, use the arithmetic mean of the two middle values. Pass requires at least five unassisted successful attempts, every participant to complete without a blocking defect, and the median to be no more than 180 seconds. Abandoned, invalid, and intervened attempts remain in the raw cohort record even though they are excluded from the median. Findings that prompt any product or candidate-visible change invalidate the candidate and require the affected study to restart against a successor candidate.

## Target-hardware performance

The release record must justify why the machine represents a mainstream laptop from the target release years; the current 2021 M1 Pro development Mac does not satisfy that requirement by itself. Record CPU, memory, storage, power mode, OS build, thermal state, browser exact version, and whether the run is headless.

Run `npm run test:performance` from the exact candidate with no concurrent build, browser, or package-manager activity. Preserve the emitted `SLICE5B_PERFORMANCE` JSON and production bundle budget output. Pass requires preview P95 at or below 300 ms, default three-target export P95 at or below 3,000 ms, source identity unchanged before/after the samples, and every sampled ZIP structurally valid.

## Current status

No real-browser-family row, human screen-reader row, participant cohort, or target-hardware run is marked passed by this document. Results become authoritative only after they are persisted, hashed, and referenced by the candidate's MVP evidence manifest.
