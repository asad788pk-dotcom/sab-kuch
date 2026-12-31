#!/usr/bin/env bash
# SAB KUCH server images (api, pharmacy panel, admin panel): which code each image is made from, and how it is built.
# The same file is used by GitHub (.github/workflows/server-images.yml), which builds the images and puts them in the
# GitHub release "server-images", and by the server (update.sh), which downloads a ready image instead of building
# it itself. Building the panels needs more than 4 GB of memory; downloading one fits a 2 GB server.
#   bash deploy/server/images.sh hash  <api|pharmacy|admin> [git-ref]   short code of the code that image is made from
#   bash deploy/server/images.sh build <api|pharmacy|admin> <tag>        build it here (GitHub, or a server fallback)
#   bash deploy/server/images.sh file  <api|pharmacy|admin> [git-ref]   name of its file in the release
set -euo pipefail
cd "$(dirname "$0")/../.."

SERVICES="api pharmacy admin"
# Bump this when the build settings below change, so every server takes the new images.
RECIPE=1
ROOTFILES="package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc .dockerignore packages/shared packages/db"

paths() {
  case "$1" in
    api) echo "apps/api $ROOTFILES" ;;
    pharmacy) echo "apps/vendor-panel apps/panel.Dockerfile $ROOTFILES" ;;
    admin) echo "apps/admin-panel apps/panel.Dockerfile $ROOTFILES" ;;
    *) echo "Unknown image: $1 (use one of: $SERVICES)" >&2; exit 2 ;;
  esac
}

# Content-based: the same code gives the same code here, on any computer, shallow clone or not.
hash() {
  local svc=$1 ref=${2:-HEAD}
  # shellcheck disable=SC2046
  { echo "recipe $RECIPE $svc"; git ls-tree "$ref" -- $(paths "$svc"); } | sha256sum | cut -c1-12
}

arch() {
  case "$(uname -m)" in x86_64|amd64) echo amd64 ;; aarch64|arm64) echo arm64 ;; *) uname -m ;; esac
}

build() {
  local svc=$1 tag=$2
  case "$svc" in
    api) docker build -q -f apps/api/Dockerfile -t "$tag" . ;;
    pharmacy|admin)
      local app=admin-panel; [ "$svc" = pharmacy ] && app=vendor-panel
      # The server's Caddy puts the API behind every address, so the panels call their own address.
      docker build -q -f apps/panel.Dockerfile --build-arg APP=$app \
        --build-arg NEXT_PUBLIC_API_URL=/v1 --build-arg NEXT_PUBLIC_WS_URL=/ -t "$tag" . ;;
    *) paths "$svc" >/dev/null ;;
  esac
}

case "${1:-}" in
  hash) hash "${2:?image name}" "${3:-HEAD}" ;;
  file) echo "sabkuch-${2:?image name}-$(hash "$2" "${3:-HEAD}")-$(arch).tar.gz" ;;
  build) build "${2:?image name}" "${3:?tag}" ;;
  services) echo "$SERVICES" ;;
  arch) arch ;;
  *) sed -n '2,9p' "$0"; exit 2 ;;
esac
