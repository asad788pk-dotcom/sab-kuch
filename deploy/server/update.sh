#!/usr/bin/env bash
# SAB KUCH server: bring the code to GitHub's newest main and restart only what changed.
# Runs every 5 minutes from cron (setup.sh); does nothing when main has not changed.
#   bash deploy/server/update.sh           update if main changed
#   bash deploy/server/update.sh --force   take everything again and restart even if nothing changed
# The API and the two panels are not built here: GitHub builds them (.github/workflows/server-images.yml) and this
# script downloads the ready image, so a 2 GB server is enough. While GitHub is still building (usually 5-10 minutes
# after a change), the server keeps running the old version and tries again on the next run.
# Building here is only a fallback: on an ARM server, when SERVER_IMAGES=build is in .env.server, or when GitHub has
# not made the image within IMAGE_WAIT_MIN minutes (default 40) of the change.
set -euo pipefail
cd "$(dirname "$0")/../.."
ENVF=deploy/server/.env.server
[ -f "$ENVF" ] || { echo "Pehle deploy/server/setup.sh chalayein."; exit 1; }
exec 9>/var/lock/sabkuch-update.lock
flock -n 9 || exit 0   # an update is already running

REPO=asad788pk-dotcom/sab-kuch
DONE=deploy/server/.deployed        # the main commit that is running now (git-ignored)
setting() { sed -n "s/^$1=//p" "$ENVF" | tail -1; }
FORCE=0; [ "${1:-}" = "--force" ] && FORCE=1

git fetch -q origin main
# Phone apps come from the GitHub release (not from the code); only when a newer one exists.
bash deploy/server/get-apks.sh || true
TARGET=$(git rev-parse origin/main)
# No $DONE yet (a server set up before this file existed): take the ready images once, like any update.
if [ "$FORCE" = 0 ] && [ "$(cat "$DONE" 2>/dev/null)" = "$TARGET" ]; then exit 0; fi
short=$(git rev-parse --short "$TARGET")

# 1. Get the three images for the new code while the old version keeps running.
# images.sh as it is in the new code (its list of what each image is made from may have changed).
NEXT=deploy/server/.images-next.sh
git show "$TARGET:deploy/server/images.sh" > "$NEXT"
IMG=(bash "$NEXT")
ARCH=$("${IMG[@]}" arch)
MODE=$(setting SERVER_IMAGES); MODE=${MODE:-download}
WAIT=$(setting IMAGE_WAIT_MIN); WAIT=${WAIT:-40}
AGE_MIN=$(( ( $(date +%s) - $(git log -1 --format=%ct "$TARGET") ) / 60 ))
BUILD_HERE=0
[ "$MODE" = build ] && BUILD_HERE=1
[ "$ARCH" = amd64 ] || BUILD_HERE=1       # GitHub makes Intel/AMD images only
missing=""
if [ "$BUILD_HERE" = 0 ]; then
  for s in $("${IMG[@]}" services); do
    h=$("${IMG[@]}" hash "$s" "$TARGET")
    docker image inspect "sabkuch/$s:$h" >/dev/null 2>&1 && continue
    f=$("${IMG[@]}" file "$s" "$TARGET")
    tmp=$(mktemp /var/tmp/sabkuch-image.XXXXXX)
    if curl -fsL --retry 3 -o "$tmp" "https://github.com/$REPO/releases/download/server-images/$f" \
       && gunzip -c "$tmp" | docker load -q >/dev/null && docker image inspect "sabkuch/$s:$h" >/dev/null 2>&1; then
      echo "$(date -Is) downloaded $s image $h"
    else
      missing="$missing $s"
    fi
    rm -f "$tmp"
  done
  if [ -n "$missing" ]; then
    if [ "$AGE_MIN" -lt "$WAIT" ]; then
      [ "$FORCE" = 1 ] && echo "GitHub abhi$missing bana raha hai (badli $AGE_MIN minute pehle). Purana version chal raha hai; 5 minute mein khud dobara koshish hogi."
      exit 0
    fi
    echo "$(date -Is) GitHub did not make$missing within $WAIT minutes; building here (needs memory)."
    BUILD_HERE=1
  fi
fi

# 2. Take the new code (the server never edits tracked files: settings and secrets are git-ignored).
echo "$(date -Is) updating $(git rev-parse --short HEAD) -> $short"
git checkout -q -B main "$TARGET"
bash deploy/server/get-apks.sh || true
# Updates of this script take effect from the next run.

# ARM servers: the database image is built here once (see deploy/server/postgis/Dockerfile).
PGIMG=$(setting POSTGRES_IMAGE)
if [ -n "$PGIMG" ] && [ "${PGIMG#sabkuch-}" != "$PGIMG" ] && ! docker image inspect "$PGIMG" >/dev/null 2>&1; then
  for try in 1 2 3; do docker build -q -t "$PGIMG" deploy/server/postgis && break; [ "$try" = 3 ] && exit 1; sleep 20; done
fi

for s in $(bash deploy/server/images.sh services); do
  h=$(bash deploy/server/images.sh hash "$s")
  if ! docker image inspect "sabkuch/$s:$h" >/dev/null 2>&1; then
    [ "$BUILD_HERE" = 1 ] || echo "$(date -Is) image $s $h not downloaded; building here (needs memory)."
    for try in 1 2 3; do bash deploy/server/images.sh build "$s" "sabkuch/$s:$h" >/dev/null && break; [ "$try" = 3 ] && exit 1; sleep 20; done
  fi
  docker tag "sabkuch/$s:$h" "sabkuch/$s:current"
done

# 3. Restart what changed. The Oracle helper (keepawake) runs only where KEEP_MEMORY_PCT is above 0.
PROFILES=(--profile full)
[ "$(setting KEEP_MEMORY_PCT)" -gt 0 ] 2>/dev/null && PROFILES+=(--profile oracle)
DC=(docker compose -p sabkuch --env-file "$ENVF" -f docker-compose.yml -f deploy/server/docker-compose.server.yml "${PROFILES[@]}")
"${DC[@]}" up -d --remove-orphans
if [ "${#PROFILES[@]}" = 2 ]; then   # no Oracle helper here: stop it if an older version had started it
  docker ps -aq --filter label=com.docker.compose.project=sabkuch --filter label=com.docker.compose.service=keepawake |
    xargs -r docker rm -f >/dev/null
fi

# Old images: keep only the running one of each.
for s in $(bash deploy/server/images.sh services); do
  h=$(bash deploy/server/images.sh hash "$s")
  docker image ls "sabkuch/$s" --format '{{.Tag}}' | grep -vx -e current -e "$h" | sed "s|^|sabkuch/$s:|" | xargs -r docker rmi -f >/dev/null 2>&1 || true
done
docker image prune -f >/dev/null

for i in $(seq 1 60); do
  if "${DC[@]}" exec -T api node -e "fetch('http://localhost:4000/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" 2>/dev/null; then
    echo "$TARGET" > "$DONE"
    echo "$(date -Is) ok, running $short"; exit 0
  fi
  sleep 5
done
echo "$(date -Is) server did not answer after the update; see: ${DC[*]} logs api"
exit 1
