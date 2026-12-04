plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Firebase (phone notifications) only when its config file is present, so the app also builds without it.
if (file("google-services.json").exists()) apply(plugin = "com.google.gms.google-services")

// Release signing comes from the environment (see build-apk.sh), never from a file in the repository.
val releaseKeystore: String? = System.getenv("LUNE_KEYSTORE")

android {
    namespace = "app.vercel.lune_testapp.lune"
    // 37: permission_handler needs it (targetSdk stays on Flutter's default).
    compileSdk = 37
    ndkVersion = flutter.ndkVersion

    compileOptions {
        // flutter_local_notifications uses newer Java APIs; desugaring makes them work on older Android.
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // The same ID (and signing key) as the first Lune app, so this installs as an update over it.
        applicationId = "app.vercel.lune_testapp.twa"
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
    }

    signingConfigs {
        create("release") {
            if (releaseKeystore != null) {
                storeFile = file(releaseKeystore)
                storePassword = System.getenv("LUNE_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("LUNE_KEY_ALIAS")
                keyPassword = System.getenv("LUNE_KEY_PASSWORD")
            }
        }
    }

    // Compress the native libraries (WebRTC, Flutter) inside the APK: about half the download size, so it
    // fits the website's 25 MB file limit. Android unpacks them once at install.
    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName(if (releaseKeystore != null) "release" else "debug")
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
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.5")
}
