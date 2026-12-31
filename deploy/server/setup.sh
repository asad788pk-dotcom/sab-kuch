#!/usr/bin/env bash
# SAB KUCH: one-time setup on a rented Ubuntu server (22.04 or 24.04; Intel/AMD or ARM such as Oracle Cloud's free
# Ampere A1), run as root:
#   bash /opt/sabkuch/deploy/server/setup.sh
# It installs Docker, adds swap memory, makes random secrets (deploy/server/.env.server), starts everything with free
# automatic https, and turns on: auto-update from GitHub main every 5 minutes, and a daily database backup.
# Safe to run again: secrets and data are kept, only missing pieces are added.
set -euo pipefail
cd "$(dirname "$0")/../.."
ROOT=$(pwd)
ENVF=deploy/server/.env.server
say() { printf '\n  %s\n' "$*"; }

[ "$(id -u)" = 0 ] || { say "Yeh root se chalayein: sudo bash $0"; exit 1; }
command -v apt-get >/dev/null || { say "Yeh script Ubuntu server ke liye hai."; exit 1; }

say "===== SAB KUCH server setup ====="

# 1. Docker from Docker's own package source (Ubuntu's older Compose lacks features the setup files use), git, curl
need_docker() {
  local v; v=$(docker compose version --short 2>/dev/null | tr -d v) || return 0
  [ "$(printf '%s\n2.24.0\n' "$v" | sort -V | head -1)" != "2.24.0" ]
}
if need_docker; then
  say "Docker install ho raha hai (2-5 minute)..."
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq ca-certificates curl git openssl >/dev/null
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
  systemctl enable --now docker >/dev/null
fi

# 2. Swap: a safety margin on a small (2 GB) server, and room for building here if GitHub's ready images are not there.
if ! swapon --show | grep -q .; then
  say "2 GB swap bana rahe hain..."
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap -q /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Oracle Cloud free servers: Oracle's Ubuntu has its own firewall that lets in only SSH. Open web ports 80 and 443
# (now and after every restart). The second firewall, Oracle's "Security List", is opened in the Oracle website.
ORACLE=0
grep -qi oraclecloud /sys/class/dmi/id/chassis_asset_tag 2>/dev/null && ORACLE=1
RULES=/etc/iptables/rules.v4
if [ -f "$RULES" ] && grep -q -- '^-A INPUT -j REJECT' "$RULES" && ! grep -q -- '--dport 443 -j ACCEPT' "$RULES"; then
  say "Server ki firewall mein web ke darwaze (80, 443) khol rahe hain..."
  for r in "tcp 80" "tcp 443" "udp 443"; do
    set -- $r
    iptables -C INPUT -p "$1" --dport "$2" -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p "$1" --dport "$2" -j ACCEPT
  done
  awk '/^-A INPUT -j REJECT/ && !done {
         print "-A INPUT -p tcp -m tcp --dport 80 -j ACCEPT"
         print "-A INPUT -p tcp -m tcp --dport 443 -j ACCEPT"
         print "-A INPUT -p udp -m udp --dport 443 -j ACCEPT"
         done = 1 }
       { print }' "$RULES" > "$RULES.sabkuch" && cat "$RULES.sabkuch" > "$RULES" && rm -f "$RULES.sabkuch"
fi

