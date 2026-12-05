# Admin panel (Next.js 15 + Tailwind v4)

Super admin ke liye: aik shehar (Multan) ka roz ka kaam.

## Screens (tabs, `src/components/AdminApp.tsx`)
| Tab | Kaam |
|---|---|
| Dashboard | Aaj ke KPI, ghante-war orders, alerts, live orders |
| Orders | Sab orders, status filter |
| Verticals | Shehar mein Pharmacy/Grocery/Cosmetics/Fresh ON/OFF (confirm dialog) |
| Stores | Store tasdeeq (licence), verify/unverify |
| Riders | Rider tasdeeq, online, COD cash-in-hand bar |
| Payouts | Weekly payouts: approve, paid (reference ke saath), CSV copy |
| Zones, Audit | Abhi "jald" (baad mein) |

API: `GET /v1/admin/cities/:cityId/overview|orders|riders|stores`, `PATCH /v1/admin/stores/:id/verify`, `PATCH /v1/admin/riders/:id/verify` (audit_logs mein likha jata hai). Login sirf `admin` role.

## Chalana
```
pnpm --filter admin-panel dev          # NEXT_PUBLIC_API_URL=http://localhost:4000
pnpm --filter admin-panel build:demo   # static demo, fake data (NEXT_PUBLIC_DEMO=true)
```
