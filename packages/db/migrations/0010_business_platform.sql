-- 0010: SAB KUCH as a platform for any kind of business or service.
--
-- A "business type" (karobar ki qisam) is a row of `verticals`. Admin adds one from a form (no new code):
--   kind = 'shop'    products + cart + delivery (Grocery, Cosmetics, Fresh, Wholesale, Plastic...)
--   kind = 'service' a visit at the customer's address (Plumber, Electrician, Painter, AC repair...)
--   kind = 'rx'      the prescription flow (Pharmacy only; unchanged)
-- Its categories (`categories`) are the sub-types (Plumber / Electrician under "Ghar ki services").
-- A business (dukaan or service provider) is a row of `stores`, as before.
-- Every change here only adds columns/tables, so existing data stays as it is.

-- ---- Business types: look, words for search, commission model ----
ALTER TABLE verticals ADD COLUMN IF NOT EXISTS kind VARCHAR(10) NOT NULL DEFAULT 'shop';
ALTER TABLE verticals DROP CONSTRAINT IF EXISTS verticals_kind_check;
ALTER TABLE verticals ADD CONSTRAINT verticals_kind_check CHECK (kind IN ('shop', 'service', 'rx'));
ALTER TABLE verticals ADD COLUMN IF NOT EXISTS name_ur VARCHAR(80);
ALTER TABLE verticals ADD COLUMN IF NOT EXISTS tagline VARCHAR(160);          -- one line under the name in the app
ALTER TABLE verticals ADD COLUMN IF NOT EXISTS description TEXT;              -- longer text (admin / module page)
ALTER TABLE verticals ADD COLUMN IF NOT EXISTS icon VARCHAR(40) NOT NULL DEFAULT 'store';      -- icon key (see docs)
ALTER TABLE verticals ADD COLUMN IF NOT EXISTS color VARCHAR(7) NOT NULL DEFAULT '#E4572E';
ALTER TABLE verticals DROP CONSTRAINT IF EXISTS verticals_color_check;
ALTER TABLE verticals ADD CONSTRAINT verticals_color_check CHECK (color ~ '^#[0-9A-Fa-f]{6}$');
ALTER TABLE verticals ADD COLUMN IF NOT EXISTS keywords TEXT;                 -- extra search words: 'nalka tonti pipe leak'
ALTER TABLE verticals ADD COLUMN IF NOT EXISTS provider_label VARCHAR(40);    -- what one business is called: 'Dukaan', 'Mistri'
-- percent = commission_rate % of the bill (as before); fixed = commission_fixed rupees per order / job.
ALTER TABLE verticals ADD COLUMN IF NOT EXISTS commission_type VARCHAR(8) NOT NULL DEFAULT 'percent';
ALTER TABLE verticals DROP CONSTRAINT IF EXISTS verticals_commission_type_check;
ALTER TABLE verticals ADD CONSTRAINT verticals_commission_type_check CHECK (commission_type IN ('percent', 'fixed'));
ALTER TABLE verticals ADD COLUMN IF NOT EXISTS commission_fixed NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (commission_fixed >= 0);
-- Services: the visit / checking charge shown to customers before a provider gives his own.
ALTER TABLE verticals ADD COLUMN IF NOT EXISTS visit_fee NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (visit_fee >= 0);
ALTER TABLE verticals ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE verticals ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id);
UPDATE verticals SET kind = 'rx' WHERE default_flow = 'prescription_quote' AND kind = 'shop';

-- ---- Categories (sub-types) ----
ALTER TABLE categories ADD COLUMN IF NOT EXISTS name_ur VARCHAR(80);
ALTER TABLE categories ADD COLUMN IF NOT EXISTS icon VARCHAR(40);
ALTER TABLE categories ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS keywords TEXT;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS visit_fee NUMERIC(12,2) CHECK (visit_fee IS NULL OR visit_fee >= 0);
ALTER TABLE categories ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

-- ---- Businesses (stores) ----
ALTER TABLE stores ADD COLUMN IF NOT EXISTS category_ids INT[] NOT NULL DEFAULT '{}';  -- what it sells / which work it does
ALTER TABLE stores ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS website_url TEXT;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS visit_fee NUMERIC(12,2) CHECK (visit_fee IS NULL OR visit_fee >= 0); -- services
-- Short public code for the business's order page (/v1/w/<code>) that its own website can link to.
ALTER TABLE stores ADD COLUMN IF NOT EXISTS public_code VARCHAR(16);
CREATE UNIQUE INDEX IF NOT EXISTS stores_public_code_key ON stores (public_code) WHERE public_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS stores_category_ids_gin ON stores USING GIN (category_ids);
CREATE INDEX IF NOT EXISTS stores_name_trgm ON stores USING GIN (lower(store_name) gin_trgm_ops);

