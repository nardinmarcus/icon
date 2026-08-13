# Design Read

## Target and job

Target: the Icon Workbench at `route:/`, plus the four public-information pages that share its visual language (`public/privacy.html`, `public/notices.html`, `public/sources.html`, `public/integration.html`).

Job: a developer-facing, local-first **compiler workbench**. The user brings one Source, tunes one Shared Recipe, inspects governed Preview Contexts, resolves Icon Doctor findings, and downloads one atomic ZIP for every Enabled Target. It is not a marketing landing page and not a general logo editor.

Visitor mode: **operate**.

## Audience and usage scene

Audience: developers and release owners who already have a mark and need platform-correct Android / iOS / Web (and opt-in macOS) app-icon packages.

Scene: repeated desktop sessions. The user uploads or pastes a source, switches Preview Contexts, adjusts framing, checks Doctor, then Download. Keyboard shortcuts, Undo/Redo, Save/Open, and bilingual EN / 简体中文 are part of the job. Mobile exists as a compressed operate path, not a second product.

## Incumbent evidence

Documented contract: root `DESIGN.md` v1.1, “Calibrated Gallery.” Thesis: the icon preview is the exhibit; chrome recedes into parchment canvas `#F4F4F2`, white surfaces, hairlines, and one Compiler Blue `#0B6BD3`. It forbids card soup, left color bars, decorative gradients, and a second primary CTA.

Observed implementation contradicts that contract:

- `src/App.tsx` (~7168 lines) and `src/App.module.css` (~4119 lines) render the entire workbench as one component.
- Desktop topology is a two-column grid: left Inspector (`Source` 01 → `Foreground` 02 → `Background` 03 → `Targets` 04 + public footer), right Main (`Preview` 05 → Live Preflight → Icon Doctor + Download).
- Every major region (`.panel`, `.previewPanel`, `.doctorPanel`) is a bordered, `18px`-radius card. This is the card soup `DESIGN.md` §4.1 and §7 explicitly reject.
- Numbered steps `01`–`05` make the surface read as a wizard. Preview is labeled `05` even though it is supposed to be the first visual focus.
- App bar is a control dump: brand, offline phase, Appearance select, Locale select, File menu, Download Review, Undo, Redo, Help. `DESIGN.md` §4.3 asks for a centered project name and the unique Download action in the bar; neither is there.
- Download is a full-width `radius-control` button inside Doctor, not the unique pill CTA in the app bar.
- Target “rail” is a 112px-tall stacked list of preview buttons, enable checkboxes, diagnostic chips, and Customize disclosures — four states exist, but they compete instead of scanning.
- Public-information footer sits inside the Inspector column on desktop, competing with authoring.
- Tokens in `src/styles/tokens.css` mostly match `DESIGN.md`, but CSS also references `--color-surface-subtle`, which is not defined.
- Public pages reuse the same parchment / Compiler Blue tokens via `public/public-info.css`.
- README hero SVG still sells the intended gallery (preview-centered, rail + doctor strip). The live UI does not look like that drawing.

## Design authority state

`foundation_state`: **fragmented**.

A coherent written system exists, and a coherent token file exists, but the rendered workbench executes a different world: numbered cards, wizard order, buried Download, and an inspector that is equal in visual weight to the preview. The incumbent has visual authority as a product (function, copy, topology of capabilities), not as a successful visual identity.

Durable contract action: **replace**. The user explicitly authorized a new visual world. Product truth, domain language, and platform affordances stay.

## Determined and missing elements

Determined by product truth / PLAN / CONTEXT, not open to visual invention:

- Workbench, not homepage. Empty state is Upload + Try a sample.
- Supported Targets: Android, iOS, Web default-on; macOS opt-in; Windows reserved and not enableable.
- Live Preview, Scenario Gallery, Artifact Gallery, Layers, A/B Compare, Live Preflight, Icon Doctor, Download Review, atomic Download, Save / Open / Share, PNG Extras.
- Doctor is the only Download-readiness authority. Live Preflight stays partial.
- Download always means every Enabled Target.
- Web Technical Preview is the only public status label. Public MVP is forbidden.
- EN + 简体中文 UI; machine IDs stay English.
- System / Light / Dark appearance, independent of Preview Context.
- Local-first; no invented metrics, customers, or device-certification claims.

Open for the direction workshop (must be resolved by visible directions, not by another spec dump):

- Structural family of the workbench (where Preview, Inspector, Targets, Doctor, and Download sit).
- Whether the written “Calibrated Gallery” thesis is kept as a name or replaced by a new memorable mechanism.
- Typography beyond system-stack fallbacks.
- Color strategy beyond “another warm gray + one blue.”
- Material / depth language that can actually be executed without card soup.
- How public-info pages inherit the new world without becoming a marketing site.

## Reference intent

`discovery`, now chosen.

The user rejected the current look and asked for a full redesign from the product’s purpose. They did not originally name a company. After a ranked shortlist they first said Linear, then explicitly chose the compound **Linear primary + Cursor contrast**. Apple, recorded in root `DESIGN.md`, is not re-adopted.

What the references must settle: craft threshold for a precise operate surface — chrome recedes, Light is warm paper, Dark is a surface ladder, one accent, no second brand chroma. They must not settle Icon’s structure, accent hex, or navigation.

## Preserve, extend, replace, or create

**replace**.

Preserve function, copy, domain vocabulary, bilingual surface, appearance switch, keyboard path, and the capability inventory. Do not preserve the numbered-card topology, the wizard reading order, or the failed Apple-translation as the visual identity.

## Functional and content invariants

- No marketing hero, logo wall, fake metrics, or invented testimonials.
- Empty project still exposes Upload / sample / target scope.
- Preview Context ≠ Download scope.
- Scenario Gallery ≠ Artifact Gallery ≠ official-toolchain proof.
- Error / Warning / Info remain distinct; Error blocks Download.
- Disabled / read-only / hidden stay semantically separate.
- Public MVP copy cannot appear.
- Windows cannot appear as an Enabled Target.
- AI generation stays out of the surface.

## Visual opportunity

Stop treating every contract surface as an equal numbered card, and make the calibrated icon the only exhibit while the rest of the UI becomes one quiet instrument.

Incumbent qualities worth keeping if they survive the new structure: one action color, dual Light/Dark, hairline measurement language, and honest Doctor / Download states.

## Constraints and anti-goals

- Do not write production UI in this run.
- Do not silently overwrite root `DESIGN.md`.
- Do not copy Apple / Linear / Raycast / Cursor brand identity, fonts, logos, or navigation.
- Do not add Coming soon, AI purple, decorative gradients, or a second primary CTA.
- Do not shrink Doctor honesty, atomic Download, or local-first copy to make the layout prettier.
- CJK: no negative letter-spacing, no italics, body line-height ≥ 1.7.
- Minimum 44×44 targets; visible focus; 200% zoom still completes Upload → edit → Doctor → Download.

## Open facts

None that block ranking references. Dual theme, bilingual UI, and operate-mode workbench are already product facts. Reference choice is the next decision, not another product-fact question.

## Initial dials

- `variance` 7 / 10 — user authorized a new visual world; it must still be a workbench, not a landing page.
- `motion` 3 / 10 — expert repetition; preview pixels must not tween; motion only for spatial chrome and state.
- `density` 7 / 10 — Preview stays low-noise; Inspector / Doctor stay scannable and dense.
