# Slice 5B Accessibility / Responsive Baseline

Date: 2026-07-18  
Surface: production build at 1440×900, 390×844, and 360×640  
Flow: empty entry → import one safe SVG → preview/edit → target selection → fixed Download action

## Evidence

1. Desktop empty state — healthy. The source requirement, platform promise, disabled downstream actions, and first valid choices are clear.
   - `/Users/dapeng/.codex/visualizations/2026/07/17/019f70cf-4635-78f3-81e6-663a2d5a4fa2/icon-slice5b-audit/01-desktop-empty.png`
2. Desktop ready state — healthy with one density concern. Source, Foreground, Background, Targets, Preview, and Doctor are visually distinct; the stretched preview column leaves a large unused area below the canvas.
   - `/Users/dapeng/.codex/visualizations/2026/07/17/019f70cf-4635-78f3-81e6-663a2d5a4fa2/icon-slice5b-audit/02-desktop-ready.png`
3. Mobile entry and targets — healthy with a discoverability risk. The primary task and fixed Download action remain clear, but the horizontally clipped target row has no explicit scroll affordance.
   - `/Users/dapeng/.codex/visualizations/2026/07/17/019f70cf-4635-78f3-81e6-663a2d5a4fa2/icon-slice5b-audit/03-mobile-top.png`
4. Mobile preview and source — healthy. Visual order matches the DOM contract: Targets → Preview → Source → Foreground → Background → Doctor. The preview remains legible and the fixed rail does not create page-level horizontal overflow.
   - `/Users/dapeng/.codex/visualizations/2026/07/17/019f70cf-4635-78f3-81e6-663a2d5a4fa2/icon-slice5b-audit/04-mobile-preview-source.png`
5. Compact 360px entry — healthy. `scrollWidth === 360`, preview width is 259.2px, and the fixed rail ends exactly at the 640px viewport bottom.
   - `/Users/dapeng/.codex/visualizations/2026/07/17/019f70cf-4635-78f3-81e6-663a2d5a4fa2/icon-slice5b-audit/05-mobile-360-top.png`

## Confirmed strengths

- One H1 and ordered H2 workflow headings remain available in desktop and mobile DOM order.
- Source tabs expose tab / tabpanel semantics; target, effect, background, status, alert, and progress surfaces have accessible names or live-region roles.
- Mobile has no page-level horizontal overflow at 390px or 360px.
- The fixed Download action remains reachable and has a 73px rail at 360×640.
- Native checkbox and visually hidden radio inputs are backed by larger label targets; existing product E2E measures the effective target surfaces at 44px or greater.
- Global `:focus-visible` and component-specific proxy-control focus styles use a 2px action outline with a 3px offset.

## Resolved issue

- Light-theme target diagnostic text `Ready` originally computed to 4.40:1 (`rgb(36, 138, 61)` on white). The light success token is now `#23833a`, while the dark token remains unchanged; the selected soft-action background is 8%. The four-viewport automated matrix now guards the corrected contrast together with the rest of the tagged WCAG scan.

## Automated closure

- Chromium, Firefox, and WebKit each pass 12 accessibility scenarios, 36/36 total with zero retries. axe uses `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, and `wcag22aa`; empty, imported, dark, validation-error, offline, and public-information states report zero tagged violations.
- Source tabs and target previews implement roving keyboard focus; Home/End and arrow navigation work on desktop and mobile, and the mobile target rail scrolls internally without increasing document width.
- Responsive DOM replacement preserves focus by stable section/control identity. If a desktop-only Customize control disappears, focus falls back to the active target; Reset restores focus to Customize.
- Unsafe source/project inputs and invalid Text/Hex values expose `aria-invalid` with a direct description. Invalid Hex remains visible until corrected; Escape restores the valid value without losing focus.
- Successful and failed exports move focus to the Icon Doctor heading. Cancel explicitly restores the same action control as Download, including WebKit where pointer activation does not focus buttons by default.
- Recovery, offline, registration, and offline-ready notices are named polite live regions. The target accessible description exposes active, enabled, diagnostic, override, customization, and preview-only state.

## Remaining manual release evidence

- The clipped mobile target row remains a discoverability risk despite keyboard, touch-target, internal-scroll, and overflow checks; a human mobile pass must decide whether a visual scroll hint is needed.
- VoiceOver, NVDA, and JAWS announcement order and comprehension still require people using those screen readers. The automated accessibility tree and axe scan do not replace that evidence.
- 200% zoom/reflow, reduced motion, forced-colors/high-contrast, and real Safari/iOS Safari remain manual release checks. Playwright WebKit is regression evidence, not a substitute for those environments.
