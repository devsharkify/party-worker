#!/bin/sh
# Runs ON THE SERVER, started by release.sh. Builds, backs up, updates the
# database, starts the new version, and goes back to the old one if it is unwell.
set -eu
DOMAIN=$1
ROOT=/opt/partyworker
cd "$ROOT"
[ -f .env ] || { echo "Missing $ROOT/.env - run setup-env.sh first"; exit 1; }
PORT=$(sed -n 's/^HOST_PORT=//p' .env)
PORT=${PORT:-3601}

command -v docker >/dev/null || { echo "Docker is not installed on this server"; exit 1; }
if [ "$DOMAIN" != "none" ] && ! grep -q "conf.d" /etc/caddy/Caddyfile 2>/dev/null; then
  echo "Caddy must be installed, with 'import /etc/caddy/conf.d/*.caddy' in /etc/caddy/Caddyfile"
  exit 1
fi

has_previous() { docker image inspect partyworker-api:previous >/dev/null 2>&1; }

docker build -q -f src/deploy/Dockerfile -t partyworker-api:next src
cp src/deploy/docker-compose.yml docker-compose.yml
if docker image inspect partyworker-api:latest >/dev/null 2>&1; then
  docker tag partyworker-api:latest partyworker-api:previous
fi

docker compose up -d --wait postgres redis
sh src/deploy/backup.sh before-release
docker tag partyworker-api:next partyworker-api:latest

# Additive changes only: Prisma stops here if a change would delete data.
if ! docker compose run --rm --no-deps api node_modules/.bin/prisma db push --skip-generate; then
  echo "Database update refused. The running version was not touched."
  if has_previous; then docker tag partyworker-api:previous partyworker-api:latest; fi
  exit 1
fi

if ! docker compose up -d --wait --wait-timeout 120 api; then
  echo "New version is not healthy:"
  docker compose logs --tail 40 api
  if has_previous; then
    docker tag partyworker-api:previous partyworker-api:latest
    docker compose up -d --wait --wait-timeout 120 api && echo "Went back to the previous version."
  fi
  exit 1
fi

# Websites: put the new folders in place and keep the old ones, dated.
STAMP=$(date +%Y%m%d-%H%M%S)
mkdir -p web old
for site in app admin; do
  if [ -d "web/$site" ]; then mv "web/$site" "old/$site-$STAMP"; fi
  mv "incoming/$site" "web/$site"
done
chmod -R a+rX web

if [ "$DOMAIN" != "none" ]; then
  CONF=/etc/caddy/conf.d/partyworker.caddy
  if [ -f "$CONF" ]; then cp "$CONF" "$ROOT/partyworker.caddy.previous"; fi
  sed "s/__DOMAIN__/$DOMAIN/g; s/__PORT__/$PORT/g" src/deploy/caddy.template > "$CONF"
  if caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1; then
    systemctl reload caddy
  else
    # A bad file here would block every site on this server.
    mv "$CONF" "$ROOT/partyworker.caddy.refused"
    if [ -f "$ROOT/partyworker.caddy.previous" ]; then cp "$ROOT/partyworker.caddy.previous" "$CONF"; fi
    echo "Caddy refused the new site file; the old settings are back."
    exit 1
  fi
  # 21:30 UTC = 03:00 IST
  printf '30 21 * * * root sh %s/src/deploy/backup.sh nightly >> /var/log/partyworker-backup.log 2>&1\n' "$ROOT" \
    > /etc/cron.d/partyworker-backup
fi

curl -fsS "http://127.0.0.1:$PORT/health"
echo
echo "Released."
