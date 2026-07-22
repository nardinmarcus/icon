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

**Icon Doctor**:
The export-readiness view that reports deterministic errors, reviewable warnings, and informational findings for the current immutable project snapshot.
_Avoid_: Linter, validation modal
