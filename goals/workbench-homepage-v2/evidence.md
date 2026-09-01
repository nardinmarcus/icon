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
