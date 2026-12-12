# First-use usability study (5–10 participants)

Operator kit for issue #6. A person runs these sessions; an agent cannot. The goal is to learn whether someone who has never seen Icon can get from first page open to a correct Android + iOS + Web ZIP without help, and where they get stuck.

The task, timing boundary, success definition, and pass rule follow the task-observation section of `tasks/slice5h-manual-evidence-protocol.md`. Public MVP Release Qualification is frozen (#297), so this kit binds the cohort to one unchanged *deployed commit* instead of a release candidate; everything else is unchanged. If a finding prompts any user-visible product change, the current cohort ends: ship the change, then run a fresh cohort against the new deployment.

## 1. Before the study

**Participants (5–10).** People who make apps, websites, or design assets and have exported an app icon before, or would plausibly need to. They must not have worked on Icon or watched a demo. Do not record names, contact details, or anything that links a session to a person.

**Environment, per session.**

1. Record what is deployed, and re-check it before every session:
   - the deployment fingerprint, i.e. the hashed main bundle name: `curl -s https://icon.namooca.com/ | grep -o 'assets/index-[A-Za-z0-9_-]*\.js'`. It changes with every build, so all sessions must show the same value;
   - the deployed commit from the deployment log (ask the maintainer if you can't see it).

   Do not deploy while the study is running. (`update.json` and the report's `appVersion` carry the package version, which does not change per build, so they cannot tell two deployments apart.)
2. Use a desktop or laptop with a 1440×900 or larger browser window, and a fresh browser profile (or a private window): no saved project, no recovery data, no Icon tab already open.
3. Put a copy of the standard source on the desktop named `app-logo.svg`. Its bytes must equal `tests/e2e/fixtures/path-only.svg` in this repository. Do not open it in the browser beforehand.
4. Make sure the browser's download folder is empty or easy to find.
5. Screen recording is optional and needs the participant's explicit consent. Without consent, keep only the observation sheet.

**Script before the timer starts.** Read this verbatim. Answer any questions about the task wording now, not later.

> "This is a test of the tool, not of you. I'll ask you to make app icons from a logo file. Please think aloud: say what you are looking for and what you expect to happen. Once I start the timer I can't help or answer questions about how to use the tool. If you would stop trying in real life, tell me and we'll end there; that is useful information too."
>
> "The task: Starting from the empty workbench, use the supplied SVG, make the foreground slightly smaller, keep Android/iOS/Web, inspect any Doctor result, and download assets ready for the three platforms. The SVG is the file `app-logo.svg` on the desktop. Tell me when you think you're done."

## 2. During the session

- **Start the timer** when you open `https://icon.namooca.com` in the address bar (not when the page finishes loading or when the participant first clicks).
- **Do not coach.** After the timer starts, any task-specific answer, pointing, suggestion, or action by you is an *intervention*. If the participant is stuck for 60 seconds and asks for help, you may intervene; record the time and exactly what you said.
- **End the timer** at the first of:
  - **Complete**: the browser has finished saving a ZIP *and* it passes the check in section 4. The end time is the instant the file finished saving; running the check afterwards is not timed. A click on Download, a ZIP from *Try a sample*, a single-platform export, or a ZIP still downloading does not count.
  - **Abandoned**: the participant ends the attempt without a valid ZIP. Record the instant they stop. The 180-second target is not a cutoff; let them keep going until they finish or stop.
- Fill the observation sheet as you go. Timestamps are `mm:ss` from timer start.

## 3. Observation sheet (one per session)

Copy this block into a new file per session under `docs/usability/sessions/` (or a private location if it contains recordings). Use a random session label, not initials.

```text
Session label:            (random, e.g. S-7Q2K)
Date (UTC):
Deployment fingerprint + commit:
Browser + version:
Window size:

Start (UTC):
End (UTC):
Duration (s):
Outcome:                  complete | abandoned
Interventions:            none | [mm:ss] what was said or done
ZIP check:                valid | invalid | not produced   (ZIP sha256: ...)
Doctor report:            (appVersion, status, sourceOrigin.kind, sourceSha256)

Milestones (mm:ss, blank if never reached)
  M1 source loaded (logo visible in Live Preview):
  M2 found the size control (Foreground scale):
  M3 changed the size:
  M4 noticed which platforms are included:
  M5 clicked Download ZIP:
  M6 resolved any Icon Doctor warning or blocker:
  M7 ZIP saved:

Where they got stuck (mm:ss, where on screen, what they said):
  -

Wrong turns (actions undone or that did not move the task forward):
  -

Things they misread (labels, warnings, status text):
  -

Blocking defects (product bugs that stopped the task):
  -

Post-task answers (see section 5):
  Q1:
  Q2:
  Q3:
```

The milestones map to the stuck points we most want to measure: finding where to upload (M1), finding the size control (M2/M3), understanding platform selection (M4), and whether Download and Icon Doctor are understood (M5/M6).

## 4. Checking the ZIP

A ZIP counts as **valid** when all of these hold:

- It contains 29 entries: 28 icon artifacts under `android/`, `ios/`, and `web/`, plus `icon-doctor.json`.
- In `icon-doctor.json`, the top-level `status` is `passed` or `passed-with-warnings` (the app only writes the report after Icon Doctor and the delivery verification pass).
- `project.sourceOrigin.kind` is `upload`. A *Try a sample* result has `sample` here; a catalog icon or text source has a `project.catalog` or `project.text` block instead.
- `project.sourceSha256` is the same in every session's ZIP. It hashes the normalized SVG, so it will not equal `shasum` of the raw file; record it from the first valid ZIP and compare the rest against it.

Quick check on macOS (needs `python3`):

```sh
Z=~/Downloads/<file>.zip
unzip -l "$Z" | tail -1                         # expect "29 files"
unzip -l "$Z" | awk '{print $4}' | cut -d/ -f1 | sort | uniq -c
unzip -p "$Z" icon-doctor.json | python3 -c 'import json,sys; r=json.load(sys.stdin); p=r["project"]; print(r["appVersion"], r["status"], p["sourceOrigin"]["kind"], p["sourceSha256"])'
shasum -a 256 "$Z"                              # record on the sheet
```

## 5. After the timer (not timed)

Ask, and write down answers verbatim:

1. "What was the hardest or most confusing moment?"
2. "Was there anything you expected to find and couldn't?"
3. "How confident are you that these files would work in a real app? Why?"

## 6. Success metrics

> **Reduced cohort (maintainer decision 2026-12-12).** No 5–10 person cohort is available. #6 may close on a reduced cohort: **2–3 unassisted human sessions** run with this kit against one unchanged deployment, **or** an equivalent number of sessions bought from a remote unmoderated testing service using the same task script and success check. With 2–3 sessions, the median is reported as a directional signal, not a statistically reliable pass. The sorted durations must still be posted, and every stuck point hit by 2 or more participants still becomes an issue. Before this, run the synthetic walkthrough (`synthetic-walkthrough-2026-12.md`) so that obvious defects do not consume human sessions.


Compute these across all sessions in the cohort and post them as a comment on #6.

| Metric | How to compute | Target |
| --- | --- | --- |
| Unassisted completion | Sessions with outcome `complete`, ZIP `valid`, and no interventions | ≥ 5, and every participant finishes without a blocking defect |
| Time to ZIP (median) | Median `Duration (s)` of unassisted completions; with an even count, the mean of the two middle values. Show the sorted values. | ≤ 180 s |
| Time to first source | Median of M1 | ≤ 30 s |
| Blocking defects | Count across all sessions | 0 |
| Stuck points | Every "got stuck" entry, grouped by screen area, with how many participants hit it | Each stuck point hit by ≥ 2 participants becomes a GitHub issue |

Abandoned, invalid, and intervened sessions stay in the results; they are only excluded from the median.

## 7. Reporting

1. Comment on #6 with: deployed commit, the metrics table filled in, the sorted durations, and the grouped stuck points.
2. Open one issue per repeated stuck point or blocking defect, linking the session labels (not people).
3. #6 passes when one cohort of 5–10 sessions against one unchanged deployment meets the completion, median, and blocking-defect targets above. If a cohort misses a target, post the results anyway, fix the findings, and run a new cohort.
