-- The customer may raise (or lower) a medicine's quantity on a pharmacist's bill before ordering.
-- The order then reaches the pharmacy marked "updated", with what the bill said next to what the customer wants,
-- so the pharmacist checks the new quantity before accepting and packing (or sends a changed bill / refuses).
ALTER TABLE orders      ADD COLUMN IF NOT EXISTS customer_changed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS quoted_quantity  INT;   -- quantity on the pharmacist's bill (prescription orders)
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS supply_max       INT;   -- most units for the customer's chosen days, if any
-- When the pharmacy has less than the customer's raised quantity, it sends what it has (never below the bill's own
-- quantity) and the customer is told in plain words; the order keeps that message.
ALTER TABLE orders      ADD COLUMN IF NOT EXISTS customer_notice  TEXT;
