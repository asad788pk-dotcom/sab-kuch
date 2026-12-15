-- 0014: Photos in every conversation ("tasveer bhejein").
--   A customer and a business can send each other text, photos (camera, gallery, a picture saved from the
--   internet) and internet links about:
--     * a service job  (topic 'booking'): "yeh mera nalka hai" before and after a plumber takes the job;
--     * an order       (topic 'order')  : "yeh wala chahiye", "dabba toota hua aaya";
--     * a shop question(topic 'shop')   : before ordering, "yeh cheez aap ke paas hai?" with a picture.
--   The pharmacy prescription chat (rx_messages) also takes photos now.
--   Photos are private files (signed short-lived links), like prescriptions.
--   Product photos that a shop uploads are public pictures (/v1/pub/products/...), shown in the app.
-- Every change only adds tables/columns, so existing data stays as it is.

-- One question thread between one customer and one shop (topic 'shop'). The shop never sees the
-- customer's id or number: it opens the thread by this id.
CREATE TABLE IF NOT EXISTS shop_chats (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id     UUID NOT NULL REFERENCES users(id),
    store_id        UUID NOT NULL REFERENCES stores(id),
    last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (customer_id, store_id)
);
CREATE INDEX IF NOT EXISTS shop_chats_store_idx ON shop_chats (store_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
    id              BIGSERIAL PRIMARY KEY,
    topic           VARCHAR(10) NOT NULL CHECK (topic IN ('booking', 'order', 'shop')),
    topic_id        UUID NOT NULL,                       -- service_bookings.id / orders.id / shop_chats.id
    customer_id     UUID NOT NULL REFERENCES users(id),
    -- The business the message is between. NULL only for a customer's photos on a job that no provider has
    -- taken yet: every provider that is offered the job sees those.
    store_id        UUID REFERENCES stores(id),
    sender          VARCHAR(10) NOT NULL CHECK (sender IN ('customer', 'store', 'office')),
    user_id         UUID REFERENCES users(id),
    body            TEXT,
    image_key       TEXT,                                -- private storage key (photo)
    link_url        TEXT,                                -- an internet link the sender pasted
    read_at         TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chat_message_not_empty CHECK (body IS NOT NULL OR image_key IS NOT NULL OR link_url IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS chat_messages_topic_idx ON chat_messages (topic, topic_id, id);
CREATE INDEX IF NOT EXISTS chat_messages_user_recent_idx ON chat_messages (user_id, created_at DESC);

-- Photos in the pharmacy prescription chat.
ALTER TABLE rx_messages ADD COLUMN IF NOT EXISTS image_key TEXT;
ALTER TABLE rx_messages DROP CONSTRAINT IF EXISTS rx_messages_check;   -- the old "text or voice" rule
DO $$ BEGIN
  ALTER TABLE rx_messages ADD CONSTRAINT rx_messages_has_content CHECK (body IS NOT NULL OR audio_key IS NOT NULL OR image_key IS NOT NULL);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
