# Deploying SAB KUCH

Recommended host for the pilot: **Railway**, region **Southeast Asia (Singapore)** (closest region to Pakistan).
One Railway project holds everything:

| Service | What | How it is created |
|---|---|---|
| `PostGIS` | PostgreSQL + PostGIS, with a volume | Railway template "PostGIS" (`postgis/postgis` image) |
| `Redis` | queues (BullMQ) + realtime | Railway "Add Redis" |
| `api` | NestJS API (`apps/api/Dockerfile`) | GitHub repo, config `/railway.json` |
| `admin` | admin panel (`apps/panel.Dockerfile`) | same repo, config `/apps/admin-panel/railway.json` |
| `pharmacy` | vendor panel (`apps/panel.Dockerfile`) | same repo, config `/apps/vendor-panel/railway.json` |

Cost: Hobby plan is $5/month and includes $5 of usage; this setup at pilot traffic is expected to land around
$5 to $15/month (usage based: RAM $10/GB-month, CPU $20/vCPU-month, volume $0.15/GB-month). Check
https://railway.com/pricing before deciding.

## What the API image does on start

1. `scripts/migrate.js` waits for the database, then applies every `packages/db/migrations/*.sql` and
   `packages/db/seeds/*.sql` not yet listed in `schema_migrations` (each in its own transaction, under an
   advisory lock). Re-running is a no-op. **Never edit an applied file; add `0002_...sql` instead.**
2. Starts the API on `$PORT` (Railway sets it), prefix `/v1`.
3. Prescription images live in `STORAGE_DIR` and are shown via `GET /v1/files/<key>?exp=&sig=`
   (HMAC-signed with `JWT_SECRET`, valid 10 minutes).
4. `GET /v1/health` returns 200 `{status:"ok",db:"ok",redis:"ok",ocr:"gemini"|"not-configured"}`,
   or 503 when Postgres/PostGIS or Redis is unreachable. Railway waits for it before switching traffic.

## API variables (Railway: api service -> Variables)

| Name | Value |
|---|---|
| `DATABASE_URL` | `${{PostGIS.DATABASE_URL}}` (reference; name must match the DB service) |
| `REDIS_URL` | `${{Redis.REDIS_URL}}` |
| `JWT_SECRET` | random, 32+ characters, set once (changing it logs everyone out) |
| `OTP_PEPPER` | random, 6+ characters, set once |
| `ADMIN_PHONE` | owner's mobile (`03xxxxxxxxx`, comma-separated for more): made admin of Multan on start |
| `GEMINI_API_KEY` | owner pastes it here (never in chat or git) |
| `GEMINI_MODEL` | `gemini-2.5-flash` (or a newer vision model) |
| `STORAGE_DIR` | `/data/storage`, plus a **volume mounted at `/data`** on the api service |
| `SMS_PROVIDER` | `console` for the pilot: login codes appear in the api Deploy Logs |
| `PUBLIC_API_URL` | leave empty on Railway (uses its domain); elsewhere `https://<api-domain>` |
| `CORS_ORIGINS` | optional: the two panel URLs, comma-separated |

## Panel variables (admin and pharmacy services)

| Name | Value |
|---|---|
| `APP` | `admin-panel` or `vendor-panel` |
| `NEXT_PUBLIC_API_URL` | `https://${{api.RAILWAY_PUBLIC_DOMAIN}}/v1` |
| `NEXT_PUBLIC_WS_URL` | `https://${{api.RAILWAY_PUBLIC_DOMAIN}}` |

In each panel service: Settings -> Config-as-code -> file path `/apps/admin-panel/railway.json`
(or `/apps/vendor-panel/railway.json`); otherwise it picks up the API's `/railway.json`.

These are build-time values (Railway passes service variables to Docker `ARG`s), so redeploy the panels if the
API domain changes.

## Mobile apps

Flutter apps read the API address at build time:
`flutter build apk --dart-define=API_BASE=https://<api-domain>` (no `/v1`).

## Before a public launch (not needed for the pilot)

- Real SMS gateway instead of `SMS_PROVIDER=console`.
- Prescription images: move from the volume to private S3/R2 storage (`StorageService`).
- Daily database backups (Railway volume backups or `pg_dump` cron).
