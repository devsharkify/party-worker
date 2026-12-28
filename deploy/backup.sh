#!/bin/sh
# Runs ON THE SERVER: database + uploaded photos to /opt/backups/partyworker.
# Nightly database copies are kept 14 days. Copy them off this server too.
set -eu
KIND=${1:-manual}
OUT=/opt/backups/partyworker
STAMP=$(date +%Y%m%d-%H%M%S)
umask 077
mkdir -p "$OUT"
cd /opt/partyworker
# Written under a temporary name first, so a half backup never looks finished.
docker compose exec -T postgres pg_dump -U party -Fc party_worker > "$OUT/db-$KIND-$STAMP.dump.part"
mv "$OUT/db-$KIND-$STAMP.dump.part" "$OUT/db-$KIND-$STAMP.dump"
if [ "$KIND" = nightly ]; then
  docker run --rm -v partyworker_media:/media:ro -v "$OUT":/out redis:7-alpine tar czf "/out/media-nightly-$STAMP.tgz" -C /media .
  find "$OUT" -name 'db-nightly-*.dump' -mtime +14 -delete
  find "$OUT" -name 'media-nightly-*.tgz' -mtime +3 -delete
fi
echo "Backup written: $OUT/db-$KIND-$STAMP.dump"
