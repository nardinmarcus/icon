# Edge/Tart Qualification Infrastructure Chain

This project does not maintain the Tart-VM-based Edge browser qualification
infrastructure chain (issues #39, #40, #41, #42, #52, #61, closed 2026-09-02).

## Why this is out of scope

The chain was built to qualify sequential Edge versions inside disposable Tart
VMs for release evidence. Two decisions made it obsolete:

1. **ADR-0001 (two-lane delivery, `306616d`)** separates product delivery from
   public release qualification. Any future Public MVP qualification must start
   from the *then-current clean product source* and cannot reuse historical
   candidate evidence — which makes the chain's preserved worktrees, terminal
   VMs, and quarantined diffs permanently non-reusable regardless of their
   state.
2. **The trigger evaporated.** The chain existed because Edge 150→149
   sequential rows failed via AppleSystemPolicy inside Tart guests. Post-park,
   the host route passed both exact Edge rows 38/38, single worker, zero
   retries (Slice 5O ledger, `tasks/todo.md`) — without the proposed
   registration fix, which never merged.

The byproducts (`scripts/edge-tart-*.mjs`, `scripts/tart-ssh-control.mjs`,
`scripts/open-ssh-control-diagnostic.mjs`, `scripts/cli-error.mjs`, the Ventura
installer acquisition and physical-macOS authority scripts, and their tests)
were deleted in #297 when Public MVP Release Qualification was frozen. Recover
them from git history if ever needed.

If a future qualification route re-selects macOS Edge real-browser rows,
environment selection is re-triaged fresh. The assessed options (self-built
pinned Tart base image; dedicated physical Mac; GitHub-hosted macos-* runners —
which cannot run Tart, no nested virtualization) are recorded in the 2026-09-02
decision brief. The pre-existing-Edge-registrations anomaly in the pinned
`macos-sequoia-vanilla` base was never explained; it has no product impact and
the host route demonstrably works without resolving it.

## Prior requests

- #39: "Authorize each exact Edge row immediately before its version probe"
- #40: "Establish deterministic macOS authority for Edge nested helper bundles"
- #41: "Validate sequential Edge authority in a clean disposable macOS VM"
- #42: "Define a fail-closed transport contract for signed Edge apps into Tart guests"
- #52: "Diagnose pre-existing Edge LaunchServices registrations in the pinned Sequoia Tart base"
- #61: "Prove ownership of zero-output fast-exit Tart lifecycle commands"
