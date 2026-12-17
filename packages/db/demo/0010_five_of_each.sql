-- Test server: FIVE ready accounts of every kind, so five pharmacies (or five plumbers, five food shops, five riders,
-- five customers ...) can be opened side by side and tested together. Guide: local-test/PANCH-PANCH-TEST.txt.
-- Password for all of these = TEST_APP_PASSWORD (786786 on the test PC); home test: code from the code window.
--
-- Numbers: 0300000 + a 3-digit group + 1..5.
--   100 customers  03000001001 .. 03000001005        200 riders      03000002001 .. 03000002005
--   300 pharmacies 03000003001 .. 03000003005
--   shops     410 grocery   420 cosmetics   430 sabzi/phal   440 plastic + wholesale   450 food
--   services  510 plumber   520 electrician 530 painter      540 AC + fridge           550 carpenter
--             560 home cleaning  570 mobile repair  580 bike mechanic  590 UPS/generator/solar
--   600, 610, 620 ...  made later by the admin panel's "5 test accounts" button for a new business type.
-- Example: plumbers 03000005101 .. 03000005105, food 03000004501 .. 03000004505.

-- sk_test_five(type, category, group): five verified, open businesses of that type (and category, for a service),
-- close together in Gulgasht / Hussain Agahi, each with its owner login, wallet and a ready catalog copied from a
-- test shop of the same type (three sample items when there is none). group NULL = the next free 600, 610, ...
-- Running it again changes nothing. Returns the group used.
CREATE OR REPLACE FUNCTION sk_test_five(p_vslug TEXT, p_cat TEXT DEFAULT NULL, p_group INT DEFAULT NULL)
RETURNS INT LANGUAGE plpgsql AS $fn$
DECLARE
  v RECORD; cat_id INT; cat_name TEXT; cat_fee NUMERIC; city_id INT; g INT := p_group; cats INT[]; tmpl UUID; label TEXT;
  i INT; ph TEXT; uid UUID; sid UUID;
BEGIN
  SELECT * INTO v FROM verticals WHERE slug = p_vslug;
  IF v.id IS NULL THEN RAISE EXCEPTION 'No business type "%"', p_vslug; END IF;
  SELECT id INTO city_id FROM cities WHERE slug = 'multan';
  IF p_cat IS NOT NULL THEN
    SELECT id, name, visit_fee INTO cat_id, cat_name, cat_fee FROM categories WHERE vertical_id = v.id AND slug = p_cat;
    IF cat_id IS NULL THEN RAISE EXCEPTION 'No category "%" in "%"', p_cat, p_vslug; END IF;
    cats := ARRAY[cat_id]; label := cat_name;
  ELSE
    SELECT COALESCE(array_agg(id ORDER BY id), '{}') INTO cats FROM categories WHERE vertical_id = v.id;
    label := CASE WHEN v.slug = 'pharmacy' THEN 'Pharmacy' ELSE v.name END;
  END IF;
  IF g IS NULL THEN
    -- this type (and category) already has its five: keep that group
    SELECT substr(s.phone, 10, 3)::int INTO g FROM stores s
     WHERE s.vertical_id = v.id AND s.phone ~ '^\+92300000[3-9][0-9]{2}[1-5]$'
       AND (p_cat IS NULL OR s.category_ids = cats) LIMIT 1;
    IF g IS NULL THEN
      SELECT COALESCE(MAX(substr(phone, 10, 3)::int) + 10, 600) INTO g FROM users WHERE phone ~ '^\+92300000[6-9][0-9]{2}[1-5]$';
      g := g - g % 10;
    END IF;
  END IF;
  IF g < 100 OR g > 999 THEN RAISE EXCEPTION 'No free test numbers left'; END IF;

  -- Catalog to copy: the test shop of this type with the most items (not one of these five).
  SELECT s.id INTO tmpl FROM stores s JOIN products p ON p.store_id = s.id
   WHERE s.vertical_id = v.id AND (p_cat IS NULL OR s.category_ids && cats) AND COALESCE(s.phone, '') !~ '^\+92300000[1-9][0-9]{2}[1-5]$'
   GROUP BY s.id ORDER BY count(*) DESC LIMIT 1;

  FOR i IN 1..5 LOOP
    ph := '+92300000' || g || i;
    INSERT INTO users (id, phone, full_name, role, city_id, registered_at)
    VALUES (md5('sk-test-user-' || ph)::uuid, ph, label || ' Test ' || i, 'vendor', city_id, NOW())
    ON CONFLICT (phone) DO NOTHING;
    SELECT id INTO uid FROM users WHERE phone = ph;
    sid := md5('sk-test-store-' || ph)::uuid;
    INSERT INTO stores (id, owner_user_id, vertical_id, city_id, store_name, address, location, is_verified, is_open,
                        is_24_hours, license_or_reg_no, service_radius_m, phone, description, category_ids, visit_fee, public_code)
    VALUES (sid, uid, v.id, city_id, label || ' Test ' || i, 'Test ' || i || ', Gulgasht / Hussain Agahi, Multan',
            ST_SetSRID(ST_MakePoint(71.4700 + (i % 2) * 0.004, 30.1940 + i * 0.003), 4326)::geography,
            TRUE, TRUE, FALSE, 'TEST-' || g || i, 15000, ph, 'Test account ' || i || ' of 5 (' || label || ').',
            cats, CASE WHEN v.kind = 'service' THEN COALESCE(cat_fee, NULLIF(v.visit_fee, 0), 300) END,
            'tst' || g || i)
    ON CONFLICT (id) DO NOTHING;
    IF v.kind = 'rx' OR v.slug = 'pharmacy' THEN
      INSERT INTO store_staff (store_id, user_id, role, pharmacist_reg_no) VALUES (sid, uid, 'pharmacist', 'PPC-TEST-' || g || i)
      ON CONFLICT DO NOTHING;
    ELSE
      INSERT INTO store_staff (store_id, user_id, role) VALUES (sid, uid, 'owner') ON CONFLICT DO NOTHING;
    END IF;
    INSERT INTO wallets (owner_type, owner_id) VALUES ('store', sid) ON CONFLICT DO NOTHING;

    IF v.kind <> 'service' AND NOT EXISTS (SELECT 1 FROM products WHERE store_id = sid) THEN
      IF tmpl IS NOT NULL THEN
        INSERT INTO products (store_id, vertical_id, category_id, name, description, image_urls, is_rx_only)
        SELECT sid, p.vertical_id, p.category_id, p.name, p.description, p.image_urls, p.is_rx_only
          FROM products p WHERE p.store_id = tmpl AND p.is_available;
        INSERT INTO product_variants (product_id, label, unit_type, unit_value, price, stock_quantity, is_default)
        SELECT np.id, pv.label, pv.unit_type, pv.unit_value, pv.price, GREATEST(pv.stock_quantity, 60), pv.is_default
          FROM products np
          JOIN products op ON op.store_id = tmpl AND op.name = np.name
          JOIN product_variants pv ON pv.product_id = op.id
         WHERE np.store_id = sid;
      ELSE
        INSERT INTO products (store_id, vertical_id, category_id, name)
        SELECT sid, v.id, cats[1], 'Test item ' || n FROM generate_series(1, 3) n;
        INSERT INTO product_variants (product_id, label, unit_type, unit_value, price, stock_quantity, is_default)
        SELECT p.id, '1 piece', 'piece', 1, 100 * split_part(p.name, ' ', 3)::int, 60, TRUE FROM products p WHERE p.store_id = sid;
      END IF;
    END IF;
  END LOOP;
  RETURN g;
