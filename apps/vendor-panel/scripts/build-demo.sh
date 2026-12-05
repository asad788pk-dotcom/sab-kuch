#!/usr/bin/env sh
# Static demo build (fake data, no server). Output: ./out
# Dynamic routes that are still skeletons can't be exported, so they are set aside during the build.
set -e
cd "$(dirname "$0")/.."
mv "src/app/orders/[id]" /tmp/_sab_orders_id
trap 'mv /tmp/_sab_orders_id "src/app/orders/[id]"' EXIT
NEXT_TELEMETRY_DISABLED=1 STATIC_EXPORT=1 NEXT_PUBLIC_DEMO=true next build
