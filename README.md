# Icon

[English](README.md) | [简体中文](README.zh-CN.md)

![Calibrated icon preview with platform mask, safe zone, and Icon Doctor](assets/readme/hero.svg)

**Compile one image, catalog icon, or short text source into validated Android, iOS, Web, and opt-in macOS AppIcon and Windows Win32 packages, with governed platform masks and safe zones, entirely in the browser.**

Status: **Web technical preview / limited release** (`v0.1.0`, private package). Not a public MVP claim.

## Current scope

[PLAN.md](PLAN.md) carries the complete implementation ledger; the full [GitHub Issues tracker](https://github.com/nardinmarcus/icon/issues) carries live work status. [#100](https://github.com/nardinmarcus/icon/issues/100) governs its product program and child tickets only, not independent maintenance, delivery, or qualification work.

- **Supported now:** Android, iOS, Web, and opt-in macOS plus Windows Win32. New projects enable Android, iOS, and Web by default; enable macOS explicitly for the formal AppIcon Asset Catalog, or Windows Win32 explicitly for the formal ICO and Win32 resource integration validated by the official Windows toolchain.
- **Delivered Workbench additions:** Live Preflight, Pasted SVG, an Artifact Gallery covering every Enabled Target, by-value Recipe Presets, Unicode Text with Registered Fonts (including CJK), and a bilingual Extras Bundle (PNG, WebP, and canonical SVG with explicit Cancel/focus and an enforced maximum-request performance contract). The #100 capability tickets #109 and #116–#126 are closed.
- **Not complete:** real supported-device Project Share evidence ([#114](https://github.com/nardinmarcus/icon/issues/114)), the first-time-user study ([#6](https://github.com/nardinmarcus/icon/issues/6)), and Public MVP Release Qualification (frozen, #297).
- **Delivery status:** the Web Technical Preview at [icon.namooca.com](https://icon.namooca.com) is deployed from `main` to Cloudflare Pages (project `icon`, production branch `main`); each production deployment records its source commit. This is not Public MVP Release Qualification. [#157](https://github.com/nardinmarcus/icon/issues/157) established the traceable delivery lane.

## Quick start

Requires **Node.js >= 22.12** (see `package.json` `engines`).

```bash
npm install
npm run dev
```

Open the URL Vite prints (typically `http://localhost:5173`).

> [!NOTE]
> **Local boundary:** source art, project contents, rendered icons, and diagnostic reports stay in the browser. The workbench does not upload them to an application backend. See [Privacy](public/privacy.html).

## What it does

Icon is a developer-facing **app icon compiler and validator**, not a general logo designer.

You bring an existing mark (catalog icon, image, safe SVG, or short ASCII text), tune a shared recipe, inspect governed Android / iOS / Web scenarios and compiled artifacts, resolve **Icon Doctor** issues, review the immutable delivery manifest, then download one atomic ZIP for every enabled target with integration notes and a validation report.

## Features

- **Sources:** governed offline and open-source icon catalogs plus Iconify discovery; local PNG / JPEG / static WebP / safe SVG choose, drop, and clipboard intake; pasted raw SVG text through the same safe-SVG contract; short ASCII text with 12 built-in licensed fonts; labeled samples
- **Targets:** Supported Android (adaptive, legacy, monochrome / themed, Play Store 512), iOS AppIcon catalog (Any, optional Dark / Tinted), Web (favicon, touch, regular + maskable PWA icons, manifest fragment), explicitly enabled macOS AppIcon Asset Catalog (ten flattened PNG slots, `Contents.json`, integration README), and explicitly enabled Windows Win32 delivery (closed five-frame ICO, `resource.h`, `app.rc`, integration README)
- **Calibrated preview:** platform masks, safe-zone guides, Home Screen / Canvas scenes, desktop A/B Compare, and a read-only Layers summary
- **Scenario Gallery:** governed Android, iOS, and Web Preview Contexts, explicitly separate from compiled proof
- **Artifact inspection:** Manifest-backed Download Review plus an active-target Artifact Gallery built from real compiled bytes
- **Icon Doctor:** blocking errors stop export; warnings can be reviewed before download; snapshot-bound Live Preflight exposes a declared partial subset without replacing complete Download readiness
- **Atomic export:** Download finalizes the reviewed Delivery Compilation Attempt and packages all enabled targets, or none if any target is blocked
- **Project file:** save / open / system-share the exact `.icon-project` bytes; browser recovery for interrupted sessions
- **PNG Extras:** generate a separate deterministic bundle for 1–20 unique square PNG sizes from 16 through 4096, with inventory and provenance; explicit Workbench Cancel/focus and maximum-request performance acceptance remain open
- **Workbench presentation:** English and Simplified Chinese, System / Light / Dark appearance, keyboard commands, and discoverable shortcut help
- **Local-first:** after the app and assets load, core edit / preview / default three-target export can work offline

## Usage

1. Open the workbench empty state and **Upload** a source (or try a labeled sample).
2. Confirm **Android**, **iOS**, and **Web** targets (new projects enable all three by default).
3. Adjust foreground scale / position / padding / trim, background, and deterministic effects as needed.
4. Switch targets or Scenario Gallery entries to inspect governed masks, safe zones, and platform contexts.
5. Inspect real active-target files in Artifact Gallery, then run through **Icon Doctor** and fix blockers.
6. Click **Download ZIP** to compile and download the atomic ZIP for every enabled target in one step. Blocking errors and unreviewed warnings stop the download and point to the cause; **File → Review files, then download** optionally opens the Manifest-backed Download Review first.
7. Optionally **Save** or **Share** the same canonical `.icon-project` bytes to continue elsewhere.

The Workbench UI is available in English and Simplified Chinese. Machine identifiers, serialized contracts, Artifact paths, packaged files, and copied diagnostics remain canonical English.

## How it works

<details>
<summary>Pipeline (short)</summary>

1. Import normalizes the Source into one Icon Project (shared recipe + sparse target overrides).
2. One immutable Delivery Compilation Attempt snapshots the project and governed dependency identities.
3. Render plans and platform adapters produce real Android / iOS / Web / explicitly enabled macOS / explicitly enabled Windows Win32 Artifact bytes from versioned fixtures.
4. Immutable Delivery Manifest revisions are the sole file inventory for Download Review, Artifact Gallery, Icon Doctor projection, and final delivery.
5. After review, the same attempt packages the final Manifest entries plus the canonical Doctor report, then reopens the ZIP to verify closure and hashes.

Product contracts and release gates live in [PLAN.md](PLAN.md). Visual rules live in [DESIGN.md](DESIGN.md).

</details>

## Development

```bash
npm install
npm run dev          # Vite workbench
npm test             # Vitest unit tests
npm run lint
npm run typecheck
npm run build        # one production build (including public-file validation)
npm run preview      # preview the production build
```

Use focused tests while developing; pull-request CI runs the full unit suite, one build, and all three browser engines. Candidate, evidence, and native gates run only for explicit Public MVP Release Qualification work. Deployment runs only from an explicit delivery or qualification ticket; [#157](https://github.com/nardinmarcus/icon/issues/157) is the separate current-main Web Technical Preview delivery lane. See the [verification policy](docs/agents/verification.md).

## Docs

| Doc | Role |
|-----|------|
| [PLAN.md](PLAN.md) | Product scope, platform contracts, privacy, release gates |
| [DESIGN.md](DESIGN.md) | UI system (Calibrated Gallery) |
| [public/privacy.html](public/privacy.html) | Privacy / local boundary |
| [public/notices.html](public/notices.html) | Notices |
| [public/sources.html](public/sources.html) | Sources |
| [public/integration.html](public/integration.html) | Integration copy |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | Third-party notices |
| [AGENTS.md](AGENTS.md) | Agent / contributor routing |
| [docs/agents/verification.md](docs/agents/verification.md) | Development, PR, and release verification tiers |

## License

This package is **private** (`"private": true` in `package.json`). There is no public open-source license file in the repo root.

Bundled third-party materials are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and the generated public notices pages.
