# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Developers and release owners who already have an app mark and need platform-correct Android, iOS, Web, and opt-in macOS app-icon packages. They use the product repeatedly as an operational workbench, often with keyboard shortcuts, saved project files, and integration guidance.

## Product Purpose

Icon turns one Source and one Shared Recipe into deterministic, validated app-icon artifacts. Success means the user can inspect governed platform contexts, resolve Icon Doctor findings, and download one verified atomic archive for every Enabled Target without sending project material to an application backend.

## Positioning

Icon is a local-first compiler and validator, not a general logo editor. One immutable Delivery Compilation Attempt owns rendering, the revisioned Delivery Manifest, Doctor readiness, Artifact inspection, and final ZIP bytes so preview, evidence, and delivery do not drift into parallel authorities.

## Operating Context

The user uploads, pastes, searches, types, or selects a governed sample Source; adjusts Source, Foreground, Background, and sparse Target Overrides; changes Preview Contexts; reviews Scenario Gallery simulations and compiled Artifact Gallery evidence; resolves Icon Doctor; saves or shares an `.icon-project`; then downloads one atomic ZIP.

The Workbench supports English and Simplified Chinese, System / Light / Dark appearance, keyboard commands, local recovery, offline operation after the required assets are loaded, and browser file-system or sharing affordances where available.

## Capabilities and Constraints

- Supported Targets: Android, iOS, Web, and opt-in macOS.
- Android, iOS, and Web are enabled by default for new projects. macOS is opt-in.
- Windows Win32 is Reserved and cannot enter Preview, Icon Doctor, Artifact Gallery, or Download.
- Enabled Targets are the sole validation and Download scope authority. Download may confirm or edit that same set before freezing an attempt; it must not introduce a parallel export picker or partial ZIP.
- Preview Context changes inspection only. It never changes Download scope.
- Scenario Gallery is governed contextual simulation, not compiled Artifact evidence, official-toolchain proof, device certification, or Download authority.
- Icon Doctor is the complete Download-readiness authority. Live Preflight is an explicitly partial subset.
- Product material, rendered icons, project contents, and diagnostic reports stay in the browser unless the user explicitly saves or shares files.
- Web Technical Preview is the current delivery label. Public MVP is reserved for a separately qualified frozen candidate.

Canonical domain language is defined in `CONTEXT.md`; product scope and delivery contracts are governed by `PLAN.md`.

## Brand Commitments

The product name is **Icon**. Human-visible Workbench copy is bilingual; machine identifiers, serialized contracts, Artifact paths, packaged files, and copied diagnostics remain canonical English. Interface language is direct and operational: Upload, Download, Save, Open, Cancel, Fix, Review warning.

The approved replacement direction and surface contract live in `design-packs/2026-08-13-workbench-rebuild/` and `.impeccable/surfaces/route.md`. Linear is the primary craft reference and Cursor the contrast reference, but their names, colors, proprietary fonts, navigation, and marketing compositions are not product assets.

## Evidence on Hand

- Product vocabulary and current target baseline: `CONTEXT.md`
- Product and delivery ledger: `PLAN.md`
- Public product explanation: `README.md`, `README.zh-CN.md`
- Governed scenarios: `src/presentation/scenario-gallery.ts`
- Platform fixtures and compilers: `src/platforms/`
- Approved Workbench design: `design-packs/2026-08-13-workbench-rebuild/approved.html`
- Approved route contract: `.impeccable/surfaces/route.md`

No customer claims, testimonials, benchmark claims, or device-certification claims are available and none may be fabricated.

## Product Principles

1. One project, one delivery authority: do not create parallel recipes, target scopes, manifests, or export paths.
2. Compiler-first honesty: distinguish preview, partial preflight, compiled evidence, and official-toolchain qualification.
3. The Source is the exhibit: chrome supports inspection and delivery without competing with the user’s asset.
4. Local custody is functional, not decorative: Save, recovery, offline, and sharing boundaries must remain explicit.
5. Support is earned per target: experimental or candidate tooling cannot silently become a Supported Target.

## Accessibility & Inclusion

The Workbench targets WCAG 2.2 AA, keyboard parity, visible focus, minimum 44×44 touch targets, reduced-motion support, 200% zoom completion, and bilingual resilience. Chinese text uses zero letter-spacing, no italics or synthetic emphasis, and sufficient line height. State is never communicated by color alone.
