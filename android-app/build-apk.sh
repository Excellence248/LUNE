#!/usr/bin/env bash
# Builds the signed Lune Android app (the live website plus Lune's own notifier) with the same key as
# every earlier Lune app, so it installs as an update. The key and its passwords are read from the
# PWABuilder package in ~/Downloads/lune-apps at build time, kept in a private temporary folder, and
# never printed.
set -euo pipefail
cd "$(dirname "$0")"
export JAVA_HOME="$HOME/development/jdk-17" ANDROID_HOME="$HOME/Android/Sdk"
export PATH="$JAVA_HOME/bin:$PATH"
[ -f local.properties ] || printf 'sdk.dir=%s\n' "$ANDROID_HOME" > local.properties
PACKAGE="$HOME/Downloads/lune-apps/lune-android-package.zip"
SECRETS="$(mktemp -d)"
chmod 700 "$SECRETS"
trap 'rm -rf "$SECRETS"' EXIT
unzip -q -o "$PACKAGE" signing.keystore signing-key-info.txt -d "$SECRETS"
field() { sed -n "s/^$1: //p" "$SECRETS/signing-key-info.txt" | head -1 | tr -d '\r'; }
export LUNE_KEYSTORE="$SECRETS/signing.keystore"
export LUNE_KEYSTORE_PASSWORD="$(field 'Key store password')"
export LUNE_KEY_PASSWORD="$(field 'Key password')"
export LUNE_KEY_ALIAS="$(field 'Key alias')"
./gradlew --no-daemon -q assembleRelease
cp app/build/outputs/apk/release/app-release.apk "$HOME/Downloads/lune-apps/Lune-android.apk"
echo "APK: $HOME/Downloads/lune-apps/Lune-android.apk ($(du -h app/build/outputs/apk/release/app-release.apk | cut -f1))"
