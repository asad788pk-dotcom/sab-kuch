-- 0012: Multi-shop checkout ("ek cart, kai dukanein, ek payment").
--   A customer fills carts at several shops (grocery, cosmetics, food, a pharmacy's medicines, even a
--   pharmacist's prescription bill) and pays once. One ORDER GROUP holds one sub-order per shop:
--     * every sub-order is a normal order (own bill number, own shop approval, own commission, own ledger
--       settlement), so each shop's account gets exactly its own bill and nothing else;
--     * the group carries the one payment (cash now; JazzCash / Easypaisa later pay the group total once).
--   Delivery: the first platform-rider stop pays the normal fee, every further shop only a small extra stop
--   fee. The rider already carrying one sub-order is offered the next one first, so one rider can collect from
--   several shops. If another rider has to take it, that rider still earns the normal (solo) fee
--   (orders.rider_fee_solo): the company pays the difference, never the rider.
-- Every change only adds tables/columns, so existing data stays as it is.

CREATE SEQUENCE IF NOT EXISTS order_group_number_seq START 1;

CREATE TABLE IF NOT EXISTS order_groups (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_number        VARCHAR(24) UNIQUE NOT NULL,               -- 'G-MUL-261214-00007'
    customer_id         UUID NOT NULL REFERENCES users(id),
    city_id             INT  REFERENCES cities(id),
    delivery_address    TEXT NOT NULL,
    delivery_location   GEOGRAPHY(Point, 4326) NOT NULL,
    payment_method      payment_method NOT NULL,
    payment_status      payment_status NOT NULL DEFAULT 'pending',
    shop_count          INT NOT NULL DEFAULT 0,
    subtotal            NUMERIC(12,2) NOT NULL DEFAULT 0,          -- all shops' saman
    delivery_fee        NUMERIC(12,2) NOT NULL DEFAULT 0,          -- all delivery fees together (after the multi-shop saving)
    delivery_saving     NUMERIC(12,2) NOT NULL DEFAULT 0,          -- what the customer saved on delivery by ordering together
    total_amount        NUMERIC(12,2) NOT NULL DEFAULT 0,          -- what the customer pays once
    customer_note       TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS order_groups_customer_idx ON order_groups (customer_id, created_at DESC);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES order_groups(id);
-- What a rider who carries ONLY this sub-order earns (a full trip). rider_fee is the smaller extra-stop share,
-- kept when the same rider collects it together with another shop of the group.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS rider_fee_solo NUMERIC(12,2);
-- The normal delivery fee before the multi-shop saving (for statements).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_fee_normal NUMERIC(12,2);
CREATE INDEX IF NOT EXISTS orders_group_idx ON orders (group_id) WHERE group_id IS NOT NULL;

-- One online payment can pay a whole group (later, with JazzCash / Easypaisa).
ALTER TABLE payments ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES order_groups(id);
ALTER TABLE payments ALTER COLUMN order_id DROP NOT NULL;
DO $$ BEGIN
  ALTER TABLE payments ADD CONSTRAINT payments_order_or_group CHECK (order_id IS NOT NULL OR group_id IS NOT NULL);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- A pharmacist's prescription bill the customer put in the cart, to pay together with the other shops.
-- The pharmacist's approval stays exactly as before; the customer may only take less than quoted (items).
CREATE TABLE IF NOT EXISTS basket_quotations (
    customer_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    quotation_id        UUID NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
    request_id          UUID NOT NULL REFERENCES prescription_requests(id) ON DELETE CASCADE,
    items               JSONB,                                     -- [{id, quantity}] the customer's smaller quantities
    added_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (customer_id, quotation_id),
    UNIQUE (customer_id, request_id)                               -- one pharmacy's bill per prescription
);

CREATE OR REPLACE FUNCTION next_group_number(city_slug TEXT) RETURNS TEXT AS $$
  SELECT 'G-' || upper(left(city_slug, 3)) || '-' ||
         to_char(NOW() AT TIME ZONE 'Asia/Karachi', 'YYMMDD') || '-' ||
         lpad(nextval('order_group_number_seq')::text, 5, '0');
$$ LANGUAGE sql;
