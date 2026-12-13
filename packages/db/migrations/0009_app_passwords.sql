-- Mobile number + password login for the customer app, rider app and pharmacy panel (APP_LOGIN = password
-- or both). The office sets or resets a password from the admin panel (Registration desk); the SMS-code
-- login stays in the code for later (APP_LOGIN = otp). Staff keep their own login (staff_credentials).
CREATE TABLE app_credentials (
    user_id          UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    password_hash    TEXT NOT NULL,                -- argon2id
    failed_count     INT NOT NULL DEFAULT 0,       -- wrong passwords in a row
    locked_until     TIMESTAMPTZ,                  -- login paused after too many wrong passwords
    password_set_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    set_by_user_id   UUID REFERENCES users(id),    -- staff member who set it (NULL = test server start)
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
