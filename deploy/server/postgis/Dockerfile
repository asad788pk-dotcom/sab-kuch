# SAB KUCH database for ARM servers (Oracle Cloud's free Ampere A1).
# The usual image postgis/postgis is made for Intel/AMD servers only, so on ARM we build the same thing ourselves:
# the official PostgreSQL 16 image plus PostGIS from PostgreSQL's own package source (apt.postgresql.org, which the
# official image already trusts). The app's first migration turns PostGIS on (CREATE EXTENSION), so nothing else is needed.
# Built by deploy/server/update.sh when .env.server says POSTGRES_IMAGE=sabkuch-postgis:16 (setup.sh sets that on ARM).
FROM postgres:16-bookworm
RUN apt-get update \
 && apt-get install -y --no-install-recommends "postgresql-$PG_MAJOR-postgis-3" "postgresql-$PG_MAJOR-postgis-3-scripts" \
 && rm -rf /var/lib/apt/lists/*
