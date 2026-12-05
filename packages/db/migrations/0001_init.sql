-- =====================================================================
-- SAB KUCH : Multi-vertical hyperlocal super-app
-- Migration 0001 : full schema (PostgreSQL 15+ / PostGIS 3.3+)
--
-- Changes against the original draft (see docs/SCHEMA_NOTES.md):
--  * Added the missing tables: users, cities, zones, city_verticals, riders, ...
--  * products split into products + product_variants (piece / pack / 250g / 500g / 1kg)
--  * Prescription flow no longer lives inside orders: prescription_requests ->
--    quotations (one per pharmacy) -> accepted quotation becomes an order.
--  * stores.wallet_balance replaced by a double-entry ledger (wallets + ledger_entries).
--  * delivery_otp is a 4-digit code (spec) instead of VARCHAR(6), with attempt limit.
--  * Money is NUMERIC(12,2) in PKR everywhere; all timestamps are TIMESTAMPTZ.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS pg_trgm;    -- fuzzy medicine-name matching
CREATE EXTENSION IF NOT EXISTS citext;

-- ---------------------------------------------------------------------
-- 0. ENUM TYPES
-- ---------------------------------------------------------------------
CREATE TYPE user_role        AS ENUM ('customer', 'vendor', 'rider', 'admin', 'super_admin');
CREATE TYPE store_staff_role AS ENUM ('owner', 'manager', 'pharmacist', 'staff');
CREATE TYPE unit_type        AS ENUM ('piece', 'pack', 'strip', 'box', 'bottle', 'tube', 'dozen',
                                      'kg', 'gram', 'liter', 'ml');
CREATE TYPE order_flow       AS ENUM ('prescription_quote', 'direct_cart');
CREATE TYPE delivery_mode    AS ENUM ('store_rider', 'platform_rider', 'self_pickup');
CREATE TYPE order_status     AS ENUM (
  'pending_payment',     -- online payment initiated, waiting for gateway callback
  'placed',              -- order confirmed (COD or paid), waiting for store to accept
  'accepted',            -- store accepted, preparing
  'ready_for_pickup',    -- packed, waiting for rider
  'rider_assigned',
  'picked_up',
  'delivered',
  'cancelled',
  'rejected',            -- store rejected
  'returned'
);
CREATE TYPE payment_method   AS ENUM ('COD', 'JAZZCASH', 'EASYPAISA', 'RAAST', 'CARD', 'WALLET');
CREATE TYPE payment_status   AS ENUM ('pending', 'authorized', 'paid', 'failed', 'refunded', 'partially_refunded');
CREATE TYPE rx_request_status AS ENUM (
  'uploaded', 'ocr_processing', 'ocr_done', 'ocr_failed',
  'broadcasted', 'quoted', 'accepted', 'expired', 'cancelled'
);
CREATE TYPE quotation_status AS ENUM ('draft', 'sent', 'accepted', 'rejected', 'expired', 'withdrawn');
CREATE TYPE dispatch_offer_status AS ENUM ('offered', 'accepted', 'declined', 'expired', 'cancelled');
CREATE TYPE wallet_owner_type AS ENUM ('store', 'rider', 'customer', 'platform');
CREATE TYPE payout_status    AS ENUM ('draft', 'approved', 'processing', 'paid', 'failed', 'cancelled');
CREATE TYPE otp_purpose      AS ENUM ('login', 'phone_change');

