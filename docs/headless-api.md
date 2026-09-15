# Icon Headless Compile API

A local developer tool that exposes Icon's delivery capability to external tools (CI scripts, scaffolding tools, AI coding agents) through a CLI and a localhost-only HTTP service. Both drive the **exact same Delivery Compilation Attempt authority** as the Workbench: `openIconProject` → `createExportService().exportProject()` → atomic ZIP + Icon Doctor v7 report + final Delivery Manifest v1. No parallel export path exists; see issue #275.

## Positioning

- **Local-first custody**: the server binds `127.0.0.1` only and refuses any other host. Project material never leaves the machine, and no application backend is involved.
- **Single delivery authority**: produced artifacts come from the same compiler, manifest, and Doctor pipeline as the Workbench Download. The API adds no second compiler, manifest, or export picker.
- **Fail-closed governance**: Reserved/dormant targets cannot be enabled through the API; Doctor errors block delivery; Doctor warnings require explicit per-identity acknowledgment; read-only projects are rejected.

## Requirements

- Node >= 22.12 and the repository dependencies (`npm ci`).
- Chromium from Playwright (`npx playwright install chromium`) — the raster engine runs inside the app runtime (Canvas2D), so compilation executes in a dedicated headless page served by a private Vite dev server.

## CLI one-shot compile

```bash
# from an authored project document
node tools/icon-api/cli.mjs compile --project app.icon-project --out dist-icons

# or directly from a logo file (SVG / PNG / JPEG / WebP) — the API authors
# the project through the Workbench's own upload/import seams and returns it
node tools/icon-api/cli.mjs compile --source logo.svg --out dist-icons
# add --ack-warning <target>:<ruleId> (repeatable) to confirm Doctor warnings
```

`--project` and `--source` are mutually exclusive. With `--source`, the output directory also contains the authored `project.icon-project` (or `<name>.icon-project`) so callers keep a durable, re-compilable project document.

Exit codes: `0` delivered (`passed` or `passed-with-warnings`), `2` `warning-review-required`, `1` failed/rejected/usage.

Outputs written to `--out`:

| File | Content |
| --- | --- |
| `icons.zip` | The atomic delivery archive (entry set = final Manifest entries + `icon-doctor.json`) |
| `delivery-manifest.json` | Final Delivery Manifest (schema v1) |
| `icon-doctor.json` | Icon Doctor report (schema v7) |

## Local HTTP service

```bash
node tools/icon-api/cli.mjs serve --port 4620
```

All routes are loopback-only and JSON unless noted.

| Route | Description |
| --- | --- |
| `GET /healthz` | Liveness. |
| `POST /v1/compilations` | Body is exactly one of: `{"projectBase64": string}` or `{"sourceBase64": string, "filename": string}` (SVG/PNG/JPEG/WebP); both accept optional `"acknowledgedWarnings": [{"target","ruleId"}]`. → `202 {id, status:"queued"}` + `Location`. |
| `GET /v1/compilations/:id` | `{status, createdAt, warnings?, issues?, projectAvailable?, error?}` where status is `queued`, `running`, `passed`, `passed-with-warnings`, `warning-review-required`, `rejected`, or `failed`. |
| `GET /v1/compilations/:id/manifest` | Final Delivery Manifest v1 (`409` until finalized). |
| `GET /v1/compilations/:id/doctor` | Icon Doctor report v7 (`409` until finalized). |
| `GET /v1/compilations/:id/artifacts.zip` | Atomic ZIP (`409` until finalized). |
| `GET /v1/compilations/:id/project` | The authored `.icon-project` (`409` unless the job was source-shaped and finalized). |

Example:

```bash
# compile straight from a logo file
ID=$(curl -s -X POST http://127.0.0.1:4620/v1/compilations \
  -H 'content-type: application/json' \
  -d "{\"sourceBase64\": \"$(base64 -i logo.svg)\", \"filename\": \"logo.svg\"}" | jq -r .id)

curl -s http://127.0.0.1:4620/v1/compilations/$ID          # poll until terminal
curl -sO -J http://127.0.0.1:4620/v1/compilations/$ID/artifacts.zip
curl -sO -J http://127.0.0.1:4620/v1/compilations/$ID/project   # durable .icon-project
```

Requests are bounded: bodies up to 48 MiB, decoded projects up to 24 MiB. The server retains at most 16 jobs (oldest evicted, active jobs never evicted); treat job ids as short-lived handles and download artifacts promptly.

## Warning acknowledgment contract

Doctor warnings may only be crossed through explicit confirmation bound to the warning identity (`target` + `ruleId`) and, underneath, the compiler's `confirmationKey` (recipe/fixture hashes):

1. Default: warnings block finalization. The job ends `warning-review-required` with the pending `{target, ruleId}` identities and the Doctor issues captured so far (`/doctor` stays `409` because no report was finalized).
2. Retry with `acknowledgedWarnings` matching the pending set **exactly**. Missing or unmatched identities cancel the review.
3. A project with zero warnings rejects any supplied acknowledgments (`rejected`, code `warnings.unmatched-acknowledgment`) — blind pre-acking is not possible.

The exact-match matching logic lives in one shared module (`tools/icon-api/warning-contract.mjs`) used by the browser engine, the server, and the tests.

## Failure modes

| Outcome | Meaning | Artifacts |
| --- | --- | --- |
| `rejected` | Invalid or read-only `.icon-project`, schema mismatch, unmatched acknowledgments | none |
| `failed` | Compiler/Doctor failure or any internal error; error carries `code` + `message` | none |
| `warning-review-required` | Pending Doctor warnings await exact acknowledgment | none (`/doctor` 409) |
| `passed` / `passed-with-warnings` | Doctor-authorized delivery | ZIP + Manifest + Doctor |

## Input contract

Two mutually exclusive input shapes:

- **Project**: one self-contained `.icon-project` file (ZIP container embedding `project.json` + canonical Source assets), schema v11, opened editable. Compile scope equals the project's Enabled Targets; Manifest target closure is asserted before delivery.
- **Source** (`sourceBase64` + `filename`): a raw logo file routed by extension — `.svg` through the safe-SVG importer, `.png/.jpg/.jpeg/.webp` through the raster importer. The engine authors the project via `createDefaultProject` (origin `upload`, default recipe identical to a fresh Workbench upload) and `saveIconProject`, then compiles it through the same project path — the API only ever compiles a document that passes `openIconProject` validation. Unsupported extensions, undecodable/unsafe sources, and oversized files are `rejected` with the importers' own codes (e.g. `source.unsupported`, `svg.decoded-canvas-limit`, `raster.type-mismatch`).

## Verification

- Contract unit tests (fake engine): `node --test tests/ci/headless-api.server.test.mjs` — also runs in PR CI via `test:ci-contract`.
- Real-engine integration (Vite + Chromium, delivery-closure assertions + CLI end-to-end): `npm run test:headless-api` (run locally; not part of PR CI per the Tier 1 verification policy in `docs/agents/verification.md`).

## Non-goals

Recipe/target overrides via the API (author in the Workbench, or compile the returned project after editing there), hosted/cloud API (violates local-first custody), MCP facade, npm SDK packaging, Node-native rasterizer (pixel-identity risk against pinned fixtures), new targets, CI workflow changes.
