---
name: Icon
description: A mineral platform-ledger workbench where the Source is the exhibit and delivery evidence stays explicit.
colors:
  canvas: "#eeeff1"
  surface: "#f7f8f9"
  surface-raised: "#ffffff"
  surface-subtle: "#f2f3f4"
  surface-sunken: "#e3e5e8"
  preview-well: "#121316"
  ink: "#121316"
  text: "rgb(18 19 22 / 88%)"
  text-secondary: "#5d616a"
  text-tertiary: "#8b909a"
  hairline: "#d5d7dc"
  hairline-strong: "#b9bdc5"
  measure: "#0b7a8a"
  measure-hover: "#095f6b"
  measure-soft: "rgb(11 122 138 / 14%)"
  action-fill: "#121316"
  on-action-fill: "#eeeff1"
  success: "#1f7a45"
  warning: "#8a4b00"
  error: "#c0172a"
  dark-canvas: "#121316"
  dark-surface: "#1a1b1e"
  dark-surface-raised: "#24262b"
  dark-surface-subtle: "#202227"
  dark-surface-sunken: "#0c0d0f"
  dark-ink: "#eeeff1"
  dark-text: "rgb(238 239 241 / 88%)"
  dark-text-secondary: "#aeb2ba"
  dark-hairline: "#303239"
  dark-measure: "#45bdca"
  dark-measure-hover: "#76d3dc"
  dark-measure-soft: "rgb(69 189 202 / 16%)"
  dark-success: "#53b979"
  dark-warning: "#ffb14a"
  dark-error: "#ff7f8c"
typography:
  display:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI Variable Display', 'Segoe UI', sans-serif"
    fontSize: "32px"
    fontWeight: 650
    lineHeight: 1.13
    letterSpacing: "-0.02em"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI Variable Display', 'Segoe UI', sans-serif"
    fontSize: "22px"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI Variable Display', 'Segoe UI', sans-serif"
    fontSize: "17px"
    fontWeight: 630
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI Variable', 'Segoe UI', sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "normal"
  control:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI Variable', 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 650
    lineHeight: 1.43
    letterSpacing: "normal"
  caption:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI Variable', 'Segoe UI', sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "normal"
  mono:
    fontFamily: "'SF Mono', 'Cascadia Code', 'Cascadia Mono', ui-monospace, monospace"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "normal"
rounded:
  none: "0"
  utility: "8px"
  control: "11px"
  container: "18px"
  pill: "999px"
  round: "50%"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "8": "32px"
  "10": "40px"
  "12": "48px"
  "16": "64px"
components:
  button-primary:
    backgroundColor: "{colors.action-fill}"
    textColor: "{colors.on-action-fill}"
    typography: "{typography.control}"
    rounded: "{rounded.utility}"
    padding: "0 16px"
    height: "44px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "44px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "44px"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.none}"
    padding: "16px"
  scenario-tile:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.caption}"
    rounded: "{rounded.none}"
    padding: "8px"
    height: "76px"
---

# Design System: Icon

> **Revision v2 (workbench homepage) adopted.** This revision relocates readiness into a
> right-side collapsible Inspector drawer, converts the preview environment to a bright
> fine-dot mineral stage, and compacts the recipe rail typography. Authoritative delta:
> `designs/workbench-redesign/DESIGN-REVISION.md`. Unchanged rules below still bind.

## Overview

**Creative North Star: "The Platform Ledger"**

Icon is an operational compiler workbench: a quiet mineral instrument surrounds one calibrated Source and a legible ledger of platform contexts. The built world is dense but not decorative—hairlines organize evidence, a bright fine-dot mineral stage outlines the specimen's canvas, and cyan is reserved for measurement, selection metadata, links, and focus.

The interface must keep preview, partial preflight, compiled artifacts, and Download authority visually distinct. Light and Dark are equal expressions of one system; public information pages use the same materials in a calmer reading layout.

**Key Characteristics:**
- Mineral paper surfaces with an ink-black preview well.
- A 280px / fluid / 320px desktop ledger: recipe, specimen, platform index.
- Cyan calibration voltage; ink owns the primary Download action.
- Compact system typography with monospaced technical evidence.
- Hairline structure, restrained depth, and immediate state changes.

## Colors

The palette is a cool mineral ladder anchored by ink and a single measure cyan. Dark appearance remaps the same roles through the `dark-*` tokens; semantic colors report status and never become brand accents.

### Primary
- **Measure Cyan:** Use `measure` for calibration, focus, links, selected metadata, and inspection states—never for the Download fill.
- **Ledger Ink:** Use `action-fill` for the unique primary action and `ink` for high-emphasis structure.

### Neutral
- **Mineral Canvas:** `canvas` surrounds the three instruments and separates the center rail.
- **Instrument Surface:** `surface` and its raised, subtle, and sunken steps organize controls without card shadows.
- **Ledger Lines:** `hairline` and `hairline-strong` define columns, rows, inputs, and selected boundaries.

### Named Rules
**The Cyan Measures Rule.** Cyan identifies calibration, focus, links, and inspection; it does not compete with the ink Download action.

**The Source Outranks Chrome Rule.** User artwork may carry any color. Interface chroma remains scarce so the Source stays visually dominant.

## Typography

**Display Font:** the system display stack
**Body Font:** the system UI stack
**Label/Mono Font:** SF Mono / Cascadia / ui-monospace fallback

**Character:** Compact, direct, and operational. Display type names surfaces and platforms; body type carries instructions; mono makes IDs, hashes, dimensions, phases, and Doctor counts read like ledger evidence.

