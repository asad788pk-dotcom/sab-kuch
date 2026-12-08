-- 0005: faster pricing (each pharmacy's last price per medicine), customer-edited bills, and
-- a chat (text + voice) between the customer and each pharmacy about one prescription.

-- Last price a pharmacy quoted for a medicine (name+strength, lower-case) in a unit, so the next
-- prescription with the same medicine is priced by itself.
CREATE TABLE IF NOT EXISTS store_price_memory (
    store_id    UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    name_key    VARCHAR(260) NOT NULL,
    unit_label  VARCHAR(60)  NOT NULL,
    unit_price  NUMERIC(12,2) NOT NULL,
    used_count  INT NOT NULL DEFAULT 1,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (store_id, name_key)
);

-- Messages about one prescription between the customer and one pharmacy.
CREATE TABLE IF NOT EXISTS rx_messages (
    id          BIGSERIAL PRIMARY KEY,
    request_id  UUID NOT NULL REFERENCES prescription_requests(id) ON DELETE CASCADE,
    store_id    UUID NOT NULL REFERENCES stores(id),
    sender      VARCHAR(10) NOT NULL CHECK (sender IN ('customer', 'store')),
    user_id     UUID NOT NULL REFERENCES users(id),
    body        TEXT,
    audio_key   TEXT,
    audio_sec   INT,
    read_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (body IS NOT NULL OR audio_key IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS rx_messages_thread_idx ON rx_messages (request_id, store_id, id);
