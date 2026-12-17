-- "Nuskha dobara parhein": a pharmacy can have the AI read the prescription again for its own screen.
-- The new reading is kept per pharmacy (other pharmacies and the customer keep the first reading),
-- and the pharmacy's bill is checked against the reading it priced from. A few tries per request.
ALTER TABLE prescription_broadcasts ADD COLUMN IF NOT EXISTS ai_reread JSONB;
ALTER TABLE prescription_broadcasts ADD COLUMN IF NOT EXISTS reread_count INT NOT NULL DEFAULT 0;

-- Customer photo check: when the customer adds a photo, the AI reads it at once. A blurred, dark or cut-off
-- photo is sent back to be taken again; a good one is kept here with its reading, so when the customer
-- presses Send the pharmacies get the reading straight away (no second AI wait).
CREATE TABLE IF NOT EXISTS rx_photo_checks (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    image_key   TEXT NOT NULL,
    kind        TEXT NOT NULL,
    ok          BOOLEAN NOT NULL,
    problem     TEXT,
    model       TEXT,
    extraction  JSONB,
    used_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS rx_photo_checks_customer_idx ON rx_photo_checks (customer_id, created_at DESC);
