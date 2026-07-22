# iOS toolchain evidence

`preflight.mjs` validates the versioned fixture, closed artifact set, exact `Contents.json` selectors,
PNG structure/CRC/semantics, and minimum Xcode project wiring without claiming a native build. Its
delivery validator is shared with generated product input; the fixed fixture alone adds the project
and scheme checks plus an opaque-Any sample invariant.

`run.mjs` records the selected developer directory and requires the exact fixture baseline before running unsigned generic-device and simulator builds. Evidence is written below `.tmp/toolchains/ios/` and is intentionally excluded from Git.

After candidate-bound product materialization and structural preflight pass, the runner records verified
first-launch incompleteness, an older-than-required CoreSimulator, or a missing required destination as
`unavailable`, including the exact phase, Xcode/CoreSimulator/SDK versions, destination, exit code, and
native diagnostic. The Xcode 26.6 / iOS 26.5 path accepts the complete known device-build DVT envelope,
the exact device-build no-DVT missing-platform envelope, and the exact `show-build-settings` exit-64
no-DVT envelope with its temporary result bundle, full command identity, and both SDK probes. Malformed,
extended, cross-phase, or mixed variants fail closed. Unknown
errors and build, asset-catalog, inspection, schema, or product failures remain `failed`.

`npm run toolchain:ios:generated` is the candidate-optional development entry point. For the current release candidate, use `npm run release:native:ios`; the standard release wrapper verifies and binds the repository's current candidate before product ZIP generation, then verifies it after generation and after the native run. `-- --candidate-id sha256-…` and `ICON_RELEASE_CANDIDATE_ID=sha256-…` remain optional explicit bindings and must exactly match the current verified repository candidate. `run.mjs` independently verifies the bound candidate before and after Xcode work. Every `run.json`, including a missing-Xcode `unavailable` result, records `candidateId` and the exact input ZIP SHA-256. Candidate drift is an integrity failure and exit 1.

After both candidate-bound native release commands finish, run `npm run release:evidence:native`. It cross-validates the iOS run with its materialized input, structural preflight, selected environment, fixture/contract identity, closed artifact set, and ZIP hash. Every outcome persists the five validated control records; an authoritative pass additionally requires and copies the hashed device/simulator build logs, compiled `Assets.car`, `Info.plist`, assetutil output, and product inspection into persistent release evidence. An iOS `unavailable` record remains partial; only successful builds plus this complete compiled-product attachment set can promote the Xcode-owned requirement.

The generated iOS runners first build the production app and download a real MVP ZIP, then explicitly
verify the Doctor profile, committed fixture identity, and the conditionally closed Any-only, Dark-only,
Tinted-only, or Any/Dark/Tinted artifact set. The materialized appearance context is passed into the shared structural
preflight before replacing the disposable project's AppIcon set or probing Xcode. Product Any alpha
remains `xcode-validated`; enabled Dark must contain transparency and enabled Tinted must be grayscale.
