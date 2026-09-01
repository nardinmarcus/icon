## Review

- **Correct:** The outer desktop skeleton is aligned with direction D: `.workspace` uses `280px / fluid / 320px` (`src/App.module.css:239-247`), and `App` renders settings / preview / scenario rails in that order (`src/App.tsx:7258-7276`). The dark `.stage` and responsive scenario strip also follow the brief (`App.module.css:2620-2626`, `3909-4078`).

### Ranked findings

- **Blocker — 1. The center well is buried under unrelated product UI.**  
  `previewPanel` always marks `data-artifact-gallery="visible"` and inserts `artifactGalleryPanel` before `.stage` (`src/App.tsx:6146-6152`, approximately `6240-6243`). CSS consequently gives the preview an extra grid row (`src/App.module.css:2245-2258`). The preview rail then adds a second preflight/Doctor surface plus Doctor (`App.tsx:6874-6929`, `6932-7116`, mounted at `7269-7272`).  
  The approved composition is only center header → dark well → one Doctor footer (`approved.html`, `.center`, `.well`, `.doctor`, roughly lines 180-258); the brief explicitly says “Live Preview holds the center well” and “Doctor counts … sit under the center well” (`route.md:10-15`). These stacked summaries, artifact browser, notes, and two Doctor-like panels squeeze the specimen and are the largest source of clutter.

- **Blocker — 2. The right gallery is not a governed preview gallery.**  
  `scenarioGalleryPanel` renders each scenario as an empty `<span data-scenario>` plus two text lines (`src/App.tsx:6095-6129`). CSS turns that span into a generic 28×28 colored shape (`App.module.css:2357-2429`). It never displays the current Source. The approved tiles have a 64px dark thumbnail well containing the actual mark (`approved.html`, `.tile`, `.thumb`, `.mini`, roughly lines 273-327), while `route.md:39-42` requires “smaller governed previews.”  
  Persistent heading copy, “preview only” badge, and fixture-authority note (`App.tsx:6072-6078`, `6136-6142`; CSS `2260-2307`, `2431-2444`) add more metadata than the approved ledger and make the rail read like documentation rather than an index.

- **Blocker — 3. The left rail became a stack of nested cards rather than a quiet instrument.**  
  `sourcePanel` expands the active source mode into search, filters, result cards, selection controls, and status (`src/App.tsx:4478-4953`). `foregroundPanel` adds a bordered preset card and bordered recipe editor (`4965-5051+`); `backgroundPanel` repeats that editor treatment (`5359-5615`). `.recipeEditor` and `.recipePreset` both add margin, padding, border, radius, and tinted background (`App.module.css:383-404`). Many controls are 44px boxed elements, with duplicate visible values plus exact numeric inputs (`App.tsx:5052-5260`; `.recipeInputPair`, `.recipeNumericField`, approximately `720-790`).  
  The approved left rail uses flat `.group` sections and compact 32px `.field` rows (`approved.html:137-179`, HTML Source/Foreground/Background groups). This directly violates “16px recipe rhythm,” “8px fields,” and “no card soup” (`route.md:35-42`).

- **Blocker — 4. Enabled-target authority is duplicated.**  
  The left `targetPanel` contains the full target list and controls (`src/App.tsx:5617+`), while the right scenario groups independently render enable checkboxes (`6064-6135`). Both invoke `handleTargetEnabled`. The brief says the right switch “is the only Download-scope authority” (`route.md:54-60`), and the approved left Project group is only a compact status summary. Two visually equal authorities increase both clutter and conceptual ambiguity.

- **Note — 5. Non-core surfaces are permanently appended to the instrument rail.**  
  Desktop settings mount `extrasPanel` and `publicInformation` after all editing controls (`src/App.tsx:7260-7267`). `publicInformation` itself is a full footer (`7118-7137`). Direction D limits the left instrument to Source / Foreground / Background / Project (`route.md:35-42`); Extras generation and public-site navigation are secondary workflows, not persistent recipe controls.

- **Note — 6. Optional scene chrome competes with the calibrated specimen.**  
  `.homeScreenScene` adds a raised rounded container and six decorative context blocks; several web scenarios add gradients, shadows, pills, and pseudo-content (`src/App.module.css:2780-2945`). The approved memorable moment is one icon directly in a recessed dark well, and the brief rejects device-frame/marketing-style chrome (`route.md:45-47`, `64-66`). Canvas should be the quiet default; Home Screen can remain an explicit alternate context.

- **Note — 7. The command bar is denser than the approved bar and fragile near the breakpoint.**  
  `appActions` exposes two bordered selects, File, optional review, Undo, Redo, Download, and Help (`src/App.tsx:7151-7225`). Their CSS minimum height is 44px (`App.module.css:137-190`), versus 32px ghost actions in the approved bar (`approved.html`, `.ghost` and `.download`, roughly lines 62-81). Between 480px and 1179px the bar does not wrap or collapse, so the single-column body can still have a crowded header.

## Smallest coherent repair plan

1. **Restore the center hierarchy without changing compiler/state contracts.**
   - Remove `artifactGalleryPanel` from the default `previewPanel`; expose it through Download Review or a deliberate disclosure.
   - Fold `livePreflightPanel` status/issues into `doctorPanel`.
   - Keep the preview grid as header → `.stage` → one Doctor footer.

2. **Flatten the left rail.**
   - Replace bordered `.recipeEditor`/`.recipePreset` cards with flat section rows.
   - Keep slider plus one compact numeric readout; avoid displaying the same value in both a pill and large exact-value box.
   - Put source catalog/search and preset review behind the active Source row or a disclosure rather than showing the whole workflow continuously.
   - Move Extras to File/secondary action and remove `publicInformation` from the desktop rail.

3. **Make the right rail the sole enabled-target authority.**
   - Remove enable toggles from `targetPanel`; reduce that panel to an enabled-target summary and contextual override editing.
   - Retain `scenarioTargetToggle` as the only `handleTargetEnabled` surface.

4. **Render real scenario thumbnails.**
   - Replace the empty scenario marker span with a small canvas/image rendered from the current project and scenario context.
   - Match the approved approximately 64px dark thumbnail wells and 118px tiles.
   - Remove the persistent gallery description/badge; condense fixture authority to one unobtrusive note or accessible description.

5. **Reduce secondary chrome.**
   - Make Canvas the restrained default presentation and keep Home Screen optional.
   - Style bar controls as 32px ghost actions; move Redo/Help into shortcuts or menus where practical.

Verification should include visual comparisons at 1440px, 1179px, and 200% zoom, plus checks that scenario selection updates the well, the right switch alone controls Enabled Targets, Doctor warnings remain reviewable, and Download freezes the same enabled set.