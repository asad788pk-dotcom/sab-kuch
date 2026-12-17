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
| `JWT_SECRET` | random, 32+ characters, set once (changing it logs everyone out). Make it with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. The API **refuses to start** with the example values from this repo |
| `OTP_PEPPER` | random, 16+ characters, set once (same command) |
| `ADMIN_PHONE` | owner's mobile (`03xxxxxxxxx`, comma-separated for more): made admin of Multan on start |
| `GEMINI_API_KEY` | owner pastes it here (never in chat or git) |
| `GEMINI_MODEL` | `gemini-3.8-flash` (falls back through `GEMINI_FALLBACK_MODELS` if not open to the key) |
| `STORAGE_DIR` | `/data/storage`, plus a **volume mounted at `/data`** on the api service |
| `SMS_PROVIDER` | `console` for the pilot: login codes appear in the api Deploy Logs |
| `PUBLIC_API_URL` | leave empty on Railway (uses its domain); elsewhere `https://<api-domain>` |
| `OTP_RESEND_COOLDOWN_SEC` / `OTP_MAX_PER_PHONE_HOUR` / `OTP_MAX_PER_PHONE_DAY` / `OTP_MAX_PER_IP_HOUR` | leave unset for the live defaults 60 s / 5 / 15 / 100 (see below) |
| `DEV_OTP_INBOX` | **never set on a live server** (local testing only: shows login codes at `/v1/auth/dev/otp`) |
| `TEST_LOGIN_CODE` / `TEST_PHONES` / `TEST_RIDER_ANY_DISTANCE` | **leave unset on the real service.** Test servers only: the numbers in `TEST_PHONES` log in with the fixed 6-digit `TEST_LOGIN_CODE` (no SMS), and with `TEST_RIDER_ANY_DISTANCE=true` an order goes to the nearest online rider anywhere when nobody is within 8 km. Staff first-time setup never takes the test code. `/v1/health` shows `testServer: true` while it is on |
| `APP_LOGIN` / `TEST_APP_PASSWORD` | how the customer app, rider app and pharmacy panel log in: `otp` (SMS code, default), `password` (mobile number + password that the office sets or resets in the admin panel, Registration > person > Login password) or `both`. The online test server and the rented-server kit use `password` (no SMS provider yet). `TEST_APP_PASSWORD` (test servers only, needs `TEST_LOGIN_CODE`) is given at start to every test-number account that has no password yet. Wrong passwords pause a login after `APP_LOCK_AFTER` (8) tries. The admin panel keeps its staff login |
| `RIDER_FEE_SHARE_PCT` | share of the delivery fee the platform rider earns, 0 to 100 (default 80). Used for new orders only; the rest stays with the platform |
| `CORS_ORIGINS` | the two panel URLs, comma-separated (empty = any website may call the API; a warning is logged) |
| `TRUST_PROXY` | leave unset on Railway (1 automatically). Elsewhere: number of proxies in front of the API, 0 if none |
| `RATE_LIMIT_PER_MIN` / `OTP_VERIFY_PER_IP_10MIN` | leave unset: 600 requests per address per minute, 60 login-code checks per address per 10 minutes |

## Login code (OTP) policy

- One code per phone every **60 s**; apps show a "Code dobara bhejein (0:45)" countdown from `resendAfterSec`.
- **5 codes per phone per hour**, counted since that phone's last successful login (a good login resets it).
- **15 codes per phone per 24 h** (stops SMS-cost abuse; not reset by login).
- **100 codes per network address per hour** (high on purpose: many Pakistani mobile users share one address).
- A wrong code can be tried 5 times; a code lasts 5 minutes.
- Refusals are HTTP 429 with `retryAfterSec`, a `Retry-After` header and a Roman Urdu message that says how long to wait.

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

## Security alarms

Possible attacks are written to the api log as lines starting with `[SECURITY]` (fake or tampered login tokens,
too many wrong login codes, rate-limit hits, forged payment messages, a user reaching an area of another role).
Search the Deploy Logs for `[SECURITY]`; once the Sentry SDK is added, alert on them there.
Before the public launch, replace `SMS_PROVIDER=console`: with it, anyone who can read the logs can read login codes.

## Staff login (admin panel)

The admin panel no longer accepts an SMS code alone. Every staff member logs in with **mobile number + password +
6-digit code from an authenticator app** (Google Authenticator / Microsoft Authenticator).

- First time: on the login page choose "Pehli dafa login", enter the mobile number, the SMS code, and a new password
  (10+ characters, not the phone number, not a common password). Then scan the QR code with the authenticator app.
- `ADMIN_PHONE` numbers become **Owner (super_admin)**. The owner adds other staff in the **Staff** tab as
  Admin, Office staff (`ops`) or Call center (`support`). The table "Kaun kya kar sakta hai" in that tab shows the limits.
- Call-center sessions see phone numbers masked (`+92300****567`) and no ID documents.
- Wrong password/code: one generic message. After `STAFF_LOCK_AFTER` wrong tries the login locks for 15 minutes,
  doubling each time (max 24 h). Staff sessions end after `STAFF_IDLE_MIN` minutes idle and `STAFF_SESSION_MAX_HOURS` at most.
