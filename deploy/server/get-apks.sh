#!/usr/bin/env bash
# Server: bring the newest phone apps from the GitHub release into local-test/apk (served at /apk/).
# The APKs are no longer kept inside the code, so a code update no longer downloads ~160 MB each time.
# Does nothing when the newest release is already here. Never fails the update.
set -uo pipefail
cd "$(dirname "$0")/../.."
REPO=asad788pk-dotcom/sab-kuch
DIR=local-test/apk
mkdir -p "$DIR"
json=$(curl -fsSL -H 'User-Agent: sabkuch-server' "https://api.github.com/repos/$REPO/releases/latest") || exit 0
tag=$(printf '%s' "$json" | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -1)
[ -n "$tag" ] || exit 0
have=$(cat "$DIR/RELEASE.txt" 2>/dev/null || true)
ok=1
for local in customer_app rider_app partner_app; do [ -f "$DIR/SAB-KUCH-$local-phone-test.apk" ] || ok=0; done
[ "$have" = "$tag" ] && [ "$ok" = 1 ] && exit 0
for app in customer rider partner; do
  url="https://github.com/$REPO/releases/download/$tag/SAB-KUCH-$app.apk"
  dst="$DIR/SAB-KUCH-${app}_app-phone-test.apk"
  curl -fsSL --retry 3 -o "$dst.part" "$url" && mv -f "$dst.part" "$dst" || { rm -f "$dst.part"; exit 0; }
done
echo "$tag" > "$DIR/RELEASE.txt"
echo "$(date -Is) phone apps $tag"
