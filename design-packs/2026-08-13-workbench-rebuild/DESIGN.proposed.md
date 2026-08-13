---
name: Icon
description: Mineral platform-ledger workbench. Left recipe, center calibrated specimen, right scenario index. Ink Download, cyan measure only.
---

# Design System: Icon

<!-- SEED: approved before implementation; Impeccable must reconcile this contract with the built tokens and components. -->

## Overview

Icon is a local-first compiler Workbench. The selected visual world is **Platform ledger**: Source and recipe on the left, Live Preview in a recessed center well, enabled-platform scenarios on the right. Chrome is an instrument. The icon is the exhibit.

One product, Light and Dark. Linear’s transferable lesson is exhibit-over-chrome and an index you can scan. Cursor’s transferable lesson is scarce voltage on Light. Neither brand is copied.

Memorable mechanism: cyan mask and safe-zone hairlines on the center specimen, with a right-hand gallery of governed platform scenarios.

## Colors

Light

| Token | Value | Role |
|---|---|---|
| canvas | #EEEFF1 | Page and well surround |
| surface | #F7F8F9 | Left and right instruments |
| ink | #121316 | Titles, Download fill, selected tile edge |
| text | rgb(18 19 22 / 88%) | Body |
| mute | #5D616A | Labels, secondary |
| line | #D5D7DC | Seams |
| well | #121316 | Center preview field |
| measure | #0B7A8A | Calibration and measure only |
| warning | #8A4B00 | Reviewable Doctor warning |
| error | #C0172A | Blocking Doctor error |
| success | #1F7A45 | Passed, never a button |

Dark inverts the mineral ladder: canvas `#121316`, surface `#1A1B1E`, well stays darker than surface, ink becomes `#EEEFF1`, Download becomes light-on-dark ink, measure stays cyan. Semantic colors are not brand. User Source colors outrank UI chroma. Do not use Compiler Blue, Linear lavender, or Cursor orange.

## Typography

- **font-ui**: Segoe UI Variable, Segoe UI, PingFang SC, Hiragino Sans GB, system-ui
- **font-display**: same family, tighter tracking on English platform names only
- **font-mono**: SF Mono, Cascadia Mono, ui-monospace for IDs, sizes, Doctor counts

Recipe and chrome: 13–14px. Platform names: 13px, letter-spacing -0.03em in English, 0 in Chinese. No display sizes in the workbench chrome. No remote fonts after first load. Chinese body line-height ≥ 1.7; no italics.

## Layout

Desktop: 52px command bar + three columns `280px / 1fr / 320px`. Extra width goes to the center well. Left scrolls independently. Right is the platform index. Center well does not scroll away with recipe.

Narrow: left settings become a drawer; right gallery becomes a strip under the well. Public-info pages are `read` documents using the same tokens, not a second workbench.

## Elevation & Depth

No card shadows. Hierarchy is mineral surface vs recessed well vs 1px seams. The previewed icon may carry the only soft product shadow, and only inside the well. No frosted marketing chrome required; if a bar uses blur, provide an opaque fallback.

## Shapes

0px on gallery and column seams. 8px on fields and compact buttons. Enable switches may be 12px squares or small pills; they are not the selected-row treatment. Download is a rectangle, not a pill. Scenario thumbs follow the platform mask they represent.

## Components

- **Command bar**: Icon, project/phase, Appearance, Locale, File, Undo, unique Download ZIP.
- **Download review**: one confirmation sheet listing Supported Targets. Checkboxes edit the project's Enabled Targets, then Compile freezes that set into one atomic ZIP. It is not a second export picker and cannot emit a partial archive.
- **Left instrument**: Source tabs, current Source summary, Foreground, Background. No numbered steps.
- **Center well**: Live Preview, Home Screen / Canvas, calibration overlay, Doctor footer, Fix.
- **Right gallery**: Android Adaptive / Themed / Legacy / Play Store; iOS Any / Dark / Tinted; Web Favicon / Apple Touch / PWA / Maskable; macOS AppIcon when discussing opt-in, visually excluded when off.
- Four target signals stay independent: enabled, active preview, diagnostic, override.
- Live Preflight stays partial. Artifact Gallery stays a later inspection, not the right rail.

## Do's and Don'ts

Do

- Keep Download scoped to every Enabled Target. Choosing platforms at download time means confirming or editing that same set, then compiling atomically.
- Label Preview Contexts as preview, not certification.
- Keep Web Technical Preview as the only public status.
- Let cyan speak only on measure lines and metadata.

Don't

- Number the workbench 01–05 or wrap every section in 18px cards.
- Put Source on the right or platforms back into a stacked card list.
- Use a second primary button, decorative gradients, or brand colors from Linear, Cursor, or Apple.
- Enable Windows or claim Public MVP.
- Invent customers, metrics, or device-framed proof.
