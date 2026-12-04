#!/usr/bin/env bash
# Builds the signed release APK of the Lune Flutter app with the same key as the first Lune app, so it
# installs as an update. The key and its passwords are read from the PWABuilder package in
# ~/Downloads/lune-apps at build time, kept in a private temporary folder, and never printed.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/development/flutter/bin:$HOME/development/jdk-17/bin:$PATH"
export JAVA_HOME="$HOME/development/jdk-17" ANDROID_HOME="$HOME/Android/Sdk"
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
flutter build apk --release "$@"
# app-release.apk (every phone type), or one per type with --split-per-abi (app-arm64-v8a-release.apk …).
for apk in build/app/outputs/flutter-apk/app-*release.apk; do
  name=$(basename "$apk" .apk | sed 's/^app-//; s/-\{0,1\}release$//')
  out="$HOME/Downloads/lune-apps/Lune-flutter${name:+-$name}.apk"
  cp "$apk" "$out"
  echo "APK: $out ($(du -h "$apk" | cut -f1))"
done