-- ---------------------------------------------------------------------
-- 1. GEOGRAPHY: cities, zones
-- ---------------------------------------------------------------------
CREATE TABLE cities (
    id              SERIAL PRIMARY KEY,
    name            VARCHAR(80)  NOT NULL UNIQUE,            -- 'Multan'
    slug            VARCHAR(80)  NOT NULL UNIQUE,
    province        VARCHAR(80),
    timezone        VARCHAR(40)  NOT NULL DEFAULT 'Asia/Karachi',
    center          GEOGRAPHY(POINT, 4326),
    boundary        GEOGRAPHY(MULTIPOLYGON, 4326),
    is_active       BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE zones (
    id              SERIAL PRIMARY KEY,
    city_id         INT          NOT NULL REFERENCES cities(id),
    name            VARCHAR(100) NOT NULL,                   -- 'Gulgasht', 'Cantt', 'Bosan Road'
    boundary        GEOGRAPHY(MULTIPOLYGON, 4326) NOT NULL,
    base_delivery_fee NUMERIC(12,2) NOT NULL DEFAULT 100.00,
    per_km_fee      NUMERIC(12,2) NOT NULL DEFAULT 20.00,
    is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
    UNIQUE (city_id, name)
);
CREATE INDEX zones_boundary_gix ON zones USING GIST (boundary);

-- ---------------------------------------------------------------------
-- 2. BUSINESS VERTICALS + per-city toggles  (draft table kept, extended)
-- ---------------------------------------------------------------------
CREATE TABLE verticals (
    id                     SERIAL PRIMARY KEY,
    name                   VARCHAR(50) UNIQUE NOT NULL,  -- 'Pharmacy','Grocery','Cosmetics','Fresh Produce'
    slug                   VARCHAR(50) UNIQUE NOT NULL,
    default_flow           order_flow  NOT NULL DEFAULT 'direct_cart',
    requires_prescription  BOOLEAN     NOT NULL DEFAULT FALSE,
    is_active              BOOLEAN     NOT NULL DEFAULT TRUE,  -- global kill switch
    display_order          INT         NOT NULL DEFAULT 1,
    icon_url               TEXT,
    default_commission_rate NUMERIC(5,2) NOT NULL DEFAULT 10.00
);

-- Admin toggles a vertical ON/OFF per city ("Pharmacy ON in Multan, Grocery OFF").
CREATE TABLE city_verticals (
    city_id             INT         NOT NULL REFERENCES cities(id),
    vertical_id         INT         NOT NULL REFERENCES verticals(id),
    is_active           BOOLEAN     NOT NULL DEFAULT FALSE,
    search_radius_m     INT         NOT NULL DEFAULT 3000,   -- 3 km broadcast radius for Rx
    commission_rate     NUMERIC(5,2),                        -- NULL => verticals.default_commission_rate
    min_order_amount    NUMERIC(12,2) NOT NULL DEFAULT 0,
    launched_at         TIMESTAMPTZ,
    updated_by          UUID,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (city_id, vertical_id)
);

-- ---------------------------------------------------------------------
-- 3. USERS, AUTH, ADDRESSES, DEVICES
-- ---------------------------------------------------------------------
CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone           VARCHAR(15)  NOT NULL UNIQUE,            -- E.164: +923001234567
    full_name       VARCHAR(120),
    email           CITEXT UNIQUE,
    role            user_role    NOT NULL DEFAULT 'customer',
    city_id         INT REFERENCES cities(id),
    cnic            VARCHAR(15),                             -- vendors / riders (KYC)
    avatar_url      TEXT,
    is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
    is_phone_verified BOOLEAN    NOT NULL DEFAULT FALSE,
    last_login_at   TIMESTAMPTZ,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT phone_e164 CHECK (phone ~ '^\+[1-9][0-9]{7,14}$')
);

