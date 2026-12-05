# Schema notes (`packages/db/migrations/0001_init.sql`)

## What changed from your draft, and why

| Draft | Now | Reason |
|---|---|---|
| `users`, `zones`, `riders` referenced but missing | Added, plus `cities`, `otp_codes`, `refresh_tokens`, `device_tokens`, `user_addresses`, `store_staff` | FKs would fail; pharmacists need their own accounts with Pharmacy Council reg. no. |
| `verticals.is_active` only | + `city_verticals` (city x vertical toggle, radius, commission, min order) | "Pharmacy ON in Multan, Grocery OFF" needs a per-city switch. `verticals.is_active` stays as a global kill switch. |
| `products` with one `unit_type/unit_value/price/stock` | `products` + `product_variants` | One product, many sellable units: Tomatoes 250 g / 500 g / 1 kg, Panadol strip / box. Each variant has its own price and stock. Added `strip, box, bottle, tube, dozen, ml`. |
| — | `master_products` (optional shared catalog) | One "Panadol 500mg" across all pharmacies, generic name, DRAP reg., `is_rx_only`, `is_controlled`. Powers OCR matching. |
| `orders.prescription_urls`, `orders.ai_extracted_data` | `prescription_requests` -> `prescription_broadcasts` -> `quotations` + `quotation_items` -> `orders` | Before a pharmacy accepts there is no store, so it can't be an order yet. One request gets many quotations; the accepted one becomes the order (`orders.quotation_id`). |
| `delivery_otp VARCHAR(6)` | `delivery_otp CHAR(4)` + check `^[0-9]{4}$` + `delivery_otp_attempts` (lock at 5) | Spec says 4-digit. With only 10,000 combinations the attempt lock is what makes it safe. Never returned to store/rider APIs. Login OTP is separate: 6 digits, hashed, in `otp_codes`. |
| `stores.wallet_balance` | `wallets` + `ledger_journals` + `ledger_entries` (append-only, journal must sum to 0) | A balance column can't be audited or reconciled. `wallets.balance` is a trigger-maintained cache. |
| `status VARCHAR`, `payment_method VARCHAR` | Postgres enums | Typos become errors. |
| `commission_rate` on stores only | store override -> city+vertical -> vertical default, frozen on each order | Different commission per vertical (pharmacy 8%, cosmetics 15%) and per city. |
| — | `dispatch_offers`, `rider_location_log`, `cod_collections`, `cod_deposits`, `payouts`, `payout_accounts`, `payments`, `inventory_movements`, `ocr_corrections`, `reviews`, `audit_logs` | Hybrid dispatch, COD tracking, payout sheets, gateway records, stock audit, AI accuracy, admin audit. |

## Ledger math (sign = what the platform owes that party)

S = subtotal - discount, D = delivery fee, T = S + D, C = commission, F = platform rider fee (80% of D).

| Case | Rider | Store | Platform revenue | Gateway |
|---|---|---|---|---|
| COD, platform rider | -T + F | S - C | C + D - F | |
| COD, store rider | | -T + S - C + D (= -C) | C | |
| Online, platform rider | +F | S - C | C + D - F | -T |
| Online, store rider | | S - C + D | C | -T |

Rider deposits cash: rider +X, platform_bank -X. Payout: wallet -X, platform_bank +X.
Example from the smoke test: 3 kg tomatoes, Rs 520 COD, 10% commission -> store +378, rider -440, platform +62 (sum 0).

## Loose produce by weight
`stock_quantity` counts variant units. If a sabzi vendor wants one shared stock in kg across 250 g / 500 g / 1 kg variants,
add `products.stock_base_qty` (grams) and deduct `unit_value x qty` in `OrdersService.insertOrder` instead. Kept out of v1 on purpose.