END
$fn$;

-- Every business type ON in Multan for testing (a new type the admin adds starts OFF on a real server).
UPDATE city_verticals cv SET is_active = TRUE, launched_at = COALESCE(cv.launched_at, NOW()),
       search_radius_m = GREATEST(cv.search_radius_m, 15000)
  FROM cities c WHERE c.id = cv.city_id AND c.slug = 'multan';

SELECT sk_test_five('pharmacy', NULL, 300);
SELECT sk_test_five(x.v, NULL, x.g) FROM (VALUES ('grocery', 410), ('cosmetics', 420), ('fresh-produce', 430),
  ('wholesale', 440), ('food', 450)) AS x(v, g) WHERE EXISTS (SELECT 1 FROM verticals WHERE slug = x.v);
SELECT sk_test_five(x.v, x.c, x.g) FROM (VALUES ('home-services', 'plumber', 510), ('home-services', 'electrician', 520),
  ('home-services', 'painter', 530), ('home-services', 'ac-fridge', 540), ('home-services', 'carpenter', 550),
  ('home-services', 'home-cleaning', 560), ('repair', 'mobile-repair', 570), ('repair', 'bike-mechanic', 580),
  ('repair', 'power-repair', 590)) AS x(v, c, g)
WHERE EXISTS (SELECT 1 FROM categories c JOIN verticals v ON v.id = c.vertical_id WHERE v.slug = x.v AND c.slug = x.c);

-- Five customers and five riders.
INSERT INTO users (id, phone, full_name, role, city_id, registered_at)
SELECT md5('sk-test-user-+92300000' || g || i)::uuid, '+92300000' || g || i,
       CASE g WHEN 100 THEN 'Customer Test ' ELSE 'Rider Test ' END || i,
       CASE g WHEN 100 THEN 'customer' ELSE 'rider' END::user_role, c.id, NOW()
FROM cities c, (VALUES (100), (200)) AS x(g), generate_series(1, 5) AS i
WHERE c.slug = 'multan'
ON CONFLICT (phone) DO NOTHING;
INSERT INTO riders (id, user_id, rider_type, city_id, is_verified, is_online, vehicle_reg_no, current_location, location_updated_at)
SELECT md5('sk-test-rider-' || u.phone)::uuid, u.id, 'platform', u.city_id, TRUE, FALSE, 'MNA-TEST-2' || right(u.phone, 3),
       ST_SetSRID(ST_MakePoint(71.4680 + (right(u.phone, 1)::int % 2) * 0.005, 30.1950 + right(u.phone, 1)::int * 0.003), 4326)::geography, NOW()
FROM users u WHERE u.phone ~ '^\+923000002[0-9]{2}[1-5]$' AND u.role = 'rider'
ON CONFLICT DO NOTHING;
INSERT INTO wallets (owner_type, owner_id)
SELECT 'rider', r.id FROM riders r JOIN users u ON u.id = r.user_id WHERE u.phone ~ '^\+923000002[0-9]{2}[1-5]$'
ON CONFLICT DO NOTHING;
