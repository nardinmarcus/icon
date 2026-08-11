# Icon Compiler

Icon is a local-first workbench for turning one source and one shared recipe into validated Android, iOS, and Web app-icon assets.

## Language

**Workbench**:
The single operational surface where an Icon Project is configured, previewed, validated, saved, and exported. It is not a marketing landing page.
_Avoid_: Homepage, hero page

**Supported Target**:
A platform target with its own closed artifact contract, deterministic Icon Doctor diagnostics, integration guidance, and atomic delivery proven consumable by the platform's official toolchain. Support is earned independently per target; experimental or partial output does not count.
_Avoid_: Export format, preview target, experimental platform

**Reserved Target**:
A governed target identity whose Target Slice or candidate tooling may exist, but whose complete official-toolchain acceptance and Workbench delivery contract have not closed. A project schema may round-trip dormant governed intent for that identity without loss, but the UI cannot enable it, it cannot become an Enabled or Supported Target, and it cannot enter Preview, Icon Doctor, Artifact Gallery, or Download.
_Avoid_: Beta target, hidden Supported Target, optional export format

**Enabled Target**:
A Supported Target included in an Icon Project's validation and atomic Download scope. Newly supported targets are opt-in for both new and existing projects.
_Avoid_: Preview Context, export format, default platform

**Preview Context**:
The currently selected target, appearance, or subconfiguration rendered by the Live Preview. It changes what the user inspects, not which enabled targets Download exports.
_Avoid_: Export target, platform mode

**Live Preview**:
The persistent visual rendering of the active Preview Context while the user edits a recipe.
_Avoid_: Output image, final icon

**Source**:
The user-provided or selected visual asset rendered through the Foreground intent. It is not an independent compositing layer.
_Avoid_: Foreground layer, standalone layer

**Foreground**:
The visual intent that frames and applies an effect to the Source above the Background.
_Avoid_: Source, RenderPlan source layer

**Background**:
The visual intent rendered behind the Foreground.
_Avoid_: Canvas, Preview scene

**Shared Recipe**:
The project-wide visual intent inherited by every Enabled Target unless a Target Override explicitly changes part of it.
_Avoid_: Master icon, base layer, default-platform recipe

**Recipe Preset**:
A versioned, fingerprinted item in the offline Recipe Preset catalog that can first produce a deterministic before/after Shared Recipe diff, then be explicitly applied by value as exactly one recoverable project edit. Application preserves the Source, Enabled Targets, and every Target Override, records preset provenance, and never retains a live link to the catalog item.
_Avoid_: Live template, linked recipe, project variant

**Target Override**:
A sparse, explicit departure from the Shared Recipe for one Enabled Target; every unspecified field continues to inherit. It does not create another project or export variant.
_Avoid_: Platform recipe, copied recipe, target variant

**Artifact**:
A deterministic file required by an Enabled Target's delivery contract and generated from that target's resolved Shared Recipe and Target Override. Its size, format, and path are compiler-owned output properties, not independent editing contexts.
_Avoid_: Canvas, design variant, custom export

**Delivery Compilation Attempt**:
One immutable, snapshot-bound execution of the Delivery Compiler. It owns the exact Icon Project and dependency identities, schedules every Enabled Target with the active target prioritized, retains the resulting Artifact bytes, and publishes immutable Delivery Manifest revisions before finalizing Icon Doctor and Download without rendering twice.
_Avoid_: Mutable export session, background download job, gallery compiler

**Delivery Manifest**:
The sole revisioned file inventory for one Delivery Compilation Attempt. It records explicit per-target status and facts for real completed Artifacts only, never predicted paths or bytes; its final all-ready revision is Download's file authority, while Icon Doctor exposes a compatibility projection of the same entries.
_Avoid_: Predicted file tree, Doctor artifact list, ZIP plan

**Artifact Gallery**:
The read-only inspection surface for an Enabled Target's actual compiled Artifacts bound to the current immutable project snapshot, including their appearance, format, path, and status projected from the project's single Icon Doctor report. It never substitutes preview approximations, runs separate validation, or exports files; pending or failed compilation is explicit, and selecting an Artifact changes inspection only.
_Avoid_: Size editor, canvas gallery, export browser

**Scenario Gallery**:
The read-only collection of governed, fixture-backed Preview Contexts used to inspect platform situations. It is contextual simulation, not compiled Artifact evidence, official-toolchain proof, device certification, or Download authority.
_Avoid_: Artifact Gallery, device mockup proof, platform certification

