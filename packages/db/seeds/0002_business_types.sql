-- Business types (karobar ki qismein) for SAB KUCH as a general platform.
-- Everything here can be changed later from Admin > "Karobar aur commission". New types start OFF.

-- 1) Look and search words for the existing four.
UPDATE verticals SET kind = 'rx', name_ur = 'فارمیسی', icon = 'pharmacy', color = '#E4572E',
       tagline = 'Nuskha bhejein, dawai ghar par',
       keywords = 'dawai medicine medical store chemist nuskha prescription tablet syrup', provider_label = 'Pharmacy'
 WHERE slug = 'pharmacy';
UPDATE verticals SET kind = 'shop', name_ur = 'گروسری', icon = 'grocery', color = '#2E9E5B',
       tagline = 'Karyana, doodh, aata, ghar ka saman',
       keywords = 'karyana kiryana sauda aata chawal daal cheeni ghee doodh soap', provider_label = 'Dukaan'
 WHERE slug = 'grocery';
UPDATE verticals SET kind = 'shop', name_ur = 'کاسمیٹکس', icon = 'cosmetics', color = '#C2185B',
       tagline = 'Makeup, skin care, khushbu',
       keywords = 'makeup lipstick cream lotion shampoo perfume khushbu beauty', provider_label = 'Dukaan'
 WHERE slug = 'cosmetics';
UPDATE verticals SET kind = 'shop', name_ur = 'تازہ سبزی اور پھل', icon = 'fresh', color = '#7CB342',
       tagline = 'Aaj ki taza sabzi aur phal',
       keywords = 'sabzi phal fruit vegetable aloo pyaz tamatar kela seb', provider_label = 'Dukaan'
 WHERE slug = 'fresh-produce';

-- 2) New types. Services default to 10% of the final bill (editable), visit fee shown as a guide.
INSERT INTO verticals (name, slug, default_flow, requires_prescription, is_active, display_order, default_commission_rate,
                       kind, name_ur, icon, color, tagline, keywords, provider_label, visit_fee, description)
VALUES
  ('Home Services', 'home-services', 'direct_cart', FALSE, TRUE, 5, 10.00,
   'service', 'گھر کی سروسز', 'home_repair', '#1E88E5', 'Plumber, electrician, painter ghar par',
   'mistri plumber electrician painter carpenter safai ac fridge repair ghar', 'Mistri', 300,
   'Ghar ke kaam ke liye tasdeeq shuda mistri. Customer kaam batata hai, qareeb ka mistri qubool karta hai.'),
  ('Repair & Maintenance', 'repair', 'direct_cart', FALSE, TRUE, 6, 10.00,
   'service', 'مرمت اور مینٹیننس', 'build', '#6D4C41', 'Mobile, bike, UPS, generator ki marammat',
   'repair marammat mechanic mobile bike motorcycle ups generator solar', 'Mechanic', 200,
   'Cheezon ki marammat: mobile, bike, UPS, generator, solar.'),
  ('Wholesale & Plastic', 'wholesale', 'direct_cart', FALSE, TRUE, 7, 5.00,
   'shop', 'ہول سیل اور پلاسٹک', 'warehouse', '#5E35B1', 'Bari miqdar mein saman, plastic ke bartan',
   'wholesale thok plastic bartan shopper bag disposable crockery carton', 'Wholesaler', 0,
   'Dukaanon aur gharon ke liye thok saman aur plastic ki cheezein.')
ON CONFLICT (slug) DO NOTHING;

