# Slice 5B production performance baseline

Measured: 2026-07-19T16:59:22.555Z  
Result: **local baseline passed; public target-hardware evidence still required**

## Immutable run identity

- Release candidate: `sha256-1f131b1efed035199c01ea91fed78d56c2453b77a6fd6c79758dcdd975d7097c` (verified before the run)
- Source snapshot: `sha256-0b793e2fa4b041afa81a329d2d2d570a1a19cd052626b17e7e8f24f43756f3c2`
- Snapshot files: 288; `gitHead: null` because this repository has no baseline commit
- Production JavaScript: `assets/index-C1jrvxcu.js`
- JavaScript SHA-256: `sha256-20fa40d74eb6cfe7d5badfb8415937910015b0e207599e5a356acf41d0d9fd20`
- Bundle SHA-256: `sha256-be6ce737d14bf39548a873ce57ff0a197bab88937e91def7c7774072c14810f4`
- Initial JavaScript: 891,147 bytes uncompressed; 241,577 bytes / 235.92 KiB at gzip level 9
- Frozen initial-JS budget: less than 350 KiB — **passed**

The source digest excludes this report and candidate-bound files below `tasks/release-evidence/`, so generated evidence does not recursively change the measured source. Candidate identity is verified and recorded separately. The benchmark compared the source snapshot before and after all samples and required exact equality.

## Environment

- macOS / Darwin 25.5.0, arm64
- Apple M1 Pro, 10 logical CPUs, 16 GiB memory
- Node v22.22.3; zlib 1.3.1-e00f703
- Headless Chromium 149.0.7827.55
- 1440×900 viewport
- `tests/e2e/fixtures/path-only.svg`
- Fresh browser contexts; network navigation only; no Service Worker controller or cached-navigation evidence

## Results

| Metric | Samples | Median | P95 | Maximum | Budget | Result |
|---|---:|---:|---:|---:|---:|---|
| Cold shell | 10 | 117.2 ms | 194.4 ms | 194.4 ms | Record only | Recorded |
| Path-only import | 10 | 33.8 ms | 53.2 ms | 53.2 ms | Record only | Recorded |
| Preview response | 50 | 12.2 ms | 17 ms | 20.3 ms | P95 ≤300 ms | Passed |
| Default three-target export | 50 | 344.1 ms | 357.2 ms | 383.3 ms | P95 ≤3,000 ms | Passed |

P95 uses nearest rank. Timings come from app-owned browser-native markers: navigation through two painted frames, file-change through canvas commit and two painted frames, input event through canvas commit and two painted frames, and Download handler through ZIP anchor handoff. They do not include Playwright protocol or polling latency.

Every timed export was subsequently unpacked and required Doctor `passed`, Android/iOS/Web coverage, 28 report artifacts, and 29 ZIP entries. Artifact validation was outside the timed handoff interval but inside the test result.

## Release boundary

This Mac is a 2021 M1 Pro machine, so the run proves the frozen budgets on the current development machine only. It does not satisfy the PLAN requirement for a current target-years mainstream laptop. Public MVP release remains blocked until the same command passes on that hardware and the environment/result is appended as separate evidence.
