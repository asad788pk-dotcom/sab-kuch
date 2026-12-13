-- Test server: every business type switched ON in Multan, plus ready-made shops and service providers.
-- Password for all of these = TEST_APP_PASSWORD (786786 on the test PC), set by the API at start.
--   service providers  03000000031 plumber, 03000000032 electrician + AC, 03000000033 bike mechanic
--   shops              03000000041 cosmetics, 03000000042 fresh sabzi/phal, 03000000043 wholesale + plastic
UPDATE city_verticals cv SET is_active = TRUE, launched_at = COALESCE(cv.launched_at, NOW()),
       search_radius_m = GREATEST(cv.search_radius_m, 15000)
  FROM cities c WHERE c.id = cv.city_id AND c.slug = 'multan';

INSERT INTO users (id, phone, full_name, role, city_id, registered_at)
SELECT x.id::uuid, x.phone, x.name, 'vendor'::user_role, c.id, NOW() FROM cities c, (VALUES
 ('c0000000-0000-0000-0000-000000000031','+923000000031','Plumber Test (Akram)'),
 ('c0000000-0000-0000-0000-000000000032','+923000000032','Electrician Test (Naveed)'),
 ('c0000000-0000-0000-0000-000000000033','+923000000033','Mechanic Test (Shahid)'),
 ('c0000000-0000-0000-0000-000000000041','+923000000041','Cosmetics Test (Hina)'),
 ('c0000000-0000-0000-0000-000000000042','+923000000042','Sabzi Test (Rafiq)'),
 ('c0000000-0000-0000-0000-000000000043','+923000000043','Wholesale Test (Imran)')) AS x(id, phone, name)
WHERE c.slug = 'multan'
ON CONFLICT (phone) DO NOTHING;

INSERT INTO stores (id, owner_user_id, vertical_id, city_id, store_name, address, location, is_verified, is_open,
                    is_24_hours, license_or_reg_no, service_radius_m, phone, description, category_ids, visit_fee, public_code)
SELECT x.id::uuid, x.owner::uuid, v.id, c.id, x.name, x.address, ST_SetSRID(ST_MakePoint(x.lng, x.lat), 4326)::geography,
       TRUE, TRUE, FALSE, x.reg, 15000, x.phone, x.descr,
       COALESCE((SELECT array_agg(cat.id ORDER BY cat.id) FROM categories cat
                  WHERE cat.vertical_id = v.id AND cat.slug = ANY (string_to_array(x.cats, ','))), '{}'),
       x.fee, x.code
FROM cities c, (VALUES
 ('aaaaaaaa-0000-0000-0000-000000000031','c0000000-0000-0000-0000-000000000031','home-services','Akram Plumbing Services',
  'Gulgasht Colony, Multan', 71.4700, 30.2100, 'CNIC-TEST-31', '+923000000031', 'Pipe, tonti, motor aur tanki ka har kaam.', 'plumber', 300::numeric, 'akram31'),
 ('aaaaaaaa-0000-0000-0000-000000000032','c0000000-0000-0000-0000-000000000032','home-services','Naveed Electric & AC',
  'Shah Rukn-e-Alam Colony, Multan', 71.4900, 30.1800, 'CNIC-TEST-32', '+923000000032', 'Wiring, fan, light aur AC service.', 'electrician,ac-fridge', 400, 'naveed32'),
 ('aaaaaaaa-0000-0000-0000-000000000033','c0000000-0000-0000-0000-000000000033','repair','Shahid Bike Workshop',
  'Vehari Road, Multan', 71.5000, 30.1700, 'CNIC-TEST-33', '+923000000033', 'Bike tuning, puncture aur engine ka kaam.', 'bike-mechanic', 200, 'shahid33'),
 ('aaaaaaaa-0000-0000-0000-000000000041','c0000000-0000-0000-0000-000000000041','cosmetics','Hina Beauty Store',
  'Hussain Agahi, Multan', 71.4750, 30.1960, 'REG-TEST-41', '+923000000041', 'Original makeup aur skin care.', 'makeup,skin-care,hair-care,fragrance', NULL, 'hina41'),
 ('aaaaaaaa-0000-0000-0000-000000000042','c0000000-0000-0000-0000-000000000042','fresh-produce','Rafiq Sabzi Mandi Point',
  'Sabzi Mandi, Multan', 71.4600, 30.2000, 'REG-TEST-42', '+923000000042', 'Roz subah mandi se taza sabzi aur phal.', 'vegetables,fruits,greens', NULL, 'rafiq42'),
 ('aaaaaaaa-0000-0000-0000-000000000043','c0000000-0000-0000-0000-000000000043','wholesale','Imran Plastic & Wholesale',
  'Chowk Bazaar, Multan', 71.4680, 30.1990, 'NTN-TEST-43', '+923000000043', 'Plastic bartan, shopper aur disposable thok mein.', 'plastic-ware,packing,disposable', NULL, 'imran43')
) AS x(id, owner, vslug, name, address, lng, lat, reg, phone, descr, cats, fee, code)
JOIN verticals v ON v.slug = x.vslug
WHERE c.slug = 'multan'
ON CONFLICT (id) DO NOTHING;