### Hierarchy
- **Display:** Reserved for empty or document-scale headings, not routine workbench chrome.
- **Title:** Used by dialogs and public-document section moments.
- **Headline:** Used for the brand, panel headings, and Live Preview.
- **Body:** Used for sustained instructions and public reading copy.
- **Control:** Used for buttons, labels, tabs, and platform names.
- **Caption / Mono:** Used for supporting context, states, rule IDs, paths, hashes, and counts.

### Named Rules
**The Bilingual Rhythm Rule.** Simplified Chinese uses zero letter-spacing, no italics, no synthetic emphasis, and generous line-height; negative tracking is English-only.

## Layout

Desktop at 1180px and above uses a 52px command bar over `320px / minmax(0, 1fr)` plus a right-side collapsible **Inspector drawer** (320px expanded, 64px collapsed rail). The recipe rail and inspector scroll independently; the center column stacks the Live Preview stage, the Scenario Gallery filmstrip, and nothing else. Below 1180px the workspace collapses to one column (preview and evidence first, then a labeled settings drawer). The 4px spacing base produces a compact recipe rhythm; rail panel titles are 15px/650 and helper sentences are prohibited in rails.

Below 1180px the workbench becomes one column: preview and evidence first, then a horizontal scenario strip, followed by settings in a labeled drawer. The Download rail remains visible. At 479px and below outer padding tightens while controls retain a 44px minimum target; mobile text controls rise to 16px. Public information pages use a centered reading column rather than reproducing the workbench grid.

**The One Delivery Axis Rule.** Source → Preview → Doctor → Download must remain legible at desktop, mobile, 200% zoom, and in both locales without horizontal page scrolling.

## Elevation & Depth

Depth is mostly structural: tonal surface steps and 1px seams recess the center well and separate ledger regions. The compiled or previewed icon owns the main product shadow (`rgb(0 0 0 / 42%) 0 18px 40px -12px`). Popovers and Download Review may use a bounded ambient shadow; ordinary panels, tiles, buttons, and fields stay flat. Frosted bars use blur only with the built opaque fallback.

### Shadow Vocabulary
- **Product Exhibit:** The only strong shadow; attached to the icon specimen inside the preview world.
- **Popover Ambient:** A quiet temporary separation for menus above busy content.
- **Review Lift:** A stronger temporary layer for Download Review, never a default panel treatment.

**The Flat Ledger Rule.** Resting hierarchy comes from tone and hairlines; shadow indicates an exhibit or a temporary layer, not a card collection.

## Shapes

Square seams are the default structural language. Gallery tiles and column joins use no radius; fields and compact controls use gently curved utility or control corners; dialogs and comparison panes use the container radius. Pills are limited to compact state labels, and circles to icon-only controls or platform-mask previews. Download remains a compact rounded rectangle, not a capsule.

## Components

### Buttons
- **Primary:** Ink fill, contrasting mineral text, 44px height, utility corners; reserved for Download or the active Compile confirmation.
- **Secondary:** Surface fill, strong hairline, 44px height, control corners.
- **Hover / Focus:** Fine-pointer hover may shift to measure cyan; focus-visible is a 2px measure ring with 3px offset. Press feedback is 120ms and subtle.

### Chips
- **Style:** Compact mono labels use a pill or round silhouette with a hairline or measure-soft fill.
- **State:** They report provenance, scope, or status; they do not replace explicit text or controls.

### Cards / Containers
- **Corner Style:** Structural panels and scenario tiles are square; bounded editor groups use control corners; dialogs use container corners.
- **Background:** Build hierarchy from the mineral surface steps.
- **Shadow Strategy:** Flat by default; use Elevation rules for temporary layers only.
- **Internal Padding:** Usually 12–16px, with 20px for dialog framing.

### Inputs / Fields
- **Style:** Surface background, strong hairline, 44px minimum height, control corners; numeric evidence uses mono.
- **Focus:** Measure border plus a visible 2px measure outline.
- **Error / Disabled:** Error changes the border and adds nearby explanatory text; disabled state reduces opacity but preserves legibility.

### Navigation
- The 52px command bar uses a frosted mineral surface and bottom hairline. File, locale, appearance, history, and help remain quiet; Download is the only filled action.

### Scenario Gallery
- Scenarios render as a single horizontal filmstrip beneath the stage. Platform toggle chips (Enabled Targets) head the strip; each tile keeps a mini rendered thumb, name, platform caption, and inspection-only selection. Excluded targets dim their tiles and leave Download scope.

### Live Preview & Doctor
- The stage presents one large specimen inside a dashed canvas frame with a mono spec caption and a 48/32/16 size ladder. Readiness lives in the right Inspector drawer as collapsible sections: Live Preflight (partial, snapshot-bound) and Icon Doctor (counts, issues, Confirm), plus the Artifact Gallery manifest row. Drawer collapse keeps colored status dots glanceable; Live Preflight stays explicitly partial and Icon Doctor remains the sole Download-readiness authority.

## Do's and Don'ts

### Do:
- **Do** preserve the three-part ledger: recipe instrument, calibrated specimen, platform index.
- **Do** keep cyan scarce and functional while ink owns Download.
- **Do** use exact platform language to distinguish Preview Contexts, compiled Artifacts, Doctor readiness, and Enabled Targets.
- **Do** retain 44px targets, visible focus, reduced-motion behavior, and bilingual resilience.
- **Do** organize dense information with surface tone, hairlines, spacing, and mono evidence.

### Don't:
- **Don't** restore Compiler Blue, Linear lavender, Cursor orange, or a second filled primary action.
- **Don't** turn sections into numbered steps, rounded card soup, device frames, or marketing composition.
- **Don't** imply that Scenario Gallery tiles are compiled artifacts, certification, or Download file pickers.
- **Don't** animate preview changes with crossfades, morphs, tile slides, or fake progress.
- **Don't** enable Reserved targets or imply Public MVP qualification through visual polish.
