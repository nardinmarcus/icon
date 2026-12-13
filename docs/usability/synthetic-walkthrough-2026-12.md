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

## Round 2 on the redesigned Workbench (2026-12-13)

The Workbench was redesigned in #335 (hero specimen, scene wall, bottom dock with on-demand sheets), so the walkthrough was repeated on main `6899e93` with the same task, source, personas (A, B, C), and success check, plus a new expert review (E).

**Harness notes.** The file-picker stand-in now targets the input by the kind of file it accepts, which removed the round 1 artifact. A new artifact appeared: the browser tool's mouse-wheel command always fires at the top-left corner of the page, so all three agents reported that the Inspector "does not scroll". With a real wheel event at the pointer position, both the Inspector and the scene wall scroll, so this was not a product bug.

### Outcomes

| | A | B | C | E |
| --- | --- | --- | --- | --- |
| Outcome | complete | complete | complete | complete |
| Valid ZIP (29 entries, passed, upload, same sha as round 1) | yes | yes | yes | yes |
| How the size was changed | number box, 73 → 65 | number box, 73 → 65 | corner drag to 63, then number box to 68 | number box, 73 → 65 |
| Confidence the files work | 7/10 | 7/10 | 7/10 | n/a |

Everyone again found upload, the size control, the platform state, and Download without help. Nobody was blocked. The time lost went into reading Icon Doctor and into doubts about what the ZIP contains.

### Findings and status

| # | Finding | Hit by | Status |
| --- | --- | --- | --- |
| 1 | "Generated files" lists only the previewed platform ("Android · 17 files"), so participants feared iOS and Web were missing from the ZIP | A, B, C | Fixed in #337: "In the ZIP: Android 17 · iOS 3 · Web 8" |
| 2 | "Checks run when you download" contradicted the counts already shown in the panel | B, C (A wanted results before Download) | Fixed in #337: "No problems found so far · final check runs when you download" |
| 3 | "Details open" is a disabled button; the details could not be collapsed | A, B, C | Fixed in #337: Hide details / Show details |
| 4 | Download success was one small grey line; participants wanted to know what the ZIP holds | B, C | Fixed in #337: success pill with per-platform file counts |
| 5 | Chinese UI mixed "Icon 医生" and "Icon Doctor" | B | Fixed in #337 |
| 6 | Opening any sheet squeezed the scene wall to two columns and pushed Web off screen | A, B, C | Fixed in #338: compact tiles while a sheet is open |
| 7 | "Masked viewport · 72dp · solid" and "Conservative safe zone · 66dp · dashed" were not understood | A, C | Fixed in #338: plain wording |
| 8 | Header status "Online · Shared recipe" / "Online · Offline ready" | B, C | Fixed in #338 |
| 9 | Targets sheet cut off names and details ("Windows Wi…") | B, C, E | Fixed in #338 |
| 10 | The dock changed width and shifted when the Doctor status changed | C | Fixed in #338 |
| 11 | WCAG AA colour-contrast failures on the scene wall (axe, found by running the stale accessibility spec) | E | Fixed in #336 |
| 12 | The hero "Home Screen" view shows a large square icon and reads as unfinished; the scene wall already shows real contexts | B | Backlog #328 (same as before the redesign) |
| 13 | Dragging a corner has no live percentage near the pointer, so "slightly smaller" overshot | C | Backlog #328 |
| 14 | "Generated files" is a disclosure with no visible affordance, and "COMPILED" looks like a button | B | Backlog #328 |
| 15 | The caption "Exact view · 512 × 512 pixels." overlaps the construction lines for iOS | B | Backlog #328 |

### Not covered by pull-request CI

Pull-request CI runs seven smoke journeys. After #335, 69 of the 103 Chromium end-to-end tests fail on main because they still drive the three-panel layout; the redesign rebound only the smoke journeys. `docs/agents/verification.md` assigns the complete suite to the frozen Release Qualification tier, so nobody maintains it by default. The colour-contrast failures above were found only because that stale suite was run by hand. `tests/e2e/desktop-layout.spec.ts` was rewritten for the new layout in #338; the rest is a maintainer decision.

