-- 0011: Back office (company side).
--   1. More staff roles: accounts, logistics, marketing (call center = support, back office = ops).
--   2. Commission plans: one form per business type or per business, with a start / end date, min and max,
--      and history (old plans are kept, never edited in place). Commission is taken on the bill AFTER discount.
--   3. Collections (wasooli): a self-delivery business that kept the customer's cash owes our commission;
--      the office records what it collected and the ledger balances.
--   4. Complaint / call center tickets with SLA times, assignment and a full history.
--   5. Integrations (email, Facebook page, WhatsApp, SMS): switches, all OFF, plus an outbox of business events
--      they will send once switched on. Tokens and passwords stay in the server's settings, never in the database.
--   6. Staff one-time password: the owner makes a first password for a new staff member (shown once).
-- Every change only adds tables/columns, so existing data stays as it is.

ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'accounts';
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'logistics';
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'marketing';

-- ---- 2. Commission plans ----
CREATE TABLE IF NOT EXISTS commission_plans (
    id              BIGSERIAL PRIMARY KEY,
    scope           VARCHAR(8)  NOT NULL CHECK (scope IN ('type', 'store')),
    vertical_id     INT  REFERENCES verticals(id) ON DELETE CASCADE,   -- scope = 'type'
    store_id        UUID REFERENCES stores(id) ON DELETE CASCADE,      -- scope = 'store'
    city_id         INT  REFERENCES cities(id),                        -- NULL = every city
    commission_type VARCHAR(8)  NOT NULL DEFAULT 'percent' CHECK (commission_type IN ('percent', 'fixed')),
    rate            NUMERIC(5,2)  NOT NULL DEFAULT 0 CHECK (rate >= 0 AND rate < 100),   -- percent of the bill
    fixed_amount    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (fixed_amount >= 0),          -- rupees per order / job
    min_amount      NUMERIC(12,2) CHECK (min_amount IS NULL OR min_amount >= 0),         -- never less than this
    max_amount      NUMERIC(12,2) CHECK (max_amount IS NULL OR max_amount >= 0),         -- never more than this
    valid_from      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    valid_to        TIMESTAMPTZ,                                       -- NULL = no end
    note            VARCHAR(300),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,                     -- switched off plans are kept for history
    created_by      UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_by        UUID REFERENCES users(id),
    ended_at        TIMESTAMPTZ,
    CONSTRAINT commission_plan_target CHECK ((scope = 'type' AND vertical_id IS NOT NULL AND store_id IS NULL)
                                          OR (scope = 'store' AND store_id IS NOT NULL)),
    CONSTRAINT commission_plan_dates CHECK (valid_to IS NULL OR valid_to > valid_from),
    CONSTRAINT commission_plan_min_max CHECK (min_amount IS NULL OR max_amount IS NULL OR min_amount <= max_amount)
);
CREATE INDEX IF NOT EXISTS commission_plans_type_idx  ON commission_plans (vertical_id, valid_from DESC) WHERE is_active AND scope = 'type';
CREATE INDEX IF NOT EXISTS commission_plans_store_idx ON commission_plans (store_id, valid_from DESC) WHERE is_active AND scope = 'store';

-- Which rule gave an order / job its commission, and the amount it was taken on (bill after discount).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS commission_source VARCHAR(40);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS commission_base NUMERIC(12,2);
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS commission_min NUMERIC(12,2);
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS commission_max NUMERIC(12,2);
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS commission_source VARCHAR(40);

-- What customers are shown instead of a business's real name ("Pharmacy #7F3A"). Same code every time,
-- so a customer can recognise "the same shop as last time" without learning which shop it is.
CREATE OR REPLACE FUNCTION partner_alias(sid UUID) RETURNS TEXT AS $$
  SELECT COALESCE(NULLIF(v.provider_label, ''), v.name, 'Partner') || ' #' || upper(substr(md5('sabkuch:' || s.id::text), 1, 4))
  FROM stores s JOIN verticals v ON v.id = s.vertical_id WHERE s.id = sid;
$$ LANGUAGE sql STABLE;

