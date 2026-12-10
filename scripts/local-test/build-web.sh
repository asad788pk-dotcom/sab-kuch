#!/usr/bin/env bash
# Rebuild the Flutter web apps used by local-test (Docker Desktop on the owner's PC) into local-test/web/.
# They are committed, so the owner's UPDATE.bat gets them without installing Flutter.
# Needs flutter on PATH. Run from anywhere: scripts/local-test/build-web.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
build() { # app, extra dart-defines...
  local app=$1; shift
  (cd "apps/$app" && flutter build web --release --no-web-resources-cdn --dart-define=API_BASE=http://localhost:4000 "$@")
}
build customer_app
build rider_app --dart-define=SIM_GPS=true
for pair in customer:customer_app rider:rider_app; do
  dst=local-test/web/${pair%%:*}; src=apps/${pair#*:}/build/web
  rm -rf "$dst" && cp -r "$src" "$dst"
  find "$dst" -name '*.symbols' -delete   # debug symbols only, ~9 MB
  # Relative paths, so the same files work at :8081/ (computer) and at :8090/customer/ (iPhone home screen app).
  sed -i '/<base href=/d' "$dst/index.html"
done
du -sh local-test/web/*
