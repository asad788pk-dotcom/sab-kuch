#!/usr/bin/env bash
# SAB KUCH server: bring the code to GitHub's newest main and rebuild only what changed.
# Runs every 5 minutes from cron (setup.sh); does nothing when main has not changed.
#   bash deploy/server/update.sh           update if main changed
#   bash deploy/server/update.sh --force   rebuild and restart even if nothing changed
set -euo pipefail
cd "$(dirname "$0")/../.."
ENVF=deploy/server/.env.server
[ -f "$ENVF" ] || { echo "Pehle deploy/server/setup.sh chalayein."; exit 1; }
exec 9>/var/lock/sabkuch-update.lock
flock -n 9 || exit 0   # an update is already running

git fetch -q origin main
# Phone apps come from the GitHub release (not from the code); only when a newer one exists.
bash deploy/server/get-apks.sh || true
if [ "${1:-}" != "--force" ] && [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ]; then exit 0; fi
echo "$(date -Is) updating $(git rev-parse --short HEAD) -> $(git rev-parse --short origin/main)"
# The server never edits tracked files (its settings and secrets are git-ignored), so take main as it is.
git checkout -q -B main origin/main
bash deploy/server/get-apks.sh || true
# Updates of this script take effect from the next run.

# ARM servers: the database image is built here once (see deploy/server/postgis/Dockerfile).
PGIMG=$(sed -n 's/^POSTGRES_IMAGE=//p' "$ENVF" | tail -1)
if [ -n "$PGIMG" ] && [ "${PGIMG#sabkuch-}" != "$PGIMG" ] && ! docker image inspect "$PGIMG" >/dev/null 2>&1; then
  for try in 1 2 3; do docker build -q -t "$PGIMG" deploy/server/postgis && break; [ "$try" = 3 ] && exit 1; sleep 20; done
fi

DC=(docker compose -p sabkuch --env-file "$ENVF" -f docker-compose.yml -f deploy/server/docker-compose.server.yml --profile full)
for s in api pharmacy admin; do
  for try in 1 2 3; do "${DC[@]}" build -q "$s" && break; [ "$try" = 3 ] && exit 1; sleep 20; done
done
"${DC[@]}" up -d --remove-orphans
docker image prune -f >/dev/null

for i in $(seq 1 60); do
  if "${DC[@]}" exec -T api node -e "fetch('http://localhost:4000/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" 2>/dev/null; then
    echo "$(date -Is) ok, running $(git rev-parse --short HEAD)"; exit 0
  fi
  sleep 5
done
echo "$(date -Is) server did not answer after the update; see: ${DC[*]} logs api"
exit 1
