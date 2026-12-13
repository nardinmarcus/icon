---
name: Icon
description: A pictogram-manual workbench where every mark is measured on its construction sheet and shown across the platform bands it ships to.
colors:
  sheet: "#ffffff"
  rail: "#e8f1fa"
  sheet-well: "#fbfdff"
  ramp-50: "#f6f9fc"
  ramp-100: "#edf3f9"
  ramp-150: "#e4eef7"
  ramp-200: "#d5e2ef"
  ramp-300: "#b9cbde"
  ramp-500: "#5f7189"
  ramp-600: "#4a5c74"
  night-ink: "#1c2b45"
  munich-blue: "#3f8fd2"
  measure-text: "#2563a0"
  measure-hover: "#1f5a91"
  construct-line: "rgb(63 143 210 / 42%)"
  success: "#1d7344"
  success-on-tint: "#1a6b3f"
  warning: "#8f5200"
  error: "#c0172a"
  platform-android: "#3ddc84"
  platform-ios: "#3f8fd2"
  platform-web: "#f97316"
  platform-macos: "#9eabb9"
  dark-sheet: "#0f1828"
  dark-rail: "#132037"
  dark-surface: "#111b2e"
  dark-raised: "#1b2a44"
  dark-well: "#0e1729"
  dark-hairline: "#24344f"
  dark-ink: "#edf3f9"
  dark-text-secondary: "#a9b9cc"
  dark-measure: "#7db8ec"
typography:
  wordmark:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI Variable Display', 'Segoe UI', sans-serif"
    fontSize: "18px"
    fontWeight: 720
    lineHeight: 1
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI Variable Display', 'Segoe UI', sans-serif"
    fontSize: "17px"
    fontWeight: 630
    lineHeight: 1.3
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI Variable Display', 'Segoe UI', sans-serif"
    fontSize: "15px"
    fontWeight: 680
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI Variable', 'Segoe UI', sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  control:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI Variable', 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 650
    lineHeight: 1.43
  caption:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI Variable', 'Segoe UI', sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.4
  measure:
    fontFamily: "'SF Mono', 'Cascadia Code', 'Cascadia Mono', ui-monospace, monospace"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1.4
rounded:
  utility: "8px"
  tile: "10px"
  control: "11px"
  well: "12px"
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
components:
  button-download:
    backgroundColor: "{colors.night-ink}"
    textColor: "{colors.sheet}"
    typography: "{typography.control}"
    rounded: "{rounded.utility}"
    padding: "0 16px"
    height: "32px"
  button-download-hover:
    backgroundColor: "{colors.measure-hover}"
  button-soft:
    backgroundColor: "{colors.ramp-100}"
    textColor: "{colors.night-ink}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "32px"
  input-rail:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.night-ink}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "32px"
  segmented-selected:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.night-ink}"
    typography: "{typography.caption}"
    rounded: "{rounded.utility}"
  scenario-tile:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.night-ink}"
    typography: "{typography.caption}"
    rounded: "{rounded.tile}"
    padding: "8px"
    width: "132px"
  platform-band-ios:
    backgroundColor: "rgb(63 143 210 / 13%)"
    rounded: "{rounded.well}"
    padding: "8px"
---

# Design System: Icon

## Overview

**Creative North Star: "The Pictogram Manual"**

Icon presents every mark the way Otl Aicher's 1972 Munich identity manual presented its pictograms: drawn on a white construction sheet, measured against a square module with its quarters, diagonals, and inscribed circles, then shown in use across colour-coded bands. The Workbench keeps its three operational zones (recipe rail, specimen sheet, inspector) and its standard web controls; the world arrives only through palette, type, density, and that one signature move, the construction module behind the specimen.

The palette is cool and clear: white sheets, a pale sky-blue instrument rail, deep night-blue ink in place of black, and Munich light blue for measurement. Platform identity colours (Android green, iOS blue, Web orange, macOS silver) are flat wayfinding bands, never status. Light and Dark are equal expressions of the same system; Dark is a night-blue sheet, never pure black.

**Key Characteristics:**
- White construction sheet with a 24px pale-blue grid and a hairline sheet edge.
- Aicher construction module (square, quarters, diagonals, two circles) concentric with the specimen.
- Tinted recipe rail whose sections are flat, separated by blue hairlines, with white controls.
- Scenario gallery as platform colour bands holding fixed-scale tiles.
- Night-blue ink owns text and the single filled Download action.

## Colors

One blue-grey ramp (hue ≈ 212°) carries every neutral; colour beyond it has a job.