-- Login OTPs (SMS). Only a hash is stored. Delivery OTP lives on orders.
CREATE TABLE otp_codes (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone           VARCHAR(15)  NOT NULL,
    purpose         otp_purpose  NOT NULL DEFAULT 'login',
    code_hash       TEXT         NOT NULL,                   -- sha256(code + pepper)
    attempts        SMALLINT     NOT NULL DEFAULT 0,
    max_attempts    SMALLINT     NOT NULL DEFAULT 5,
    expires_at      TIMESTAMPTZ  NOT NULL,
    consumed_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX otp_codes_phone_idx ON otp_codes (phone, purpose, created_at DESC);

CREATE TABLE refresh_tokens (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash      TEXT NOT NULL UNIQUE,
    device_id       VARCHAR(120),
    expires_at      TIMESTAMPTZ NOT NULL,
    revoked_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE device_tokens (                                 -- FCM push
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    fcm_token       TEXT NOT NULL UNIQUE,
    platform        VARCHAR(10) NOT NULL CHECK (platform IN ('android','ios','web')),
    app             VARCHAR(20) NOT NULL CHECK (app IN ('customer','rider','vendor','admin')),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE user_addresses (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label           VARCHAR(40) DEFAULT 'Home',
    address_line    TEXT NOT NULL,
    landmark        VARCHAR(200),                            -- "Near Chungi No. 9"
    location        GEOGRAPHY(POINT, 4326) NOT NULL,
    zone_id         INT REFERENCES zones(id),
    is_default      BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------
-- 4. STORES / VENDORS  (draft table, extended)
-- ---------------------------------------------------------------------
CREATE TABLE stores (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id       UUID NOT NULL REFERENCES users(id),
    vertical_id         INT  NOT NULL REFERENCES verticals(id),
    city_id             INT  NOT NULL REFERENCES cities(id),
    zone_id             INT  REFERENCES zones(id),
    store_name          VARCHAR(150) NOT NULL,
    license_or_reg_no   VARCHAR(100),          -- Drug Sale License (Pharmacy), NTN/FBR (others)
    license_expiry      DATE,
    doc_urls            TEXT[] NOT NULL DEFAULT '{}',
    phone               VARCHAR(15),
    address             TEXT NOT NULL,
    location            GEOGRAPHY(POINT, 4326) NOT NULL,
    service_radius_m    INT  NOT NULL DEFAULT 3000,
    opening_hours       JSONB NOT NULL DEFAULT '{}'::jsonb,  -- {"mon":[["09:00","23:00"]],...}
    is_24_hours         BOOLEAN NOT NULL DEFAULT FALSE,
    has_own_riders      BOOLEAN NOT NULL DEFAULT FALSE,
    is_verified         BOOLEAN NOT NULL DEFAULT FALSE,
    is_open             BOOLEAN NOT NULL DEFAULT FALSE,      -- live "online" switch in vendor panel
    commission_rate     NUMERIC(5,2),                        -- per-store override, NULL => city/vertical
    rating_avg          NUMERIC(3,2) NOT NULL DEFAULT 0,
    rating_count        INT NOT NULL DEFAULT 0,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX stores_location_gix ON stores USING GIST (location);
CREATE INDEX stores_lookup_idx   ON stores (city_id, vertical_id) WHERE is_verified AND is_open;

-- Pharmacist / staff accounts attached to a store
CREATE TABLE store_staff (
    store_id            UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    user_id             UUID NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
    role                store_staff_role NOT NULL,
    pharmacist_reg_no   VARCHAR(60),   -- Pharmacy Council registration, required for role = pharmacist
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (store_id, user_id),
    CONSTRAINT pharmacist_needs_reg CHECK (role <> 'pharmacist' OR pharmacist_reg_no IS NOT NULL)
);

-- ---------------------------------------------------------------------
-- 5. CATALOG: categories, products, variants (unit / weight)
-- ---------------------------------------------------------------------
CREATE TABLE categories (
    id              SERIAL PRIMARY KEY,
    vertical_id     INT NOT NULL REFERENCES verticals(id),
    parent_id       INT REFERENCES categories(id),
    name            VARCHAR(100) NOT NULL,       -- 'Skin Care', 'Dairy', 'Seasonal Fruits', 'Tablets'
    slug            VARCHAR(100) NOT NULL,
    image_url       TEXT,
    display_order   INT NOT NULL DEFAULT 1,
    UNIQUE (vertical_id, slug)
);

-- Optional shared master catalog (medicine DB, branded FMCG) that stores map to,
-- so "Panadol 500mg" is one master item across 200 pharmacies.
CREATE TABLE master_products (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vertical_id     INT NOT NULL REFERENCES verticals(id),
    category_id     INT REFERENCES categories(id),
    name            VARCHAR(200) NOT NULL,
    brand           VARCHAR(100),
    barcode         VARCHAR(100),
    -- medicine fields (NULL for non-pharmacy)
    generic_name    VARCHAR(200),               -- 'Paracetamol'
    strength        VARCHAR(50),                -- '500mg'
    dosage_form     VARCHAR(50),                -- 'tablet','syrup','injection','cream'
    manufacturer    VARCHAR(150),
    drap_reg_no     VARCHAR(50),
    is_rx_only      BOOLEAN NOT NULL DEFAULT FALSE,
    is_controlled   BOOLEAN NOT NULL DEFAULT FALSE,   -- narcotics / psychotropics: never deliverable
    image_url       TEXT,
    search_text     TEXT GENERATED ALWAYS AS (
                      lower(coalesce(name,'') || ' ' || coalesce(generic_name,'') || ' ' ||
                            coalesce(brand,'') || ' ' || coalesce(strength,''))) STORED
);
CREATE INDEX master_products_trgm ON master_products USING GIN (search_text gin_trgm_ops);

-- Store-level product (what a store sells)
CREATE TABLE products (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id            UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    vertical_id         INT  NOT NULL REFERENCES verticals(id),
    category_id         INT  REFERENCES categories(id),
    master_product_id   UUID REFERENCES master_products(id),
    name                VARCHAR(200) NOT NULL,
    description         TEXT,
    image_urls          TEXT[] NOT NULL DEFAULT '{}',
    is_rx_only          BOOLEAN NOT NULL DEFAULT FALSE,  -- Rx medicines can't go through direct_cart
    is_available        BOOLEAN NOT NULL DEFAULT TRUE,
    search_text         TEXT GENERATED ALWAYS AS (lower(name)) STORED,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX products_store_idx ON products (store_id, category_id) WHERE is_available;
CREATE INDEX products_trgm      ON products USING GIN (search_text gin_trgm_ops);

-- Sellable unit: "Tomatoes 500 g", "Tomatoes 1 kg", "Panadol strip of 10", "Panadol box (20 strips)"
CREATE TABLE product_variants (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id          UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    sku_barcode         VARCHAR(100),
    label               VARCHAR(60) NOT NULL,            -- '500 g', '1 kg', 'Strip of 10'
    unit_type           unit_type   NOT NULL DEFAULT 'piece',
    unit_value          NUMERIC(10,3) NOT NULL DEFAULT 1 CHECK (unit_value > 0),
    price               NUMERIC(12,2) NOT NULL CHECK (price >= 0),
    discount_price      NUMERIC(12,2) CHECK (discount_price IS NULL OR discount_price <= price),
    -- Stock in variant units. Loose produce sold by weight can instead track
    -- grams on the parent via stock_base_qty (see docs/SCHEMA_NOTES.md).
    stock_quantity      INT NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
    track_stock         BOOLEAN NOT NULL DEFAULT TRUE,
    max_per_order       INT,
    is_default          BOOLEAN NOT NULL DEFAULT FALSE,
    is_available        BOOLEAN NOT NULL DEFAULT TRUE,
    display_order       INT NOT NULL DEFAULT 1,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX product_variants_product_idx ON product_variants (product_id);
CREATE UNIQUE INDEX product_variants_one_default ON product_variants (product_id) WHERE is_default;

CREATE TABLE inventory_movements (
    id              BIGSERIAL PRIMARY KEY,
    variant_id      UUID NOT NULL REFERENCES product_variants(id),
    delta           INT  NOT NULL,                      -- -2 sale, +2 cancel restock, +50 purchase
    reason          VARCHAR(30) NOT NULL CHECK (reason IN ('sale','cancel_restock','manual_adjust','purchase','return')),
    order_id        UUID,
    actor_user_id   UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------
-- 6. RIDERS (platform + store-owned)
-- ---------------------------------------------------------------------
CREATE TABLE riders (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL UNIQUE REFERENCES users(id),
    rider_type          VARCHAR(10) NOT NULL CHECK (rider_type IN ('platform','store')),
    store_id            UUID REFERENCES stores(id),           -- set when rider_type = 'store'
    city_id             INT  NOT NULL REFERENCES cities(id),
    vehicle_type        VARCHAR(20) NOT NULL DEFAULT 'motorbike' CHECK (vehicle_type IN ('motorbike','bicycle','car')),
    vehicle_reg_no      VARCHAR(20),
    driving_license_no  VARCHAR(30),
    is_verified         BOOLEAN NOT NULL DEFAULT FALSE,
    is_online           BOOLEAN NOT NULL DEFAULT FALSE,
    is_busy             BOOLEAN NOT NULL DEFAULT FALSE,       -- has an active delivery
    current_location    GEOGRAPHY(POINT, 4326),
    location_updated_at TIMESTAMPTZ,
    cash_in_hand        NUMERIC(12,2) NOT NULL DEFAULT 0,     -- cached from cod_collections, for fast filtering
    cod_limit           NUMERIC(12,2) NOT NULL DEFAULT 15000, -- block new COD jobs above this
    rating_avg          NUMERIC(3,2) NOT NULL DEFAULT 0,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT store_rider_has_store CHECK (rider_type = 'platform' OR store_id IS NOT NULL)
);
CREATE INDEX riders_location_gix ON riders USING GIST (current_location) WHERE is_online AND NOT is_busy;

-- ---------------------------------------------------------------------
-- 7. FLOW 1: PRESCRIPTION REQUEST -> BROADCAST -> QUOTATIONS
-- ---------------------------------------------------------------------
CREATE TABLE prescription_requests (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id         UUID NOT NULL REFERENCES users(id),
    city_id             INT  NOT NULL REFERENCES cities(id),
    address_id          UUID REFERENCES user_addresses(id),
    delivery_address    TEXT NOT NULL,
    delivery_location   GEOGRAPHY(POINT, 4326) NOT NULL,
    image_urls          TEXT[] NOT NULL CHECK (cardinality(image_urls) BETWEEN 1 AND 5),
    customer_note       TEXT,
    status              rx_request_status NOT NULL DEFAULT 'uploaded',
    -- AI output (raw + normalized). Never shown to pharmacies as "final".
    ai_model            VARCHAR(60),
    ai_extracted_data   JSONB,
    ai_overall_confidence NUMERIC(4,3),
    ai_flags            TEXT[] NOT NULL DEFAULT '{}',   -- 'illegible','controlled_substance','not_a_prescription'
    ai_error            TEXT,
    broadcast_radius_m  INT NOT NULL DEFAULT 3000,
    broadcast_count     INT NOT NULL DEFAULT 0,
    accepted_quotation_id UUID,                        -- FK added below
    expires_at          TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '45 minutes',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX rx_requests_customer_idx ON prescription_requests (customer_id, created_at DESC);

-- Which pharmacies the request was sent to (and what they did)
CREATE TABLE prescription_broadcasts (
    request_id      UUID NOT NULL REFERENCES prescription_requests(id) ON DELETE CASCADE,
    store_id        UUID NOT NULL REFERENCES stores(id),
    distance_m      INT  NOT NULL,
    notified_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    seen_at         TIMESTAMPTZ,
    declined_at     TIMESTAMPTZ,
    decline_reason  VARCHAR(100),
    PRIMARY KEY (request_id, store_id)
);

CREATE TABLE quotations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    request_id          UUID NOT NULL REFERENCES prescription_requests(id) ON DELETE CASCADE,
    store_id            UUID NOT NULL REFERENCES stores(id),
    pharmacist_user_id  UUID NOT NULL REFERENCES users(id),     -- human-in-the-loop sign-off
    status              quotation_status NOT NULL DEFAULT 'draft',
    -- What the pharmacist confirmed the prescription says (may differ from AI)
    verified_extraction JSONB NOT NULL,
    subtotal            NUMERIC(12,2) NOT NULL DEFAULT 0,
    delivery_fee        NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_amount        NUMERIC(12,2) NOT NULL DEFAULT 0,
    delivery_mode       delivery_mode NOT NULL DEFAULT 'platform_rider',
    eta_minutes         INT,
    pharmacist_note     TEXT,
    valid_until         TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '30 minutes',
    sent_at             TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (request_id, store_id)
);

CREATE TABLE quotation_items (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quotation_id        UUID NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
    ai_line_index       INT,                     -- which AI-extracted line this answers (NULL = added by pharmacist)
    variant_id          UUID REFERENCES product_variants(id),
    medicine_name       VARCHAR(200) NOT NULL,   -- snapshot shown to customer
    strength            VARCHAR(50),
    dosage_form         VARCHAR(50),
    quantity            INT NOT NULL CHECK (quantity > 0),
    unit_label          VARCHAR(60) NOT NULL,    -- 'strip of 10'
    unit_price          NUMERIC(12,2) NOT NULL,
    line_total          NUMERIC(12,2) NOT NULL,
    is_substitute       BOOLEAN NOT NULL DEFAULT FALSE,   -- same generic, different brand
    is_available        BOOLEAN NOT NULL DEFAULT TRUE,
    note                VARCHAR(200)
);

-- Every pharmacist correction of an AI line is logged (accuracy metrics + prompt tuning)
CREATE TABLE ocr_corrections (
    id                  BIGSERIAL PRIMARY KEY,
    request_id          UUID NOT NULL REFERENCES prescription_requests(id) ON DELETE CASCADE,
    quotation_id        UUID REFERENCES quotations(id) ON DELETE CASCADE,
    pharmacist_user_id  UUID NOT NULL REFERENCES users(id),
    ai_line_index       INT,
    action              VARCHAR(10) NOT NULL CHECK (action IN ('confirmed','edited','rejected','added')),
    ai_value            JSONB,
    corrected_value     JSONB,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------
-- 8. FLOW 2: CART
-- ---------------------------------------------------------------------
CREATE TABLE carts (                                   -- one active cart per customer per store
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    store_id        UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (customer_id, store_id)
);
CREATE TABLE cart_items (
    cart_id         UUID NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
    variant_id      UUID NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
    quantity        INT  NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (cart_id, variant_id)
);

-- ---------------------------------------------------------------------
-- 9. ORDERS (both flows end here)
-- ---------------------------------------------------------------------
CREATE SEQUENCE order_number_seq;

CREATE TABLE orders (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number        VARCHAR(20) UNIQUE NOT NULL,      -- 'MUL-261204-00042'
    customer_id         UUID NOT NULL REFERENCES users(id),
    store_id            UUID NOT NULL REFERENCES stores(id),
    vertical_id         INT  NOT NULL REFERENCES verticals(id),
    city_id             INT  NOT NULL REFERENCES cities(id),
    zone_id             INT  REFERENCES zones(id),
    rider_id            UUID REFERENCES riders(id),
    order_flow          order_flow NOT NULL,
    prescription_request_id UUID REFERENCES prescription_requests(id),
    quotation_id        UUID UNIQUE REFERENCES quotations(id),
    delivery_address    TEXT NOT NULL,
    delivery_location   GEOGRAPHY(POINT, 4326) NOT NULL,
    delivery_distance_m INT,
    delivery_mode       delivery_mode NOT NULL DEFAULT 'platform_rider',
    status              order_status NOT NULL DEFAULT 'placed',
    -- money (PKR)
    subtotal            NUMERIC(12,2) NOT NULL DEFAULT 0,
    discount_amount     NUMERIC(12,2) NOT NULL DEFAULT 0,
    delivery_fee        NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_amount        NUMERIC(12,2) NOT NULL DEFAULT 0,
    commission_rate     NUMERIC(5,2)  NOT NULL,           -- frozen at order time
    commission_amount   NUMERIC(12,2) NOT NULL DEFAULT 0,
    rider_fee           NUMERIC(12,2) NOT NULL DEFAULT 0, -- what the platform rider earns
    payment_method      payment_method NOT NULL,
    payment_status      payment_status NOT NULL DEFAULT 'pending',
    -- 4-digit delivery OTP: shown only to the customer, rider must enter it
    delivery_otp        CHAR(4) NOT NULL DEFAULT lpad((floor(random() * 10000))::int::text, 4, '0'),
    delivery_otp_attempts SMALLINT NOT NULL DEFAULT 0,
    customer_note       TEXT,
    cancel_reason       TEXT,
    cancelled_by        UUID REFERENCES users(id),
    placed_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    accepted_at         TIMESTAMPTZ,
    picked_up_at        TIMESTAMPTZ,
    delivered_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT delivery_otp_4_digits CHECK (delivery_otp ~ '^[0-9]{4}$'),
    CONSTRAINT rx_flow_has_quote CHECK (order_flow = 'direct_cart' OR quotation_id IS NOT NULL),
    CONSTRAINT totals_add_up CHECK (total_amount = subtotal - discount_amount + delivery_fee)
);
CREATE INDEX orders_customer_idx ON orders (customer_id, created_at DESC);
CREATE INDEX orders_store_idx    ON orders (store_id, status, created_at DESC);
CREATE INDEX orders_rider_idx    ON orders (rider_id, status) WHERE rider_id IS NOT NULL;

CREATE TABLE order_items (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id        UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    variant_id      UUID REFERENCES product_variants(id),
    product_name    VARCHAR(200) NOT NULL,      -- snapshot
    variant_label   VARCHAR(60)  NOT NULL,      -- snapshot: '1 kg'
    unit_type       unit_type    NOT NULL,
    unit_value      NUMERIC(10,3) NOT NULL,
    quantity        INT NOT NULL CHECK (quantity > 0),
    unit_price      NUMERIC(12,2) NOT NULL,
    line_total      NUMERIC(12,2) NOT NULL
);

CREATE TABLE order_status_history (
    id              BIGSERIAL PRIMARY KEY,
    order_id        UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    from_status     order_status,
    to_status       order_status NOT NULL,
    actor_user_id   UUID REFERENCES users(id),
    note            TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE prescription_requests
  ADD CONSTRAINT rx_accepted_quote_fk FOREIGN KEY (accepted_quotation_id) REFERENCES quotations(id);
ALTER TABLE inventory_movements
  ADD CONSTRAINT inv_order_fk FOREIGN KEY (order_id) REFERENCES orders(id);

-- ---------------------------------------------------------------------
-- 10. DISPATCH (hybrid delivery)
-- ---------------------------------------------------------------------
CREATE TABLE dispatch_offers (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id        UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    rider_id        UUID NOT NULL REFERENCES riders(id),
    status          dispatch_offer_status NOT NULL DEFAULT 'offered',
    distance_to_store_m INT,
    attempt_no      SMALLINT NOT NULL DEFAULT 1,
    offered_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at      TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '30 seconds',
    responded_at    TIMESTAMPTZ
);
-- Only one live accepted offer per order
CREATE UNIQUE INDEX dispatch_one_accept ON dispatch_offers (order_id) WHERE status = 'accepted';

CREATE TABLE rider_location_log (             -- breadcrumb trail while on a job (partition by month in prod)
    id              BIGSERIAL PRIMARY KEY,
    rider_id        UUID NOT NULL REFERENCES riders(id),
    order_id        UUID REFERENCES orders(id),
    location        GEOGRAPHY(POINT, 4326) NOT NULL,
    recorded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------
-- 11. PAYMENTS (gateway transactions)
-- ---------------------------------------------------------------------
CREATE TABLE payments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id        UUID NOT NULL REFERENCES orders(id),
    method          payment_method NOT NULL,
    amount          NUMERIC(12,2) NOT NULL,
    status          payment_status NOT NULL DEFAULT 'pending',
    gateway_txn_ref VARCHAR(100) UNIQUE,          -- pp_TxnRefNo / Easypaisa orderRefNum
    gateway_response JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------
-- 12. WALLET + DOUBLE-ENTRY LEDGER
-- Every money movement is a journal whose entries sum to zero.
-- System wallets: platform_revenue, gateway_clearing, platform_bank.
-- ---------------------------------------------------------------------
CREATE TABLE wallets (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_type      wallet_owner_type NOT NULL,
    owner_id        UUID,                        -- store.id / rider.id / user.id; NULL for platform
    system_code     VARCHAR(40) UNIQUE,          -- 'platform_revenue','gateway_clearing','platform_bank'
    balance         NUMERIC(14,2) NOT NULL DEFAULT 0,   -- cached SUM(ledger_entries.amount)
    currency        CHAR(3) NOT NULL DEFAULT 'PKR',
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (owner_type, owner_id)
);

CREATE TABLE ledger_journals (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    journal_type    VARCHAR(40) NOT NULL,        -- 'order_settlement','cod_deposit','payout','refund','adjustment'
    order_id        UUID REFERENCES orders(id),
    idempotency_key VARCHAR(120) NOT NULL UNIQUE, -- e.g. 'settle:<order_id>' - never double-post
    description     TEXT,
    created_by      UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ledger_entries (
    id              BIGSERIAL PRIMARY KEY,
    journal_id      UUID NOT NULL REFERENCES ledger_journals(id),
    wallet_id       UUID NOT NULL REFERENCES wallets(id),
    amount          NUMERIC(14,2) NOT NULL CHECK (amount <> 0),  -- +credit / -debit
    entry_type      VARCHAR(40) NOT NULL,        -- 'sale','commission','delivery_fee','rider_earning','cod_collected',...
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ledger_entries_wallet_idx ON ledger_entries (wallet_id, created_at DESC);

-- Enforce: entries of each journal sum to zero (checked at COMMIT)
CREATE OR REPLACE FUNCTION assert_journal_balanced() RETURNS trigger AS $$
DECLARE s NUMERIC;
BEGIN
  SELECT COALESCE(SUM(amount),0) INTO s FROM ledger_entries WHERE journal_id = NEW.journal_id;
  IF s <> 0 THEN
    RAISE EXCEPTION 'Ledger journal % is unbalanced (sum = %)', NEW.journal_id, s;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER ledger_balanced
  AFTER INSERT ON ledger_entries DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_journal_balanced();

-- Keep wallets.balance in sync
CREATE OR REPLACE FUNCTION apply_ledger_entry() RETURNS trigger AS $$
BEGIN
  UPDATE wallets SET balance = balance + NEW.amount, updated_at = NOW() WHERE id = NEW.wallet_id;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER ledger_apply AFTER INSERT ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION apply_ledger_entry();

-- Ledger is append-only
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'ledger is append-only; post a reversing journal instead'; END $$ LANGUAGE plpgsql;
CREATE TRIGGER ledger_entries_immutable BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------
-- 13. COD TRACKING (rider cash-in-hand)
-- ---------------------------------------------------------------------
CREATE TABLE cod_deposits (                    -- rider hands cash to platform (office / bank / Raast)
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rider_id        UUID NOT NULL REFERENCES riders(id),
    amount          NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    method          VARCHAR(20) NOT NULL CHECK (method IN ('cash_office','bank','raast','jazzcash','easypaisa')),
    reference_no    VARCHAR(100),
    proof_url       TEXT,
    status          VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected')),
    verified_by     UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    verified_at     TIMESTAMPTZ
);

CREATE TABLE cod_collections (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id        UUID NOT NULL UNIQUE REFERENCES orders(id),
    rider_id        UUID REFERENCES riders(id),   -- NULL if store's own rider: store holds the cash
    store_id        UUID NOT NULL REFERENCES stores(id),
    amount          NUMERIC(12,2) NOT NULL,
    collected_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deposit_id      UUID REFERENCES cod_deposits(id),
    settled_at      TIMESTAMPTZ
);
CREATE INDEX cod_unsettled_idx ON cod_collections (rider_id) WHERE deposit_id IS NULL;

-- ---------------------------------------------------------------------
-- 14. PAYOUTS (vendor + rider payout sheets)
-- ---------------------------------------------------------------------
CREATE TABLE payout_accounts (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    wallet_id       UUID NOT NULL REFERENCES wallets(id),
    method          VARCHAR(20) NOT NULL CHECK (method IN ('bank','raast','jazzcash','easypaisa')),
    account_title   VARCHAR(120) NOT NULL,
    account_number  VARCHAR(40) NOT NULL,       -- IBAN / Raast ID / mobile wallet number
    bank_name       VARCHAR(80),
    is_default      BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE payouts (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    wallet_id       UUID NOT NULL REFERENCES wallets(id),
    payout_account_id UUID REFERENCES payout_accounts(id),
    period_start    DATE NOT NULL,
    period_end      DATE NOT NULL,
    gross_sales     NUMERIC(14,2) NOT NULL DEFAULT 0,
    commission      NUMERIC(14,2) NOT NULL DEFAULT 0,
    cod_held        NUMERIC(14,2) NOT NULL DEFAULT 0,   -- cash already held by store (own riders)
    adjustments     NUMERIC(14,2) NOT NULL DEFAULT 0,
    net_amount      NUMERIC(14,2) NOT NULL,
    status          payout_status NOT NULL DEFAULT 'draft',
    transfer_ref    VARCHAR(100),
    journal_id      UUID REFERENCES ledger_journals(id),
    approved_by     UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    paid_at         TIMESTAMPTZ,
    UNIQUE (wallet_id, period_start, period_end)
);

-- ---------------------------------------------------------------------
-- 15. RATINGS, AUDIT
-- ---------------------------------------------------------------------
CREATE TABLE reviews (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id        UUID NOT NULL UNIQUE REFERENCES orders(id),
    store_rating    SMALLINT CHECK (store_rating BETWEEN 1 AND 5),
    rider_rating    SMALLINT CHECK (rider_rating BETWEEN 1 AND 5),
    comment         TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
    id              BIGSERIAL PRIMARY KEY,
    actor_user_id   UUID REFERENCES users(id),
    action          VARCHAR(80) NOT NULL,        -- 'city_vertical.toggle','store.verify','payout.approve'
    entity_type     VARCHAR(40) NOT NULL,
    entity_id       TEXT NOT NULL,
    before          JSONB,
    after           JSONB,
    ip              INET,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------
-- 16. HELPERS
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION next_order_number(city_slug TEXT) RETURNS TEXT AS $$
  SELECT upper(left(city_slug, 3)) || '-' ||
         to_char(NOW() AT TIME ZONE 'Asia/Karachi', 'YYMMDD') || '-' ||
         lpad(nextval('order_number_seq')::text, 5, '0');
$$ LANGUAGE sql;

-- Open, verified stores of a vertical within radius (used by Rx broadcast + store listing)
CREATE OR REPLACE FUNCTION stores_near(p_lng DOUBLE PRECISION, p_lat DOUBLE PRECISION,
                                       p_vertical INT, p_radius_m INT)
RETURNS TABLE (store_id UUID, store_name VARCHAR, distance_m INT) AS $$
  SELECT s.id, s.store_name,
         ST_Distance(s.location, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography)::int
  FROM stores s
  JOIN city_verticals cv ON cv.city_id = s.city_id AND cv.vertical_id = s.vertical_id AND cv.is_active
  JOIN verticals v       ON v.id = s.vertical_id AND v.is_active
  WHERE s.vertical_id = p_vertical
    AND s.is_verified AND s.is_open
    AND ST_DWithin(s.location, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
                   LEAST(p_radius_m, s.service_radius_m))
  ORDER BY s.location <-> ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;
$$ LANGUAGE sql STABLE;

-- Nearest free platform riders to a store (fresh GPS, under COD limit)
CREATE OR REPLACE FUNCTION riders_near(p_lng DOUBLE PRECISION, p_lat DOUBLE PRECISION,
                                       p_radius_m INT, p_cod_amount NUMERIC, p_limit INT DEFAULT 5)
RETURNS TABLE (rider_id UUID, user_id UUID, distance_m INT) AS $$
  SELECT r.id, r.user_id,
         ST_Distance(r.current_location, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography)::int
  FROM riders r
  WHERE r.rider_type = 'platform' AND r.is_verified AND r.is_online AND NOT r.is_busy
    AND r.location_updated_at > NOW() - INTERVAL '2 minutes'
    AND r.cash_in_hand + p_cod_amount <= r.cod_limit
    AND ST_DWithin(r.current_location, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography, p_radius_m)
  ORDER BY r.current_location <-> ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography
  LIMIT p_limit;
$$ LANGUAGE sql STABLE;
