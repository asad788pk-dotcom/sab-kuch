-- Order handover: a customer accepted pharmacy A's bill, but A refused the order or let its accept timer run out.
-- The same order (verified medicines, agreed prices, the customer's photos) moves to the next open pharmacy nearby,
-- with a longer accept timer. The customer only sees "order process mein hai".
-- If the new pharmacy must change something (medicine not in stock, substitute), it sends a change request that
-- the customer approves or declines.
ALTER TABLE orders
  ADD COLUMN handover_count     SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN original_store_id  UUID REFERENCES stores(id),   -- the store whose bill the customer accepted
  ADD COLUMN accept_minutes     SMALLINT,                      -- NULL = ORDER_ACCEPT_MIN
  ADD COLUMN change_status      VARCHAR(16),                   -- 'pending' while the customer decides
  ADD COLUMN change_requested_at TIMESTAMPTZ;

CREATE TABLE order_handovers (
    id              BIGSERIAL PRIMARY KEY,
    order_id        UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    from_store_id   UUID NOT NULL REFERENCES stores(id),
    to_store_id     UUID REFERENCES stores(id),               -- NULL: no pharmacy left, order closed
    reason          VARCHAR(16) NOT NULL,                     -- 'rejected' | 'timeout'
    note            TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX order_handovers_order_idx ON order_handovers (order_id, created_at);

CREATE TABLE order_change_requests (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id        UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    store_id        UUID NOT NULL REFERENCES stores(id),
    requested_by    UUID REFERENCES users(id),
    status          VARCHAR(16) NOT NULL DEFAULT 'pending',   -- pending | approved | declined
    note            TEXT,
    old_items       JSONB NOT NULL,   -- [{product_name, variant_label, quantity, unit_price}]
    new_items       JSONB NOT NULL,   -- [{product_name, variant_label, quantity, unit_price, note}]
    old_total       NUMERIC(12,2) NOT NULL,
    new_subtotal    NUMERIC(12,2) NOT NULL,
    new_total       NUMERIC(12,2) NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_at      TIMESTAMPTZ
);
CREATE INDEX order_change_requests_order_idx ON order_change_requests (order_id, created_at DESC);
