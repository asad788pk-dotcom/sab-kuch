-- Speed before launch (Dec 17): indexes for the lookups that run most often.

-- A pharmacy's prescription inbox looks up its own rows by store. The primary key starts with
-- request_id, so without this every inbox refresh read the whole table.
CREATE INDEX IF NOT EXISTS prescription_broadcasts_store_idx
    ON prescription_broadcasts (store_id, notified_at DESC);

-- The once-a-minute expiry job looks for open requests and sent bills whose time has run out.
-- Only open rows are indexed, so these stay small however many old requests pile up.
CREATE INDEX IF NOT EXISTS rx_requests_open_expiry_idx
    ON prescription_requests (expires_at)
    WHERE status IN ('uploaded','ocr_processing','ocr_done','ocr_failed','broadcasted','quoted');
CREATE INDEX IF NOT EXISTS quotations_sent_expiry_idx
    ON quotations (valid_until) WHERE status = 'sent';
