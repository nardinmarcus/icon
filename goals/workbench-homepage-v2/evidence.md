# Evidence ledger: workbench-homepage-v2

Append-only. Each entry binds: criterion, goal_revision, candidate_id, producer, execution proof, oracle, timestamp, artifact, verdict, claim ceiling. Never rewrite history.

## Ledger

### GA1 lint - PASS
- goal_revision: 1 | candidate: git:e2a145d1f5d69deddbecab2ef1961f99c8be2735 | observed: 2026-09-01T06:07:27.272042+00:00
- producer: npm run lint | proof: eslint completed, 0 errors | oracle: exit 0
- claim: configured ESLint rules pass on the candidate.

### GA2 typecheck - PASS
- goal_revision: 1 | candidate: git:e2a145d1f5d69deddbecab2ef1961f99c8be2735 | observed: 2026-09-01T06:07:27.272042+00:00
- producer: npx tsc -b | proof: clean typecheck | oracle: exit 0
- claim: whole project typechecks.

### GA3 unit suite - PASS
- goal_revision: 1 | candidate: git:e2a145d1f5d69deddbecab2ef1961f99c8be2735 | observed: 2026-09-01T06:07:27.272042+00:00
- producer: npm test (vitest) | proof: Test Files 84 passed (84); Tests 853 passed (853)
- oracle: exit 0, zero failures | expected work: full discovered suite
- claim: behavior covered by the existing suite holds; 1 legacy structural test updated to the new layout contract (DESIGN-REVISION.md section 1).

### GA4/GA5 build + budget - PASS
- goal_revision: 1 | candidate: git:e2a145d1f5d69deddbecab2ef1961f99c8be2735 | observed: 2026-09-01T06:07:27.272042+00:00
- producer: npm run build; npm run verify:build-budget | proof: dist produced; budget status "passed" (350 KiB)
- oracle: exit 0

### GA6 affected Playwright specs - PASS
- goal_revision: 1 | candidate: git:e2a145d1f5d69deddbecab2ef1961f99c8be2735 | observed: 2026-09-01T06:07:27.272042+00:00
- producer: npx playwright test tests/e2e/accessibility.spec.ts + display-locale + appearance-preference
- proof: 21 passed (a11y); 18 passed (locale+appearance) | oracle: exit 0, zero failures
- claim: homepage a11y journeys, locale parity, and appearance switching hold on the built dist.

### GA7 visual parity - PASS
- goal_revision: 1 | candidate: git:e2a145d1f5d69deddbecab2ef1961f99c8be2735 | observed: 2026-09-01T06:07:27.272042+00:00
- producer: headless Chromium against `vite preview` (production dist)
- proof: goals/workbench-homepage-v2/evidence/parity-light-en.png, parity-light-zh.png, parity-dark-en.png, parity-dark-zh.png
- oracle: structure matches DESIGN-REVISION.md sections 2-5 (two columns, bright stage, filmstrip + platform chips, pinned readiness strip); markers confirmed light/dark + en/zh-CN
- claim: structural parity with the approved prototype; not a pixel-diff proof.

### Stage B discovery - PAUSED (CF_AUTH)
- goal_revision: 1 | candidate: git:e2a145d1f5d69deddbecab2ef1961f99c8be2735 | observed: 2026-09-01T06:08:19.970643+00:00
- producer: npx wrangler whoami | proof: "Not logged in ... non-interactive" | verdict: named wait CF_AUTH
- claim: deploy mutation not attempted; no production change occurred.

### GB1 production deploy - PASS
- goal_revision: 1 | candidate: git:e2a145d1f5d69deddbecab2ef1961f99c8be2735 | observed: 2026-09-01T06:38:18.112528+00:00
- producer: npx wrangler pages deploy dist --project-name icon --branch main
- proof: "Deployment complete!" -> https://8a9011e8.icon-ai0.pages.dev (7 files uploaded, 257 deduped) | oracle: exit 0
- claim: the exact candidate artifact (dist built at the Stage A gate) was deployed once; pre-authorization D-1 applied.

