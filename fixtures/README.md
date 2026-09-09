# Platform fixture ownership

The files in this directory are the committed source of truth for platform rules and output
contracts. Runtime code never fetches platform documentation and never treats a browser cache as a
newer authority.

## Documents

- `platform-specs/` records official sources, applicability, diagnostic rules, and normalized
  platform geometry or appearance data.
- `artifact-contracts/` records the files, paths, dimensions, references, and conditions that a
  successful platform export must satisfy.
- `rendering/` records deterministic, platform-neutral renderer parameters whose hashes are stored
  in projects and Doctor reports.
- `source-examples/` contains the versioned, project-original SVG Sample registry, its exact bundled
  assets, and their CC0-1.0 notice. `sourceExampleCatalog` verifies registry, raw asset, normalized
  importer, and exact notice hashes before a Sample can become a project source.
- `source-text/` contains the fixed 12-font built-in text collection, exact static TTF files, each
  family's original OFL-1.1 text, a consolidated notice, the ASCII coverage contract, and the
  deterministic outline renderer contract. `sourceTextCatalog` verifies every local byte hash,
  font name metadata, and printable-ASCII cmap before parsing a font for compilation.
- `fixtureCatalog` in `src/platforms/fixtures/` is the only production interface for reading both
  document types.

The iOS modern appearance selectors remain `candidate-needs-xcode` until the committed candidate is
generated and built with the Xcode version named by the fixture. Structural JSON validation is not a
substitute for that evidence.

The macOS AppIcon documents define a formal, default-disabled Supported Target Slice. Explicit
macOS intent selects the formal fixture for the ten flattened multi-size AppIcon PNG slots,
`Contents.json`, and integration guidance with no Layered Icon Composer output. The separate
candidate fixture remains historical-only and is not the formal product delivery contract.

The Windows Win32 delivery documents define the formal, default-disabled Supported Target Slice.
Explicit Windows intent selects the formal fixture for the closed five-entry 32-bit
PNG-compressed ICO in ascending size order plus exact `resource.h`, `app.rc`, and integration
guidance files. MSIX and WinUI assets remain excluded. The official Windows toolchain consumed
this exact ICO contract with byte-identical resource binding (#125, run 33624271678) before the
target's promotion. The separate candidate fixture remains historical-only and is not the formal
product delivery contract.

## Updating a fixture

1. Recheck the dated official sources and update `checkedAt`, `documentVersion`, and applicability.
2. Change the platform spec and artifact contract in the same change when output behavior changes.
3. Run `npm run fixtures:hash`, which discovers every JSON document in `platform-specs/` and
   `artifact-contracts/`, and replace only the affected document's declared `fixtureHash`.
4. Run `npm run lint`, `npm run test`, `npm run build`, and the affected real toolchain test.
5. Record the toolchain version and evidence hash. Do not mark a candidate selector verified without
   the corresponding real build.

Hashes use SHA-256 over canonical JSON with recursively sorted object keys. The `fixtureHash` field
itself is excluded; `checkedAt` remains part of the hashed content.

Source Example asset hashes use the exact committed UTF-8 SVG bytes. Their `normalizedSha256` values
use the canonical output of the production path-only SVG importer. The application bundles them
through an explicit static import map; the notice is bundled and verified the same way. Dynamic paths
and remote sources are not permitted.

Built-in font assets are pinned to the Google Fonts commit recorded in
`source-text/font-registry.v1.json`. Update the static import map, registry, 12-entry collection,
original family license, and consolidated notice together. `npm run fixtures:hash` prints exact
font, license, and notice byte hashes in addition to the three canonical source-text fixture hashes.
Runtime code may use only bundled same-origin URLs; provenance URLs are audit metadata, not a
runtime fallback.
