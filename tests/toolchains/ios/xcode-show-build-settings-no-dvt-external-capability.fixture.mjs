export const xcodeShowBuildSettingsNoDvtExternalCapabilityMessage = [
  '2026-01-01 00:00:00.000 xcodebuild[100:200] Writing error result bundle to /var/folders/aa/sanitized0000000000000000000000/T/ResultBundle_2026-01-01_00-00-0000.xcresult',
  'xcodebuild: error: Could not configure request to show build settings: Unable to find a destination matching the provided destination specifier:',
  '\t\t{ generic:1, platform:iOS }',
  '',
  '\tIneligible destinations for the "IconToolchain" scheme:',
  '\t\t{ platform:iOS, id:dvtdevice-DVTiPhonePlaceholder-iphoneos:placeholder, name:Any iOS Device, error:iOS 26.5 is not installed. Please download and install the platform from Xcode > Settings > Components. }',
].join('\n')
