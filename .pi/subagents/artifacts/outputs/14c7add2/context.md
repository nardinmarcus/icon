# Code Context

## Files Retrieved
1. `src/App.tsx` (lines 960-1002) - existing pure canvas renderer used by the center preview.
2. `src/App.tsx` (lines 2048-2058, 2581-2590) - active-scenario resolution and center-canvas render effect.
3. `src/App.tsx` (lines 5808-5868) - reusable-in-place scene-frame JSX: contextual home-screen chrome, canvas surface, and calibration overlay.
4. `src/App.tsx` (lines 5890-6063) - Artifact Gallery rendering, artifact byte/object-URL preview, and disclosure structure.
5. `src/App.tsx` (lines 6064-6155) - Scenario Gallery groups, buttons, selection semantics, and current decorative swatches.
6. `src/App.tsx` (lines 6156-6360) - preview panel ordering and center scene placement.
7. `src/App.tsx` (lines 7236-7242, 7270-7276) - Scenario Gallery placement in the right-side `scenarioRail` in both layout branches.
8. `src/App.module.css` (lines 226-235, 290-324) - three-column workspace and rail layout (`280px / center / 320px`).
9. `src/App.module.css` (lines 2238-2447) - preview row allocation and Scenario Gallery/tile styling.
10. `src/App.module.css` (lines 2449-2589) - Artifact Gallery prominence, disclosure, list, and detail styling.
11. `src/presentation/scenario-gallery.ts` (lines 1-218) - fixture-derived scenario presentation metadata; intentionally contains no rendered pixels/artifact contract.
12. `src/App.test.tsx` (lines 1737-1749, 1962-2112) - layout, center-scene, scenario selection, authority, disabled-target, and macOS behavior tests.
13. `src/App.test.tsx` (lines 3441-3456, 3871-3874, 3949-3952) - Artifact Gallery disclosure and object-URL lifecycle coverage.

## Key Code

The actual icon rendering is already an App-local rendering primitive, independent of export/compiler contracts:

```tsx
// src/App.tsx:971-1002
function renderPreviewCanvas(canvas, project, target, scope): void {
  const recipe = resolveTargetRecipe(project, targetRecipeContext(target, scope))
  const renderProject = createRenderProject(project.source, recipe)
  const pixels = target === 'ios'
    ? renderIosAppearancePixels(...)
    : renderProjectPixels(renderProject, { size: 512, safeZoneRatio: 1, clip })
  // canvas sizing + putImageData
}
```

The center scene is composed by `renderSceneFrame` (`src/App.tsx:5835-5868`). It renders optional home-screen context, a `.previewSurface`, the real `<canvas>`, optional calibration overlay, and guidance. It is inserted into `.stage` at `src/App.tsx:6281-6350`. The effect at `src/App.tsx:2581-2590` invokes `renderPreviewCanvas` for current and comparison canvas refs.

Scenario tiles currently do **not** render thumbnails. Each radio button contains only:

```tsx
// src/App.tsx:6139-6142
<span aria-hidden="true" data-scenario={scenario.id} />
<strong>{label}</strong>
<small>...</small>
```

CSS turns that span into a 28px generic square/circle (`src/App.module.css:2398-2412`). The tile is a 2-column, 76px-high button (`src/App.module.css:2363-2377`).

`ScenarioGalleryItem` exposes `id`, `target`, `scope`, fixture reference, and authority copy (`src/presentation/scenario-gallery.ts:35-43`). Selection resolves against active target/scope (`src/App.tsx:2048-2054`) and dispatches the existing `preview.scenario.select` command (`src/App.tsx:6128-6135`).

## Architecture

Yes: real right-rail thumbnails can be implemented entirely in presentation/UI code without changing compiler or domain contracts.

The lowest-contract route is to reuse/extract the existing canvas presentation logic rather than consume compiled artifacts. For every enabled scenario tile, render a small canvas and call `renderPreviewCanvas(canvas, project, scenario.target, scenario.scope)` (with the same scope normalization/type handling already used by scenario selection). This uses the current `ProjectDocument`, target recipe resolution, render plan, and raster/iOS appearance renderer; it does not touch `ScenarioGalleryItem`, delivery manifests, exporters, or compilation attempts. A small reusable `ScenarioPreviewCanvas`/canvas-ref hook could serve both center and tiles, while scene chrome can remain separate because the current `renderSceneFrame` closes over active scene/calibration state and is not yet a standalone component.

Important caveats:
- `renderPreviewCanvas` hardcodes 512×512, so many tile canvases cost repeated synchronous raster work. Render only when a project exists, memoize by project/target/scope, or render at a smaller explicit presentation size after making `size` a UI-only argument.
- Scenario `scope` is a presentation union. Confirm/narrow it when passing to APIs expecting `TargetScope`; this is a TypeScript/UI adaptation, not a domain contract change.
- “Real scenario thumbnail” can mean actual project pixels under the scenario recipe, but full platform-specific scene chrome (themed/maskable/home-screen distinctions) currently comes from CSS/calibration state around the common canvas, not from the compiler. Extract a scene-shell component only if those visual distinctions are required.
- Keep thumbnail canvas decorative (`aria-hidden`) because the button already has a complete accessible name and radio semantics.

Artifact Gallery is not in the right rail. It is constructed at `src/App.tsx:5890-6063` and inserted directly inside `previewPanel`, immediately after the preview heading and before layers/stage (`src/App.tsx:6257-6260`). Its presence changes preview grid rows via `data-artifact-gallery` (`src/App.tsx:6157-6163`; CSS `src/App.module.css:2252-2258`). It is already partly demoted functionally by putting files/details inside a closed-by-default `<details>` (`src/App.tsx:5933-6056`).

To demote it further without behavioral/contracts changes: keep the region and state attributes for tests, but reduce visual weight in `.artifactGallery` and heading styles (less padding/background/border, smaller/muted heading), make the compact summary the dominant visible row, and optionally move the inspection note/details beneath the stage or into a secondary disclosure. If DOM order changes, preserve accessible region naming and compilation lifecycle. Pure CSS demotion is safest; placement changes require adjusting `previewPanel` row definitions.

## Test Implications

- Extend `src/App.test.tsx` scenario coverage around lines 1999-2112 to assert each enabled tile contains a rendered/decorative canvas and that selecting scenarios still updates the center scene’s `data-scenario` without recovery/history/export/Doctor mutations.
- Mock canvas remains relevant: verify `putImageData` calls for tiles, target/scope-specific rendering (especially iOS dark/tinted and Android legacy clipping), and no rendering for absent project; avoid brittle pixel snapshots unless existing canvas mocks support them.
- Preserve the 12 radios, labels, roving `tabIndex`, arrow-key behavior, disabled-target behavior, and target checkbox behavior already asserted around `src/App.test.tsx:1999-2112`.
- Add a rerender assertion that recipe/project changes refresh both center and tile canvases; consider a call-count/performance guard because 12 synchronous 512px renders per update would be expensive.
- Artifact visual-only CSS changes should not disturb existing tests. DOM relocation would affect the explicit containment assertion that Scenario Gallery is outside preview (`src/App.test.tsx:1737-1749`) only if Scenario Gallery moves; Artifact Gallery tests rely on its named region, `data-gallery-phase`, closed disclosure, options, and URL revocation, so retain those (`src/App.test.tsx:3441-3456`, `3871-3874`, `3949-3952`).

## Start Here

Open `src/App.tsx` at lines 971-1002 first. `renderPreviewCanvas` is the key proof that genuine project/scenario pixels can be reused in UI thumbnails without involving delivery compilation or changing domain contracts.