INSERT INTO store_staff (store_id, user_id, role)
SELECT s.id, s.owner_user_id, 'owner' FROM stores s
WHERE s.id IN ('aaaaaaaa-0000-0000-0000-000000000031','aaaaaaaa-0000-0000-0000-000000000032','aaaaaaaa-0000-0000-0000-000000000033',
               'aaaaaaaa-0000-0000-0000-000000000041','aaaaaaaa-0000-0000-0000-000000000042','aaaaaaaa-0000-0000-0000-000000000043')
ON CONFLICT DO NOTHING;
INSERT INTO wallets (owner_type, owner_id)
SELECT 'store', s.id FROM stores s
WHERE s.id IN ('aaaaaaaa-0000-0000-0000-000000000031','aaaaaaaa-0000-0000-0000-000000000032','aaaaaaaa-0000-0000-0000-000000000033',
               'aaaaaaaa-0000-0000-0000-000000000041','aaaaaaaa-0000-0000-0000-000000000042','aaaaaaaa-0000-0000-0000-000000000043')
ON CONFLICT DO NOTHING;
-- The older grocery test store gets its categories too.
UPDATE stores s SET category_ids = (SELECT array_agg(id ORDER BY id) FROM categories WHERE vertical_id = s.vertical_id),
                    public_code = COALESCE(s.public_code, 'usman02')
 WHERE s.id = 'aaaaaaaa-0000-0000-0000-000000000002';

