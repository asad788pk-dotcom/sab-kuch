#!/usr/bin/env bash
# Pump demo: har 5 minute (cron). Naya demo code aaya ho to lagata hai, aur demo ko chalta rakhta hai.
# Gaahakon ka data (/opt/pumpdemo/data) kabhi nahi mitata.
set -euo pipefail
D=/opt/pumpdemo
SRC=${PUMPDEMO_SRC:-$(cat $D/src 2>/dev/null || true)}
[ -n "$SRC" ] && [ -f "$SRC/payload.enc" ] || { echo "$(date -Is) demo ki files nahi milin ($SRC)"; exit 0; }
exec 9>/var/lock/pumpdemo.lock; flock -n 9 || exit 0
ROOT=$(cd "$SRC/../../.." && pwd)                 # SAB KUCH ka folder
ENVF=$ROOT/deploy/server/.env.server
SITE=$(sed -n 's/^SITE_DOMAIN=//p' "$ENVF" | tail -1)

# 1. Naya code (encrypted) aaya ho to kholein
CHANGED=0
NEW=$(sha256sum "$SRC/payload.enc" | cut -d' ' -f1)
if [ "$NEW" != "$(cat $D/.payload.sha 2>/dev/null || true)" ]; then
  T=$(mktemp -d)
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:$D/.key -in "$SRC/payload.enc" -out "$T/p.tgz"
  mkdir "$T/app" && tar xzf "$T/p.tgz" -C "$T/app"
  [ -f $D/app/api/config.php ] && cp $D/app/api/config.php "$T/app/api/config.php"
  rm -rf $D/app.old; [ -d $D/app ] && mv $D/app $D/app.old; mv "$T/app" $D/app; rm -rf "$T" $D/app.old
  chmod -R a+rX $D/app
  echo "$NEW" > $D/.payload.sha; CHANGED=1
  echo "$(date -Is) demo code taaza: ${NEW:0:12}"
fi
cp "$SRC/apache.conf" $D/apache.conf
cp "$SRC/docker-compose.yml" $D/docker-compose.yml

# 2. Demo chalta rahe (SAB KUCH ka network maujood ho tab)
if docker network inspect sabkuch_default >/dev/null 2>&1; then
  if [ "$CHANGED" = 1 ]; then docker compose -f $D/docker-compose.yml up -d --force-recreate --quiet-pull >/dev/null 2>&1   # nayi files ke sath dobara
  else docker compose -f $D/docker-compose.yml up -d --quiet-pull >/dev/null 2>&1 || docker compose -f $D/docker-compose.yml up -d --force-recreate >/dev/null 2>&1; fi
fi
# 2b. Roz ka pura backup (sab gaahakon ka data): din mein ek baar /opt/pumpdemo/data/backups mein, 14 din
if [ ! -f "$D/data/backups/demo-$(TZ=Asia/Karachi date +%F).sqlite" ] && docker network inspect sabkuch_default >/dev/null 2>&1; then
  docker compose -f $D/docker-compose.yml exec -T -u www-data web php /var/www/html/api/cli_backup.php 2>&1 | tail -1 || true
fi
cp "$SRC/refresh.sh" $D/refresh.sh.new && mv $D/refresh.sh.new $D/refresh.sh   # agli baar naya tareeqa

rm -f $D/data/public_host.txt   # demo sirf isi server ke pate par

# 3. Caddy ko demo ka pata (SAB KUCH ka Caddy deploy/server/extra/*.caddy parhta hai)
CF=$ROOT/deploy/server/extra/pumpdemo.caddy
WANT=$(printf 'demo.{$SITE_DOMAIN} {\n\tencode gzip\n\theader -Server\n\treverse_proxy pumpdemo:80\n}\n')
if [ "$(cat "$CF" 2>/dev/null || true)" != "$WANT" ]; then
  printf '%s\n' "$WANT" > "$CF"
  C=$(docker ps -q --filter label=com.docker.compose.project=sabkuch --filter label=com.docker.compose.service=caddy | head -1)
  [ -n "$C" ] && docker exec "$C" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || true
  echo "$(date -Is) caddy ko demo.$SITE bataya"
fi
