#!/bin/sh
# Make the signed Android app file for Google Play (.aab).
#   DOMAIN=example.com MYTRS_KEY_FILE=/safe/place/key.properties sh deploy/android.sh
# On Windows use Git Bash. BUILD_DIR must be a short path there (default /d/m): file
# names in this project are longer than Windows allows from a normal folder.
set -eu
: "${DOMAIN:?Set DOMAIN, for example DOMAIN=example.com}"
: "${MYTRS_KEY_FILE:?Set MYTRS_KEY_FILE to the properties file of the signing key}"
[ -f "$MYTRS_KEY_FILE" ] || { echo "No key file at $MYTRS_KEY_FILE" >&2; exit 1; }
cd "$(dirname "$0")/.."
BUILD_DIR="${BUILD_DIR:-/d/m}"
OUT="${OUT:-$PWD/apps/app/build}"

# Copy the source only, never folders that git ignores.
if [ -e "$BUILD_DIR" ] && [ ! -f "$BUILD_DIR/.mytrs-build" ]; then
  echo "$BUILD_DIR exists and was not made by this script. Set BUILD_DIR to another folder." >&2
  exit 1
fi
mkdir -p "$BUILD_DIR" "$OUT"
touch "$BUILD_DIR/.mytrs-build"
# Screens that were removed or renamed since the last build must not stay in the app.
rm -rf "$BUILD_DIR/apps/app/app" "$BUILD_DIR/apps/app/src" "$BUILD_DIR/packages/shared/src" "$BUILD_DIR/packages/shared/dist"
git ls-files -co --exclude-standard | while IFS= read -r f; do if [ -f "$f" ]; then printf '%s\n' "$f"; fi; done |
  tar -cf - -T - | tar -xf - -C "$BUILD_DIR"

EXPO_PUBLIC_API_URL="https://api.$DOMAIN"
EXPO_PUBLIC_META_APP_ID="$(node -p "require('./apps/app/eas.json').build.production.env.EXPO_PUBLIC_META_APP_ID")"
export EXPO_PUBLIC_API_URL EXPO_PUBLIC_META_APP_ID MYTRS_KEY_FILE

cd "$BUILD_DIR"
pnpm install --frozen-lockfile --prefer-offline --config.virtual-store-dir-max-length=40
pnpm --filter @pw/shared build
cd apps/app/android
# armeabi-v7a is for older and cheaper phones.
NODE_ENV=production ./gradlew :app:createBundleReleaseJsAndAssets --rerun :app:bundleRelease --console=plain --max-workers=4 \
  -PreactNativeArchitectures=armeabi-v7a,arm64-v8a \
  "-Dorg.gradle.jvmargs=-Xmx3g -XX:MaxMetaspaceSize=1g"
AAB=app/build/outputs/bundle/release/app-release.aab
unzip -p "$AAB" base/assets/index.android.bundle | grep -a -q -F "$EXPO_PUBLIC_API_URL" || {
  echo "The app file does not hold the address $EXPO_PUBLIC_API_URL. Do not use it." >&2
  exit 1
}
cp "$AAB" "$OUT/myTRS.aab"
echo "Made $OUT/myTRS.aab for $EXPO_PUBLIC_API_URL"
