# Slice 5B acceptance matrix

This matrix freezes the automated evidence boundary for Slice 5B. The production build and real
browser results are authoritative; development mode, runtime caches, and scripted elapsed time for
the three-minute user task are not.

## Accessibility and responsive matrix

| State | 1440×900 | 768×1024 | 390×844 | 360×640 | Automated evidence |
|---|---:|---:|---:|---:|---|
| Empty workbench | Required | Required | Required | Required | WCAG 2.2-tagged axe scan, landmarks, source entry names, DOM order, no horizontal overflow |
| Imported default project | Required | Required | Required | Required | WCAG scan, target summaries, preview name, Doctor and Download reachability |
| Text validation error | Required | — | Required | — | `aria-invalid`, associated error description, live alert |
| Offline/update notices | Required | — | Required | — | Named status/banner and reachable actions; destructive update activation remains covered by Slice 5A |

Frozen responsive assertions:

- At widths below 900px, DOM and visual section order is intro → targets → preview → source →
  foreground → background → doctor. Desktop preserves the editor/output landmark split.
- Every effective button, label, input, select, and primary action on the critical path is at least
  44×44 CSS pixels; mobile text inputs and selects use at least 16px text.
- `documentElement.scrollWidth` never exceeds the frozen viewport width.
- The mobile export rail is fixed to the viewport bottom and the 360px preview remains at least 180px.
- The 320–599px target rail may scroll internally, but it must not create page-level horizontal overflow.

Frozen keyboard and screen-reader smoke path:

1. Source type tabs: Tab enters the selected tab; ArrowLeft/ArrowRight/Home/End moves selection and focus.
2. Export targets: only the active enabled preview button is in the tab order; arrow keys move active
   preview and focus; the adjacent Include checkbox remains independently operable.
3. Editing: foreground/background controls, Undo/Redo, Doctor review actions, and Download retain visible
   focus. A target preview exposes active, enabled, diagnostic, override, and preview-only/customizing state
   through its accessible description.
4. Errors: invalid Text and color values expose `aria-invalid` and reference the visible error text.
5. Automated axe scans use `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, and `wcag22aa` tags. Zero tagged
   violations is the regression gate, but this does not replace manual keyboard, screen-reader, zoom,
   contrast, or observed user testing.

## Performance budgets

| Metric | Frozen input and measurement | Samples | Budget |
|---|---|---:|---:|
| Initial JS | Production module entry plus `modulepreload` JavaScript from `dist/index.html`, gzip level 9; fonts and source assets excluded | Every build | <350 KiB |
| Cold shell | Fresh Chromium context, uncached network navigation, navigation start through two painted frames | 10 | Record-only baseline |
| Path-only import | Fresh Chromium context, native file-change handler through rendered canvas and two painted frames | 10 | Record-only baseline |
| Preview response | 5 fresh contexts × 10 alternating Foreground scale inputs, native input handler through canvas commit and two painted frames | 50 | P95 ≤300 ms |
| Default export | 50 fresh contexts, Download handler to ZIP anchor handoff; ZIP/report validation is outside the timed interval | 50 | P95 ≤3,000 ms |

P95 uses the nearest-rank method (`ceil(0.95 × n)`). The benchmark records OS, CPU architecture, Node,
browser version, viewport, input fixture, sample count, median, P95, and maximum. Every cold navigation is
verified as a network response without a Service Worker controller; every export is unpacked after timing
and must contain the default Android, iOS, Web report contract. The source digest must remain unchanged
across the run. Cold shell and import are recorded because PLAN requires the measurements, but they do not
receive invented release budgets.

## Evidence explicitly outside automation

- Five to ten target users must still complete the standard desktop task under observation; only those
  sessions can prove the median three-minute goal.
- VoiceOver/NVDA/JAWS announcements and comprehension require a human screen-reader pass.
- Android AAPT2/merged-manifest and iOS Asset Catalog evidence remain blocked until the pinned native
  toolchains are available.
