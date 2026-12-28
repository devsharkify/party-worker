#!/bin/sh
# Runs ON YOUR PC (Git Bash), from the repository root:
#   SERVER=root@<server ip> DOMAIN=<your domain> sh deploy/release.sh
# Uploads the committed code (HEAD) and freshly built websites, then releases.
set -eu
: "${SERVER:?set SERVER=root@<server ip>}" "${DOMAIN:?set DOMAIN=<your domain>}"
API_URL=${API_URL:-https://api.$DOMAIN}
cd "$(git rev-parse --show-toplevel)"
if [ -n "$(git status --porcelain)" ]; then
  echo "There are uncommitted changes. Commit first, so the release matches the repository."
  exit 1
fi

pnpm install --frozen-lockfile
pnpm --filter @pw/shared build
EXPO_PUBLIC_API_URL=$API_URL pnpm --filter @pw/app export:web
NODE_ENV=production NEXT_PUBLIC_API_URL=$API_URL pnpm --filter @pw/admin build

# Every release arrives in its own folder, so a broken upload never mixes with the running one.
UP=/opt/partyworker/uploads/$(date +%Y%m%d-%H%M%S)
ssh "$SERVER" "mkdir -p $UP/src $UP/web/app $UP/web/admin"
git archive HEAD | ssh "$SERVER" "tar x -C $UP/src"
tar c -C apps/app/dist . | ssh "$SERVER" "tar x -C $UP/web/app"
tar c -C apps/admin/out . | ssh "$SERVER" "tar x -C $UP/web/admin"
ssh "$SERVER" "set -e; cd /opt/partyworker; mkdir -p old
  if [ -d src ]; then mv src old/src-\$(date +%s); fi
  if [ -d incoming ]; then mv incoming old/incoming-\$(date +%s); fi
  mv $UP/src src; mv $UP/web incoming
  sh src/deploy/setup-env.sh '$DOMAIN'
  sh src/deploy/remote-release.sh '$DOMAIN'"
