#!/usr/bin/env bash
# SAB KUCH server: login codes for the owner and staff (no SMS yet), from the last 10 minutes. Ctrl+C to stop.
cd "$(dirname "$0")/../.."
echo "  Yeh codes kisi ko na batayein, sirf us staff member ko jis ka number hai."
docker compose -p sabkuch --env-file deploy/server/.env.server -f docker-compose.yml -f deploy/server/docker-compose.server.yml \
  logs --no-color --since 10m -f api | grep --line-buffered -F "SMS to +92"
