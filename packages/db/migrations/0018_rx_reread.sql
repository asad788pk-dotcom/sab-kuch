-- "Nuskha dobara parhein": a pharmacy can have the AI read the prescription again for its own screen.
-- The new reading is kept per pharmacy (other pharmacies and the customer keep the first reading),
-- and the pharmacy's bill is checked against the reading it priced from. A few tries per request.
ALTER TABLE prescription_broadcasts ADD COLUMN IF NOT EXISTS ai_reread JSONB;
ALTER TABLE prescription_broadcasts ADD COLUMN IF NOT EXISTS reread_count INT NOT NULL DEFAULT 0;
