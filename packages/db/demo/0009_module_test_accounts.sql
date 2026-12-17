-- Test server: accounts for checking every business module side by side (local-test/MODULE-TEST-PARHEIN.txt).
-- Password for all of these = TEST_APP_PASSWORD (786786 on the test PC), set by the API at start.
--   customers          03000000005, 03000000006
--   pharmacies         03000000013 Gulgasht, 03000000014 Hussain Agahi (owner + pharmacist), so with 011 and 012
--                      there are four: one rejects, the order goes on to the next one
--   food               03000000044 desi khana, 03000000045 burger + fast food  (new type "Food" for testing)
--   services           03000000034 second plumber, 03000000035 second electrician
--   rider              03000000024
--   one owner, two     03000000050 owns a pharmacy AND a food shop: the panel asks which one to open,
--   businesses                     and "Change business" switches between them

-- 1) "Food" as a test business type (on a real server the admin adds types from the form).
INSERT INTO verticals (name, slug, default_flow, requires_prescription, is_active, display_order, default_commission_rate,
                       kind, name_ur, icon, color, tagline, keywords, provider_label, visit_fee, description)
VALUES ('Food', 'food', 'direct_cart', FALSE, TRUE, 8, 10.00, 'shop', 'کھانا', 'restaurant', '#EF6C00',
        'Khana, burger, mithai ghar par', 'khana food restaurant burger pizza biryani karahi mithai', 'Restaurant', 0,
        'Qareeb ke hotel aur restaurant ka khana.')
ON CONFLICT (slug) DO NOTHING;
INSERT INTO categories (vertical_id, name, slug, name_ur, icon, display_order, keywords)
SELECT v.id, c.name, c.slug, c.name_ur, 'restaurant', c.ord, c.kw
FROM verticals v, (VALUES
  ('Desi Khana', 'desi-khana', 'دیسی کھانا', 1, 'biryani karahi daal roti salan'),
  ('Fast Food',  'fast-food',  'فاسٹ فوڈ',   2, 'burger pizza shawarma fries'),
  ('Mithai',     'mithai',     'مٹھائی',     3, 'mithai sweets cake')) AS c(name, slug, name_ur, ord, kw)
WHERE v.slug = 'food'
  AND NOT EXISTS (SELECT 1 FROM categories x WHERE x.vertical_id = v.id AND x.slug = c.slug);
INSERT INTO city_verticals (city_id, vertical_id, is_active, search_radius_m, launched_at)
SELECT c.id, v.id, TRUE, 15000, NOW() FROM cities c, verticals v WHERE c.slug = 'multan' AND v.slug = 'food'
ON CONFLICT (city_id, vertical_id) DO UPDATE SET is_active = TRUE, search_radius_m = GREATEST(city_verticals.search_radius_m, 15000);

-- 2) People.
INSERT INTO users (id, phone, full_name, role, city_id, registered_at)
SELECT x.id::uuid, x.phone, x.name, x.role::user_role, c.id, NOW() FROM cities c, (VALUES
 ('c0000000-0000-0000-0000-000000000005','+923000000005','Test Customer 5','customer'),
 ('c0000000-0000-0000-0000-000000000006','+923000000006','Test Customer 6','customer'),
 ('c0000000-0000-0000-0000-000000000013','+923000000013','Pharmacist Test 3','vendor'),
 ('c0000000-0000-0000-0000-000000000014','+923000000014','Pharmacist Test 4','vendor'),
 ('c0000000-0000-0000-0000-000000000024','+923000000024','Rider Test 4','rider'),
 ('c0000000-0000-0000-0000-000000000034','+923000000034','Plumber Test 2 (Bilal)','vendor'),
 ('c0000000-0000-0000-0000-000000000035','+923000000035','Electrician Test 2 (Kashif)','vendor'),
 ('c0000000-0000-0000-0000-000000000044','+923000000044','Food Test (Zahid)','vendor'),
 ('c0000000-0000-0000-0000-000000000045','+923000000045','Food Test 2 (Ali)','vendor'),
 ('c0000000-0000-0000-0000-000000000050','+923000000050','Two Business Owner (Asif)','vendor')) AS x(id, phone, name, role)
