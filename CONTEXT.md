# Icon Compiler

Icon is a local-first workbench for turning one source and one shared recipe into validated Android, iOS, and Web app-icon assets.

## Language

**Workbench**:
The single operational surface where an Icon Project is configured, previewed, validated, saved, and exported. It is not a marketing landing page.
_Avoid_: Homepage, hero page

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
The product stance that every creative operation remains part of one reproducible project whose success is a validated platform delivery. Creative breadth is permitted, but never at the expense of platform correctness, traceability, or a single delivery authority.
_Avoid_: General-purpose icon editor, logo designer, design playground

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
