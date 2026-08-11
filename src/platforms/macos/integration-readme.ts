export function serializeMacosCandidateIntegrationReadme(): string {
  return '# macOS AppIcon candidate\n\n'
    + 'Copy `Assets.xcassets/AppIcon.appiconset` into the app asset catalog, then select `AppIcon` as the target App Icon set in Xcode. The candidate contains every 1x and 2x slot for 16, 32, 128, 256, and 512 point sizes.\n\n'
    + 'This governed Target Slice is dormant and default-disabled. It is not a Supported Target while separate official Xcode acceptance is pending. Run that acceptance before changing the registry status.\n\n'
    + 'Layered Icon Composer output is intentionally absent; this slice contains flattened AppIcon PNG files and `Contents.json` only.\n'
}

export function serializeMacosFormalIntegrationReadme(): string {
  return '# macOS AppIcon delivery\n\n'
    + 'Copy `Assets.xcassets/AppIcon.appiconset` into the app asset catalog, then select `AppIcon` as the target App Icon set in Xcode. The delivery contains every 1x and 2x slot for 16, 32, 128, 256, and 512 point sizes.\n\n'
    + 'Layered Icon Composer output is intentionally absent; this delivery contains flattened AppIcon PNG files and `Contents.json` only.\n'
}
