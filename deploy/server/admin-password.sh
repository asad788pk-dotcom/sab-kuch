#!/usr/bin/env bash
# SAB KUCH server: set the owner's admin-panel password here, with no SMS code (first time, or forgotten).
#   bash deploy/server/admin-password.sh
# The password is typed hidden and goes straight into the running API, which keeps only a hash.
# It is not saved in any file. The authenticator app is still needed to open the panel.
set -euo pipefail
cd "$(dirname "$0")/../.."
DC=(docker compose -p sabkuch --env-file deploy/server/.env.server -f docker-compose.yml -f deploy/server/docker-compose.server.yml)
if [ -z "$("${DC[@]}" ps -q api 2>/dev/null)" ]; then echo "  Server chal nahi raha (api). Pehle setup.sh / update.sh chalayein."; exit 1; fi
def=$(grep -E '^ADMIN_PHONE=' deploy/server/.env.server 2>/dev/null | head -1 | cut -d= -f2- | cut -d, -f1 | tr -d ' ' || true)
read -r -p "  Owner ka mobile number [${def}]: " phone; phone=${phone:-$def}
echo "  Naya password: kam az kam 10 harf. Likhte waqt nazar nahi aayega."
read -r -s -p "  Password: " p1; echo
read -r -s -p "  Dobara wahi password: " p2; echo
[ "$p1" = "$p2" ] || { echo "  Dono password ek jaise nahi."; exit 1; }
read -r -p "  Authenticator QR dobara scan karna hai? (pehli dafa ya phone badla ho to y) [y/N]: " a
fresh=false; [[ "$a" =~ ^[yY] ]] && fresh=true
# JSON made by python3 (always on Ubuntu) from the environment, so the password is never on a command line.
PHONE="$phone" PW="$p1" FRESH="$fresh" python3 -c 'import json,os;print(json.dumps({"phone":os.environ["PHONE"],"password":os.environ["PW"],"owner":True,"newAuthenticator":os.environ["FRESH"]=="true"}))' \
  | "${DC[@]}" exec -T api node scripts/staff-password.js
unset p1 p2
