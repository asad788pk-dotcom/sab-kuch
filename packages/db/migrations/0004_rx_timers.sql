-- 0004: timers. A pharmacy must accept a prescription it was sent within a few minutes (panel popup),
-- then send prices within a few more. Orders show live countdowns for accept, pack, pickup and delivery.
ALTER TABLE prescription_broadcasts ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;