**Live Preflight**:
A declared, snapshot-bound subset of canonical Icon Doctor rules whose inputs are available while editing. It is early partial feedback; the complete Icon Doctor result over the final Delivery Manifest remains the only Download-readiness authority.
_Avoid_: Live Doctor, complete validation, aesthetic score

**Layers**:
The lightweight, read-only desktop summary of how Foreground, its Source, and Background compose the active target and scope. It labels effective intent as Shared or Customized and can navigate to existing authoritative controls without creating another editing, comparison, diagnostic, or export authority.
_Avoid_: Layer editor, object stack, RenderPlan layers

**A/B Compare**:
A desktop Live Preview mode that places a frozen A · Baseline beside the editable B · Current in the same Preview Context. It is a temporary visual comparison, not a second project or export variant.
_Avoid_: A/B test, experiment, export variant, Compare Versions

**Icon Doctor**:
The export-readiness view that reports deterministic errors, reviewable warnings, and informational findings for the current immutable project snapshot.
_Avoid_: Linter, validation modal

**Compiler-first**:
The product stance that every creative operation remains part of one reproducible project whose success is a validated platform delivery. It advances delivery depth for existing Supported Targets and coverage through new Supported Targets in parallel, without sacrificing platform correctness, traceability, or a single delivery authority.
_Avoid_: General-purpose icon editor, logo designer, design playground

**Delivery Depth**:
The completeness and strength of compiler-owned guarantees for a Supported Target, including its artifact contract, deterministic diagnostics, official-toolchain consumability, integration guidance, and reproducibility. It excludes Public MVP Release Qualification and its browser, device, human, and task evidence.
_Avoid_: Release qualification, platform coverage, product maturity

**Target Slice**:
The smallest end-to-end, independently verifiable expansion of one target's delivery contract across platform rules, artifacts, diagnostics, integration guidance, and toolchain consumption. A Target Slice does not confer Supported Target status before the target's complete contract closes.
_Avoid_: Implementation phase, horizontal layer, platform support

**Extras Bundle**:
A separate, deterministic non-platform package derived from an immutable Icon Project snapshot and a bounded Extras request. It owns its own inventory and provenance and never enters the Delivery Manifest, Artifact Gallery, Icon Doctor readiness, or atomic platform Download.
_Avoid_: Supported Target, custom platform export, Delivery Manifest extension

**Project Share**:
The system file-sharing route for the exact bytes produced by canonical `.icon-project` Save. It creates no hosted project, share URL, alternate schema, or remote source of truth; Save remains the fallback.
_Avoid_: Share link, cloud project, JSON export

## Delivery Language

**Product MVP**:
The smallest usable Icon product capability set delivered for continued user learning through the Web Technical Preview. Each increment closes one usable user problem before deeper completeness or refinement, and its progress is independent of Public MVP Release Qualification.
_Avoid_: Public MVP, qualified release

**Web Technical Preview**:
The public delivery label for Product MVP while Public MVP Release Qualification remains incomplete.
_Avoid_: Web MVP, Public MVP preview, certified release

**Public MVP Release Qualification**:
The evidence gate that determines whether one frozen candidate may receive the Public MVP release claim. It gates that claim, not Product MVP delivery or Web Technical Preview improvements.
_Avoid_: Product roadmap, preview blocker, infrastructure milestone

**Public MVP**:
The release claim reserved for a single frozen candidate that has passed the complete product, native, browser, human, task, and device evidence contract.
_Avoid_: Live site, latest build, technical preview

## Current Target Baseline

The complete implementation ledger lives in `PLAN.md`; live work status belongs to the GitHub Issues tracker. #100 governs its product program and child tickets only, not independent maintenance, delivery, or qualification work.

- Android, iOS, and Web are Supported Targets and are enabled by default for a new Icon Project. `macos` is also Supported, but remains opt-in by default; its formal AppIcon delivery joins Preview, Icon Doctor, Artifact Gallery, and atomic Download only when explicitly enabled.
- `windows-win32` remains a Reserved Target. Its candidate compiler and fixtures do not make it user-enableable or part of Preview, Icon Doctor, Artifact Gallery, or atomic Download.
- Product MVP capabilities are delivered under the Web Technical Preview label. Public MVP Release Qualification is incomplete, so no current build, deployment, historical candidate, or partial native result carries a Public MVP claim.
