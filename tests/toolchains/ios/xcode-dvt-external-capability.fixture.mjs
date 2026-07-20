export const xcodeDvtExternalCapabilityMessage = [
  'xcodebuild: error: Unable to find a destination matching the provided destination specifier:',
  '        { generic:1, platform:iOS }',
  '',
  '    Ineligible destinations for the "IconToolchain" scheme:',
  '        { platform:iOS, arch:arm64, id:dvtdevice-DVTiPhonePlaceholder-iphoneos:placeholder, name:Any iOS Device, error:iOS 26.5 is not installed. To use with Xcode, first download and install the platform }',
  '',
  '    Failure Reason: CoreSimulator 1051.50.0 is older than required CoreSimulator 1051.55.0.',
].join('\n')
