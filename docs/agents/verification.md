# Verification policy

Use the smallest verification tier that proves the claim being made.

1. **Focused**: establish a RED test at the public seam being changed, make it GREEN, then run affected tests plus targeted lint/typecheck. Complete one Standards review and one Spec review before closeout.
2. **Before hand-off**: run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` once when practical. CI (`PR verification`) is the canonical PR result.

Playwright auto-accepts `beforeunload` dialogs when no handler is registered, and a cancelled navigation makes `reload()` throw rather than hang, so a hanging `reload()` is not a `beforeunload` race.
