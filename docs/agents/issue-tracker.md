# Issue tracker: GitHub

Issues and PRDs for this repo live as GitHub issues. Use the `gh` CLI for all operations.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`.
- **Read an issue**: `gh issue view <number> --comments`, filtering comments with `jq` and fetching labels.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments`.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply or remove labels**: `gh issue edit <number> --add-label "..."` or `--remove-label "..."`
- **Close**: `gh issue close <number> --comment "..."`

Infer the repository from `git remote -v`; `gh` does this automatically inside the checkout.

## Delivery limits

- Keep repository-wide active implementation work in progress at one issue. Read-only review and coordination do not count as implementation.
- Use at most five agent or machine-authored status comments per implementation issue. Reserve them for claim, a material blocker, the pull request, and the terminal receipt; put detailed logs in CI artifacts or PR checks.
- Human comments do not count toward the limit. Do not post comments merely to preserve an agent's internal state.
- Apply the verification tier defined in `verification.md`; an ordinary implementation issue must not create or reuse a release candidate or release evidence.

## Pull requests as a triage surface

**PRs as a request surface: no.**

When enabled later, external PRs run through the same labels and states as issues.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Run `gh issue view <number> --comments`.

## Wayfinding operations

Used by `/wayfinder`. The map is a single issue with child issues as tickets.

- **Map**: an issue labelled `wayfinder:map`, holding Notes, Decisions-so-far, and Fog.
- **Child ticket**: a linked GitHub sub-issue labelled `wayfinder:<type>`.
- **Blocking**: use GitHub's native issue dependencies; fall back to a `Blocked by:` line where unavailable.
- **Frontier query**: select the first open, unblocked, and unassigned child in map order.
- **Claim**: `gh issue edit <n> --add-assignee @me`.
- **Resolve**: comment with the answer, close the issue, then update the map's Decisions-so-far.
