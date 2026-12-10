-- 0003: sign-up forms (customer profile, rider + pharmacy applications with admin approval)
--       and two more ways to order medicine (typed list, photo of the box/strip).

-- ---- Applications: pending -> approved | rejected. is_verified stays the switch the rest of the code reads.
ALTER TABLE riders ADD COLUMN IF NOT EXISTS kyc_status VARCHAR(10) NOT NULL DEFAULT 'approved'
  CHECK (kyc_status IN ('pending', 'approved', 'rejected'));
ALTER TABLE riders ADD COLUMN IF NOT EXISTS kyc_note TEXT;
ALTER TABLE riders ADD COLUMN IF NOT EXISTS applied_at TIMESTAMPTZ;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS kyc_status VARCHAR(10) NOT NULL DEFAULT 'approved'
  CHECK (kyc_status IN ('pending', 'approved', 'rejected'));
ALTER TABLE stores ADD COLUMN IF NOT EXISTS kyc_note TEXT;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS applied_at TIMESTAMPTZ;
-- Rows that already existed unverified are treated as waiting for a decision.
UPDATE riders SET kyc_status = 'pending' WHERE NOT is_verified;
UPDATE stores SET kyc_status = 'pending' WHERE NOT is_verified;

-- Contact person for emergencies (riders) and an optional second number.
ALTER TABLE users ADD COLUMN IF NOT EXISTS alt_phone VARCHAR(15);
ALTER TABLE users ADD COLUMN IF NOT EXISTS gender VARCHAR(10);
ALTER TABLE users ADD COLUMN IF NOT EXISTS registered_at TIMESTAMPTZ;
UPDATE users SET registered_at = created_at WHERE full_name IS NOT NULL AND registered_at IS NULL;

-- ---- Medicine requests: prescription photo | typed list | photo of medicine packs
ALTER TABLE prescription_requests ADD COLUMN IF NOT EXISTS kind VARCHAR(16) NOT NULL DEFAULT 'prescription'
  CHECK (kind IN ('prescription', 'medicine_list', 'medicine_photo'));
-- What the customer typed: [{"name":"Panadol 500mg","quantity":2,"unit":"strip"}]
ALTER TABLE prescription_requests ADD COLUMN IF NOT EXISTS customer_items JSONB;
ALTER TABLE prescription_requests DROP CONSTRAINT IF EXISTS prescription_requests_image_urls_check;
ALTER TABLE prescription_requests ADD CONSTRAINT prescription_requests_images_or_items CHECK (
  cardinality(image_urls) <= 5 AND
  (cardinality(image_urls) >= 1 OR jsonb_array_length(COALESCE(customer_items, '[]'::jsonb)) >= 1));
ALTER TABLE riders ADD COLUMN IF NOT EXISTS doc_urls TEXT[] NOT NULL DEFAULT '{}';
