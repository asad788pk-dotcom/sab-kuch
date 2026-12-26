#!/usr/bin/env bash
# KAI PUMP WALA demo (ek maalik, kai pump, ikatthi report) – is server par EK BAAR chalayein.
# Pehle wale demo (pumpdemo) aur SAB KUCH se bilkul alag: apna folder /opt/pumpmulti, apna database, apna backup.
#   sudo bash /opt/sabkuch/deploy/extra/pump-multi/install.sh CHABI
# CHABI (key) Claude ne di hai; is se demo ki band (encrypted) file khulti hai. SAB KUCH ko yeh nahi chhedta.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "sudo ke sath chalayein: sudo bash $0 CHABI"; exit 1; }
KEY=${1:-}
SRC=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$SRC/../../.." && pwd)
ENVF=$ROOT/deploy/server/.env.server
D=/opt/pumpmulti
say(){ echo; echo ">>> $*"; }
[ -f "$ENVF" ] || { echo "SAB KUCH ka server yahan nahi mila ($ENVF)."; exit 1; }
SITE=$(sed -n 's/^SITE_DOMAIN=//p' "$ENVF" | tail -1)
mkdir -p $D/data && chmod 700 $D
if [ -n "$KEY" ]; then printf '%s' "$KEY" > $D/.key; chmod 600 $D/.key; fi
[ -s $D/.key ] || { echo "Chabi (key) chahiye: sudo bash $0 CHABI"; exit 1; }
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:$D/.key -in "$SRC/payload.enc" 2>/dev/null | tar tz >/dev/null 2>&1 \
  || { rm -f $D/.key; echo "Chabi ghalat hai. Claude wali poori command dobara copy kar ke chalayein."; exit 1; }
echo "$SRC" > $D/src

say "1/4 SAB KUCH ka Caddy taaza hai ya nahi dekh raha hoon (zyada se zyada 6 minute)..."
C=""
for i in $(seq 1 36); do
  C=$(docker ps -q --filter label=com.docker.compose.project=sabkuch --filter label=com.docker.compose.service=caddy | head -1)
  if [ -n "$C" ] && docker exec "$C" test -d /etc/caddy/extra 2>/dev/null; then break; fi
  C=""; sleep 10
done
[ -n "$C" ] || { echo "SAB KUCH ka naya Caddy abhi nahi aaya. 5 minute baad yahi command dobara chalayein."; exit 1; }

say "2/4 Demo ki files khol raha hoon..."
rm -f $D/.payload.sha
PUMPMULTI_SRC="$SRC" bash "$SRC/refresh.sh" >/dev/null 2>&1 || true
[ -f $D/app/index.php ] || { echo "Demo ki files nahi khulin."; exit 1; }
if [ ! -f $D/app/api/config.php ]; then
  printf "<?php\n/* Demo ki config: apna alag SQLite database. SAB KUCH ke database se koi rabta nahi. */\nreturn ['driver' => 'sqlite', 'path' => '/data/demo.sqlite', 'trust_proxy' => true];\n" > $D/app/api/config.php
fi
chown -R 33:33 $D/data     # www-data (php container)
chmod 644 $D/app/api/config.php

say "3/4 Demo chala raha hoon (pehli baar 1-2 minute)..."
docker compose -f $D/docker-compose.yml up -d
PW=""
if ! docker compose -f $D/docker-compose.yml exec -T -u www-data web php /var/www/html/api/cli_setup.php /data/demo.sqlite - >/dev/null 2>&1; then
  PW=$(openssl rand -base64 24 | tr -dc 'A-HJ-NP-Za-km-z2-9' | cut -c1-10)
  docker compose -f $D/docker-compose.yml exec -T -u www-data web php /var/www/html/api/cli_setup.php /data/demo.sqlite "$PW" >/dev/null
  echo "$PW" > $D/OWNER-PASSWORD.txt; chmod 600 $D/OWNER-PASSWORD.txt
fi

say "4/4 Har 5 minute ki khud-dekh-bhaal laga raha hoon..."
cat > /etc/cron.d/pumpmulti <<EOT
# Petrol pump demo: naya code aaye to lagao, demo chalta rakho (SAB KUCH se alag).
*/5 * * * * root bash $D/refresh.sh >> /var/log/pumpmulti.log 2>&1
# Har raat 2:30 (Pakistan waqt): sab groupon ka pura backup /opt/pumpmulti/data/backups mein, 14 din
30 21 * * * root docker compose -f $D/docker-compose.yml exec -T -u www-data web php /var/www/html/api/cli_backup.php >> /var/log/pumpmulti-backup.log 2>&1
EOT
chmod 644 /etc/cron.d/pumpmulti
cp "$SRC/refresh.sh" $D/refresh.sh
PUMPMULTI_SRC="$SRC" bash $D/refresh.sh >/dev/null 2>&1 || true

ok=0
for i in $(seq 1 30); do
  if curl -s -o /dev/null -w '%{http_code}' "https://multi.$SITE/" 2>/dev/null | grep -q 200; then ok=1; break; fi
  sleep 5
done
echo
echo "=================================================================="
echo "Demo ka link (gaahak):   https://multi.$SITE/"
echo "Demo panel (aap):        https://multi.$SITE/admin/"
if [ -n "$PW" ]; then echo "Panel ka password:       $PW   (panel mein Tarteebat se badal sakte hain)"
else echo "Panel ka password:       pehle wala (bhool gaye: sudo cat $D/OWNER-PASSWORD.txt)"; fi
[ "$ok" = 1 ] || echo "Link abhi nahi khula: 2-3 minute baad kholein (https certificate ban raha hai)."
echo "=================================================================="