WHERE c.slug = 'multan'
ON CONFLICT (phone) DO NOTHING;

-- 3) Businesses.
INSERT INTO stores (id, owner_user_id, vertical_id, city_id, store_name, address, location, is_verified, is_open,
                    is_24_hours, license_or_reg_no, service_radius_m, phone, description, category_ids, visit_fee, public_code)
SELECT x.id::uuid, x.owner::uuid, v.id, c.id, x.name, x.address, ST_SetSRID(ST_MakePoint(x.lng, x.lat), 4326)::geography,
       TRUE, TRUE, FALSE, x.reg, 15000, x.phone, x.descr,
       COALESCE((SELECT array_agg(cat.id ORDER BY cat.id) FROM categories cat
                  WHERE cat.vertical_id = v.id AND cat.slug = ANY (string_to_array(x.cats, ','))), '{}'),
       x.fee, x.code
FROM cities c, (VALUES
 ('aaaaaaaa-0000-0000-0000-000000000013','c0000000-0000-0000-0000-000000000013','pharmacy','Test Pharmacy Gulgasht',
  'Gulgasht Colony, Multan', 71.4700, 30.2050, 'DSL-MLT-TEST-13', '+923000000013', NULL, '', NULL::numeric, 'pharma13'),
 ('aaaaaaaa-0000-0000-0000-000000000014','c0000000-0000-0000-0000-000000000014','pharmacy','Test Pharmacy Hussain Agahi',
  'Hussain Agahi, Multan', 71.4760, 30.1980, 'DSL-MLT-TEST-14', '+923000000014', NULL, '', NULL, 'pharma14'),
 ('aaaaaaaa-0000-0000-0000-000000000034','c0000000-0000-0000-0000-000000000034','home-services','Bilal Plumber Point',
  'New Multan, Multan', 71.4800, 30.2150, 'CNIC-TEST-34', '+923000000034', 'Pipe, tonti aur motor ka kaam.', 'plumber', 300, 'bilal34'),
 ('aaaaaaaa-0000-0000-0000-000000000035','c0000000-0000-0000-0000-000000000035','home-services','Kashif Electric Works',
  'Cantt, Multan', 71.4550, 30.1900, 'CNIC-TEST-35', '+923000000035', 'Wiring, fan aur light ka kaam.', 'electrician', 400, 'kashif35'),
 ('aaaaaaaa-0000-0000-0000-000000000044','c0000000-0000-0000-0000-000000000044','food','Zahid Desi Khana',
  'Hussain Agahi, Multan', 71.4740, 30.1970, 'REG-TEST-44', '+923000000044', 'Biryani, karahi aur daal roti.', 'desi-khana,mithai', NULL, 'zahid44'),
 ('aaaaaaaa-0000-0000-0000-000000000045','c0000000-0000-0000-0000-000000000045','food','Ali Burger Corner',
  'Gulgasht Colony, Multan', 71.4710, 30.2060, 'REG-TEST-45', '+923000000045', 'Burger, pizza aur fries.', 'fast-food', NULL, 'ali45'),
 ('aaaaaaaa-0000-0000-0000-000000000050','c0000000-0000-0000-0000-000000000050','pharmacy','Asif Medical Store',
  'Shah Rukn-e-Alam Colony, Multan', 71.4880, 30.1820, 'DSL-MLT-TEST-50', '+923000000050', NULL, '', NULL, 'asif50'),
 ('aaaaaaaa-0000-0000-0000-000000000051','c0000000-0000-0000-0000-000000000050','food','Asif Tikka House',
  'Shah Rukn-e-Alam Colony, Multan', 71.4885, 30.1825, 'REG-TEST-51', '+923000000050', 'Tikka, boti aur naan.', 'desi-khana', NULL, 'asif51')
) AS x(id, owner, vslug, name, address, lng, lat, reg, phone, descr, cats, fee, code)
JOIN verticals v ON v.slug = x.vslug
WHERE c.slug = 'multan'
ON CONFLICT (id) DO NOTHING;

