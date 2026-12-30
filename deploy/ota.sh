#!/bin/sh
# Send app changes to phones without a store release.
#   DOMAIN=example.com sh deploy/ota.sh "what changed"
set -eu
: "${DOMAIN:?Set DOMAIN, for example DOMAIN=example.com}"
MESSAGE="${1:?Say in a few words what changed}"
cd "$(dirname "$0")/../apps/app"

# `eas update` does not read the addresses in eas.json. Without this, every phone
# would be sent an app that looks for its server on the phone itself.
EXPO_PUBLIC_API_URL="https://api.$DOMAIN"
EXPO_PUBLIC_META_APP_ID="$(node -p "require('./eas.json').build.production.env.EXPO_PUBLIC_META_APP_ID")"
export EXPO_PUBLIC_API_URL EXPO_PUBLIC_META_APP_ID NODE_ENV=production

curl -fsS -o /dev/null --max-time 15 "$EXPO_PUBLIC_API_URL/health" || {
  echo "The server at $EXPO_PUBLIC_API_URL does not answer. Nothing was sent." >&2
  exit 1
}

in_json="$(node -p "require('./app.json').expo.runtimeVersion")"
grep -q "name=\"expo_runtime_version\">$in_json<" android/app/src/main/res/values/strings.xml || {
  echo "runtimeVersion differs between app.json and strings.xml. Nothing was sent." >&2
  exit 1
}

(cd ../.. && pnpm --filter @pw/shared build)
npx eas-cli update --channel production --platform android --message "$MESSAGE" --clear-cache --non-interactive
