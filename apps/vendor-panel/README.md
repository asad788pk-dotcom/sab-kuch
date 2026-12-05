# Vendor Partner Panel (Next.js App Router + Tailwind + shadcn/ui)

    pnpm install                      # from the repo root
    pnpm --filter @sab/shared build   # shared types
    pnpm --filter @sab/vendor-panel dev           # http://localhost:3001, talks to the API on :4000
    NEXT_PUBLIC_DEMO=true pnpm --filter @sab/vendor-panel dev   # sample data, no server
    pnpm --filter @sab/vendor-panel build:demo    # static demo in ./out

    ## Routes (`src/app`)
    | Route | Purpose |
    |---|---|
    | `/(auth)/login` | OTP login |
| `/dashboard` | Today: orders, revenue, open/closed switch |
| `/orders` | Live order board (order.new / order.status over socket), accept / reject / ready / assign rider |
| `/orders/[id]` | Order detail, own-rider assignment, OTP entry for store-rider delivery |
| `/prescriptions` (also `/`) | **Built.** Pharmacy only: live Rx inbox (socket rx.new_request + 5s refresh) with side-by-side review: photo (zoom/rotate) + AI lines -> Sahi / Badlein / Hatayein each, catalog match, add missed lines, send quotation or decline |
| `/catalog` | Products with unit/weight variants, bulk CSV import, barcode stock edit |
| `/riders` | Store-owned riders |
| `/wallet` | Balance, ledger statement, payout history |
| `/settings` | Store profile, hours, licence docs, payout account |