-- Owners on their own businesses; pharmacy owners are their pharmacist too.
INSERT INTO store_staff (store_id, user_id, role, pharmacist_reg_no) VALUES
 ('aaaaaaaa-0000-0000-0000-000000000013','c0000000-0000-0000-0000-000000000013','pharmacist','PPC-TEST-13'),
 ('aaaaaaaa-0000-0000-0000-000000000014','c0000000-0000-0000-0000-000000000014','pharmacist','PPC-TEST-14'),
 ('aaaaaaaa-0000-0000-0000-000000000050','c0000000-0000-0000-0000-000000000050','pharmacist','PPC-TEST-50')
ON CONFLICT DO NOTHING;
INSERT INTO store_staff (store_id, user_id, role)
SELECT s.id, s.owner_user_id, 'owner' FROM stores s
WHERE s.id IN ('aaaaaaaa-0000-0000-0000-000000000034','aaaaaaaa-0000-0000-0000-000000000035','aaaaaaaa-0000-0000-0000-000000000044',
               'aaaaaaaa-0000-0000-0000-000000000045','aaaaaaaa-0000-0000-0000-000000000051')
ON CONFLICT DO NOTHING;
INSERT INTO wallets (owner_type, owner_id)
SELECT 'store', s.id FROM stores s
WHERE s.id IN ('aaaaaaaa-0000-0000-0000-000000000013','aaaaaaaa-0000-0000-0000-000000000014','aaaaaaaa-0000-0000-0000-000000000034',
               'aaaaaaaa-0000-0000-0000-000000000035','aaaaaaaa-0000-0000-0000-000000000044','aaaaaaaa-0000-0000-0000-000000000045',
               'aaaaaaaa-0000-0000-0000-000000000050','aaaaaaaa-0000-0000-0000-000000000051')
ON CONFLICT DO NOTHING;

-- 4) Pharmacy catalog for the three new pharmacies (same medicines as 011/012, so a substitute can be picked).
INSERT INTO products (store_id, vertical_id, name)
SELECT s.id, v.id, m.name FROM verticals v,
  (VALUES ('aaaaaaaa-0000-0000-0000-000000000013'::uuid),('aaaaaaaa-0000-0000-0000-000000000014'::uuid),('aaaaaaaa-0000-0000-0000-000000000050'::uuid)) AS s(id),
  (VALUES ('Panadol 500mg'),('Augmentin 625mg'),('Risek 20mg'),('Omeprazole 20mg'),('Brufen 400mg'),('Calpol Syrup 120ml'),('Hydryllin Syrup 120ml')) AS m(name)
WHERE v.slug = 'pharmacy'
  AND NOT EXISTS (SELECT 1 FROM products p WHERE p.store_id = s.id AND p.name = m.name);
INSERT INTO product_variants (product_id, label, unit_type, unit_value, price, stock_quantity, is_default)
SELECT p.id, x.label, x.unit::unit_type, x.val, x.price, 60, TRUE
FROM products p JOIN (VALUES ('Panadol 500mg','Strip of 10','strip',10,42),('Augmentin 625mg','Strip of 6','strip',6,395),
  ('Risek 20mg','Strip of 14','strip',14,255),('Omeprazole 20mg','Strip of 14','strip',14,160),('Brufen 400mg','Strip of 10','strip',10,58),
  ('Calpol Syrup 120ml','Bottle','bottle',1,140),('Hydryllin Syrup 120ml','Bottle','bottle',1,175)) AS x(name,label,unit,val,price)
  ON x.name = p.name
