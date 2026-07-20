# Android toolchain fixture

This fixed, project-owned sample exercises legacy, round, adaptive, monochrome, and Play listing icon wiring. The adaptive layers use VectorDrawable, so raster fallback layers are intentionally absent.

Run structure-only checks on any supported Node host:

```sh
npm run toolchain:android:structure
```

Run the authoritative resource compilation and APK inspection with JDK 17 and an Android SDK that contains API 37 plus Build Tools 36.0.0:

```sh
JAVA_HOME=/path/to/jdk17 ANDROID_HOME=/path/to/android-sdk npm run toolchain:android
```

The command downloads the checksum-pinned Gradle 9.5.0 distribution into `.tmp/`, never installs global tools, and never accepts Android SDK licenses. A structure-only pass is not AAPT2, AGP, APK, Emulator, or Launcher evidence.
