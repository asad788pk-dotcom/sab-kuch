-- Problems that testers report from the test start page (local-test/online/start/index.html) or the apps.
-- The owner reads them in the admin panel ("Tester feedback" tab) and marks each one seen / fixed.
CREATE TABLE tester_feedback (
    id            BIGSERIAL PRIMARY KEY,
    tester_name   VARCHAR(80)  NOT NULL,
    contact       VARCHAR(40),                 -- WhatsApp / phone, optional
    app           VARCHAR(20)  NOT NULL,       -- customer | rider | pharmacy | admin | other
    severity      VARCHAR(10)  NOT NULL,       -- stop (could not go on) | wrong (wrong result) | small (looks / words)
    device        VARCHAR(80),                 -- phone model / browser
    what_did      TEXT         NOT NULL,       -- what they did
    what_happened TEXT         NOT NULL,       -- what went wrong
    status        VARCHAR(10)  NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'seen', 'fixed', 'not_a_bug')),
    owner_note    TEXT,
    ip            INET,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX tester_feedback_recent ON tester_feedback (created_at DESC);