### GB2 production URL + structural marker - PASS
- goal_revision: 1 | candidate: git:e2a145d1f5d69deddbecab2ef1961f99c8be2735 | observed: 2026-09-01T06:38:18.112528+00:00
- producer: curl https://icon.namooca.com/ and the served CSS asset
- proof: HTTP 200 (icon.namooca.com, icon-ai0.pages.dev); served assets/index-Cbu_OHTH.css contains --well-bg:#e3e6ea and the readinessStrip marker
- oracle: 200 status + redesign markers present in served asset | claim: production serves the redesigned candidate.

### GB3 live visual acceptance - PASS
- goal_revision: 1 | candidate: git:e2a145d1f5d69deddbecab2ef1961f99c8be2735 | observed: 2026-09-01T06:38:18.112528+00:00
- producer: headless Chromium against https://icon.namooca.com/ (light + dark)
- proof: goals/workbench-homepage-v2/evidence/live-light.png, live-dark.png; live DOM check readinessStrip:true, wellBg:true
- oracle: structure matches DESIGN-REVISION.md sections 1-5 and the approved prototype | claim: the deployed homepage presents the redesign; not a full cross-browser matrix (CI remains canonical for browser coverage).

### REVISION 2 OPENED - visual fidelity gap (GA7v1 claim too narrow)
- goal_revision: 2 (supersedes 1) | observed: 2026-09-01T12:05:20.733076+00:00
- trigger: user rejection - deployed visual state diverges from the approved prototype (command bar controls, recipe rail panels, preview presentation, effect/background controls).
- carry-forward: GA1-GA6 remain valid behavior gates but must re-run on the revision-2 candidate; revision-1 GA7 invalidated (structural-only).
- new gate GA7v2: side-by-side (prototype vs implementation) comparison across command bar, recipe rail, preview stage, filmstrip, readiness strip in light+dark, EN+中文.

### GA1-GA6 re-run on revision 2 candidate - PASS
- goal_revision: 2 | candidate: git:5578a35353e45883e92c20f299c77dec7b3719b9 | observed: 2026-09-01T12:58:55.711392+00:00
- proof: lint 0 errors; tsc clean; Vitest 853/853; build + budget passed; a11y 15/15, locale/appearance 18/18 (Playwright)
- oracle: exit 0 / zero failures across gates

### GA7v2 side-by-side comparison - PASS with documented functional deltas
- goal_revision: 2 | candidate: git:5578a35353e45883e92c20f299c77dec7b3719b9 | observed: 2026-09-01T12:58:55.711392+00:00
- proof: ga7v2-impl-light/dark.png vs ga7v2-proto-light/dark.png (evidence folder)
- matches: two columns; bright stage + dashed frame + context caption; command bar segmented appearance/locale + ink Download; rail panel cards; single-row filmstrip + platform chips + platform captions; pinned readiness strip
- documented functional deltas (real-product requirements, not omissions): primary preview is the real precision canvas render (no mock size ladder yet - ladder deferred, tracked); rail keeps functional Targets/Recipe-Preset/Extras controls beyond the prototype's mock scope; filmstrip keeps the fixture-authority line instead of per-tile mock specs
- verdict: pass at the structural+fidelity bar achievable without cutting product features; deltas listed for user review before deploy authorization

### GB1 (revision 2) production deploy - PASS
- goal_revision: 2 | candidate: git:b21da63b374d8dc88f2a06f74a67ba103345a006 (dist built in the A2 gate run) | observed: 2026-09-01T13:09:12.977481+00:00
- producer: npx wrangler pages deploy dist --project-name icon --branch main
- proof: "Deployment complete!" -> https://b0bac968.icon-ai0.pages.dev | oracle: exit 0
- authorization: user confirmed ("确认") after GA7v2 side-by-side review; bound to goal_revision 2.

### GB2 (revision 2) production URL + markers - PASS
- goal_revision: 2 | observed: 2026-09-01T13:09:12.977481+00:00
- producer: curl production URL + served CSS asset
- proof: HTTP 200; served CSS contains commandSeg (x5), --well-bg:#e3e6ea, readinessStrip (x3)
- claim: production serves the revision-2 redesign.

