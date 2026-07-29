# Scope the initial macOS target to an asset catalog

Icon defines its initial macOS Supported Target, persisted under the target ID `macos`, as a complete multi-size AppIcon asset catalog with integration guidance and Xcode toolchain verification. Layered Icon Composer output remains a future Target Slice because requiring it now would couple platform coverage to deferred creative-layer semantics even though Apple continues to support flattened app icons and macOS asset catalogs.