WHERE p.store_id IN ('aaaaaaaa-0000-0000-0000-000000000013','aaaaaaaa-0000-0000-0000-000000000014','aaaaaaaa-0000-0000-0000-000000000050')
  AND NOT EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id);

-- 5) Food menus.
INSERT INTO products (store_id, vertical_id, category_id, name, description)
SELECT s.id, s.vertical_id, cat.id, p.name, p.descr
FROM (VALUES
 ('aaaaaaaa-0000-0000-0000-000000000044','desi-khana','Chicken Biryani (1 plate)', 'Raita aur salad ke sath'),
 ('aaaaaaaa-0000-0000-0000-000000000044','desi-khana','Chicken Karahi (half)',      NULL),
 ('aaaaaaaa-0000-0000-0000-000000000044','desi-khana','Daal Mash + 2 Roti',         NULL),
 ('aaaaaaaa-0000-0000-0000-000000000044','mithai',    'Gulab Jamun (half kg)',      NULL),
 ('aaaaaaaa-0000-0000-0000-000000000045','fast-food', 'Zinger Burger',              NULL),
 ('aaaaaaaa-0000-0000-0000-000000000045','fast-food', 'Chicken Pizza (medium)',     NULL),
 ('aaaaaaaa-0000-0000-0000-000000000045','fast-food', 'Fries (large)',              NULL),
 ('aaaaaaaa-0000-0000-0000-000000000051','desi-khana','Chicken Tikka (1 piece)',    NULL),
 ('aaaaaaaa-0000-0000-0000-000000000051','desi-khana','Seekh Kabab (4 pieces)',     NULL),
 ('aaaaaaaa-0000-0000-0000-000000000051','desi-khana','Roghni Naan',                NULL)
) AS p(store, cat, name, descr)
JOIN stores s ON s.id = p.store::uuid
JOIN categories cat ON cat.vertical_id = s.vertical_id AND cat.slug = p.cat
WHERE NOT EXISTS (SELECT 1 FROM products x WHERE x.store_id = s.id AND x.name = p.name);
INSERT INTO product_variants (product_id, label, unit_type, unit_value, price, stock_quantity, is_default)
SELECT pr.id, v.label, 'piece'::unit_type, 1, v.price, 100, TRUE
FROM products pr JOIN (VALUES
 ('Chicken Biryani (1 plate)','1 plate',350),('Chicken Karahi (half)','half',1100),('Daal Mash + 2 Roti','1 plate',280),
 ('Gulab Jamun (half kg)','half kg',450),('Zinger Burger','1 piece',520),('Chicken Pizza (medium)','medium',1250),
 ('Fries (large)','large',300),('Chicken Tikka (1 piece)','1 piece',420),('Seekh Kabab (4 pieces)','4 pieces',600),
 ('Roghni Naan','1 piece',70)) AS v(name,label,price)
 ON v.name = pr.name
WHERE pr.store_id IN ('aaaaaaaa-0000-0000-0000-000000000044','aaaaaaaa-0000-0000-0000-000000000045','aaaaaaaa-0000-0000-0000-000000000051')
  AND NOT EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = pr.id);

-- 6) One more rider.
INSERT INTO riders (id, user_id, rider_type, city_id, is_verified, is_online, vehicle_reg_no, current_location, location_updated_at)
SELECT 'bbbbbbbb-0000-0000-0000-000000000024'::uuid, 'c0000000-0000-0000-0000-000000000024'::uuid, 'platform', c.id, TRUE, FALSE, 'MNA-TEST-24',
       ST_SetSRID(ST_MakePoint(71.4720, 30.2000), 4326)::geography, NOW()
FROM cities c WHERE c.slug = 'multan'
ON CONFLICT (id) DO NOTHING;
INSERT INTO wallets (owner_type, owner_id) VALUES ('rider','bbbbbbbb-0000-0000-0000-000000000024') ON CONFLICT DO NOTHING;
