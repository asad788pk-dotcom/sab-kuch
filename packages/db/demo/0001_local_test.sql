-- Local-test data (only loaded when DEMO_DATA=true, never on a live server).
-- Phones: customer 03001111111, pharmacist 03002222222, rider 03003333333, grocer 03004444444, admin 03005555555.
-- Login codes appear in the API log (OTP-dekhein.bat on Windows).
INSERT INTO zones (city_id, name, boundary)
SELECT id, 'Multan Central', ST_Multi(ST_Buffer(center::geometry, 0.2))::geography FROM cities WHERE slug = 'multan';
UPDATE city_verticals SET is_active = TRUE WHERE vertical_id = (SELECT id FROM verticals WHERE slug = 'grocery');

INSERT INTO users (id, phone, full_name, role, city_id)
SELECT x.id::uuid, x.phone, x.name, x.role::user_role, c.id FROM cities c, (VALUES
 ('11111111-1111-1111-1111-111111111111','+923001111111','Customer Ali','customer'),
 ('22222222-2222-2222-2222-222222222222','+923002222222','Pharmacist Sana','vendor'),
 ('33333333-3333-3333-3333-333333333333','+923003333333','Rider Bilal','rider'),
 ('44444444-4444-4444-4444-444444444444','+923004444444','Grocer Usman','vendor'),
 ('55555555-5555-5555-5555-555555555555','+923005555555','Admin','admin')) AS x(id, phone, name, role)
WHERE c.slug = 'multan'
ON CONFLICT (phone) DO NOTHING;

INSERT INTO stores (id, owner_user_id, vertical_id, city_id, store_name, address, location, is_verified, is_open, is_24_hours)
SELECT 'aaaaaaaa-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222222', v.id, c.id, 'Gulgasht Pharmacy', 'Gulgasht Colony, Multan',
       ST_SetSRID(ST_MakePoint(71.4600, 30.2000), 4326)::geography, TRUE, TRUE, TRUE
FROM verticals v, cities c WHERE v.slug = 'pharmacy' AND c.slug = 'multan';
INSERT INTO stores (id, owner_user_id, vertical_id, city_id, store_name, address, location, is_verified, is_open, is_24_hours)
SELECT 'aaaaaaaa-0000-0000-0000-000000000002','44444444-4444-4444-4444-444444444444', v.id, c.id, 'Usman Karyana', 'Bosan Road, Multan',
       ST_SetSRID(ST_MakePoint(71.4650, 30.2050), 4326)::geography, TRUE, TRUE, TRUE
FROM verticals v, cities c WHERE v.slug = 'grocery' AND c.slug = 'multan';
INSERT INTO store_staff (store_id, user_id, role, pharmacist_reg_no)
VALUES ('aaaaaaaa-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222222','pharmacist','PPC-12345');

INSERT INTO riders (id, user_id, rider_type, city_id, is_verified, is_online, current_location, location_updated_at)
SELECT 'bbbbbbbb-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333333','platform', id, TRUE, FALSE,
       ST_SetSRID(ST_MakePoint(71.4590, 30.2090), 4326)::geography, NOW()
FROM cities WHERE slug = 'multan';

-- A small medicine shelf so the pharmacist sees catalog suggestions next to the AI-read lines.
INSERT INTO products (store_id, vertical_id, name)
SELECT 'aaaaaaaa-0000-0000-0000-000000000001', v.id, m.name FROM verticals v,
  (VALUES ('Panadol 500mg'),('Augmentin 625mg'),('Risek 20mg'),('Brufen 400mg'),('Amoxil 500mg'),
          ('Glucophage 500mg'),('Concor 5mg'),('Flagyl 400mg'),('Arinac Forte'),('Softin 10mg')) AS m(name)
WHERE v.slug = 'pharmacy';
INSERT INTO product_variants (product_id, label, unit_type, unit_value, price, stock_quantity, is_default)
SELECT p.id, 'Strip of 10', 'strip', 10, x.price, 100, TRUE
FROM products p JOIN (VALUES ('Panadol 500mg',45),('Augmentin 625mg',380),('Risek 20mg',260),('Brufen 400mg',60),
  ('Amoxil 500mg',180),('Glucophage 500mg',90),('Concor 5mg',240),('Flagyl 400mg',55),('Arinac Forte',120),('Softin 10mg',150)) AS x(name, price)
  ON x.name = p.name
WHERE p.store_id = 'aaaaaaaa-0000-0000-0000-000000000001';

-- Grocery shelf
INSERT INTO products (store_id, vertical_id, name)
SELECT 'aaaaaaaa-0000-0000-0000-000000000002', v.id, g.name FROM verticals v,
  (VALUES ('Tomatoes'),('Onions'),('Doodh (Milk)'),('Atta')) AS g(name) WHERE v.slug = 'grocery';
INSERT INTO product_variants (product_id, label, unit_type, unit_value, price, discount_price, stock_quantity, is_default)
SELECT p.id, x.label, x.unit::unit_type, x.val, x.price, NULL, 50, x.def
FROM products p JOIN (VALUES
  ('Tomatoes','500 g','gram',500,80,TRUE),('Tomatoes','1 kg','kg',1,150,FALSE),
  ('Onions','1 kg','kg',1,120,TRUE),('Doodh (Milk)','1 liter','liter',1,220,TRUE),('Atta','5 kg','kg',5,750,TRUE)) AS x(name,label,unit,val,price,def)
  ON x.name = p.name
WHERE p.store_id = 'aaaaaaaa-0000-0000-0000-000000000002';
