-- 0015: Full self-registration ("mukammal registration form").
--   * Anyone can make their own account in the app or on the web (number + name + password), then fill the
--     full form: customers in the customer app / web app, shops and pharmacies in the partner panel, riders
--     in the rider app. Shops, pharmacies and riders still wait for the office's approval.
--   * More details on the forms: father's name, CNIC expiry, WhatsApp number, NTN, opening hours.
--   * Bank / JazzCash / Easypaisa / Raast account for payouts (and refunds for customers). The account
--     number is kept locked (AES-256-GCM, key PII_ENC_KEY on the server): the database shows only the last 4
--     digits. Only the owner, admins and the accounts team can see the whole number, and every look is logged.
-- Every change only adds tables/columns, so existing data stays as it is.

ALTER TABLE users ADD COLUMN IF NOT EXISTS father_name VARCHAR(120);
ALTER TABLE users ADD COLUMN IF NOT EXISTS whatsapp_phone VARCHAR(15);
ALTER TABLE users ADD COLUMN IF NOT EXISTS cnic_expiry DATE;
-- Where the account was made: customer app / web, partner panel, rider app, or by the office.
ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_source VARCHAR(10)
  CHECK (signup_source IN ('app', 'web', 'partner', 'rider', 'office'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_ip INET;
CREATE INDEX IF NOT EXISTS users_signup_ip_idx ON users (signup_ip, created_at) WHERE signup_ip IS NOT NULL;

ALTER TABLE stores ADD COLUMN IF NOT EXISTS whatsapp_phone VARCHAR(15);
ALTER TABLE stores ADD COLUMN IF NOT EXISTS ntn_no VARCHAR(30);
-- stores.opening_hours (JSONB) already exists for the machine-readable week; this is what the owner typed.
ALTER TABLE stores ADD COLUMN IF NOT EXISTS timings_text VARCHAR(120);

-- One payout / refund account per customer, store or rider.
CREATE TABLE IF NOT EXISTS bank_accounts (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_kind      VARCHAR(10) NOT NULL CHECK (owner_kind IN ('customer', 'store', 'rider')),
    owner_id        UUID NOT NULL,                  -- users.id / stores.id / riders.id
    method          VARCHAR(12) NOT NULL CHECK (method IN ('bank', 'jazzcash', 'easypaisa', 'raast')),
    bank_name       VARCHAR(80),
    account_title   VARCHAR(120) NOT NULL,
    number_sealed   TEXT NOT NULL,                  -- the whole number, locked (never stored as plain text)
    number_last4    VARCHAR(4) NOT NULL,            -- what lists show: ****1234
    -- The office checked it (e.g. a small test transfer). A change by the owner clears it again.
    checked_at      TIMESTAMPTZ,
    checked_by      UUID REFERENCES users(id),
    set_by          UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (owner_kind, owner_id)
);