- Lost phone or forgotten password: the owner resets the person in the Staff tab. If the owner is locked out, run on the
  server: `node apps/api/scripts/staff-reset.js 03001234567` (then log in again with "Pehli dafa login").
- Owner password without an SMS code (testing period with no SMS, or a locked-out owner): on the computer that runs the
  server, menu option 4 then 2 of `local-test/SAB-KUCH-CHALAEIN.bat` (Windows test servers; it runs `local-test/1-GHAR-OFFLINE/ADMIN-PASSWORD.bat` or `local-test/2-ONLINE-INTERNET/ADMIN-PASSWORD.bat`) or `bash deploy/server/admin-password.sh` (rented
  server). The password is typed hidden and piped as JSON on stdin to `apps/api/scripts/staff-password.js` inside the
  API container, which stores only the argon2id hash; it is never in `.env`, a file or the repository. It makes the
  number an owner if it isn't staff yet, clears the lockout, ends old staff sessions, and can reset the authenticator.
  The authenticator code is still required to open the panel.
- Set `TOTP_ENC_KEY` (random, 32+ characters) on the live server and keep it: changing it makes everyone re-scan the QR.

## Self-attack check

`scripts/security/pentest.js` attacks a **local** copy (it refuses any other address) and prints PASS/FAIL for
login bypass, other people's data (IDOR), role escalation, staff limits, lockout, injection, OTP guessing, price
tampering, file uploads and headers. Run it after big changes, with the local kit up:

    OWNER_PHONE=03001234567 node scripts/security/pentest.js

A WARN about a forged token is expected locally (the local kit uses a known secret on purpose).

## Test server for outside testers

Before going live, the online test of `local-test/SAB-KUCH-CHALAEIN.bat` (menu 4, 1, 3, then menu 1 from then on; it runs `local-test/2-ONLINE-INTERNET/1-ONLINE-START.bat`) runs the whole system on the owner's Windows computer and reaches it from
anywhere through free Cloudflare quick tunnels (no account, a new random `https://...trycloudflare.com` address on each start;
see `local-test/2-ONLINE-INTERNET/PARHEIN.txt`). Testers open one start page (`local-test/online/start/`) with the Android apps, the server
address, the test numbers and code, and a problem form; reports appear in the admin panel under "Tester ki shikayatein".
For a test server that stays on with a fixed address, use the Railway steps above with the three `TEST_*` variables set,
`DEMO_DATA=true`, and the panels built with `NEXT_PUBLIC_API_URL=/v1` only if they sit behind the same address as the API.

## Rented server (one Ubuntu VPS, automatic https and updates)

`deploy/server/` runs the whole system on one rented Ubuntu 24.04 VPS (2 cores and 4 GB is enough for the pilot) behind Caddy, which gets free Let's Encrypt certificates on its own. Step-by-step Urdu guide for the owner: `deploy/server/SERVER-PARHEIN.txt`.

- First time: clone the repo to `/opt/sabkuch` with a read-only deploy key, then `bash /opt/sabkuch/deploy/server/setup.sh`. It installs Docker if needed, asks for the address (own domain, or a free `<ip>.sslip.io` address), the owner's mobile number and the Gemini key, writes secrets to `deploy/server/.env.server` (git-ignored, mode 600) and starts everything.
- Addresses: `SITE_DOMAIN` (start page, `/get.html` customer page, `/poster.html` printable QR posters, `/apk/`, iPhone web apps at `/customer/` and `/rider/`), `pharmacy.SITE_DOMAIN`, `admin.SITE_DOMAIN`. With an own domain, point three A records at the server.
- Updates: a cron job runs `deploy/server/update.sh` every 5 minutes; when `main` has moved it rebuilds and restarts. APKs and web apps are rebuilt by the "Phone test APKs" workflow and committed, so they arrive the same way.
- Fixed APK links: on `main` the same workflow also makes a GitHub release `apk-<run number>` (keeps the newest 5), so
  `https://github.com/<owner>/<repo>/releases/latest/download/SAB-KUCH-customer.apk` (and `SAB-KUCH-rider.apk`, `SAB-KUCH-partner.apk` for shops / pharmacies / services) always
  give the newest build while the repo is public. Android builds carry `BUILD_NO` and show an update card when a newer
  release exists (`packages/flutter_core/lib/widgets/update_notice.dart`). With the `APK_KEY_PASSWORD` secret (16+ chars)
  one fixed test key, made once on `main` and kept AES-encrypted in `local-test/signing/`, signs every build so updates
  install in place; without it each build gets a fresh debug key. Owner guide: `local-test/2-ONLINE-INTERNET/APK-LINK-PARHEIN.txt`.
- Backups: `deploy/server/backup.sh` nightly at 03:30, `pg_dump` to `/root/sabkuch-backups`, 14 days kept.
- Login codes while SMS is off: `deploy/server/codes.sh`.
- The server starts in test mode (`TEST_LOGIN_CODE` set, `DEMO_DATA=true`, `TEST_RIDER_ANY_DISTANCE=true`). Before real customers: those three and `TEST_APP_PASSWORD` off, test data reset (SMS provider only if `APP_LOGIN=otp`), then `update.sh --force`.
