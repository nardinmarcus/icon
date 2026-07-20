export function serializeIosIntegrationReadme(): string {
  return '# iOS AppIcon\n\n'
    + 'Copy AppIcon.appiconset into Assets.xcassets. The MVP always emits Any and emits Dark or Tinted only when that appearance is explicitly enabled.\n\n'
    + 'Dark preserves the resolved recipe and must contain transparency. Tinted is converted to grayscale after final composition while preserving alpha. iOS applies the system icon mask; do not pre-mask these files. Clear presentations are system-derived.\n'
}
