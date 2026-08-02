# Third-party notices and license ledger

This private project does not grant a general public license. Explicitly identified assets may carry
their own license. This ledger records those assets and the direct runtime and development
dependencies introduced by the project. Exact resolved versions remain pinned in
`package-lock.json`. Every production build now generates `public/third-party-notices.txt` from the
locked installed package license files and versioned asset notices; `verify:public-release` checks
that the generated public inventory covers shipped runtime, Workbox, fonts, and source examples.

| Package | Use | License |
|---|---|---|
| react, react-dom | Runtime UI | MIT |
| zod | Runtime fixture validation | MIT |
| fflate | Runtime ZIP and DEFLATE encode/decode | MIT |
| opentype.js 2.0.0 | Built-in TTF parsing and glyph outline access | MIT |
| pathkit-wasm 1.0.0 | Skia PathOps filled-region bounds | BSD-3-Clause |
| unicode-segmenter 0.17.3 | Unicode 17 UAX #29 grapheme segmentation | MIT |
| vite-plugin-pwa 1.3.0 | Service Worker generation and prompt-style PWA registration | MIT |
| workbox-core, workbox-routing, workbox-cacheable-response, workbox-expiration, workbox-strategies, workbox-precaching, workbox-window 7.4.1 | Generated Service Worker and browser update runtime | MIT |
| idb 7.1.1 | IndexedDB helper embedded by Workbox expiration | ISC |
| vite, @vitejs/plugin-react | Build and development server | MIT |
| typescript | Static type checking | Apache-2.0 |
| eslint, @eslint/js | Lint engine and JavaScript rules | MIT |
| typescript-eslint | TypeScript lint rules | MIT |
| eslint-plugin-react-hooks, eslint-plugin-react-refresh | React lint rules | MIT |
| vitest, jsdom | Unit test runner and DOM environment | MIT |
| fast-xml-parser | Toolchain XML structural validation | MIT |
| @testing-library/react, @testing-library/jest-dom | UI test helpers | MIT |
| @axe-core/playwright 4.12.1 | Automated WCAG regression checks | MPL-2.0 |
| @playwright/test | Browser end-to-end tests | Apache-2.0 |
| selenium-webdriver 4.46.0 | Real Firefox and Safari WebDriver release matrix | Apache-2.0 |
| @types/node, @types/react, @types/react-dom | Type declarations | MIT |
| globals | Runtime global definitions for linting | MIT |

License values were checked against package registry metadata on 2026-08-02. Dependency updates must
update this ledger in the same change.

## Project-original Source Examples

Orbit, Spark, and Brackets are original SVG artwork by Icon project contributors. They are dedicated
under CC0-1.0 and do not require attribution. Their versioned identity, source hashes, and normalized
import hashes are recorded in `fixtures/source-examples/source-examples.v1.json`; the asset notice is
stored in `fixtures/source-examples/NOTICE.md` with its exact byte length and SHA-256 recorded in that
registry.

## Built-in fonts

The 12 bundled built-in fonts are redistributed under SIL Open Font License 1.1. Their exact source
commit, TTF byte length and SHA-256, copyright statement, Reserved Font Names, and original family
license byte length and SHA-256 are recorded in `fixtures/source-text/font-registry.v1.json`.
Unmodified original license files are stored under `fixtures/source-text/licenses/`; the consolidated
copyright and license notice is `fixtures/source-text/NOTICE.md`. These fonts may not be replaced by
system fonts, unverified cached copies, remote fallbacks, or unregistered variable-font artifacts.

## External verification toolchains

The Android fixture pins Gradle 9.5.0 and Android Gradle Plugin 9.3.0, both Apache-2.0. JDK 17 and the Android SDK are caller-provided verification tools and are not redistributed by this repository. Their installation and license acceptance remain outside the test runner.
