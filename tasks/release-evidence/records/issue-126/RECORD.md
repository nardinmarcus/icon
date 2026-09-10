# Issue #126 — Spec 100 cross-capability reliability contract (finale evidence record)

Collection: 2026-09-11, fresh worktree `icon-126` from `origin/main` @ `7bb439a`
(= main HEAD: #271 Unicode Text Source + Package A fonts, #272 #204 harness bindings),
`npm ci` clean, production build green (`verify:public-release` PASS; dist carries exactly
pathkit + libwebp-encoder WASM, Cloudflare headers present). Host: macOS 26.5.2 (25F84),
arm64, Apple M1 Pro 10 CPU / 16 GiB, node v22.22.3, load average 5.2–6.5 during runs.

## Acceptance completion table

| # | Contract | Result | Evidence |
|---|---|---|---|
| 1 | One real-build Source → Delivery Manifest → Download Review → Artifact Gallery → Icon Doctor → atomic ZIP journey with reviewed paths/hashes = delivered files | **PASS** | `journey-results.json` `journeyA` (exit 0, `journey-run.log`): attempt `delivery-attempt-f3443bdf…`, manifest identity `sha256-dd8f00ac…`, revision final; 28 reviewed entries; `reviewedPathsEqualDelivered=true`, `reviewedHashesEqualDelivered=true` (per-entry sha256+byteLength), Doctor envelope matches attempt/identity/revision/isFinal, targets `[android, ios, web]`. Canonical in-suite proof: `download-review.spec.ts` "reviews one immutable Manifest attempt…" ×3 engines in `03-e2e-*.log`; `a[download]` per-entry affordances asserted absent. |
| 2 | Pasted SVG, Unicode Text Source (CJK/kana/Hangul on Package A fonts), Recipe Preset, macOS, Windows intents survive recovery + project-file round trips without cross-feature drift | **PASS** | `journey-results.json` `journeyB` — 7 capabilities, all PASS: pasted-svg, text-cjk (中文字ABC · Noto Sans SC), text-kana (ひらがなカタカナ · DotGothic16), text-hangul (한국어 · Noto Sans KR), recipe-preset (calm-blue, provenance enforced), macos-opt-in, windows-opt-in. Each: apply → `Recovery snapshot saved` → Save `.icon-project` (schema v11) → fresh-context Open → recompile → **ZIP sha256 and Doctor envelope byte-identical** (`zipRoundTripByteIdentical=true`, `doctorRoundTripByteIdentical=true`, `enabledTargetsPreserved=true`). Recovery + project round trips additionally covered in-suite (delivery.spec: baseline/scale/background journeys; 'restores the current project from a non-authoritative IndexedDB snapshot'). |
| 3 | Offline verification over every governed dependency (Sources, Package A fonts, Registered Fonts, Recipe Presets, compilers, fixtures, selected catalog assets) | **PASS** | `07-direct-seam-offline.log` (#109 R5 direct seam, `roundTripExact`); in-suite: "edits with one verified cached font and exports while offline", "selects, saves, reopens, recovers, and exports the verified offline icon catalog", "fetches a pinned open-source icon from an empty verified cache and repeats the complete flow offline" (×3 engines, api.iconify.design route-blocked); PWA font cache raised to 17 entries (#271) so offline fonts cannot be evicted; `01-build.log`: verify:public-release precache inventory incl. both governed WASMs; Recipe Presets are by-value/fingerprinted with no live catalog link (delivery.spec preset journey asserts Apply disabled after Open). |
| 4 | Accessibility: galleries, dialogs, locale/appearance controls, shortcuts, focus return, responsive layouts, zoom-equivalent reflow, reduced motion | **PASS** | `accessibility.spec.ts` — 25 accessibility legs ×3 engines in `03-e2e-*.log` (axe empty-and-ready at 390/768/1440, dark mode, Catalog keyboard stability, Compare motion-free, 200% zoom-equivalent reflow + reduced-motion calibration guides, single Tab stop, source-tabs keyboard operability, Doctor Fix reachable across breakpoints); Download Review axe WCAG scan + focus tree + Escape focus return (×3); `workbench-commands.spec.ts` bilingual Help focus trap ×3; `appearance-preference.spec.ts` System/Light/Dark ×3; `display-locale.spec.ts` EN/中文 ×3. |
| 5 | Performance: lazy multi-target Gallery work, cancellation races, 4096-pixel Extras, maximum combined Extras output | **PASS** | `08-performance.log` 6/6 (8.2m, accepted envelope: production build, Chromium, workers=1, retries=0): #204 timing qualification (all-targets p95 within bounds, selection/cancel within amended J), #204 heap falsifier (ownership ledger 6 scenarios), catalog bounded browse, **combined maximum Extras calibration** (20 canonical sizes 16→4096, 3 warmup + 20 measured, envelope caps enforced: archive ≤ 201,326,592 B, single-entry ≤ 83,886,080 B, compiler peak ≤ 536,870,912 B — heap peak max 116,000,000 B; wall P50 9,984 / P95 10,001 / max 10,001 ms; identity `sha256-597d834c…`), cancel settles ≤100 ms with real worker CPU stop and zero partial bundles (2 ms), frozen mvp budgets (preview p95 50.2 ms ≤ 300; default export p95 419 ms ≤ 3000). |
| 6 | Cross-browser golden evidence: canonical project bytes + Artifact bytes | **PASS** | `06-golden.log`: canonical-chromium exact-pixel gate PASS at zero channel tolerance (preview RGBA sha256 + every deterministic artifact hash vs `canonical-render.v1.json`, env-pinned per #251 host-bound policy). Cross-browser artifact-byte equality: `webp-codec.spec.ts` "reproduces committed goldens byte-for-byte" ×3 engines incl. the re-pinned committed WASM; delivery ZIP sha256 equality assertions ×3 engines; `journey-results.json` byte-identical Save/Open ZIPs per capability. Canonical project bytes: schema-v11 `.icon-project` round trips byte-identical (journeyB + delivery.spec Save/Open journeys). |
| 7 | Machine contracts and copied diagnostics canonical English; human surfaces complete in EN + 中文 | **PASS** | Machine payloads asserted canonical English in-suite (icon-doctor.json / Delivery Manifest / README serializers / ZIP paths — delivery & download-review suites ×3); `verify:public-release` integration-copy cross-check PASS in `01-build.log`. Human bilingual completeness: `chinese: Record<WorkbenchMessageId, MessageTemplate>` — type-enforced key parity checked by `tsc -b` in the build; `workbench-messages.test.ts` pins governed boundary copy in both locales (997-test Vitest run `02-unit.log`); display-locale e2e ×3 engines. |
| 8 | Negative scope: no #99 deferred capability, no loose JSON project format, no remote URL Source, no per-file platform download, no unsupported platform claim | **PASS** | `negative-scope-audit.json` (exit 0): no rotation/flip/foreground-gradient/radial-conic/pattern/noise/texture/mask/badge/stroke/glow/highlight/parameterized-shadow/multiline/curved-text/user-font intent in the project schema (foreground effect stays the governed closed enum); project authority is the `.icon-project` ZIP container (`application/vnd.icon-project+zip`), no loose JSON format; raw-SVG intake states "no remote URL source"/"不支持远程 URL 来源" bilingually; Download Review renders zero per-entry download anchors (asserted in-suite ×3); only the five governed Supported Target identities, macOS/Windows opt-in default-off, Public MVP unclaimed (Web Technical Preview label present in EN + zh). |

## Acceptance-discovered drift (fixed on this branch; all re-verified)

The full three-engine suite and golden gate had not executed since #271 (Gate 0 r13c
predates it). The finale acceptance surfaced five stale cross-slice assertions:

1. `delivery.spec.ts` Font combobox pinned 12 options → registry now ships 17 (`211c833`).
2. Coverage status "7 characters" → grapheme-counter wording; rule text "1–12 ASCII
   characters" → Unicode 17 allowlist wording (also `accessibility.spec.ts`) (`211c833`).
3. Text sample "ICON 42" contains a space, now rejected by the grapheme policy →
   space-free samples "ICON42"/"ICON43"; first post-reload draft compile legitimately
   fetches the font once for the glyph check (`211c833`).
4. `canonical-render.v1.json` pinned `projectSchemaVersion: 10` → the #271 delivery is
   schema 11; pixels and artifact hashes unchanged (`98783ce`).
5. `webp-codec.spec.ts` pinned the pre-#261 WASM `05449d8e…` → #261 re-pinned the
   committed artifact to `42ddc960…` in the identity authority; spec constant realigned
   plus the `COMPARE` 7-cluster count (`<final commit>`).

## Verification ledger (logs in this directory)

| Step | Command | Result |
|---|---|---|
| Build | `npm run build` | `01-build.log` — tsc -b + vite build + verify:public-release PASS |
| Lint | `npx eslint .` | `01b-lint.log` — exit 0 |
| Unit | `npx vitest run` | `02-unit.log` — 90 files / **997 passed** (150.4s) |
| E2E ×3 | `npx playwright test --project=<engine> --workers=1 --retries=0` | `03-e2e-chromium.log` **95 passed** (4.9m) · `03-e2e-firefox.log` **95 passed** (6.4m) · `03-e2e-webkit.log` **95 passed** (6.6m) — clean re-run, exit 0 each |
| Performance | `npm run test:performance` | `08-performance.log` — 6/6 passed incl. #121 calibration + #204 gates |
| Golden | `npm run test:golden` | `06-golden.log` — 1 passed (exact pixels + artifact bytes) |
| Offline seam | `npm run test:e2e:direct-seam` | `07-direct-seam-offline.log` — 1 passed |
| Journey | `node journey.mjs` | `journey-run.log` exit 0 → `journey-results.json` |
| Negative scope | `node negative-scope-audit.mjs` | exit 0 → `negative-scope-audit.json` |

An earlier e2e round recorded 2 failures per engine (the stale assertions above); those
logs were discarded and the suite re-run clean after the fixes. The first three runs of
the journey driver failed on driver defects and the same stale-product asserts; each
failure is recorded in the session notes, and the recorded `journey-results.json` is from
the passing run only.

## Honest open items (explicitly open, not hidden)

1. **#114 remains OPEN** — real-device share-sheet evidence (human + hardware step).
   Its code contract (exact-byte Project Share with Save fallback) is merged and covered
   by `project-share.spec.ts` ×3 engines in this run. #126's acceptance does not require
   the device evidence.
2. **Scenario Gallery Windows entry** was deferred from #125 "to #126", but the #126
   machine-executable contract (the eight checkboxes) does not include it, and this is an
   evidence-only PR; `src/presentation/scenario-gallery.ts` has no windows-win32 row.
   Recorded as an open governance item — a coverage gap, not an unsupported-platform claim
   (Windows is claimed only as an opt-in Supported Target with its formal fixture).
3. **README.md "Not complete in this baseline" inventory is stale** — it still lists
   capabilities delivered by #116/#117/#119/#120/#121. Human-facing baseline copy is
   owned by the governance gates (#6 public-information); recorded here, not silently
   rewritten in an evidence PR.
4. The canonical golden gate remains host-bound (chromium 149.0.7827.55 / darwin 25.5.0
   pins) by #251 policy; other engines hold structural and byte-equality assertions.
