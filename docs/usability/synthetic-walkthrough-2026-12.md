# Synthetic first-use walkthrough (2026-12-12)

An interim substitute for the human study in #6, run because no participants were available. It does **not** satisfy #6. Agents perceive the page through the accessibility tree and screenshots, not through human eyes. Their timings are dominated by model latency, so they say nothing about the 180-second target. What they do find well is navigation dead ends, misleading labels, and bugs.

## Method

- **Build**: production build of main `ee50652` (after #314), served locally at 1440×900 in Chromium via `agent-browser`.
- **Task, source, and success check**: exactly as in `first-use-study.md`. The source was `app-logo.svg`, byte-identical to `tests/e2e/fixtures/path-only.svg`. Participants had to make the foreground slightly smaller, keep Android/iOS/Web, inspect Icon Doctor, and download a ZIP. A ZIP counts as valid when it has 29 entries, `status: passed`, `sourceOrigin.kind: upload`, and the same `sourceSha256` as the other sessions.
- **Participants**: three independent agents with no access to the repository. Each got only the task script and a persona, and logged a think-aloud line per action.
  - **A**: an impatient indie mobile developer.
  - **B**: a methodical Chinese-speaking frontend engineer who used the 中文 UI.
  - **C**: an anxious non-technical brand designer.
- **Expert review (E)**: a heuristic review and cognitive walkthrough of the same task.
- **Harness artifact**: to simulate the OS file picker, agents sent the file to an `<input type=file>`. All three first hit the hidden Open Project input, which cost about 20–25 s each. This is not a product path. It did surface the poor rejection message fixed in #326.

## Outcomes

| | A | B | C | E |
| --- | --- | --- | --- | --- |
| Outcome | complete | complete | complete | complete |
| Valid ZIP (29 entries, passed, upload, same sha) | yes | yes | yes | yes |
| Browser actions to ZIP | 22 | ~45 | 11 interactions (+16 looks) | 5 |
| M1 logo visible (s, agent time) | 39 | 80 | 52 | — |
| M3 size changed (s) | 55 | 102 | 68 | — |
| M5 Download clicked (s) | 110 | 282 | 155 | — |
| Confidence the files work | 8/10 | 8/10 | 7/10 | — |

Everyone found the upload entry, the Scale control, and the Download button without help. B's extra time came from the harness artifact and from a real layout bug (#316): the app shifted up and could not be scrolled back.

## Findings and status

| # | Finding | Hit by | Status |
| --- | --- | --- | --- |
| 1 | Focusing the hidden background-image input scrolls the clipped workspace; the app shifts up and needs a reload | B (root-caused by E) | Fixed in #316 / #318 |
| 2 | Icon Doctor details are cramped in a ~100 px nested scroll box; rule IDs and source citations on every card; the two default info cards are written for platform engineers | A, B, C, E | Fixed in #323 / #325 |
| 3 | "Ready to validate" suggests a Validate button that does not exist | A, B, C | Fixed in #323 / #325 |
| 4 | The include switch has no visible label and reads as "Customize: on"; "Not checked" reads as "not selected" | C, E | Fixed in #319 / #322 |
| 5 | File counts 17 / 28 / 29 look contradictory | A, B, C | Fixed in #319 / #322 |
| 6 | Open Project with a non-project file says only "Project open stopped"; the reason is untranslated English | A, B, C | Fixed in #326 / #327 |
| 7 | Lower-severity items: header status jargon, "Shared", the 73% default, dp units, subtle success feedback, monochrome wording, the Doctor disclosure cannot collapse, empty-state Scenario preview, slider `aria-valuetext`, iOS single-size note, Raw SVG box prominence | various | Backlog #328 |
| 8 | Firefox effects e2e reload hangs on a stale Auto-saved status (test race) | found while verifying | #321 |

## What this means for #6

The interim walkthrough found no blocking defect on the default path once #316 was fixed. All participants produced the same valid ZIP. #6 still needs real people. See the reduced protocol in `first-use-study.md`, section 6.

Raw logs and screenshots were kept outside the repository. They contain no personal data and can be regenerated with the method above.
