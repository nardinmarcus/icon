plugins {
    id("com.android.application")
}

android {
    namespace = "dev.icon.toolchain"
    compileSdk {
        version = release(37) {
            minorApiLevel = 0
        }
    }
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "dev.icon.toolchain"
        minSdk = 21
        targetSdk = 37
        versionCode = 1
        versionName = "1.0"
    }
}
