---
version: 1
slug: "route"
primary_target: "route:/"
related_targets: ["public/privacy.html", "public/notices.html", "public/sources.html", "public/integration.html"]
---

# Surface Brief
Selected direction: D — Platform ledger
Structural archetype: index-first

Structural fingerprint:
- opening: Source and recipe settings occupy the left instrument column
- body: Live Preview holds the center well as the active specimen
- navigation: Right platform gallery indexes enabled targets and their scenarios
- ending: Doctor counts and Download sit under the center well, scoped to all enabled targets
- responsive: Left settings become a drawer; platform gallery becomes a strip under the well

## Scope and visitor mode

Primary surface: Workbench at `route:/`. Related: public information pages. Visitor mode is **operate**. This brief governs composition after the user selected D and adjusted the three columns.

## Audience, job, and action

Developer compiles one Source into validated Android / iOS / Web packages, with macOS opt-in. Job: set Source and recipe, inspect the live specimen, scan every enabled platform scenario, resolve Doctor, Download ZIP.

## Evidence and real content

Copy and capabilities from `CONTEXT.md`, `README.md`, `src/presentation/display-locale.ts`, and `src/presentation/scenario-gallery.ts`. Sample mark is the built-in Spark evaluation source, labeled CC0, not a customer logo. No invented metrics, testimonials, or device certification. Scenario tiles are Preview Contexts, not Artifact Gallery proof.

## Design foundation binding

Locked foundation is direction D after the user’s column swap. Linear donates exhibit-over-chrome and hairline index language. Cursor donates Light paper restraint only through the left instrument, not through orange or editorial type. Accent is measure cyan on calibration and selected-gallery metadata, never on Download.

## System lock and allowed variation

- Typography: condensed platform names as display; 14px recipe UI; mono IDs, sizes, Doctor counts. System-safe stacks; no remote fonts; CJK tracking 0.
- Color: mineral canvas `#EEEFF1` / ink `#121316` / well `#121316`; cyan `#0B7A8A` for measure only; Download is ink, not cyan, not Compiler Blue. **Amendment A1 (user-approved):** platform identity colors — Android `#3DDC84`, iOS `#0A84FF`, Web `#F97316`, macOS neutral gray — may appear as ≤8px identity dots on Targets rows and scenario group headers for wayfinding only; they carry no interactive or status semantics, and measure cyan remains the sole interactive accent.
- Spacing / shape / depth: 16px recipe rhythm; 40–44px gallery metadata; hairline gallery seams; recessed center well; no card soup. **Amendment A2 (user-approved):** radius ladder replaces all-square geometry — controls 8px, tiles/cards 10px, center well 12px; switches and chips stay pill; slider thumbs become circular; gallery seams remain hairline with squared-but-10px tiles.
- Components: left Source/Foreground/Background groups; center well + Doctor footer; right scenario tiles with independent enable / active / diagnostic / override.
- Imagery: user Source only; calibration hairlines on the center specimen; right tiles are smaller governed previews.
- Motion: instant gallery and preview swap; no crossfade or tile slide.
- State vocabulary: selection is uniformly ink border + light fill (segmented control, chips, gallery tiles, icon tiles); measure cyan is reserved for calibration graphics, focus rings, and selected-gallery metadata text. (Amendment A2) **Amendment A3 (user-approved, 2026-08-27):** the workbench drops decorative outlines — controls are borderless with soft fills (subtle/sunken); selection reads as fill only (ink-tinted fill for icon tiles and chips, ink inverted-fill for effect modes, action-soft for gallery/scenario tiles); hairline seams shrink to panel-title underlines and calibration graphics; compact desktop control height is 32px (`--control-h`), restoring 44px at ≤1024px touch viewports.
- Voice: short verbs — Upload, Download ZIP, Fix, Review warning. Web Technical Preview only.
- Allowed variation: public-info pages keep a `read` document layout with the same tokens. Do not rotate back to numbered cards, specimen overlay, or command-bar-only C.

## Chosen direction and memorable moment

The memorable moment is a dark center well holding one calibrated icon, flanked by a quiet recipe and a platform scenario index. Selecting Adaptive, Dark, or Maskable changes the well immediately.

## Structure and responsive behavior

Desktop ≥1180px: 280 / fluid / 320 three columns under a 52px command bar. Narrow: left becomes a labeled drawer; right gallery becomes a horizontal strip under the well; Download stays visible. 200% zoom keeps Upload → edit → Doctor → Download without horizontal page scroll.

## Components, states, and motion

- Source tabs: click or arrow keys → selected tab → ink underline, no color fill → instant → interruptible → reduced motion same.
- Recipe slider: drag / arrow → value updates well immediately → numeric readout → merge one Undo on pointer up → reduced motion keeps live pixels.
- Gallery tile: click / arrows → that scenario becomes Preview Context → tile hairline + well swap, no tween → instant → reduced motion same.
- Enable switch: toggle → target joins or leaves Download → switch fill, tile opacity, Doctor counts update → instant → cannot disable the last target. This is the only Download-scope authority.
- Download: click → confirm Enabled Targets in a review sheet → user may toggle that same project set → Compile freezes the attempt → ink button shows Cancel / phase text → no fake percent → Cancel restores editability. The sheet is not a second picker and does not emit a partial ZIP.
- Doctor warning: review → Download remains possible after explicit review → warning text stays in the footer, never toast-only.
- Empty: no Source → well shows Upload / Try a sample; gallery tiles stay present but inert.
- Hover on fine pointers only; focus-visible 2px ink or measure ring, never color-only.

## Assets and implementation consequences

Use existing Spark sample and scenario inventory. Do not add device frames or marketing photography. Implementation must split the current 7k-line App into these three regions without changing compiler contracts. `approved.html` is the visual target for this surface.

## Constraints and anti-goals

Do not invent Windows as enableable. Do not treat right tiles as Download file pickers or Artifact proof. Do not restore 01–05 cards. Do not use Linear lavender or Cursor orange. Do not overwrite root `DESIGN.md` until a separate adoption step.

## Unresolved decisions

Exact cyan contrast on Dark appearance, whether File stays in the bar or a menu, and how many scenario tiles stay visible before a platform group collapses. Those are implementation calibration, not a new direction. Download-scope confirmation is resolved: reuse Enabled Targets, do not add a second export picker.
