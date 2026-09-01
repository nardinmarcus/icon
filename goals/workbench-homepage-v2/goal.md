# Goal Program: Workbench Homepage Redesign v2 — implement, verify, deploy

goal_id: workbench-homepage-v2
goal_revision: 3
contract_status: armed
supersedes: 2
candidate_id: exact final commit sha (a full 40-hex git sha recorded at the Stage A verification gate) on the integration branch

Stages:
- Stage A - Build candidate: implement designs/workbench-redesign/DESIGN-REVISION.md sections 1-8 in the web app (src/App.tsx, src/App.module.css, src/styles/tokens.css, directly related components, tests, and i18n strings), then run the Stage A gates and commit the candidate.
- Stage B - Deploy once and accept: deploy the exact Stage A candidate to the production Web Technical Preview site through the canonical deploy path discovered from repository CI and Cloudflare configuration, then run the post-deploy acceptance gates on the live URL.

Outcome: the production Icon Web Technical Preview homepage presents the approved Platform Ledger v2 redesign defined by designs/workbench-redesign/DESIGN-REVISION.md - two-column layout, bright preview stage with primary specimen and size ladder, single-row scenario filmstrip with platform toggle chips, pinned readiness strip - with repository-tier verification green and post-deploy acceptance passing on the live URL.

Canonical sources: designs/workbench-redesign/DESIGN-REVISION.md (binding specification); DESIGN.md (all unchanged Platform Ledger rules bind); CONTEXT.md (product language and claim limits); src/styles/tokens.css (tokens); docs/agents/verification.md (verification tier policy); AGENTS.md (worktree and release rules); approved visual targets: designs/herdr-kimi/workbench.html and designs/workbench-redesign/Workbench Redesign.html. Conflict precedence: DESIGN-REVISION.md, then DESIGN.md, then the prototypes.

Invariants:
- No Public MVP release claims; no Public MVP Release Qualification scripts (release:candidate*, release:evidence*, release:browser*, release:native*, verify:mvp-evidence) may run or be mutated.
- Platform Ledger visual rules hold: cyan only for selection/focus/links, ink owns the Download action, hairline structure, bilingual EN/中文 parity, light/dark parity, filmstrip selection stays inspection-only, platform chip toggles update Preview, Icon Doctor, and Download scope atomically.
- Accessibility holds: radiogroup/switch/tablist roles, visible focus, 44px touch floor below 1024px.
- The existing Vitest suite stays green; expected work is the full discovered suite executed with the passing count recorded as N/N.

Boundaries: in scope - src/App.tsx, src/App.module.css, src/styles/tokens.css, directly related src components, tests, and i18n strings, plus the repository deploy path; out of scope - native toolchains, release qualification scripts, other pages (integration.html and public document pages), backend services, dependency upgrades, and any schema migration.

Authority: allowed - edit the in-scope files, run npm run lint, npx tsc -b, npm test, npm run build, npm run verify:build-budget, targeted Playwright specs, and git commits. Approval required for - any production deploy beyond the single pre-authorized Stage B deploy of the exact final candidate bound to goal_revision 1 (that one deploy is pre-authorized by the user; every further deploy requires fresh explicit approval), adding dependencies, touching out-of-scope files, or running any Public MVP Release Qualification script.

Completion evidence:
- GA1 npm run lint exits 0 with 0 errors; expected work: the full configured ESLint run discovered and executed.
- GA2 npx tsc -b exits 0; expected work: a clean typecheck of the whole project.
- GA3 npm test exits 0; expected work: the full discovered Vitest suite executed with the passing count recorded as N/N.
- GA4 npm run build exits 0 and produces dist; GA5 npm run verify:build-budget exits 0.
- GA6 affected Playwright specs (homepage smoke and accessibility spec) pass in Chromium; expected work: those specs discovered and executed, verdicts recorded.
- GA7 visual parity: screenshots of the implemented homepage (light and dark, EN and 中文) match the approved prototype structure per the DESIGN-REVISION.md section 2-5 checklist, stored under goals/workbench-homepage-v2/evidence/.
- Candidate gate: the Stage A gates run on the exact final candidate commit; its full 40-hex sha is recorded in state.md and evidence.md.
- GB1 the canonical deploy command exits 0 for that exact candidate; GB2 the production URL returns HTTP 200 and serves the new homepage (a structural marker from the redesign appears in the served HTML); GB3 live screenshots (light and dark) match the approved prototype structure; each post-deploy evidence item records the deployed URL and the candidate sha.

Progress: state.md holds the current checkpoint (Done / Evidence / Next steps) updated at least after every gate; partial progress is never completion. evidence.md is the append-only ledger binding criterion, goal_revision, candidate, producer, execution proof, oracle, timestamp, and verdict.

Execution: retry only the failing leaf operation after changed state, new evidence, or backoff; maximum 2 attempts per leaf operation; when the same failure repeats twice without a meaningful delta, stop NON_PASS. Turn brake: if Stage A exceeds 25 execution turns without a new checkpoint, stop NON_PASS.

Recovery: all edits replay from git; checkpoints are commits or recorded gate results; the deploy is idempotent for the same candidate (redeploying the identical sha is safe); a fresh session resumes from goal.md revision 1, state.md, and the evidence ledger only.

Complete only when: every declared gate (GA1 through GA7, the candidate gate, GB1 through GB3) passes on the exact final candidate bound to goal_revision 1, the deployed production URL serves that candidate's homepage, and the evidence ledger records fresh results for each gate produced after the candidate's final change.

Stop NON_PASS when: any declared gate fails after the retry brake; an evidence item is judged stale, interrupted, ambiguous, zero-work, or candidate-mismatched under the evidence ledger rules; the deploy cannot be authenticated within its retry budget; or the turn brake is spent. A spent brake is never completion.

Pause when: authentication for Cloudflare or wrangler has not been established at Stage B (named wait CF_AUTH); the production URL has not become reachable for acceptance (named wait DEPLOY_PROPAGATION); a declared approval has not been recorded (named wait AUTHORITY).

Amendment record: revision 3 supersedes 2 (reason: three-way design review - lead + kimi + grok - adopted a right-side collapsible inspector drawer replacing the bottom readiness strip; details expand inside the drawer and never squeeze the stage). Evidence carry-forward: GA1-GA6 gates re-run on the revision-3 candidate; revision-2 GB gates invalidated (new deploy requires the standing user authorization pattern - confirm before deploy). Revision 2 superseded 1 for visual fidelity (GA1-GA6 carried then; now re-carried). Material changes require a successor revision; this armed revision is read-only; material changes require a successor revision (goal_revision: 2, supersedes: 1) with an amendment reason and explicit carry-forward or invalidation of evidence and approvals; never weaken criteria to fit the implementation.

Freshness: every evidence item is produced on the exact final candidate after its last change; any result produced earlier than the candidate's final change is stale and is re-run before it may support a gate.
