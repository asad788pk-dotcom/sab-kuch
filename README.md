# SAB KUCH: multi-vertical hyperlocal super-app

Phase 1: AI prescription medicine delivery in **Multan**. Phase 2+: Grocery, Cosmetics, Fresh Fruits & Vegetables,
switched on per city from the admin panel with no code change.

| Layer | Choice | Why |
|---|---|---|
| Backend | **NestJS** (TypeScript) modular monolith | One language with the Next.js panels; shared event/DTO types in `packages/shared`; first-class Socket.IO + BullMQ. Split workers out later without a rewrite. |
| DB | PostgreSQL 16 + PostGIS 3 | `ST_DWithin` / KNN `<->` for 3 km pharmacy broadcast and nearest-rider matching. `pg_trgm` for fuzzy medicine search. |
| Queue / realtime | Redis: BullMQ (OCR jobs, 30 s dispatch timeouts) + Socket.IO (add redis-adapter when running >1 pod) | |
| AI | Google Gemini Vision via `@google/genai`, structured JSON output | Pharmacist always verifies (human-in-the-loop). |
| Mobile | Flutter (customer + rider), shared `packages/flutter_core` | |
| Web | Next.js App Router + Tailwind + shadcn/ui (vendor panel, admin panel) | |

## Monorepo layout

```
sab-kuch/
├── apps/
│   ├── api/                      NestJS backend (REST /v1 + Socket.IO /rt)
│   │   ├── src/
│   │   │   ├── main.ts, app.module.ts
│   │   │   ├── config/env.ts               zod-validated env
│   │   │   ├── database/                   pg pool + tx helper (raw SQL, PostGIS)
│   │   │   ├── common/auth/                JWT guard, @Roles, store/pharmacist access checks
│   │   │   └── modules/
│   │   │       ├── auth/                   phone OTP login, JWT + rotating refresh tokens
│   │   │       ├── verticals/              per-city vertical toggles, geo resolve
│   │   │       ├── stores/                 nearby stores (PostGIS), open/close, KYC verify
│   │   │       ├── catalog/                products + unit/weight variants, stock edits
│   │   │       ├── cart/                   per-store carts
│   │   │       ├── orders/                 checkout w/ atomic stock deduction, status machine, 4-digit OTP delivery
│   │   │       ├── prescriptions/          upload -> Gemini OCR -> broadcast -> pharmacist quotation -> accept
│   │   │       ├── dispatch/               hybrid delivery, nearest platform rider offers (30 s, widening radius)
│   │   │       ├── riders/                 location, jobs, pickup/deliver
│   │   │       ├── wallet/                 double-entry ledger, COD deposits, weekly payouts
│   │   │       ├── payments/               JazzCash/Easypaisa/Raast/Card adapters + signed callbacks
│   │   │       ├── realtime/               Socket.IO gateway + typed emitter
│   │   │       └── storage/                private prescription image storage
│   │   └── test/                           e2e smoke test + fixtures
│   ├── vendor-panel/             Next.js (pharmacies, grocers, cosmetics, produce)
│   ├── admin-panel/              Next.js super admin
│   ├── customer_app/             Flutter, feature-first (auth, home, pharmacy_rx, catalog, cart, orders...)
│   └── rider_app/                Flutter (shift, offers, delivery, wallet)
├── packages/
│   ├── db/                       migrations/0001_init.sql, seeds/0001_base.sql
│   ├── shared/                   TS enums, order state machine, WebSocket event contract, OCR types
│   └── flutter_core/             Dart API client, socket client, models, theme, Urdu/English l10n
├── docs/                         API.md, WEBSOCKET_EVENTS.md, SCHEMA_NOTES.md, OCR_PIPELINE.md
├── docker-compose.yml            postgis + redis
├── pnpm-workspace.yaml, turbo.json, melos.yaml
└── .env.example
```

## Quick start

```bash
docker compose up -d postgres redis
cp .env.example .env            # set GEMINI_API_KEY, JWT_SECRET, OTP_PEPPER
pnpm install
pnpm db:migrate                 # migrations + seeds (Multan, 4 verticals, only Pharmacy ON); safe to re-run
pnpm --filter @sab/api dev      # http://localhost:4000/v1, health at /v1/health
```

