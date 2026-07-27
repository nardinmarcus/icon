# Offline Source icon notices

This directory records the exact upstream identity and license split for the deterministic offline icon core.

## Material Symbols

- Package: `@material-symbols/svg-400@0.45.9`
- npm integrity: `sha512-zVe6N/1m+1dSW+Hh89pflVjQO46sRsxVgqVkQ+9Wbm8rOdtcIxZQhFKfMulS1B9a9p/b/QKP+w1Y/VqdVYuyWw==`
- npm tarball SHA-256: `3b75f35b170ae3e08587e006129a27a7b89540011d9d44392c05d6c49f21c3e9`
- Included inventory: 3895 identities, each with Filled, Outline, and Round artwork (11685 SVG assets).
- Verified upstream package closure: 23370 SVG files across outlined, rounded, and sharp styles, filled and unfilled.
- Artwork and documentation license: Apache-2.0. Exact package license evidence: `licenses/material-symbols-Apache-2.0.txt`, 11358 bytes, SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`.

The product exposes Filled as `outlined/*-fill.svg`, Outline as `outlined/*.svg`, and Round as `rounded/*.svg`. Rounded-filled and Sharp package variants are verified as part of the upstream relationship closure but are not exposed by this product contract.

## Twemoji

- Repository: `https://github.com/jdecked/twemoji`
- Tag/version: `v17.0.3` / `17.0.3`
- Exact commit: `b6b55fef1e8636b540a6d016a4729ca8cdf2e60b`
- Commit archive SHA-256: `705d79de1460e5e775f362f0d0f01fbe3ef8d65bf4648c490e4649704584f747`
- Included artwork closure: 4009 SVG files from `assets/svg`.
- Code license: MIT. Exact evidence: `licenses/twemoji-MIT.txt`, 1134 bytes, SHA-256 `5076b7ec0f98f95aa87a3103bebdcd3852acd88d61fbd99307b8d953024acb67`.
- Graphics license: CC-BY-4.0. Exact evidence: `licenses/twemoji-CC-BY-4.0.txt`, 18524 bytes, SHA-256 `8ae9438818c26e4873b91d8c6ad620526c011e27e125677f13031eda903f007c`.
- English names and search vocabulary: Unicode Emoji 17.0 Keyboard/Display Test Data, exact evidence `metadata/unicode-emoji-test-17.0.txt`, 669326 bytes, SHA-256 `1d8a944f88d7952f7ef7c5167fef3c67995bcae24543949710231b03a201acda`.
- Unicode name-data license: Unicode-3.0, exact evidence `licenses/unicode-data-Unicode-3.0.txt`, 1995 bytes, SHA-256 `e7a93b009565cfce55919a381437ac4db883e9da2126fa28b91d12732bc53d96`.
- Exact Unicode semantic-name coverage: 3953 assets. The remaining 56 Twemoji legacy assets retain their exact codepoint identity and an explicit legacy-sequence fallback instead of an invented Unicode name.

Twemoji code and Twemoji artwork have separate licenses. The shipped catalog contains the SVG artwork, not the Twemoji runtime code. Required artwork attribution remains recorded in the registry and export license material.