# 3. Settings (asked once)
IP=$(curl -fsS4 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')
if [ ! -f "$ENVF" ]; then
  say "Apna web address (jaise sabkuch.khawajatraders.pk). Us ke liye DNS mein teen A record is server ke IP $IP par hon:"
  say "  sabkuch, pharmacy.sabkuch, admin.sabkuch.   Abhi domain nahi? Bas Enter dabayein: muft address ${IP//./-}.sslip.io lag jayega."
  read -r -p "  Address: " DOMAIN
  DOMAIN=${DOMAIN:-${IP//./-}.sslip.io}
  read -r -p "  Apna mobile number (admin panel ka maalik, jaise 03001234567): " ADMIN_PHONE
  read -r -p "  Gemini API key (nuskha parhne ke liye; abhi nahi to Enter): " GEMINI
  rnd() { openssl rand -base64 48 | tr -d '/+=\n' | cut -c1-43; }
  umask 077
  cat > "$ENVF" <<EOT
# SAB KUCH server settings. Secret: never share or commit this file.
SITE_DOMAIN=$DOMAIN
ADMIN_PHONE=$ADMIN_PHONE
GEMINI_API_KEY=$GEMINI
GEMINI_MODEL=gemini-3.8-flash
POSTGRES_PASSWORD=$(rnd)
JWT_SECRET=$(rnd)
OTP_PEPPER=$(rnd)
TOTP_ENC_KEY=$(rnd)
PII_ENC_KEY=$(rnd)
# Helpline shown in the apps (Madad). Write your company number after the = sign.
SUPPORT_PHONE=
# Test phase: test numbers log in with this code, test pharmacies/riders exist, far riders get orders.
# Before real customers: empty TEST_LOGIN_CODE and TEST_APP_PASSWORD, DEMO_DATA=false, TEST_RIDER_ANY_DISTANCE=false (see SERVER-PARHEIN.txt).
TEST_LOGIN_CODE=$(( 100000 + $(od -An -N4 -tu4 /dev/urandom) % 900000 ))
# Test accounts (local-test/TEST-ACCOUNTS.txt) log in with this password. Empty it before real customers.
TEST_APP_PASSWORD=$(( 100000 + $(od -An -N4 -tu4 /dev/urandom) % 900000 ))
DEMO_DATA=true
TEST_RIDER_ANY_DISTANCE=true
EOT
  umask 022
fi
# Settings added later (also written into an older .env.server, once):
addset() { grep -q "^$1=" "$ENVF" || printf '%s\n' "$2" "$1=$3" >> "$ENVF"; }
# ARM server (Oracle free Ampere A1): the usual database image is Intel/AMD only; update.sh builds an ARM one.
[ "$(uname -m)" = aarch64 ] && addset POSTGRES_IMAGE "# ARM server: database image built here from deploy/server/postgis." sabkuch-postgis:16
# Oracle free server: keep memory use at 25% or more so Oracle does not take the server back as idle (keep-awake.js).
if [ "$ORACLE" = 1 ] || [ "$(uname -m)" = aarch64 ]; then
  addset KEEP_MEMORY_PCT "# Oracle free server: keep memory use at least this many percent (0 = off). See keep-awake.js." 25
fi
# Nightly backup copy outside the server (an Oracle bucket "pre-authenticated request" link; see ORACLE-PARHEIN.txt).
addset BACKUP_UPLOAD_URL "# Paste the bucket's write link after the = sign to copy each night's backup off this server." ""
set -a; . "$ENVF"; set +a

# 4. Start page addresses
cat > deploy/server/runtime/links.json <<EOT
{
  "main": "https://$SITE_DOMAIN",
  "pharmacy": "https://pharmacy.$SITE_DOMAIN",
  "admin": "https://admin.$SITE_DOMAIN",
  "code": "$TEST_LOGIN_CODE",
  "password": "${TEST_APP_PASSWORD:-}",
  "fixed": true,
  "web": true
}
EOT

# 5. Download the ready images from GitHub and start (a few minutes; ARM servers build here, 15-25 minutes)
say "Server ban raha hai. Pehli baar kuch minute lag sakte hain..."
bash deploy/server/update.sh --force

# 6. Auto-update and daily backup
cat > /etc/cron.d/sabkuch <<EOT
# SAB KUCH: check GitHub main every 5 minutes and update if anything changed; database backup at 03:30 daily.
*/5 * * * * root bash $ROOT/deploy/server/update.sh >> /var/log/sabkuch-update.log 2>&1
30 3 * * * root bash $ROOT/deploy/server/backup.sh >> /var/log/sabkuch-backup.log 2>&1
EOT
chmod 644 /etc/cron.d/sabkuch

say "=================================================================="
say "Testers aur naye users ka page:  https://$SITE_DOMAIN"
say "Pharmacy panel:                  https://pharmacy.$SITE_DOMAIN"
say "Admin panel:                     https://admin.$SITE_DOMAIN"
say "Test accounts ka password:       ${TEST_APP_PASSWORD:-band}"
say "Apne (admin) login codes dekhne ke liye:  bash $ROOT/deploy/server/codes.sh"
say "GitHub par main badalte hi 5 minute mein server khud taaza ho jata hai."
[ -n "${BACKUP_UPLOAD_URL:-}" ] || say "Raat ka backup abhi sirf isi server par hai. Bahar copy ke liye ORACLE-PARHEIN.txt ka qadam 8 dekhein."
say "=================================================================="
