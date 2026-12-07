-- Local-test data: put the test shops and rider at real Multan places (approximate coordinates),
-- and add a second pharmacy + rider so a prescription reaches more than one shop.
-- Phones: pharmacy 2 owner/pharmacist 03006666666, rider 2 03007777777.
UPDATE stores SET address = 'Gulgasht Colony, near Gulgasht Chowk, Multan',
       location = ST_SetSRID(ST_MakePoint(71.4830, 30.2170), 4326)::geography
WHERE id = 'aaaaaaaa-0000-0000-0000-000000000001';
UPDATE stores SET address = 'Bosan Road, near Chungi No. 6, Multan',
       location = ST_SetSRID(ST_MakePoint(71.4890, 30.2280), 4326)::geography
WHERE id = 'aaaaaaaa-0000-0000-0000-000000000002';
UPDATE riders SET current_location = ST_SetSRID(ST_MakePoint(71.4760, 30.2120), 4326)::geography
WHERE id = 'bbbbbbbb-0000-0000-0000-000000000001';

INSERT INTO users (id, phone, full_name, role, city_id, registered_at)
SELECT x.id::uuid, x.phone, x.name, x.role::user_role, c.id, NOW() FROM cities c, (VALUES
 ('66666666-6666-6666-6666-666666666666','+923006666666','Pharmacist Hamza','vendor'),
 ('77777777-7777-7777-7777-777777777777','+923007777777','Rider Kashif','rider')) AS x(id, phone, name, role)
WHERE c.slug = 'multan'
ON CONFLICT (phone) DO NOTHING;
UPDATE users SET registered_at = COALESCE(registered_at, NOW()) WHERE phone IN ('+923001111111','+923002222222','+923003333333','+923004444444','+923005555555');

INSERT INTO stores (id, owner_user_id, vertical_id, city_id, store_name, address, location, is_verified, is_open, is_24_hours, license_or_reg_no)
SELECT 'aaaaaaaa-0000-0000-0000-000000000003','66666666-6666-6666-6666-666666666666', v.id, c.id, 'Shah Rukn-e-Alam Medical Store',
       'Shah Rukn-e-Alam Colony, Multan', ST_SetSRID(ST_MakePoint(71.4950, 30.2050), 4326)::geography, TRUE, TRUE, FALSE, 'DSL-MLT-0457'
FROM verticals v, cities c WHERE v.slug = 'pharmacy' AND c.slug = 'multan'
ON CONFLICT (id) DO NOTHING;
INSERT INTO store_staff (store_id, user_id, role, pharmacist_reg_no)
VALUES ('aaaaaaaa-0000-0000-0000-000000000003','66666666-6666-6666-6666-666666666666','pharmacist','PPC-67890')
ON CONFLICT DO NOTHING;
INSERT INTO wallets (owner_type, owner_id) VALUES ('store','aaaaaaaa-0000-0000-0000-000000000003') ON CONFLICT DO NOTHING;

INSERT INTO riders (id, user_id, rider_type, city_id, is_verified, is_online, vehicle_reg_no, current_location, location_updated_at)
SELECT 'bbbbbbbb-0000-0000-0000-000000000002','77777777-7777-7777-7777-777777777777','platform', id, TRUE, FALSE, 'MNA-21-4471',
       ST_SetSRID(ST_MakePoint(71.4700, 30.1990), 4326)::geography, NOW()
FROM cities WHERE slug = 'multan'
ON CONFLICT (id) DO NOTHING;
INSERT INTO wallets (owner_type, owner_id) VALUES ('rider','bbbbbbbb-0000-0000-0000-000000000002') ON CONFLICT DO NOTHING;

INSERT INTO products (store_id, vertical_id, name)
SELECT 'aaaaaaaa-0000-0000-0000-000000000003', v.id, m.name FROM verticals v,
  (VALUES ('Panadol 500mg'),('Augmentin 625mg'),('Risek 20mg'),('Brufen 400mg'),('Calpol Syrup 120ml'),('Hydryllin Syrup 120ml')) AS m(name)
WHERE v.slug = 'pharmacy';
INSERT INTO product_variants (product_id, label, unit_type, unit_value, price, stock_quantity, is_default)
SELECT p.id, x.label, x.unit::unit_type, x.val, x.price, 60, TRUE
FROM products p JOIN (VALUES ('Panadol 500mg','Strip of 10','strip',10,42),('Augmentin 625mg','Strip of 6','strip',6,395),
  ('Risek 20mg','Strip of 14','strip',14,255),('Brufen 400mg','Strip of 10','strip',10,58),
  ('Calpol Syrup 120ml','Bottle','bottle',1,140),('Hydryllin Syrup 120ml','Bottle','bottle',1,175)) AS x(name,label,unit,val,price)
  ON x.name = p.name
WHERE p.store_id = 'aaaaaaaa-0000-0000-0000-000000000003';
