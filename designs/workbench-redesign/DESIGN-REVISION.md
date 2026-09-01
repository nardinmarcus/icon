# Design Revision Proposal — Workbench Homepage (Platform Ledger v2)

> Status: **Proposal** — amends `DESIGN.md` and defines the implementation contract for `src/App.module.css`.
> Approved prototype: `designs/herdr-kimi/workbench.html` (interactive, EN/中文, light/dark).
> Interaction-logic reference: `designs/workbench-redesign/Workbench Redesign.html`.

## 1. Layout changes

### 1.1 Two-column body (replaces the 280 / fluid / 320 three-rail ledger)

```
┌ 52px command bar ─────────────────────────────────────────────┐
│ Recipe rail   │  Live Preview head (title · context · tools)  │
│ 320px         │  ┌ bright stage: primary 240px + spec caption │
│ Source        │  │ dashed frame, size ladder 48/32/16         │
│ Foreground    │  └ Scenario filmstrip (1 row, h-scroll)      │
│ Background    │    [●Android ●iOS ●Web ●macOS]  N targets…   │
│ Presets       │ ┌ Live Preflight ─┬ Icon Doctor (pinned) ─┐  │
│ Extras        │ │ checks          │ counts · issues        │  │
└───────────────────────────────────────────────────────────────┘
```

- The **Scenario Gallery right-hand index is removed**. Platform scope becomes
  toggle chips inside the filmstrip header; per-tile platform captions carry grouping.
- **Live Preflight and Icon Doctor merge into one pinned readiness strip** at the
  bottom of the preview column — the delivery axis
  (Source → Preview → Readiness → Download) is fully visible at 1440×900 without scrolling.

### 1.2 Command bar (52px, frosted, bottom hairline — unchanged concept)

Brand · phase dot · **Project ▾** (Open… / Save / Save & Share) · **⌘K** palette ·
Undo · Redo · **Light/Dark + EN/中文 segmented** (soft container, cyan active) ·
ink **Download ZIP** · Help. Download is still the only filled action.

## 2. Preview stage: bright mineral (replaces the ink well)

- Stage background `--well-bg`: `#e3e6ea` light / `#17181c` dark.
- The specimen keeps the **Product Exhibit** shadow; the stage draws the icon
  canvas as a **dashed outline frame** (`--well-line`) plus a faint dot grid in
  Home Screen scene.
- Primary specimen **240px**, spec caption in mono above the frame
  (`512 × 512 · sRGB RGBA`), **size ladder 48/32/16** below with mono px labels.
- Calibration guides unchanged (cyan dashed safe zone; viewport ring uses
  `--guide-viewport`, theme-aware).

**DESIGN.md amendment:** "a recessed near-black well isolates the specimen"
→ "a bright mineral stage outlines the specimen's canvas; the compiled icon
remains the only strong shadow."

## 3. Scenario filmstrip (replaces Scenario Gallery tiles)

- One horizontal row of 12 tiles: mini rendered thumb + name + tiny platform
  caption + spec caption (`108dp · 66dp…`). Tile: raised surface, 10px radius
  (`--radius-tile`), hairline border; selected = cyan soft fill + 1.5px inset ring.
- **Platform chips** (Android/iOS/Web/macOS) above the row are the **Enabled
  Targets** switches: cyan soft = included, gray dot = excluded; excluded tiles
  dim; macOS starts off (opt-in). Chip toggles update Preview, Icon Doctor, and
  Download scope atomically (existing contract).
- Right-aligned mono scope caption: `N targets · M files`.
- Behavior contract unchanged: tile selection is **inspection only**.

## 4. Readiness strip (merges Live Preflight + Icon Doctor)

- Left: Live Preflight chips (Safe zone / Alpha channel / Glyph coverage) — live,
  partial; safe-zone chip warns when scale > 82% or |position| > 8%.
- Right: Icon Doctor — status dot, `0 Error · n Warning · n Info` counts in mono,
  **Show details** disclosure; issues grouped per target (severity dot + title +
  Confirm for warnings). Doctor remains the sole Download-readiness authority.

## 5. Recipe rail (320px, rounded panels)

Stacked bordered panels, 12px radius, 16px gaps, labels only (no helper sentences):

| Panel | Controls |
|---|---|
| Source | current-source summary (`compass · Tabler · MIT`), tabs Icons/Image/Text, search, category chips (All/Open source/Brands/Emoji), catalog grid **8 per row**, icons only, **lazy load 200 per scroll batch**, cyan selected state |
| Foreground | Scale/Position X/Position Y/Padding sliders **with editable mono value inputs** (two-way sync, clamped), Trim pill switch, effect chips None/Drop Shadow/Cast Shadow/Score (centered labels) |
| Background | segmented Solid/**Linear**/Image; solid = swatch+hex+alpha; gradient = start+end+angle; image = Choose + Cover/Contain |
| Recipe Presets | name + Apply rows (apply-by-value contract unchanged) |
| Extras Bundle | size field + Generate (separate-package contract unchanged) |

**Editable values:** click the mono readout, type an exact number (e.g. `51`),
Enter/blur commits clamped to min/max, thumb + preview sync; dragging updates
the input. Show `%` suffix.

## 6. Token additions (`src/styles/tokens.css`)

```css
--well-bg: #e3e6ea;            /* dark: #17181c */
--well-line: #b4b8c0;          /* dark: #3a3d45 */
--well-dot: rgb(18 19 22 / 8%);/* dark: rgb(238 239 241 / 7%) */
--guide-viewport: rgb(18 19 22 / 40%); /* dark: rgb(238 239 241 / 45%) */
```

Everything else reuses existing tokens (surfaces, hairlines, `--radius-tile: 10px`,
`--radius-utility: 8px`, control heights 32/44, motion, Product Exhibit shadow).

## 7. DESIGN.md do/don't amendments

Keep: cyan scarcity, ink Download monopoly, hairline structure, square
structural panels, bilingual rhythm, 44px targets, no marketing composition,
no crossfade preview animation, filmstrip tiles never imply compiled artifacts.

Amend/add:
- Preview environment is a **bright stage** (was: near-black well).
- Scenario presentation is a **single-row filmstrip with platform chips** (was:
  right-hand index); the words "Scenario Gallery" remain the region's name.
- Rails contain **labels only** — no helper sentences, no decorative captions.
- Icon catalog presents the deployed grid density (8 per row, hundreds of
  glyphs, lazy batch loading) — never a 6-icon mock.

## 8. Implementation mapping

- `App.tsx`: replace three-rail workspace with two-column container; extract
  `PreviewBand`, `ScenarioFilmstrip`, `PlatformChips`, `ReadinessStrip`,
  `EditableValueField` components; platform chip toggles call the existing
  Enabled-Targets action; filmstrip select calls the existing preview-scenario action.
- `App.module.css`: stage/filmstrip/readiness/rail-panel classes on the tokens
  above; keep flat-ledger shadow rules (specimen = Product Exhibit only).
- a11y: chips are `role="switch"` + `aria-pressed`; filmstrip is `role="radiogroup"`;
  editable inputs labelled by their slider; 44px touch floor below 1024px unchanged.

## 9. Acceptance checks

1. 1440×900: delivery axis visible with zero page scroll; Doctor pinned.
2. Safe-zone warning appears live at scale 83%; Confirm marks it reviewed.
3. Platform chip toggle updates filmstrip dimming, Doctor counts, and scope caption in one interaction.
4. Light/dark and EN/中文 parity across all new components.
5. Catalog: 8 rows initial, +200 per scroll bottom, icons only.
