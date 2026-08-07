# Icon

[English](README.md) | [简体中文](README.zh-CN.md)

![Calibrated icon preview with platform mask, safe zone, and Icon Doctor](assets/readme/hero.svg)

**Ship one logo (or short text) as validated Android, iOS, and Web app icon packages, with real platform masks and safe zones, entirely in the browser.**

Status: **Web technical preview / limited release** (`v0.1.0`, private package). Not a public MVP claim.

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

You bring an existing mark (image, safe SVG, or short text), tune a shared recipe, preview how it sits under Android / iOS / Web masks, resolve **Icon Doctor** issues, then download one atomic ZIP for every enabled target, with integration notes and validation report.

## Features

- **Sources:** local PNG / JPEG / static WebP / safe SVG upload; short text with built-in licensed fonts; a few labeled samples via Try a sample
- **Targets:** Android (adaptive, legacy, monochrome / themed, Play Store 512), iOS AppIcon catalog (Any, optional Dark / Tinted), Web (favicon, touch, regular + maskable PWA icons, manifest fragment)
- **Calibrated preview:** platform masks, safe-zone guides, and live recipe edits
- **Icon Doctor:** blocking errors stop export; warnings can be reviewed before download
- **Atomic export:** Download packages all enabled targets, or none if any target is blocked
- **Project file:** save / open `.icon-project`; browser recovery for interrupted sessions
- **Local-first:** after the app and assets load, core edit / preview / default three-target export can work offline

## Usage

1. Open the workbench empty state and **Upload** a source (or try a labeled sample).
2. Confirm **Android**, **iOS**, and **Web** targets (new projects enable all three by default).
3. Adjust foreground scale / position / padding / trim, background, and deterministic effects as needed.
4. Switch targets to inspect masks and safe zones.
5. Run through **Icon Doctor**; fix blockers before export.
6. **Download** the atomic ZIP for every enabled target.
7. Optionally **Save** a `.icon-project` to continue later.

UI chrome is English in the MVP.

## How it works

<details>
<summary>Pipeline (short)</summary>

1. Import normalizes source into a project document (shared recipe + sparse target overrides).
2. Render plans produce canonical pixels for each artifact definition.
3. Platform adapters materialize Android / iOS / Web trees from versioned fixtures.
4. Doctor validates structure and policy (for example maskable safe zone).
5. Export packs artifacts, integration readmes, and a validation report into one ZIP.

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

Use focused tests while developing; pull-request CI runs the full unit suite, one build, and all three browser engines. Candidate, evidence, native, and deployment gates run only for explicit Public MVP Release Qualification work. See the [verification policy](docs/agents/verification.md).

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
