# Issue #123 Phase A macOS toolchain harness

Phase A proves only that the existing governed-dormant macOS candidate is consumable by the installed official Xcode toolchain. It does not make macOS a Supported Target.

Run the focused contracts directly:

```sh
node --test tests/toolchains/macos/contracts.test.mjs tests/toolchains/macos/project.test.mjs tests/toolchains/macos/xcode-verifier.test.mjs
```

Before preparation, external authority freezes the source commit and source tree; after preparation, external authority freezes the canonical prepared receipt SHA-256, binding JSON, and all six normalized absolute tool paths before the native reservation.

Preparation requires an empty unique root matching `icon-issue123-phase-a.*` and calls the production candidate compiler and materializer in Chromium. Set the quoted variables only from the reread external authority:

```sh
node tests/toolchains/macos/prepare.mjs "$PHASE_A_ROOT" \
  --expected-source-commit "$EXPECTED_SOURCE_COMMIT" \
  --expected-source-tree "$EXPECTED_SOURCE_TREE"
```

The native command is intentionally separate. After preparation, persist and reread the frozen receipt digest, binding JSON, and tool paths in the tracker reservation; do not derive expected authority inline from the prepared root. Run exactly once with those quoted external values:

```sh
node tests/toolchains/macos/run-native.mjs "$PHASE_A_ROOT" \
  --timeout-ms 600000 \
  --expected-source-commit "$EXPECTED_SOURCE_COMMIT" \
  --expected-source-tree "$EXPECTED_SOURCE_TREE" \
  --expected-prepared-receipt-sha256 "$EXPECTED_PREPARED_RECEIPT_SHA256" \
  --expected-binding-json "$EXPECTED_BINDING_JSON" \
  --expected-developer-dir "$EXPECTED_DEVELOPER_DIR" \
  --expected-xcodebuild-path "$EXPECTED_XCODEBUILD_PATH" \
  --expected-actool-path "$EXPECTED_ACTOOL_PATH" \
  --expected-assetutil-path "$EXPECTED_ASSETUTIL_PATH" \
  --expected-swiftc-path "$EXPECTED_SWIFTC_PATH" \
  --expected-clang-path "$EXPECTED_CLANG_PATH"
```

The native attempt marker prevents reuse of the same root. Preserve the root for review and report it as `READY_TO_CLEAN`; do not commit or delete its candidate ZIP, injected project, DerivedData, app bundle, `Assets.car`, logs, or result bundle.

The frozen project consumers run in an isolated synchronous critical section. The parent runner changes its cwd to the verified frozen project object, verifies `lstatSync('.')` against the retained directory-handle identity, and gives each child an own frozen `{ cwd: undefined }` option so `spawnSync` inherits that object-bound cwd. Both callbacks must return synchronously (thenables are rejected), and the runner restores its original cwd in the same `finally` block before any asynchronous verification resumes. Do not run this harness concurrently with code that reads or changes the process cwd.
