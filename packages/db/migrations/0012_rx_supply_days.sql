-- How many days of medicine the customer wants from a prescription (picked with one tap when sending it).
-- NULL = the full course as written on the prescription (the old behaviour).
-- With a number, the pharmacist states for each medicine how much is taken per day and how much is in
-- one unit (strip, bottle ...); the API then refuses a bill with more than that many days' worth.
ALTER TABLE prescription_requests ADD COLUMN IF NOT EXISTS supply_days INT;
ALTER TABLE prescription_requests DROP CONSTRAINT IF EXISTS prescription_requests_supply_days_check;
ALTER TABLE prescription_requests ADD CONSTRAINT prescription_requests_supply_days_check
  CHECK (supply_days IS NULL OR supply_days BETWEEN 1 AND 365);

-- The pharmacist's working for each line of a bill on a limited-days prescription.
ALTER TABLE quotation_items ADD COLUMN IF NOT EXISTS per_day      NUMERIC(6,2);  -- doses (goli / spoon / puff) per day
ALTER TABLE quotation_items ADD COLUMN IF NOT EXISTS per_unit     INT;           -- doses in one unit (strip of 10 = 10)
ALTER TABLE quotation_items ADD COLUMN IF NOT EXISTS max_quantity INT;           -- most units allowed for the chosen days
