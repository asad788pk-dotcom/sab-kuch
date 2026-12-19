#!/usr/bin/env bash
# SAB KUCH server: put a database backup back (for example on a new server after the old one was lost).
# REPLACES all data on this server with the backup's data.
#   bash /opt/sabkuch/deploy/server/restore.sh /root/sabkuch-backups/sab_kuch-2026-12-20.dump
#   bash /opt/sabkuch/deploy/server/restore.sh "https://...download link of a .dump file..."
# On a new server, first put the old sabkuch-settings.env in place as deploy/server/.env.server (same keys), then run
# setup.sh, then this.
set -euo pipefail
cd "$(dirname "$0")/../.."
ENVF=deploy/server/.env.server
SRC=${1:-}
[ -n "$SRC" ] || { echo "Backup file ka naam ya link dein: bash $0 <file ya link>"; exit 1; }
[ -f "$ENVF" ] || { echo "Pehle deploy/server/setup.sh chalayein."; exit 1; }
if [ "${SRC#http}" != "$SRC" ]; then
  curl -fsSL --retry 3 -o /root/sabkuch-restore.dump "$SRC"
  SRC=/root/sabkuch-restore.dump
fi
[ -s "$SRC" ] || { echo "File nahi mili: $SRC"; exit 1; }
echo "Is server ka SARA maujooda data mit kar backup wala data aa jayega."
read -r -p "Aage barhne ke liye HAAN likhein: " ok
[ "$ok" = HAAN ] || { echo "Kuch nahi badla."; exit 1; }

DC=(docker compose -p sabkuch --env-file "$ENVF" -f docker-compose.yml -f deploy/server/docker-compose.server.yml --profile full)
"${DC[@]}" stop api
"${DC[@]}" exec -T postgres dropdb -U sab --if-exists --force sab_kuch
"${DC[@]}" exec -T postgres createdb -U sab sab_kuch
"${DC[@]}" exec -T postgres pg_restore -U sab -d sab_kuch --no-owner < "$SRC" \
  || echo "(pg_restore ne kuch warnings di; neeche api chalne ka nateeja dekhein)"
"${DC[@]}" start api
echo "Backup wapas aa gaya. 1-2 minute baad apps kholein."