-- ---- 3. Collections (wasooli) from businesses that owe commission ----
CREATE TABLE IF NOT EXISTS store_collections (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id        UUID NOT NULL REFERENCES stores(id),
    amount          NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    method          VARCHAR(30) NOT NULL,              -- cash at office, bank, Raast, JazzCash...
    reference_no    VARCHAR(60),
    note            VARCHAR(300),
    journal_id      UUID REFERENCES ledger_journals(id),
    created_by      UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS store_collections_store_idx ON store_collections (store_id, created_at DESC);

-- ---- 4. Complaint / call center tickets ----
CREATE SEQUENCE IF NOT EXISTS ticket_number_seq;
CREATE TABLE IF NOT EXISTS support_tickets (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_number   VARCHAR(24) NOT NULL UNIQUE,                       -- 'TKT-261213-00007'
    channel         VARCHAR(12) NOT NULL DEFAULT 'call'
                    CHECK (channel IN ('call', 'app', 'whatsapp', 'email', 'facebook', 'walk_in', 'other')),
    party           VARCHAR(10) NOT NULL DEFAULT 'customer'
                    CHECK (party IN ('customer', 'rider', 'business', 'staff', 'other')),
    user_id         UUID REFERENCES users(id),                         -- who complained (if known)
    caller_name     VARCHAR(80),
    caller_phone    VARCHAR(20),                                       -- typed by the agent for unknown callers
    order_id        UUID REFERENCES orders(id),
    booking_id      UUID REFERENCES service_bookings(id),
    store_id        UUID REFERENCES stores(id),
    rider_id        UUID REFERENCES riders(id),
    category        VARCHAR(20) NOT NULL DEFAULT 'other'
                    CHECK (category IN ('late', 'wrong_item', 'missing_item', 'damaged', 'payment', 'refund', 'rider',
                                        'business', 'app_problem', 'account', 'suggestion', 'other')),
    priority        VARCHAR(8)  NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
    status          VARCHAR(12) NOT NULL DEFAULT 'open'
                    CHECK (status IN ('open', 'in_progress', 'waiting', 'resolved', 'closed')),
    subject         VARCHAR(160) NOT NULL,
    description     TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 3000),
    assigned_to     UUID REFERENCES users(id),
    due_at          TIMESTAMPTZ NOT NULL,                              -- answer by (from priority)
    first_reply_at  TIMESTAMPTZ,
    resolved_at     TIMESTAMPTZ,
    resolution      TEXT,
    created_by      UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS support_tickets_open_idx  ON support_tickets (status, due_at) WHERE status IN ('open', 'in_progress', 'waiting');
CREATE INDEX IF NOT EXISTS support_tickets_user_idx  ON support_tickets (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS support_tickets_order_idx ON support_tickets (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS support_tickets_assigned_idx ON support_tickets (assigned_to, status);

CREATE TABLE IF NOT EXISTS ticket_events (
    id              BIGSERIAL PRIMARY KEY,
    ticket_id       UUID NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    actor_user_id   UUID REFERENCES users(id),
    kind            VARCHAR(12) NOT NULL CHECK (kind IN ('created', 'reply', 'note', 'status', 'assign', 'priority')),
    body            TEXT,
    internal        BOOLEAN NOT NULL DEFAULT FALSE,                    -- staff-only note, never shown to the person
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ticket_events_ticket_idx ON ticket_events (ticket_id, id);

CREATE OR REPLACE FUNCTION next_ticket_number() RETURNS TEXT AS $$
  SELECT 'TKT-' || to_char(NOW() AT TIME ZONE 'Asia/Karachi', 'YYMMDD') || '-' || lpad(nextval('ticket_number_seq')::text, 5, '0');
$$ LANGUAGE sql;

-- ---- 5. Integrations (all OFF) + outbox ----
CREATE TABLE IF NOT EXISTS integration_settings (
    key             VARCHAR(30) PRIMARY KEY,
    enabled         BOOLEAN NOT NULL DEFAULT FALSE,
    config          JSONB NOT NULL DEFAULT '{}'::jsonb,                -- names and ids only; no passwords or tokens
    events          TEXT[] NOT NULL DEFAULT '{}',                      -- which business events it sends
    updated_by      UUID REFERENCES users(id),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO integration_settings (key, events) VALUES
  ('email',     ARRAY['ticket.created', 'ticket.resolved', 'payout.paid']),
  ('facebook',  ARRAY['business_type.launched', 'promotion.posted']),
  ('whatsapp',  ARRAY['order.delivered', 'ticket.resolved']),
  ('sms',       ARRAY['order.delivered'])
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS outbox_events (
    id              BIGSERIAL PRIMARY KEY,
    integration     VARCHAR(30) NOT NULL REFERENCES integration_settings(key),
    event           VARCHAR(40) NOT NULL,
    payload         JSONB NOT NULL,
    status          VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
    attempts        SMALLINT NOT NULL DEFAULT 0,
    last_error      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at         TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS outbox_events_pending_idx ON outbox_events (integration, id) WHERE status = 'pending';

-- ---- 6. Staff one-time password ----
ALTER TABLE staff_credentials ADD COLUMN IF NOT EXISTS must_change BOOLEAN NOT NULL DEFAULT FALSE;

-- Faster ledgers and sheets
CREATE INDEX IF NOT EXISTS orders_rider_delivered_idx ON orders (rider_id, delivered_at) WHERE status = 'delivered';
CREATE INDEX IF NOT EXISTS orders_store_delivered_idx ON orders (store_id, delivered_at) WHERE status = 'delivered';
