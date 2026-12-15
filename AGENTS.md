## Agent skills

### Issue tracker

Issues and PRDs live in GitHub Issues for `nardinmarcus/icon`; use the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix` (each label string equals its role).

## Verification

Use the smallest check that proves the claim: a failing test at the public seam you change, make it pass, then affected tests plus `npm run lint` and `npm run typecheck`. Before handing off, run `npm test` and `npm run build` once; CI (`PR verification`) is the canonical result.
