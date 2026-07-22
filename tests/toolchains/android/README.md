# Android authoritative toolchain evidence

`verify-structure.mjs` checks the fixed MVP fixture by default. It also accepts an artifact directory and explicit `slice1` or `mvp` profile, then verifies the exact closed file set, PNG/XML structure, mixed VectorDrawable/raster references, the non-empty Launcher harness, and pinned project wiring. Its `structural-preflight-passed` result does not claim an Android build, raster match, install, or Launcher launch.

`run.mjs` has two explicit evidence stages:

1. JDK 17 + AGP 9.3.0 + Gradle 9.5.0 compile the disposable project against Android API `37.0`; Build Tools 36.0.0 AAPT2 then inspects the resource table, merged manifest, and APK.
2. `runtime.mjs` requires the SDK's `adb` and `emulator` binaries, one online Android API 37.0 emulator, and a candidate-bound canonical RGBA sidecar. It installs the APK and launches its real `MAIN`/`LAUNCHER` Activity. That Activity explicitly presents `R.mipmap.ic_launcher`, `R.mipmap.ic_launcher_round`, and `AdaptiveIconDrawable.getMonochrome()` with a fixed `#FF6750A4` tint; UIAutomator markers, internal resource-class metadata, screenshot, dumpsys, and logcat make all three surfaces auditable. The same Activity renders background, foreground, and monochrome resources through Android `Drawable.draw(Canvas)` / Skia into deterministic 108×108 RGBA and PNG files.

Overall `status: passed` is written only when all three Android rasters exactly match the sidecar (`maxChannelDelta: 0`, `differingPixels: 0`) and the MAIN/LAUNCHER Activity resource evidence passes. This proves framework-rendered normal, round, and themed-monochrome resources inside the harness Activity; it does not claim an OEM launcher's grid mask, animation, crop, or icon-cache behavior. A successful Gradle/AAPT2 stage followed by a missing `adb`, emulator, connected API 37.0 AVD, or sidecar is overall `status: unavailable`, with the successful build retained under `run.json.build`; it is never reported as a visual pass.

## Required caller environment

- `JAVA_HOME`: JDK 17.
- `ANDROID_HOME` (and, when set, matching `ANDROID_SDK_ROOT`): contains `platforms/android-37.0/android.jar`, `build-tools/36.0.0/aapt2`, `platform-tools/adb`, and `emulator/emulator`.
- One boot-complete emulator whose `ro.build.version.sdk_full` is `37.0`. When multiple emulators are online, set `ICON_ANDROID_SERIAL=emulator-N`.
- `ICON_EXPORT_ZIP`: the exact product candidate consumed by the materializer.
- `ICON_RELEASE_CANDIDATE_ID`: optional explicit binding for development or release runs. When omitted, the standard release entry point verifies and binds the repository's current candidate; when supplied, it must identify that exact verified candidate.
- `ICON_ANDROID_CANONICAL_SIDECAR`: a real directory containing only `manifest.json`, `background.rgba`, `foreground.rgba`, and `monochrome.rgba`.
- `ICON_ANDROID_GRADLE_PROXY`: optional, explicit credential-free `http://host:port` proxy for Gradle dependency resolution. The runner maps it to both HTTP and HTTPS JVM proxy properties only for the evidence-local Gradle processes. Credentials, unsupported schemes, malformed hosts/ports, paths, queries, and fragments fail before materialization/build. Structured proxy URL, authority, and JVM property representations are removed from persisted Gradle logs without rewriting unrelated bare host/port text; proxy configuration is never added to command, environment, run, manifest, or promoted evidence records.

The runner does not install SDKs, accept licenses, create/start/stop an AVD, or select a physical device. This keeps device ownership explicit and makes a missing/ambiguous runtime `unavailable` rather than silently choosing a target.

## Canonical sidecar

For the default path-only candidate, generate the sidecar after the final ZIP exists:

```sh
node tests/toolchains/android/generate-canonical-sidecar.mjs \
  .tmp/toolchains/generated/path-only.zip \
  .tmp/toolchains/generated/path-only.android-canonical-rgba \
  default
```

The helper runs an isolated Vite/Chromium reference entry that imports `tests/e2e/fixtures/path-only.svg`, creates the same default project, resolves the Android delivery plan, and calls the production `createRenderPlan` + `renderPlanPixels` path separately for background, foreground, and monochrome. The manifest fixes each layer at 108×108 RGBA; records source/platform fixture identity, Chromium version, DPR 1, sRGB, and hashes; requires all three layers to remain vector-eligible; and binds the sidecar to the final candidate ZIP SHA-256. The runtime rejects extra files, symlinks, traversal filenames, mismatched byte lengths/hashes, and a sidecar for another ZIP.

`npm run toolchain:android:generated` remains the development product entry point: it builds the current application, downloads the real ZIP, declares the expected `mvp` delivery profile, and materializes the Android target before invoking this runner. The materializer rejects fixture drift and any missing/extra product artifact. `slice1` is retained only for committed structural regression fixtures and cannot produce authoritative MVP runtime evidence.

For the current release candidate, use `npm run release:native:android`. The standard entry point verifies the repository's current candidate before export, binds its exact ID into the generated/native run, verifies it again after product ZIP generation and after the native run, and passes it into this runner for an independent preflight/postflight. `-- --candidate-id sha256-…` and `ICON_RELEASE_CANDIDATE_ID=sha256-…` remain optional explicit bindings; either must exactly match the current verified repository candidate. `run.json` records `candidateId` and the input ZIP SHA-256 even when the JDK, SDK, or AVD makes the outcome `unavailable`; candidate drift is always `failed`, never `unavailable`.

After both candidate-bound native release commands finish, run `npm run release:evidence:native`. The recorder validates this runtime output against the materialization, structural, environment, fixture, contract, and ZIP facts. Every outcome persists the five validated control records; an authoritative pass additionally requires and copies the hashed APK, build/AAPT2 logs, runtime manifest, Launcher screenshot, and all declared framework-raster artifacts into persistent release evidence. An Android `unavailable` record remains partial; only an overall Android `passed` result with this complete attachment set can promote Android-owned requirements.

## Evidence

`.tmp/toolchains/android/run.json` is the overall verdict. Build/AAPT2 files remain at the evidence root. Runtime-specific evidence includes `runtime.json`, `runtime-commands.json`, `emulator-properties.json`, install/package/Activity outputs, `launcher-window.xml`, `launcher-resources.json`, `launcher-screenshot.png`, three `render-*.rgba` / `render-*.png` pairs, and `raster-comparison.json`. `runtime-artifact-manifest.json` hashes the runtime evidence files, while the copied sidecar manifest hashes its canonical RGBA inputs.

The SDK-independent state machine and trust boundaries run with:

```sh
node --test tests/toolchains/android/runtime-evidence.test.mjs
node tests/toolchains/android/verify-structure.mjs
```
