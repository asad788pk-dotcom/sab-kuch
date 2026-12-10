-- Staff roles + hardened staff login (password + authenticator app), order notes for the call center.
-- ops     = back-office staff (registrations, orders, read finance)
-- support = call-center agent (looks up orders/customers with masked numbers, notes, cancel, escalate)
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'ops';
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'support';

-- Staff sign in with mobile + password (argon2id) + a 6-digit code from an authenticator app.
-- The SMS code alone never opens the admin panel.
CREATE TABLE staff_credentials (
    user_id          UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    password_hash    TEXT,
    totp_secret_enc  TEXT,                       -- AES-256-GCM, key from TOTP_ENC_KEY / JWT_SECRET
    totp_enabled     BOOLEAN NOT NULL DEFAULT FALSE,
    last_totp_step   BIGINT,                     -- a code works once
    failed_count     INT NOT NULL DEFAULT 0,
    locked_until     TIMESTAMPTZ,
    password_set_at  TIMESTAMPTZ,
    last_login_at    TIMESTAMPTZ,
    last_login_ip    INET,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Staff sessions expire when idle and after a fixed maximum, app sessions keep 60 days.
ALTER TABLE refresh_tokens
    ADD COLUMN kind               VARCHAR(10) NOT NULL DEFAULT 'app',
    ADD COLUMN session_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Call-center / back-office notes on an order (note, escalation to admin, cancel reason).
CREATE TABLE order_notes (
    id              BIGSERIAL PRIMARY KEY,
    order_id        UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    author_user_id  UUID REFERENCES users(id),
    kind            VARCHAR(20) NOT NULL DEFAULT 'note' CHECK (kind IN ('note', 'escalation', 'cancel')),
    body            TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
    resolved_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX order_notes_order ON order_notes(order_id, id);
CREATE INDEX order_notes_open_escalations ON order_notes(created_at) WHERE kind = 'escalation' AND resolved_at IS NULL;