### Primary
- **Night Ink** (#1c2b45): all primary text, the Download ZIP fill, selected-tile outlines. It replaces black everywhere.
- **Munich Blue** (#3f8fd2): construction lines, calibration graphics, slider fills, platform-iOS identity. Graphic use only; too light for small text.
- **Measure Text** (#2563a0): links, focus rings, disclosure buttons ("Show details"), selected metadata text. Hover deepens to #1f5a91.

### Tertiary
- **Platform bands**: Android (#3ddc84), iOS (#3f8fd2), Web (#f97316), macOS (#9eabb9). Rendered as 10px dots and as 12–18% tinted band grounds in the scenario gallery and target chips.

### Neutral
- **Sheet** (#ffffff): app bar, preview panel, inspector, tiles, rail inputs.
- **Rail Sky** (#e8f1fa): the left recipe rail ground.
- **Sheet Well** (#fbfdff): the construction sheet under the 24px grid.
- **Ramp 100 / 150** (#edf3f9 / #e4eef7): soft control fills and hover outside the rail.
- **Ramp 200 / 300** (#d5e2ef / #b9cbde): hairlines and strong hairlines.
- **Ramp 500 / 600** (#5f7189 / #4a5c74): tertiary and secondary text.

### Named Rules
**The No Black Rule.** Pure black never appears in chrome, text, or shadow. Ink is #1c2b45; shadows tint from rgb(28 43 69). The only black is the calibration overlay's legibility halo.

**The Bands Are Wayfinding Rule.** Platform colours identify a platform; they never mean enabled, passed, or selected. State uses fill, outline, text, and the success/warning/error colours.

**The Ink Owns Download Rule.** Exactly one filled primary action exists: Download ZIP in night ink. Blue never fills a button.

## Typography

**Display Font:** System UI display stack (SF Pro Display, Segoe UI Variable Display)
**Body Font:** System UI text stack (SF Pro Text, Segoe UI Variable); PingFang SC / Noto Sans SC for Chinese
**Measure Font:** SF Mono / Cascadia, for measurements only

**Character:** A neutral grotesk set tight and sentence-case, in the spirit of the manual's Univers labels; hierarchy comes from weight steps, not decoration.

### Hierarchy
- **Wordmark** (720, 18px, -0.02em): the "Icon" mark beside the four-quadrant glyph.
- **Headline** (630, 17px): panel titles such as Live Preview and Inspector.
- **Title** (680, 15px, -0.01em): rail section titles (Source, Foreground, Background, Targets).
- **Control** (650, 14px): buttons, target names, band headings.
- **Body / Caption** (400, 15px / 12px): guidance, status lines, crumbs.
- **Measure** (500, 11px, tabular): pixel sizes, hex values, Doctor counts, rule codes.

### Named Rules
**The Measure-Only Mono Rule.** Monospace appears only for numbers, codes, paths, and hex: never for labels, status words, or captions.

**The Bilingual Rhythm Rule.** Chinese uses zero letter-spacing, no italics, no synthetic emphasis; negative tracking is English-only (`:lang(zh)` resets it).

## Layout

**Scene wall (≥1180px).** The page is a cool wall (`--wall-bg`) holding two things side by side, 72px below the floating header chips and 92px above the dock: the **hero** (left, `minmax(400px, 36%)`), a 20px-radius construction sheet with the editable specimen, preview toolbar on top and the "Edits apply to" switch (Shared · all platforms / Customize {target} / {scope}) and the preview note at the bottom; and the **scene wall** (right), every enabled platform's contexts as 168px tiles grouped under platform headings with a Doctor badge. Editing lives in a floating **dock** at the bottom centre (Source, Foreground, Background, Targets, Extra sizes, Icon Doctor, Download ZIP). Each dock button opens an on-demand **sheet** (380px) above the dock at right; editors and the Inspector share that one slot, so opening one closes the other. While a sheet is open the wall shrinks to make room, so no platform is hidden and the hero never moves. A one-line live status sits above the dock at all times. Nothing opens automatically on load or import.

**Single column (<1180px).** Hero, then the scene wall at two contexts per row, then readiness (Quick check, Doctor, Generated files), then the "Source and settings" drawer; Download stays in a fixed bottom rail. Controls are 32px on desktop and 44px at ≤1024px. Spacing rhythm is the 4px scale.

### Named Rules
**The Context Is The Preview Rule.** Platform results are shown in the places they will live (home screens, tabs, docks, store cards), never as bare thumbnails in a list.

**The Hero Stays Visible Rule.** Sheets and menus may cover the wall, never the hero specimen being edited.

## Elevation & Depth

Flat by default: hierarchy comes from the rail tint, the sheet edge, and hairlines. Shadow marks only the exhibit or a temporary layer.

### Shadow Vocabulary
- **Specimen** (`rgb(28 43 69 / 34%) 0 22px 44px -14px`): the rendered icon and the empty intake squircle on the sheet.
- **Float** (`rgb(28 43 69 / 14%) 0 10px 28px -10px, rgb(28 43 69 / 9%) 0 1px 3px`): every floating card and chip on the command canvas.
- **Popover** (`rgb(28 43 69 / 16%) 0 12px 32px -6px`): File menu, command palette popover.
- **Segment lift** (`0 1px 3px rgb(28 43 69 / 14%)`): the selected item in a segmented control.
- **Tile hover** (`0 6px 16px -8px rgb(28 43 69 / 30%)`): scenario tiles on fine-pointer hover.

### Named Rules
**The Exhibit Shadow Rule.** Only the specimen casts a strong shadow. Floating cards take the soft float shadow; rail sections and bands inside them never add their own.

## Shapes

Gently geometric: controls 8–11px, tiles 10px, sheet and bands 12px, switches and chips pill, dots round. The construction module is drawn as a CSS mask (`--construct-mask`) tinted by `--construct-line`, so it follows appearance without extra assets. The intake squircle uses a 1.5px dashed Munich-blue border at 25% radius.

## Components

### Buttons
- **Download ZIP:** night-ink fill, white text, 8px radius, 32px tall; hover #1f5a91; disabled 45% opacity.
- **Soft buttons:** ramp-100 fill (white inside the rail), ink or measure-text label, no border.
- **Focus:** 2px measure-text outline, 3px offset, everywhere.

### Segmented controls
Borderless ramp-100 track with 3px padding; the selected segment is a white chip with segment lift and ink text (appearance, locale, Home Screen / Canvas).

### Inputs / Fields
White fields on the rail ground, borderless, 11px radius; numeric readouts in measure type. Sliders use a Munich-blue fill with a circular white thumb.

### Navigation
On desktop the header is three floating chips: brand (four-quadrant circle plus status crumb), the ⌘K command bar, and the action chip (File / Undo / Redo / appearance / locale / Help).

### Command Palette
A white 40px bar with a search glyph and a `⌘K` key hint. Opening it (click or Primary+K) shows a combobox over grouped options (Go to / Preview / Project); arrow keys move, Enter runs, Escape closes and returns focus. "Go to" options open the matching dock sheet.

### Hero Specimen (signature)
The construction sheet with the specimen on its Aicher module. Dragging the canvas moves the foreground; dragging one of four 14px corner handles (measure-blue outline, 8px outside the canvas) scales it. Each drag is one undoable gesture. The selection frame and handles sit on the foreground's own bounds (scale × (1 − 2 × padding), offset by position), and scaling is measured from the foreground centre. The "Edits apply to" pill switch (Shared · all platforms / Customize {target} / {scope}) chooses between the Shared Recipe and a Target Override; it uses Icon Doctor's own "Customize" wording, names only the platform for its default variant, follows the user to another platform's default scene, and falls back to Shared when the user enters a non-default variant such as iOS Dark (editing that variant makes it part of delivery). Platforms with overrides show an "n customized" badge on the wall.

### Scene Tiles (signature)
16px-radius tiles whose ground is the platform context itself: Android home screen (green wallpaper with ghost app circles), Themed (muted blue-grey), Legacy (night gradient), Play Store and PWA (white or night splash), iOS Any / Dark / Tinted wallpapers with ghost squares, a browser tab strip for favicon, a dock bar for macOS. The icon renders at 64px (20px for favicon, 80px for store and splash). The label sits in a white pill bottom-left; the selected tile carries a 3px night-ink ring.

### Dock & Sheets
The dock is a 20px-radius white bar with popover plus float shadow; buttons are 44px, the open one takes action-soft fill. Values (scale, enabled-target count) appear in small mono beside labels. Sheets are 18px-radius cards with the same shadow and scroll internally. Opening one from the dock moves focus to its heading; Escape closes it and returns focus to its dock button. Doctor Fix, Layers navigation, Browse icons, and command-palette jumps open the sheet that holds their destination before focusing it. The Icon Doctor button shows the state dot and short state next to the night-ink Download ZIP.

## Do's and Don'ts

### Do:
- **Do** keep the construction module concentric with the specimen and tinted from `--construct-line`.
- **Do** derive every neutral from the ramp tokens (`--ramp-*`) and tint shadows from rgb(28 43 69).
- **Do** keep platform colours as dots and tinted bands only.
- **Do** keep Download ZIP as the only filled action, in night ink.

### Don't:
- **Don't** use pure black, cyan, or red as decoration; red is reserved for errors.
- **Don't** use monospace for labels or status words.
- **Don't** box settings sections as white cards; they stay flat on the rail tint inside the settings card.
- **Don't** add permanent side panels on desktop; editors open as sheets from the dock.
- **Don't** let platform colours carry enabled, passed, or selected meaning.
- **Don't** animate preview changes with crossfades, morphs, or tile slides; preview swaps are instant.
