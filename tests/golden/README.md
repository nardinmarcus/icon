# Canonical rendering gate

`npm run test:golden` is the only exact-pixel gate. It intentionally fails unless the current
macOS build, architecture, Playwright version, bundled Chromium build, viewport, DPR, light color
scheme, and sRGB canvas match `canonical-render.v1.json`.

The gate imports the committed path-only SVG, waits for the composed preview, and proves that the
preview RGBA bytes and `web/icon-512.png` are identical at zero channel tolerance. It also checks
every deterministic non-report artifact hash. Other browser suites keep structural, geometry, and
key-pixel assertions; they do not update this baseline.

Do not regenerate the manifest automatically. Change it only after an intentional rendering or
environment-baseline review, with fixture hashes, cross-browser tests, and native toolchain evidence
rechecked. Android VectorDrawable reference rasterization remains owned by the Android toolchain and
is not interpreted by this test.
