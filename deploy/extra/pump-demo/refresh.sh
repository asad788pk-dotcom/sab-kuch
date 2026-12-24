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
cp "$SRC/refresh.sh" $D/refresh.sh.new && mv $D/refresh.sh.new $D/refresh.sh   # agli baar naya tareeqa

# 3. Apna domain (jaise demo.khawajatraders.pk): jab us ka DNS (A record) isi server par aa jaye to wahi pata bhi chale,
#    Caddy khud https certificate le leta hai. Domain badalna ho to /opt/pumpdemo/domains.txt mein likhein.
ip4() { getent ahostsv4 "$1" 2>/dev/null | awk 'NR==1{print $1}' || true; }
MYIP=$(ip4 "$SITE"); [ -n "$MYIP" ] || MYIP=$(curl -fsS -m 5 https://checkip.amazonaws.com 2>/dev/null | tr -d ' \n' || true)
DOMS=$(cat $D/domains.txt 2>/dev/null || echo demo.khawajatraders.pk)
LIVE=""; FIRST=""
for dm in $DOMS; do
  dm=$(echo "$dm" | tr 'A-Z' 'a-z'); [[ "$dm" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || continue
  [ "$dm" = "demo.$SITE" ] && continue
  if [ -n "$MYIP" ] && [ "$(ip4 "$dm")" = "$MYIP" ]; then LIVE="$LIVE, $dm"; [ -n "$FIRST" ] || FIRST=$dm; fi
done
mkdir -p $D/data
# share links tabhi naye pate par jab us ka https chal pare (pehli baar certificate milne mein ek chakkar lagta hai)
[ -n "$FIRST" ] && ! curl -fsS -m 10 -o /dev/null "https://$FIRST/form/" 2>/dev/null && FIRST=""
if [ -n "$FIRST" ]; then [ "$(cat $D/data/public_host.txt 2>/dev/null || true)" = "$FIRST" ] || { echo "$FIRST" > $D/data/public_host.txt; chmod 644 $D/data/public_host.txt; }
else rm -f $D/data/public_host.txt; fi

# 4. Caddy ko demo ka pata (SAB KUCH ka Caddy deploy/server/extra/*.caddy parhta hai)
CF=$ROOT/deploy/server/extra/pumpdemo.caddy
WANT=$(printf 'demo.{$SITE_DOMAIN}%s {\n\tencode gzip\n\theader -Server\n\treverse_proxy pumpdemo:80\n}\n' "$LIVE")
if [ "$(cat "$CF" 2>/dev/null || true)" != "$WANT" ]; then
  printf '%s\n' "$WANT" > "$CF"
  C=$(docker ps -q --filter label=com.docker.compose.project=sabkuch --filter label=com.docker.compose.service=caddy | head -1)
  [ -n "$C" ] && docker exec "$C" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || true
  echo "$(date -Is) caddy ko demo.$SITE$LIVE bataya"
fi