-- Products with categories for the three shops.
INSERT INTO products (store_id, vertical_id, category_id, name, description)
SELECT s.id, s.vertical_id, cat.id, p.name, p.descr
FROM (VALUES
 ('aaaaaaaa-0000-0000-0000-000000000041','makeup',      'Lipstick (Matte)',        'Lambi der rehne wali matte lipstick'),
 ('aaaaaaaa-0000-0000-0000-000000000041','makeup',      'Kajal Pencil',            'Smudge-proof kajal'),
 ('aaaaaaaa-0000-0000-0000-000000000041','skin-care',   'Face Wash 100ml',         'Rozana ke liye face wash'),
 ('aaaaaaaa-0000-0000-0000-000000000041','skin-care',   'Sunblock SPF 50',         'Dhoop se hifazat'),
 ('aaaaaaaa-0000-0000-0000-000000000041','hair-care',   'Shampoo 400ml',           NULL),
 ('aaaaaaaa-0000-0000-0000-000000000041','fragrance',   'Body Spray 150ml',        NULL),
 ('aaaaaaaa-0000-0000-0000-000000000042','vegetables',  'Aloo',                    'Taza aloo'),
 ('aaaaaaaa-0000-0000-0000-000000000042','vegetables',  'Pyaz',                    NULL),
 ('aaaaaaaa-0000-0000-0000-000000000042','vegetables',  'Tamatar',                 NULL),
 ('aaaaaaaa-0000-0000-0000-000000000042','fruits',      'Kela',                    'Darjan ke hisaab se'),
 ('aaaaaaaa-0000-0000-0000-000000000042','fruits',      'Seb (Kala Kullu)',        NULL),
 ('aaaaaaaa-0000-0000-0000-000000000042','greens',      'Dhaniya + Podina',        'Ek gaddi dono'),
 ('aaaaaaaa-0000-0000-0000-000000000043','plastic-ware','Plastic Jug 2 Liter',     NULL),
 ('aaaaaaaa-0000-0000-0000-000000000043','plastic-ware','Plastic Balti 16 Liter',  NULL),
 ('aaaaaaaa-0000-0000-0000-000000000043','packing',     'Shopper Bag (100 pcs)',   'Medium size'),
 ('aaaaaaaa-0000-0000-0000-000000000043','disposable',  'Disposable Cup (50 pcs)', NULL),
 ('aaaaaaaa-0000-0000-0000-000000000043','disposable',  'Disposable Plate (50 pcs)',NULL)
) AS p(store, cat, name, descr)
JOIN stores s ON s.id = p.store::uuid
JOIN categories cat ON cat.vertical_id = s.vertical_id AND cat.slug = p.cat
WHERE NOT EXISTS (SELECT 1 FROM products x WHERE x.store_id = s.id AND x.name = p.name);

INSERT INTO product_variants (product_id, label, unit_type, unit_value, price, discount_price, stock_quantity, is_default)
SELECT pr.id, v.label, v.unit::unit_type, v.val, v.price, v.disc, 100, TRUE
FROM products pr JOIN (VALUES
 ('Lipstick (Matte)','1 piece','piece',1,650,590),('Kajal Pencil','1 piece','piece',1,280,NULL),
 ('Face Wash 100ml','100 ml','ml',100,520,NULL),('Sunblock SPF 50','60 ml','ml',60,900,820),
 ('Shampoo 400ml','400 ml','ml',400,780,NULL),('Body Spray 150ml','150 ml','ml',150,450,NULL),
 ('Aloo','1 kg','kg',1,90,NULL),('Pyaz','1 kg','kg',1,140,NULL),('Tamatar','1 kg','kg',1,160,NULL),
 ('Kela','1 darjan','dozen',1,180,NULL),('Seb (Kala Kullu)','1 kg','kg',1,320,NULL),('Dhaniya + Podina','1 gaddi','piece',1,40,NULL),
 ('Plastic Jug 2 Liter','1 piece','piece',1,350,NULL),('Plastic Balti 16 Liter','1 piece','piece',1,600,NULL),
 ('Shopper Bag (100 pcs)','100 pcs','pack',100,450,420),('Disposable Cup (50 pcs)','50 pcs','pack',50,220,NULL),
 ('Disposable Plate (50 pcs)','50 pcs','pack',50,380,NULL)) AS v(name,label,unit,val,price,disc)
 ON v.name = pr.name
WHERE pr.store_id IN ('aaaaaaaa-0000-0000-0000-000000000041','aaaaaaaa-0000-0000-0000-000000000042','aaaaaaaa-0000-0000-0000-000000000043')
  AND NOT EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = pr.id);

-- A second size for a couple of items, so the size picker can be tested.
INSERT INTO product_variants (product_id, label, unit_type, unit_value, price, stock_quantity, is_default, display_order)
SELECT pr.id, v.label, v.unit::unit_type, v.val, v.price, 100, FALSE, 2
FROM products pr JOIN (VALUES ('Aloo','5 kg','kg',5,420),('Pyaz','5 kg','kg',5,650)) AS v(name,label,unit,val,price) ON v.name = pr.name
WHERE pr.store_id = 'aaaaaaaa-0000-0000-0000-000000000042'
  AND NOT EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = pr.id AND pv.label = v.label);
