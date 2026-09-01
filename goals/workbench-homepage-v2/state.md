# State: workbench-homepage-v2

```yaml
goal_id: workbench-homepage-v2
goal_revision: 3
runtime_status: ACTIVE
stage: A3 (inspector drawer implementation)
candidate_id: "git:e2a145d1f5d69deddbecab2ef1961f99c8be2735"
decisions:
  - id: D-1
    type: decision
    statement: "Deploy target is the production Web Technical Preview site; the single Stage B deploy is pre-authorized by the user, bound to the exact final candidate."
    source: "user answer, this session"
    recorded_at: "2026-08-31"
    status: active
  - id: D-2
    type: decision
    statement: "Verification tier is repository-level: lint, tsc -b, full Vitest, production build, build budget, affected Playwright specs, visual parity against the approved prototype."
    source: "user answer, this session"
    recorded_at: "2026-08-31"
    status: active
  - id: D-3
    type: design
    statement: "Visual target is the approved kimi prototype designs/herdr-kimi/workbench.html; interaction logic reference is designs/workbench-redesign/Workbench Redesign.html; the binding written spec is designs/workbench-redesign/DESIGN-REVISION.md."
    source: "user acceptance across redesign sessions"
    recorded_at: "2026-08-31"
    status: active
```

## Checkpoint 5 - revision 2 opened: visual fidelity pass
Done: gap review vs approved prototype (command bar, rail panels, preview presentation, control styling).
Evidence: user rejection of deployed visual state; side-by-side vs designs/herdr-kimi/workbench.html.
Remaining: port visual language (see A2 checklist in evidence); re-run GA1-GA6; GA7v2 = side-by-side comparison against prototype.
Next: none - revision 2 deployed and accepted. Follow-up outside this Goal: merge workbench-homepage-v2 into main; DESIGN.md text amendment.
Current blocker or wait state: none.
Last safe checkpoint: adf8497 (revision 1 closeout, kept for history).
Remaining budget: 15 turns for A2; leaf retries 2.

## Checkpoint 4 - COMPLETE (superseded by revision 2)
Done: GB1 deploy exit 0 (7 files uploaded, deployment https://8a9011e8.icon-ai0.pages.dev); GB2 production URL 200 + structural marker (--well-bg:#e3e6ea, readinessStrip present in served CSS assets/index-Cbu_OHTH.css); GB3 live screenshots light+dark match the approved prototype structure (readinessStrip + wellBg verified in live DOM).
Evidence: evidence.md GB1-GB3 entries; goals/workbench-homepage-v2/evidence/live-light.png, live-dark.png.
Remaining: none. Follow-up outside this Goal: local branch workbench-homepage-v2 holds the candidate; merging into main is a separate integration decision.
Next: none - Goal complete.
Current blocker or wait state: none (CF_AUTH resolved by user authorization).
Last safe checkpoint: production deployment of candidate e2a145d1f5d6.
Remaining budget: n/a.

## Checkpoint 3 - Stage B paused: CF_AUTH
Done: deploy path discovery complete (manual wrangler deploy; no CI deploy workflow; no wrangler config at repo root - target configured in Cloudflare dashboard).
Evidence: npx wrangler whoami -> "Not logged in. Your auth token has expired and could not be refreshed, and the environment is non-interactive."
Remaining: user establishes CF auth (wrangler login or CLOUDFLARE_API_TOKEN); then deploy candidate e2a145d1f5d69deddbecab2ef1961f99c8be2735 and run GB1-GB3.
Next: resume Stage B deploy + post-deploy acceptance.
Current blocker or wait state: CF_AUTH (named wait per goal.md).
Last safe checkpoint: commit e1c81aa (Stage A gates recorded); candidate dist built and committed at e2a145d.
Remaining budget: leaf retries 2 per operation.

## Checkpoint 2 - Stage A complete, candidate created
Done: DESIGN-REVISION.md 1-8 implemented; GA1-GA7 all green.
Evidence: evidence.md entries GA1-GA7; parity screenshots under goals/workbench-homepage-v2/evidence/.
Remaining: Stage B - discover deploy path, deploy candidate e2a145d1f5d6, GB1-GB3.
Next: discover canonical deploy path; verify CF auth.
Current blocker or wait state: none.
Last safe checkpoint: commit e2a145d1f5d69deddbecab2ef1961f99c8be2735.
Remaining budget: leaf retries 2 per operation.

## Checkpoint 1 - Stage A activated
Done: goal package committed; branch workbench-homepage-v2 created.
Evidence: git log revision-1 commit.
Remaining: implement DESIGN-REVISION.md 1-8 (tokens, layout, filmstrip, readiness, rail), then GA1-GA7.
Next: tokens.css well-stage vars + App layout shell.
Current blocker or wait state: none.
Last safe checkpoint: goal package commit.
Remaining budget: 25 Stage A turns.

## Checkpoint 0 - program compiled, Stage A not started

Done:
- Compiled goal program; DESIGN-REVISION.md approved as binding spec; prototypes approved.

Evidence:
- designs/workbench-redesign/DESIGN-REVISION.md; designs/herdr-kimi/workbench.html (approved asset).

Remaining:
- Stage A: implement DESIGN-REVISION.md sections 1-8; run GA1-GA7; record candidate sha.
- Stage B: discover deploy path; pre-authorized deploy; GB1-GB3 acceptance.

Next:
- Activate Stage A: add tokens, refactor layout, port filmstrip/readiness/rail per spec.

Current blocker or wait state: none.
Last safe checkpoint: repository main before Stage A edits.
Remaining budget: Stage A turn brake 25; leaf retries 2 per operation.

Last revision-2 candidate: git:5578a35353e45883e92c20f299c77dec7b3719b9 (GA1-GA6 + GA7v2 recorded 2026-09-01T12:58:55.711392+00:00).

Revision 2 deployment: https://b0bac968.icon-ai0.pages.dev -> production icon.namooca.com; closeout commit b21da63b374d (deployed artifact built from A2 gate run).

Post-completion patch (2026-09-01T13:41:07.020498+00:00): readiness strip compressed 250px -> 105px; deployed to production and live-verified (see evidence ledger). Goal remains COMPLETE.

## Checkpoint 6 - revision 3 opened: right inspector drawer
Done: three-way design review (lead + kimi + grok) adopted right-side collapsible inspector drawer; both prototype implementations verified (ga7v2-era v3 files).
Evidence: designs/herdr-kimi/workbench-v3.html, designs/herdr-grok/workbench-v3.html; kimi/grok agent transcripts.
Remaining: AWAITING user deploy authorization for revision-3 candidate (deploy requires confirmation per goal.md).
Next: on approval - deploy + GB1-GB3 live acceptance.
Current blocker or wait state: named wait AUTHORITY (deploy authorization).
(recorded 2026-09-01T14:38:45.236898+00:00 after gates: lint/tsc clean, Vitest 853/853, build+budget passed, a11y 15/15 + locale/appearance 18/18, visual screenshots r3-light/dark + collapsed captured)
Last safe checkpoint: 40a379d.
Remaining budget: 15 turns; leaf retries 2.
(recorded 2026-09-01T14:16:38.407917+00:00)

Revision-3 candidate: git:5336736f1e95e8021dcf5a1991c4b3065e8e9d08
