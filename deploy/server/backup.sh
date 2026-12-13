#!/usr/bin/env bash
# SAB KUCH server: daily database backup to /root/sabkuch-backups (keeps 14 days). Run by cron from setup.sh.
# Copy these files off the server now and then (they live on the same disk as the database).
set -euo pipefail
cd "$(dirname "$0")/../.."
DIR=/root/sabkuch-backups
mkdir -p "$DIR" && chmod 700 "$DIR"
docker compose -p sabkuch --env-file deploy/server/.env.server -f docker-compose.yml -f deploy/server/docker-compose.server.yml \
  exec -T postgres pg_dump -U sab -d sab_kuch -Fc > "$DIR/sab_kuch-$(date +%F).dump"
find "$DIR" -name 'sab_kuch-*.dump' -mtime +14 -delete
echo "$(date -Is) backup ok: $(ls -1 "$DIR" | tail -1)"
