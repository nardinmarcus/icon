# iOS toolchain fixture

This minimal SwiftUI project exists only to prove that the fixed app-icon artifact contract is accepted by the pinned Xcode baseline. It is not product application code.

The fixture deliberately enables Any, Dark, and Tinted variants so all candidate selectors are exercised. Clear presentations are system-derived and have no source file.

Run the structural checks on any supported Node host:

```sh
npm run toolchain:ios:preflight
```

Run the authoritative device and simulator builds only with full Xcode 26.6 (17F113) and the iOS 26.5 SDK:

```sh
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer npm run toolchain:ios
```

The command never changes the global `xcode-select` setting, does not sign the app, and does not request provisioning updates. A structural preflight is not an Xcode or App Store Connect acceptance result.
