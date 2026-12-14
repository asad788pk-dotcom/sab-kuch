plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "pk.sabkuch.customer_app"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        // Needed by the notification plugin (bell when a pharmacy sends a bill).
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "pk.sabkuch.customer_app"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        // Plain http:// only in the phone test build (SK_CLEARTEXT=true, .github/workflows/phone-test-apks.yml).
        manifestPlaceholders["cleartext"] = System.getenv("SK_CLEARTEXT") ?: "false"
    }

    // Phone test builds are signed with one fixed test key (kept encrypted in the repo, unlocked in CI by the
    // APK_KEY_PASSWORD secret), so a new APK installs over the old one without uninstalling. Without that key
    // (local builds, or before the secret is set) the debug key is used, as before. Not the Play Store key.
    val skKeystore = System.getenv("SK_KEYSTORE")?.let { file(it) }?.takeIf { it.exists() }
    signingConfigs {
        if (skKeystore != null) {
            create("skTest") {
                storeFile = skKeystore
                storePassword = System.getenv("SK_KEY_PASSWORD")
                keyAlias = "sabkuch-test"
                keyPassword = System.getenv("SK_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = if (skKeystore != null) signingConfigs.getByName("skTest") else signingConfigs.getByName("debug")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
}
