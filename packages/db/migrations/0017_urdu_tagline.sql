-- English is the default language; Urdu is a choice in every app.
-- A business type's short line can now be written in both languages.
ALTER TABLE verticals ADD COLUMN IF NOT EXISTS tagline_ur TEXT;
