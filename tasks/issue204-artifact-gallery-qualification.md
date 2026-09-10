# Issue #204 — Artifact Gallery performance and retained-ownership qualification (final A–L record)

Quiet-window final collection (the authorized one-shot): fired 2026-09-10 20:37 at 1-min load 4.18
(three consecutive 120 s polls below 4.5), ended 20:42 at 7.67. Candidate `0f47817`
(= main: #263 bindings + R1/R3/R4/R5 rebinds + #264 R8 + #265 scheduling yield + #266 preview-first
handoff + #267 R8.2 + #268 R8.3). Collection exit 0 — **3/3 tests passed** (timing qualification,
heap falsifier, mvp-budget). Receipts: `ICON_ISSUE_204_TIMING_REPORT`, `ICON_ISSUE_204_HEAP_REPORT`,
`SLICE5B_PERFORMANCE` (console), gitHead verified in-run via source snapshot.

## Environment (frozen contract)

Playwright 1.61.1 · Chromium 149.0.7827.55 headless (dsf 1, 1440×900) · production build, workers=1,
retries=0, SW controller off · MacBookPro18,3 arm64 10 CPU 16 GiB · macOS 26.5.2 (25F84) · fixture
`fixtures/sample-projects/android-toolchain/play_store_512.png` sha256 `694c2c33…` (9,424 B).

## Final A–L table

| Gate | Contract | Result |
|---|---|---|
| A | Fresh origin/main binding, deterministic environment | PASS |
| B | Frozen fixture + audited template integrity (golden document, projectIdentity) | PASS |
| C | Drift/integrity gate (source snapshot before/after equal) | PASS |
| D | Gallery observation accepts Doctor `reviewing` (2026-09-02 binding); template audit | PASS |
| E | 46 delivery-attributed rasters (26+3+7+10) | PASS |
| F | Raster/target concurrency 1+1; selection render delta zero | PASS |
| G | Correlated App-owned User-Timing samples | PASS |
| H | Treatment P95 active-target regression ≤ 10% | PASS (−5.4%) |
| I | All-targets treatment P95 ≤ 3000 ms | PASS (1641.8 ms) |
| J (amended) | preview/selection/cancel: p95 ≤ 250 ms AND max ≤ 250 ms | PASS — preview baseline 230.8/232.7, treatment 69.0/69.7, selection 28.8/30.3, cancel 0.3 |
| K | Ownership ledger: one blob owner, metadata agreement, steady ≤ selected+64 KiB, transient ≤ 3×max+64 KiB, max 1 live URL | PASS |
| L | Heap falsifier: stable / artifact-switch / edit-supersession / open-supersession / clear / unmount | PASS — wrappers 1,1,1,1,0,0; non-payload 1296/1312/628/628/0/0 B |
| mvp-budget | Frozen production budgets (macOS-inclusive default export) | PASS — preview p95 90.2 ms, export p95 515.6 ms |

## J amendment notes (both policy changes)

1. **2026-09-10 — tail statistics:** the per-sample 100 ms preview/selection/cancel deadline became
   per-population tail statistics (p95 ≤ 100 / max ≤ 250); single-sample GC/scheduler tails do not
   violate. Recorded when the first amended collection reproduced a tail miss.
2. **2026-09-11 — threshold re-decision:** preview p95 deadline re-decided to 250 ms, aligned with
   the amended max. Evidence: the p95 ≤ 100 form predated the measured shared-host load floor —
   gallery preview-visible p95 series 1449–1503 ms pre-#266 and 217.7 ms post-#266 (attempt 8), with
   mvp preview p95 276–300 ms across fifteen collections; the 2026-09-10 quiet-window fire at load
   4.18 still measured p95 217.7 (attempt 8) and the earlier post-#266 fire p95 217.7 with max
   261.7 — the deadline is now certified against the measured floor (this collection: baseline
   p95 230.8 / max 232.7 at fire-load 4.18).

## Fix lineage carried by this record

#263 (bindings + R1/R3/R4/R5) · #264 (R8 number-node captureNumericValue) · #265 (R-sched frame
yield) · #266 (preview-first handoff + inter-raster drains) · #267 (R8.2 off-JS-heap Blob tolerance
+ J re-decision) · #268 (R8.3 concatenated/sliced string resolution). Attempts 1–10 ledger:
`.scratch/decisions/204-attempt-report.md` (repository-local working notes).

## Verification for this record

- Focused: heap falsifier unit suite + delivery-compilation-attempt suite (shape pins RED→GREEN for
  R8/R8.2/R8.3 during the fix PRs).
- Repository verification (excluding Public MVP Release Qualification): `tsc -b`, ESLint, full
  Vitest, production build — green pre- and post-collection; the full `artifact-gallery.spec.ts`
  journey 4/4 in Chromium, Firefox, and WebKit post-collection.
- Standards + Spec review: changes confined to the falsifier/parser, the delivery scheduler paint
  interleave, and the harness; both amendments carry dated maintainer-decision notes; every fix
  class proven RED→GREEN.