-- 3) Sub-types (categories). icon = key the apps know; unknown keys fall back to a plain icon.
INSERT INTO categories (vertical_id, name, slug, name_ur, icon, display_order, keywords, visit_fee)
SELECT v.id, c.name, c.slug, c.name_ur, c.icon, c.ord, c.kw, c.fee
FROM (VALUES
  ('grocery',       'Atta, Chawal, Daal', 'staples',      'آٹا، چاول، دال',     'rice',         1, 'atta chawal daal cheeni', NULL::numeric),
  ('grocery',       'Doodh aur Dahi',     'dairy',        'دودھ اور دہی',        'milk',         2, 'doodh dahi makhan', NULL),
  ('grocery',       'Ghee aur Tail',      'oil',          'گھی اور تیل',         'oil',          3, 'ghee tail cooking oil', NULL),
  ('grocery',       'Masalay',            'spices',       'مصالحے',              'spice',        4, 'masala namak mirch haldi', NULL),
  ('grocery',       'Safai ka saman',     'cleaning',     'صفائی کا سامان',      'cleaning',     5, 'sabun surf detergent', NULL),
  ('grocery',       'Snacks aur Drinks',  'snacks',       'اسنیکس اور ڈرنکس',    'snack',        6, 'biscuit chips juice cold drink', NULL),
  ('cosmetics',     'Makeup',             'makeup',       'میک اپ',              'makeup',       1, 'lipstick foundation kajal', NULL),
  ('cosmetics',     'Skin Care',          'skin-care',    'اسکن کیئر',           'skin',         2, 'cream face wash sunblock', NULL),
  ('cosmetics',     'Baal (Hair Care)',   'hair-care',    'بالوں کی دیکھ بھال',  'hair',         3, 'shampoo tail conditioner', NULL),
  ('cosmetics',     'Khushbu',            'fragrance',    'خوشبو',               'perfume',      4, 'perfume attar body spray', NULL),
  ('fresh-produce', 'Sabzi',              'vegetables',   'سبزی',                'vegetable',    1, 'aloo pyaz tamatar', NULL),
  ('fresh-produce', 'Phal',               'fruits',       'پھل',                 'fruit',        2, 'kela seb aam kinoo', NULL),
  ('fresh-produce', 'Hari sabzi aur Salad','greens',      'ہری سبزی اور سلاد',   'leaf',         3, 'dhaniya podina salad', NULL),
  ('home-services', 'Plumber',            'plumber',      'پلمبر',               'plumbing',     1, 'nalka tonti pipe leak motor tanki', 300),
  ('home-services', 'Electrician',        'electrician',  'الیکٹریشن',           'electric',     2, 'bijli wiring switch fan light', 300),
  ('home-services', 'Painter',            'painter',      'پینٹر',               'paint',        3, 'rang paint deewar polish', 500),
  ('home-services', 'AC aur Fridge',      'ac-fridge',    'اے سی اور فریج',      'ac',           4, 'ac fridge gas service cooling', 500),
  ('home-services', 'Carpenter',          'carpenter',    'بڑھئی',               'carpenter',    5, 'lakri darwaza almari furniture', 300),
  ('home-services', 'Safai (Cleaning)',   'home-cleaning','گھر کی صفائی',        'cleaning',     6, 'safai cleaning sofa carpet tanki', 500),
  ('repair',        'Mobile Repair',      'mobile-repair','موبائل مرمت',         'phone',        1, 'mobile screen battery charging', 0),
  ('repair',        'Bike Mechanic',      'bike-mechanic','بائیک مکینک',         'bike',         2, 'bike motorcycle puncture tuning', 200),
  ('repair',        'UPS / Generator / Solar','power-repair','یو پی ایس، جنریٹر، سولر','power',  3, 'ups battery generator solar inverter', 300),
  ('wholesale',     'Plastic ke bartan',  'plastic-ware', 'پلاسٹک کے برتن',      'plastic',      1, 'plastic bartan jug bucket', NULL),
  ('wholesale',     'Shopper aur Packing','packing',      'شاپر اور پیکنگ',      'package',      2, 'shopper bag carton packing', NULL),
  ('wholesale',     'Disposable',         'disposable',   'ڈسپوزیبل',            'cup',          3, 'cup plate glass disposable', NULL),
  ('wholesale',     'Thok Karyana',       'bulk-grocery', 'تھوک کریانہ',         'warehouse',    4, 'thok bori cheeni chawal', NULL)
) AS c(vslug, name, slug, name_ur, icon, ord, kw, fee)
JOIN verticals v ON v.slug = c.vslug
ON CONFLICT (vertical_id, slug) DO NOTHING;

-- 4) New types exist in Multan but stay OFF until the admin switches them on.
INSERT INTO city_verticals (city_id, vertical_id, is_active, search_radius_m)
SELECT c.id, v.id, FALSE, CASE WHEN v.kind = 'service' THEN 15000 ELSE 5000 END
FROM cities c CROSS JOIN verticals v
WHERE c.slug = 'multan' AND v.slug IN ('home-services', 'repair', 'wholesale')
ON CONFLICT DO NOTHING;