Whole system (API + both panels + customer/rider web apps + test data) in Docker: `docker compose --profile full up --build`.
On Windows, the owner runs one file, `local-test/SAB-KUCH-CHALAEIN.bat`: a short menu (1 = take the latest code from GitHub if any and start the chosen test: home, home with phones on the same Wi-Fi, or online; 2 links/codes; 3 stop all; 4 more: change the test, admin password, guides). The chosen test is remembered on that PC in `local-test/online/runtime/TEST-MODE.txt` that starts Docker Desktop if needed, stops the other test, runs the helpers below and tells the owner when GitHub has new code. The helpers sit in two hidden folders: `1-GHAR-OFFLINE/` (home test on this PC only: `1-GHAR-START.bat`, `2-LOGIN-CODES.bat`, `3-GHAR-STOP.bat`) and `2-ONLINE-INTERNET/` (online test for outside testers: `1-ONLINE-START.bat`, `2-ONLINE-LINKS.bat`, `3-ONLINE-STOP.bat`); the two never run together and keep separate data. Guide: `local-test/00-PEHLE-YEH-PARHEIN.txt`; helper scripts and compose overrides are in `local-test/system/`. `local-test/UPDATE.bat` pulls the latest
code of the test branch with git (only changed files) and restarts whichever test was running (only changed parts are rebuilt). The Flutter web builds in `local-test/web/`
are committed for this (no Flutter needed on the test PC); after changing a Flutter app, run `scripts/local-test/build-web.sh`
and commit the result.
Outside testers from anywhere (free, from the test PC): `local-test/2-ONLINE-INTERNET/1-ONLINE-START.bat` (see `local-test/2-ONLINE-INTERNET/PARHEIN.txt`). On a spare computer kept as the test server, `local-test/2-ONLINE-INTERNET/TEST-SERVER-PC.bat` stops sleep on mains power and starts the test server at sign-in.
Rented server (one Ubuntu VPS, automatic https and updates): `deploy/server/setup.sh` (see `deploy/server/SERVER-PARHEIN.txt`). Marketing texts: `docs/marketing/MARKETING-PARHEIN.txt`.
Going live (Railway): see [docs/DEPLOY.md](docs/DEPLOY.md).

## The two flows

**Flow 1, prescription (Pharmacy)**
`POST /prescriptions` (photos) -> OCR job (Gemini) -> `rx.new_request` to every open, verified pharmacy within the city radius (3 km, widens to 5 km once)
-> pharmacist reviews each AI line beside the image, maps to catalog, `POST .../quotation` -> customer gets `rx.quotation_received` from each pharmacy
-> `POST /quotations/:id/accept { paymentMethod }` -> order created, other pharmacies get `rx.request_closed`.

**Flow 2, direct cart (Grocery / Cosmetics / Produce / OTC)**
`GET /stores/nearby` -> `GET /stores/:id/products` (variants: 250 g / 500 g / 1 kg / pack / strip) -> `PUT /carts/:storeId/items` -> `POST /orders/checkout`.
Stock is decremented with a conditional `UPDATE ... WHERE stock_quantity >= qty` inside the checkout transaction, so two people can't buy the last unit.

**Both flows then share:** store accepts -> ready -> `store_rider` (vendor assigns own rider) or `platform_rider` (PostGIS nearest free rider, 30 s offer, next rider, radius 3 -> 5 -> 8 km, `dispatch.no_rider` fallback) -> picked up -> rider enters customer's **4-digit OTP** -> ledger settlement.

## Verified so far
- Schema + seed apply cleanly on PostgreSQL 16 + PostGIS; an unbalanced ledger journal is rejected by the DB.
- API type-checks and boots; `apps/api/test/e2e-smoke.js` runs both flows end to end over REST + Socket.IO
  (stock race -> OUT_OF_STOCK, rider offer, wrong OTP rejected, ledger: store +378 / rider -440 / platform +62 on a Rs 520 COD order,
  OCR failure falls back to manual pharmacist reading, server-side quotation pricing, admin-only vertical toggle).
- **Not yet tested:** a live Gemini call (needs your API key), real JazzCash/Easypaisa sandbox, the Flutter apps and Next.js pages (skeletons only).

## Before production
- Payment gateways: confirm field names and hash rules with each provider's current merchant docs and sandbox.
- Pharmacy compliance: DRAP / Punjab drug rules on online sale, prescription retention period, controlled-drug list in `master_products.is_controlled`.
- Replace dev `StorageService` with S3/R2/GCS + signed URLs; add rate limiting, Sentry, and the Socket.IO redis adapter.
- Partition `rider_location_log` by month.

## Design

Screens and design system: [docs/design](docs/design/README.md) (Figma: https://www.figma.com/design/6kiitjky18aHTqhJ6UwQOD)