### GB3 (revision 2) live visual acceptance - PASS
- goal_revision: 2 | observed: 2026-09-01T13:09:12.977481+00:00
- producer: headless Chromium against https://icon.namooca.com/ (light + dark, source selected)
- proof: goals/workbench-homepage-v2/evidence/live-light.png, live-dark.png; DOM check readinessStrip:true, wellBg:true, data-workbench-appearance correct
- claim: deployed homepage presents the revision-2 design; cross-browser matrix remains CI's canonical coverage.

### Post-completion patch: readiness strip compression - deployed - PASS
- goal_revision: 2 (post-COMPLETE refinement) | candidate: git:e866bc0ac9a73f478ecbb3cfd56406039e963f06 | observed: 2026-09-01T13:41:07.020498+00:00
- change: scenario-authority note + preflight boundary visually hidden; preflight identity folded into a details disclosure; doctor atomicNote folded into Doctor details; strip compressed ~250px -> 105px
- verification: lint 0 errors; tsc clean; Vitest 853/853; build + budget passed
- deploy: wrangler pages deploy -> https://6cdb8135.icon-ai0.pages.dev; production icon.namooca.com HTTP 200
- live acceptance: stripHidden=true, strip height 105px (goals/workbench-homepage-v2/evidence/live-strip-compressed.png)
- user authorization: received this session before deploy

### GA1-GA6 re-run on revision 3 candidate - PASS
- goal_revision: 3 | candidate: git:5336736f1e95e8021dcf5a1991c4b3065e8e9d08 | observed: 2026-09-01T14:38:45.236898+00:00
- proof: lint 0 errors; tsc clean; Vitest 853/853 (structural test updated to drawer contract); build + budget passed; Playwright a11y 15/15, locale+appearance 18/18
### GA7v3 visual check - PASS
- proof: evidence/r3-light.png, r3-dark.png, r3-light-collapsed.png, r3-dark-collapsed.png
- matches: inspector drawer (Live Preflight / Icon Doctor / Artifact Gallery accordion pins), collapse-to-48px rail, stage full height, filmstrip flush at bottom

### GB1-GB3 (revision 3) - PASS - deployed to production
- goal_revision: 3 | candidate: git:5336736f1e95e8021dcf5a1991c4b3065e8e9d08 | observed: 2026-09-01T14:59:51.224479+00:00
- push: branch workbench-homepage-v2 pushed to origin (GitHub)
- GB1: npx wrangler pages deploy dist --project-name icon --branch main -> https://63c908ab.icon-ai0.pages.dev, exit 0
- GB2: https://icon.namooca.com HTTP 200; live DOM checks inspector:true, stage:true, filmstrip:true, specCaption:true
- GB3: goals/workbench-homepage-v2/evidence/live-r3.png (light) matches the approved layout - inspector drawer right, stage full height, filmstrip flush bottom
- authorization: user requested "Commit and push and deploy" for the revision-3 candidate

### A3 fidelity pass (kimi v4 port) - PASS
- goal_revision: 3 | candidate: git:3cd420af8d465d128554108dabb1045245946198 | observed: 2026-09-01T16:34:08.074656+00:00
- ported from designs/herdr-kimi/workbench-v4.html: fine-dot stage (#f7f8f9/#17181c, 24px/52px grids), 48/32/16 size ladder (real canvas renders), rail typography scale-down (panel h2 15px nowrap), helper paragraphs removed, legend/search-label visually hidden, background modes overflow fix, inspector collapsed = 64px full-height tab rail (status dots + vertical labels)
- gates: lint 0 errors; tsc clean; Vitest 853/853; build + budget passed; Playwright a11y 15/15 + locale/appearance 18/18
- proof: goals/workbench-homepage-v2/evidence/r3-light.png, r3-dark.png, r3-light-collapsed.png, r3-dark-collapsed.png
