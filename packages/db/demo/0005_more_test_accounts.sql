-- Test server: more ready-made accounts, so 10-15 phones can run the whole order flow at once.
-- All are in the test-number range (0300000*). Their login password is TEST_APP_PASSWORD (set by the
-- API at start, see AppPasswordService); the list for people is local-test/TEST-ACCOUNTS.txt.
--   customers   03000000001 .. 03000000004
--   pharmacies  03000000011, 03000000012 (owner + pharmacist of their own store)
--   riders      03000000021 .. 03000000023
INSERT INTO users (id, phone, full_name, role, city_id, registered_at)
SELECT x.id::uuid, x.phone, x.name, x.role::user_role, c.id, NOW() FROM cities c, (VALUES
 ('c0000000-0000-0000-0000-000000000001','+923000000001','Test Customer 1','customer'),
 ('c0000000-0000-0000-0000-000000000002','+923000000002','Test Customer 2','customer'),
 ('c0000000-0000-0000-0000-000000000003','+923000000003','Test Customer 3','customer'),
 ('c0000000-0000-0000-0000-000000000004','+923000000004','Test Customer 4','customer'),
 ('c0000000-0000-0000-0000-000000000011','+923000000011','Pharmacist Test 1','vendor'),
 ('c0000000-0000-0000-0000-000000000012','+923000000012','Pharmacist Test 2','vendor'),
 ('c0000000-0000-0000-0000-000000000021','+923000000021','Rider Test 1','rider'),
 ('c0000000-0000-0000-0000-000000000022','+923000000022','Rider Test 2','rider'),
 ('c0000000-0000-0000-0000-000000000023','+923000000023','Rider Test 3','rider')) AS x(id, phone, name, role)
WHERE c.slug = 'multan'
ON CONFLICT (phone) DO NOTHING;

INSERT INTO stores (id, owner_user_id, vertical_id, city_id, store_name, address, location, is_verified, is_open, is_24_hours, license_or_reg_no, service_radius_m)
SELECT x.id::uuid, x.owner::uuid, v.id, c.id, x.name, x.address, ST_SetSRID(ST_MakePoint(x.lng, x.lat), 4326)::geography,
       TRUE, TRUE, FALSE, x.lic, 15000
FROM verticals v, cities c, (VALUES
 ('aaaaaaaa-0000-0000-0000-000000000011','c0000000-0000-0000-0000-000000000011','Test Pharmacy Cantt',
  'Cantt, near Kalma Chowk, Multan', 71.4500, 30.1920, 'DSL-MLT-TEST-11'),
 ('aaaaaaaa-0000-0000-0000-000000000012','c0000000-0000-0000-0000-000000000012','Test Pharmacy Bosan Road',
  'Bosan Road, near BZU, Multan', 71.5030, 30.2600, 'DSL-MLT-TEST-12')) AS x(id, owner, name, address, lng, lat, lic)
WHERE v.slug = 'pharmacy' AND c.slug = 'multan'
ON CONFLICT (id) DO NOTHING;
INSERT INTO store_staff (store_id, user_id, role, pharmacist_reg_no) VALUES
 ('aaaaaaaa-0000-0000-0000-000000000011','c0000000-0000-0000-0000-000000000011','pharmacist','PPC-TEST-11'),
 ('aaaaaaaa-0000-0000-0000-000000000012','c0000000-0000-0000-0000-000000000012','pharmacist','PPC-TEST-12')
ON CONFLICT DO NOTHING;
INSERT INTO wallets (owner_type, owner_id) VALUES
 ('store','aaaaaaaa-0000-0000-0000-000000000011'), ('store','aaaaaaaa-0000-0000-0000-000000000012')
ON CONFLICT DO NOTHING;

INSERT INTO products (store_id, vertical_id, name)
SELECT s.id, v.id, m.name FROM verticals v, (VALUES ('aaaaaaaa-0000-0000-0000-000000000011'::uuid),('aaaaaaaa-0000-0000-0000-000000000012'::uuid)) AS s(id),
  (VALUES ('Panadol 500mg'),('Augmentin 625mg'),('Risek 20mg'),('Brufen 400mg'),('Calpol Syrup 120ml'),('Hydryllin Syrup 120ml')) AS m(name)
WHERE v.slug = 'pharmacy'
  AND NOT EXISTS (SELECT 1 FROM products p WHERE p.store_id = s.id AND p.name = m.name);
INSERT INTO product_variants (product_id, label, unit_type, unit_value, price, stock_quantity, is_default)
SELECT p.id, x.label, x.unit::unit_type, x.val, x.price, 60, TRUE
FROM products p JOIN (VALUES ('Panadol 500mg','Strip of 10','strip',10,42),('Augmentin 625mg','Strip of 6','strip',6,395),
  ('Risek 20mg','Strip of 14','strip',14,255),('Brufen 400mg','Strip of 10','strip',10,58),
  ('Calpol Syrup 120ml','Bottle','bottle',1,140),('Hydryllin Syrup 120ml','Bottle','bottle',1,175)) AS x(name,label,unit,val,price)
  ON x.name = p.name
WHERE p.store_id IN ('aaaaaaaa-0000-0000-0000-000000000011','aaaaaaaa-0000-0000-0000-000000000012')
  AND NOT EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id);

INSERT INTO riders (id, user_id, rider_type, city_id, is_verified, is_online, vehicle_reg_no, current_location, location_updated_at)
SELECT x.id::uuid, x.uid::uuid, 'platform', c.id, TRUE, FALSE, x.reg, ST_SetSRID(ST_MakePoint(x.lng, x.lat), 4326)::geography, NOW()
FROM cities c, (VALUES
 ('bbbbbbbb-0000-0000-0000-000000000021','c0000000-0000-0000-0000-000000000021','MNA-TEST-21', 71.4650, 30.2050),
 ('bbbbbbbb-0000-0000-0000-000000000022','c0000000-0000-0000-0000-000000000022','MNA-TEST-22', 71.4900, 30.2300),
 ('bbbbbbbb-0000-0000-0000-000000000023','c0000000-0000-0000-0000-000000000023','MNA-TEST-23', 71.4550, 30.1950)) AS x(id, uid, reg, lng, lat)
WHERE c.slug = 'multan'
ON CONFLICT (id) DO NOTHING;
INSERT INTO wallets (owner_type, owner_id) VALUES
 ('rider','bbbbbbbb-0000-0000-0000-000000000021'), ('rider','bbbbbbbb-0000-0000-0000-000000000022'), ('rider','bbbbbbbb-0000-0000-0000-000000000023')
ON CONFLICT DO NOTHING;