-- ---- Orders: where an order came from ----
ALTER TABLE orders ADD COLUMN IF NOT EXISTS source VARCHAR(10) NOT NULL DEFAULT 'app';
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_source_check;
ALTER TABLE orders ADD CONSTRAINT orders_source_check CHECK (source IN ('app', 'website', 'widget'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS external_ref VARCHAR(100);        -- the website's own order number
ALTER TABLE orders ADD COLUMN IF NOT EXISTS webhook_status VARCHAR(20);       -- last status told to the website
ALTER TABLE orders ADD COLUMN IF NOT EXISTS webhook_attempts SMALLINT NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS orders_external_ref_key ON orders (store_id, external_ref) WHERE external_ref IS NOT NULL;

-- ---- Website connection: one or more keys per business ----
CREATE TABLE IF NOT EXISTS business_api_keys (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id        UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    label           VARCHAR(80) NOT NULL DEFAULT 'Website',
    key_prefix      VARCHAR(16) NOT NULL,               -- first characters, shown in the panel to tell keys apart
    key_hash        TEXT NOT NULL UNIQUE,               -- sha256 of the whole key; the key itself is shown once
    webhook_url     TEXT,                               -- we POST order status changes here (signed)
    webhook_secret  TEXT,                               -- HMAC key for the X-SabKuch-Signature header
    created_by      UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at    TIMESTAMPTZ,
    revoked_at      TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS business_api_keys_store_idx ON business_api_keys (store_id) WHERE revoked_at IS NULL;

-- ---- Services: a booking is a visit, not a parcel ----
CREATE SEQUENCE IF NOT EXISTS booking_number_seq;

CREATE TABLE IF NOT EXISTS service_bookings (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_number      VARCHAR(24) NOT NULL UNIQUE,     -- 'SRV-261213-00007'
    customer_id         UUID NOT NULL REFERENCES users(id),
    vertical_id         INT  NOT NULL REFERENCES verticals(id),
    category_id         INT  REFERENCES categories(id),
    city_id             INT  NOT NULL REFERENCES cities(id),
    requested_store_id  UUID REFERENCES stores(id),       -- customer chose this provider (others don't see it)
    store_id            UUID REFERENCES stores(id),       -- provider who took the job
    address_text        TEXT NOT NULL,
    location            GEOGRAPHY(POINT, 4326) NOT NULL,
    preferred_date      DATE NOT NULL,
    time_slot           VARCHAR(12) NOT NULL DEFAULT 'asap'
                        CHECK (time_slot IN ('asap', 'morning', 'afternoon', 'evening')),
    description         TEXT NOT NULL,
    status              VARCHAR(12) NOT NULL DEFAULT 'requested'
                        CHECK (status IN ('requested', 'accepted', 'on_the_way', 'started', 'completed', 'cancelled', 'expired')),
    visit_fee           NUMERIC(12,2),                    -- provider's checking charge (told when accepting)
    estimate            NUMERIC(12,2),                    -- provider's rough price for the work, if he gives one
    provider_note       TEXT,
    final_amount        NUMERIC(12,2) CHECK (final_amount IS NULL OR final_amount >= 0),
    commission_type     VARCHAR(8) NOT NULL DEFAULT 'percent' CHECK (commission_type IN ('percent', 'fixed')),
    commission_rate     NUMERIC(5,2) NOT NULL DEFAULT 0,  -- frozen when the provider accepts
    commission_fixed    NUMERIC(12,2) NOT NULL DEFAULT 0,
    commission_amount   NUMERIC(12,2) NOT NULL DEFAULT 0,
    payment_method      payment_method NOT NULL DEFAULT 'COD',
    -- The customer tells this 4-digit code to the provider when the work is done (proof he really came).
    completion_code     CHAR(4) NOT NULL DEFAULT lpad((floor(random() * 10000))::int::text, 4, '0'),
    code_attempts       SMALLINT NOT NULL DEFAULT 0,
    search_radius_m     INT NOT NULL DEFAULT 15000,
    cancel_reason       TEXT,
    cancelled_by        UUID REFERENCES users(id),
    expires_at          TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '3 hours',
    accepted_at         TIMESTAMPTZ,
    started_at          TIMESTAMPTZ,
    completed_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT completion_code_4_digits CHECK (completion_code ~ '^[0-9]{4}$')
);
CREATE INDEX IF NOT EXISTS service_bookings_customer_idx ON service_bookings (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS service_bookings_store_idx ON service_bookings (store_id, status) WHERE store_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS service_bookings_open_idx ON service_bookings (vertical_id, status) WHERE status = 'requested';
CREATE INDEX IF NOT EXISTS service_bookings_location_gix ON service_bookings USING GIST (location);

CREATE TABLE IF NOT EXISTS service_booking_events (
    id              BIGSERIAL PRIMARY KEY,
    booking_id      UUID NOT NULL REFERENCES service_bookings(id) ON DELETE CASCADE,
    status          VARCHAR(12) NOT NULL,
    actor_user_id   UUID REFERENCES users(id),
    note            TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS service_booking_events_idx ON service_booking_events (booking_id, created_at);

-- A provider who said "not for me" stops seeing that request.
CREATE TABLE IF NOT EXISTS service_booking_declines (
    booking_id      UUID NOT NULL REFERENCES service_bookings(id) ON DELETE CASCADE,
    store_id        UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (booking_id, store_id)
);

CREATE OR REPLACE FUNCTION next_booking_number(city_slug TEXT) RETURNS TEXT AS $$
  SELECT 'SRV-' || upper(left(city_slug, 3)) || '-' ||
         to_char(NOW() AT TIME ZONE 'Asia/Karachi', 'YYMMDD') || '-' ||
         lpad(nextval('booking_number_seq')::text, 5, '0');
$$ LANGUAGE sql;

-- Which website key placed an outside order (its status updates go to that key's webhook).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS api_key_id UUID REFERENCES business_api_keys(id);
CREATE INDEX IF NOT EXISTS orders_webhook_pending_idx ON orders (updated_at) WHERE api_key_id IS NOT NULL;
