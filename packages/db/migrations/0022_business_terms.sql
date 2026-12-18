-- Business terms and conditions (Dec 18): every business accepts SAB KUCH's terms at sign-up, so it knows from day one
-- that the launch offer (0% commission for 6 months) ends and commission starts afterwards.
--
-- business_terms keeps every version the admin has published; the newest is the one in force. A version is never
-- edited: the admin publishes a new one, and each business is asked to accept it again in its panel.
-- stores keeps which version the owner accepted, when, and from which login. An admin can't accept for an owner:
-- a business the office adds is asked to accept in its own panel.
CREATE TABLE IF NOT EXISTS business_terms (
  version     INT PRIMARY KEY,
  title       TEXT NOT NULL,
  body_ur     TEXT NOT NULL,
  body_en     TEXT NOT NULL,
  note        TEXT,
  created_by  UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE stores ADD COLUMN IF NOT EXISTS terms_version     INT REFERENCES business_terms(version);
ALTER TABLE stores ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS terms_accepted_by UUID REFERENCES users(id);

-- First version: a draft for the owner to review; the admin can publish a changed one from Admin > Commission.
INSERT INTO business_terms (version, title, body_ur, body_en, note) VALUES (1,
'SAB KUCH کاروباری شرائط',
'1. SAB KUCH پر رجسٹریشن مفت ہے۔ رجسٹریشن یا ماہانہ کوئی فیس نہیں۔
2. لانچ آفر: SAB KUCH کے لانچ سے پہلے 6 مہینے SAB KUCH آپ کے آرڈرز پر کوئی کمیشن نہیں لے گا (0%)۔
3. لانچ آفر ختم ہونے کے بعد SAB KUCH ہر آرڈر پر کمیشن لے گا۔ کمیشن کا ریٹ SAB KUCH طے کرے گا، اور شروع ہونے سے کم از کم 30 دن پہلے آپ کو پینل میں بتا دیا جائے گا۔
4. کمیشن ہمیشہ اس بل پر لگے گا جو ڈسکاؤنٹ کے بعد بچے۔ ڈیلیوری فیس پر کمیشن نہیں۔
5. آپ اپنا موجودہ اور آنے والا کمیشن ریٹ پینل کے والٹ صفحے پر دیکھ سکتے ہیں۔
6. فارمیسی کے لیے: SAB KUCH کے ساتھ طے شدہ کم از کم ڈسکاؤنٹ گاہک کے بل پر الگ لائن میں دکھے گا، اور یہ فارمیسی کے حصے سے ہو گا۔
7. نیا کمیشن ریٹ منظور نہ ہو تو آپ کسی بھی وقت SAB KUCH چھوڑ سکتے ہیں۔ پہلے سے ہو چکے آرڈرز کا حساب انہی کے ریٹ پر ہو گا۔
8. SAB KUCH یہ شرائط بدل سکتا ہے۔ نئی شرائط پینل میں دکھائی جائیں گی اور آپ سے دوبارہ منظوری لی جائے گی۔',
'1. Registering on SAB KUCH is free. There is no registration or monthly fee.
2. Launch offer: for the first 6 months after SAB KUCH launches, SAB KUCH takes no commission on your orders (0%).
3. After the launch offer ends, SAB KUCH takes a commission on every order. SAB KUCH sets the rate and tells you in your panel at least 30 days before it starts.
4. Commission is always on the bill left after discount. There is no commission on the delivery fee.
5. You can see your current and upcoming commission rate on the Wallet page of your panel.
6. For pharmacies: the minimum discount agreed with SAB KUCH shows as a separate line on the customer''s bill, and comes from the pharmacy''s share.
7. If you do not accept a new commission rate, you may leave SAB KUCH at any time. Orders already made keep the rate they were made with.
8. SAB KUCH may change these terms. New terms are shown in your panel and you are asked to accept them again.',
'First draft') ON CONFLICT (version) DO NOTHING;
