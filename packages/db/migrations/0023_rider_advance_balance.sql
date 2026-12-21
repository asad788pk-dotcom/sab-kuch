-- Two ways a SAB KUCH rider can work with money (Dec 2026). The admin picks one per rider.
--
--   credit  (udhaar, as before)  The rider collects the customer's cash (bill + delivery) and holds it for the
--                                 company up to his cash limit (cod_limit), then hands it in. His earning is
--                                 paid to him every week.
--   advance (peshgi)             The rider first puts money into his SAB KUCH balance (Easypaisa / JazzCash /
--                                 bank / Raast / office cash, with the transaction number and a receipt photo;
--                                 the office checks it and approves). On each cash order he pays the shop its
--                                 share in cash at pickup (bill - commission), collects the whole amount from the
--                                 customer, and the company's part (commission + delivery fee - rider's share)
--                                 is taken from his balance. Below his minimum balance he gets no new orders
--                                 until he puts money in again. No cash limit, no weekly payout of the balance.
--
-- Old riders and old orders stay "credit": nothing changes for them until the admin switches a rider.

ALTER TABLE riders ADD COLUMN IF NOT EXISTS money_mode VARCHAR(10) NOT NULL DEFAULT 'credit';
ALTER TABLE riders DROP CONSTRAINT IF EXISTS riders_money_mode_check;
ALTER TABLE riders ADD CONSTRAINT riders_money_mode_check CHECK (money_mode IN ('credit', 'advance'));
-- Advance riders: no new orders while the balance is below this (Rs).
ALTER TABLE riders ADD COLUMN IF NOT EXISTS min_balance NUMERIC(12,2) NOT NULL DEFAULT 500;
ALTER TABLE riders DROP CONSTRAINT IF EXISTS riders_min_balance_check;
ALTER TABLE riders ADD CONSTRAINT riders_min_balance_check CHECK (min_balance >= 0 AND min_balance <= 1000000);

-- Frozen when the rider takes the order, so a later switch never changes what he was told to pay the shop.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS rider_money_mode VARCHAR(10);
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_rider_money_mode_check;
ALTER TABLE orders ADD CONSTRAINT orders_rider_money_mode_check CHECK (rider_money_mode IS NULL OR rider_money_mode IN ('credit', 'advance'));

-- One table for every rupee a rider sends the company: credit riders hand in customers' cash ("deposit"),
-- advance riders top up their balance ("topup"). Same check by the office, same ledger entry.
ALTER TABLE cod_deposits ADD COLUMN IF NOT EXISTS purpose VARCHAR(10) NOT NULL DEFAULT 'deposit';
ALTER TABLE cod_deposits DROP CONSTRAINT IF EXISTS cod_deposits_purpose_check;
ALTER TABLE cod_deposits ADD CONSTRAINT cod_deposits_purpose_check CHECK (purpose IN ('deposit', 'topup'));
ALTER TABLE cod_deposits ADD COLUMN IF NOT EXISTS sent_from VARCHAR(60);        -- rider's own wallet / account name or number he paid from
ALTER TABLE cod_deposits ADD COLUMN IF NOT EXISTS office_note TEXT;             -- why it was turned down
ALTER TABLE cod_deposits ADD COLUMN IF NOT EXISTS decided_by UUID REFERENCES users(id);
ALTER TABLE cod_deposits ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ;
-- Later: an automatic JazzCash / Easypaisa merchant payment fills these and is approved by the gateway's signed callback.
ALTER TABLE cod_deposits ADD COLUMN IF NOT EXISTS gateway VARCHAR(20);
ALTER TABLE cod_deposits ADD COLUMN IF NOT EXISTS gateway_txn_id VARCHAR(100);
CREATE INDEX IF NOT EXISTS cod_deposits_pending_idx ON cod_deposits (created_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS cod_deposits_ref_idx ON cod_deposits (method, lower(reference_no)) WHERE reference_no IS NOT NULL;

-- Small settings the office edits in the admin panel (not secrets: those stay in the server's .env).
CREATE TABLE IF NOT EXISTS app_settings (
    key         VARCHAR(40) PRIMARY KEY,
    value       JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by  UUID REFERENCES users(id),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Where riders send money: the company's own Easypaisa / JazzCash / bank accounts (empty until the office fills it).
INSERT INTO app_settings (key, value) VALUES ('rider_money', '{"accounts": [], "newRiderMode": "credit", "newRiderMinBalance": 500}')
ON CONFLICT (key) DO NOTHING;

-- Nearest free platform riders to a store.
--   credit riders:  under their cash limit with this order's cash (as before)
--   advance riders: balance at or above their minimum
CREATE OR REPLACE FUNCTION riders_near(p_lng DOUBLE PRECISION, p_lat DOUBLE PRECISION,
                                       p_radius_m INT, p_cod_amount NUMERIC, p_limit INT DEFAULT 5)
RETURNS TABLE (rider_id UUID, user_id UUID, distance_m INT) AS $$
  SELECT r.id, r.user_id,
         ST_Distance(r.current_location, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography)::int
  FROM riders r
  LEFT JOIN wallets w ON w.owner_type = 'rider' AND w.owner_id = r.id
  WHERE r.rider_type = 'platform' AND r.is_verified AND r.is_online AND NOT r.is_busy
    AND r.location_updated_at > NOW() - INTERVAL '2 minutes'
    AND CASE WHEN r.money_mode = 'advance' THEN COALESCE(w.balance, 0) >= r.min_balance
             ELSE r.cash_in_hand + p_cod_amount <= r.cod_limit END
    AND ST_DWithin(r.current_location, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography, p_radius_m)
  ORDER BY r.current_location <-> ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography
  LIMIT p_limit;
$$ LANGUAGE sql STABLE;
