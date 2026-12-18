-- Pharmacy discount on the medicine bill (Dec 2026).
-- A pharmacy gives a percent off the full medicine rate, shown on the bill as its own line:
--   medicines (full rate) − discount + delivery = total.
-- The discount comes out of the pharmacy's share (the ledger already settles on subtotal − discount_amount),
-- and is meant to roughly cover the customer's delivery fee.
--   stores.rx_discount_pct     the minimum discount agreed with the admin; the pharmacy's bill form starts at it
--                              and may raise it but not go below it. 0 = no agreed discount.
--   quotations.discount_pct    the percent on this bill; discount_amount = whole rupees of subtotal × pct.
--   orders.discount_pct        carried onto the order, so a later quantity change keeps the same percent.
-- No existing rows change value: every new column starts at 0.

ALTER TABLE stores ADD COLUMN IF NOT EXISTS rx_discount_pct NUMERIC(5,2) NOT NULL DEFAULT 0;
ALTER TABLE stores DROP CONSTRAINT IF EXISTS stores_rx_discount_pct_check;
ALTER TABLE stores ADD CONSTRAINT stores_rx_discount_pct_check CHECK (rx_discount_pct >= 0 AND rx_discount_pct <= 50);

ALTER TABLE quotations ADD COLUMN IF NOT EXISTS discount_pct NUMERIC(5,2) NOT NULL DEFAULT 0;
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE quotations DROP CONSTRAINT IF EXISTS quotations_discount_check;
ALTER TABLE quotations ADD CONSTRAINT quotations_discount_check
  CHECK (discount_pct >= 0 AND discount_pct <= 50 AND discount_amount >= 0 AND discount_amount <= subtotal);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_pct NUMERIC(5,2) NOT NULL DEFAULT 0;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_discount_pct_check;
ALTER TABLE orders ADD CONSTRAINT orders_discount_pct_check CHECK (discount_pct >= 0 AND discount_pct <= 50);
