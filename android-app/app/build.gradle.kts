plugins {
    id("com.android.application")
}

// Release signing comes from the environment (see build-apk.sh), never from a file in the repository.
val releaseKeystore: String? = System.getenv("LUNE_KEYSTORE")

android {
    namespace = "app.lune.shell"
    compileSdk = 36

    defaultConfig {
        // The same ID and signing key as the earlier Lune apps, so this installs as an update over them. The
        // version code must stay above every earlier build: the Flutter per-type builds went up to 4010.
        applicationId = "app.vercel.lune_testapp.twa"
        minSdk = 26
        targetSdk = 36
        versionCode = 5000
        versionName = "3.0.0"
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

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName(if (releaseKeystore != null) "release" else "debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}
