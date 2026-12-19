#!/usr/bin/env bash
# SAB KUCH server: daily database backup to /root/sabkuch-backups (keeps 14 days). Run by cron from setup.sh.
# If BACKUP_UPLOAD_URL is set in .env.server (an Oracle bucket write link, see ORACLE-PARHEIN.txt step 8), each backup
# and a copy of the server settings also go to that bucket, so nothing is lost even if the server itself is gone.
set -euo pipefail
cd "$(dirname "$0")/../.."
ENVF=deploy/server/.env.server
DIR=${SABKUCH_BACKUP_DIR:-/root/sabkuch-backups}
mkdir -p "$DIR" && chmod 700 "$DIR"
NAME="sab_kuch-$(date +%F).dump"
docker compose -p sabkuch --env-file "$ENVF" -f docker-compose.yml -f deploy/server/docker-compose.server.yml \
  exec -T postgres pg_dump -U sab -d sab_kuch -Fc > "$DIR/$NAME"
find "$DIR" -name 'sab_kuch-*.dump' -mtime +14 -delete
echo "$(date -Is) backup ok: $NAME"

URL=$(sed -n 's/^BACKUP_UPLOAD_URL=//p' "$ENVF" | tail -1)
if [ -n "$URL" ]; then
  URL=${URL%/}
  # The settings file holds the keys that open locked data (bank numbers, staff authenticators); a new server needs it.
  if curl -fsS --retry 3 -T "$DIR/$NAME" "$URL/$NAME" && curl -fsS --retry 3 -T "$ENVF" "$URL/sabkuch-settings.env"; then
    echo "$(date -Is) copied off the server: $NAME"
  else
    echo "$(date -Is) COPY OFF THE SERVER FAILED (check BACKUP_UPLOAD_URL and its expiry date)"
  fi
fi
