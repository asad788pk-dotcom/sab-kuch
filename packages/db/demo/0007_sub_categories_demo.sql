-- Test server only: boxes inside boxes (sub-categories), so the app's category tiles can be tried:
--   Grocery > Atta, Chawal, Daal > Atta / Chawal / Daal ...,  Cosmetics > Makeup > Lipstick / Aankhon ka makeup ...
-- The admin adds real ones in the panel (Karobar ki qismein > Qismein > "... ke andar").
INSERT INTO categories (vertical_id, parent_id, name, slug, name_ur, icon, display_order, keywords)
SELECT p.vertical_id, p.id, x.name, x.slug, x.name_ur, x.icon, x.ord, x.kw
FROM (VALUES
  ('grocery',       'staples',      'Atta',                 'atta',           'آٹا',            'rice',      1, 'atta flour chakki'),
  ('grocery',       'staples',      'Chawal',               'chawal',         'چاول',           'rice',      2, 'chawal rice basmati sella'),
  ('grocery',       'staples',      'Daal',                 'daal',           'دال',            'rice',      3, 'daal masoor chana moong'),
  ('grocery',       'staples',      'Cheeni',               'cheeni',         'چینی',           'rice',      4, 'cheeni sugar'),
  ('grocery',       'dairy',        'Doodh',                'doodh',          'دودھ',           'milk',      1, 'doodh milk packet'),
  ('grocery',       'dairy',        'Dahi aur Makhan',      'dahi-makhan',    'دہی اور مکھن',   'milk',      2, 'dahi yogurt makhan butter'),
  ('cosmetics',     'makeup',       'Lipstick',             'lipstick',       'لپ اسٹک',        'makeup',    1, 'lipstick lip gloss'),
  ('cosmetics',     'makeup',       'Aankhon ka makeup',    'eye-makeup',     'آنکھوں کا میک اپ','makeup',   2, 'kajal mascara eyeliner'),
  ('cosmetics',     'makeup',       'Foundation aur Powder','face-makeup',    'فاؤنڈیشن',       'makeup',    3, 'foundation powder blush'),
  ('cosmetics',     'skin-care',    'Face Wash',            'face-wash',      'فیس واش',        'skin',      1, 'face wash cleanser'),
  ('cosmetics',     'skin-care',    'Cream aur Sunblock',   'cream-sunblock', 'کریم اور سن بلاک','skin',     2, 'cream lotion sunblock'),
  ('fresh-produce', 'vegetables',   'Roz ki sabzi',         'daily-veg',      'روز کی سبزی',    'vegetable', 1, 'aloo pyaz tamatar'),
  ('fresh-produce', 'fruits',       'Mausmi phal',          'seasonal-fruit', 'موسمی پھل',      'fruit',     1, 'kinoo aam kela seb'),
  ('wholesale',     'plastic-ware', 'Jug aur Balti',        'jug-balti',      'جگ اور بالٹی',   'plastic',   1, 'jug balti bucket'),
  ('wholesale',     'disposable',   'Cup aur Glass',        'cups',           'کپ اور گلاس',    'cup',       1, 'cup glass disposable'),
  ('wholesale',     'disposable',   'Plate aur Dabba',      'plates',         'پلیٹ اور ڈبہ',   'cup',       2, 'plate dabba box disposable')
) AS x(vslug, parent, name, slug, name_ur, icon, ord, kw)
JOIN verticals v ON v.slug = x.vslug
JOIN categories p ON p.vertical_id = v.id AND p.slug = x.parent AND p.parent_id IS NULL
ON CONFLICT (vertical_id, slug) DO NOTHING;

-- Put the test shops' saman in the narrowest box.
UPDATE products pr SET category_id = c.id
FROM (VALUES
  ('Lipstick (Matte)', 'lipstick'), ('Kajal Pencil', 'eye-makeup'), ('Face Wash 100ml', 'face-wash'),
  ('Sunblock SPF 50', 'cream-sunblock'), ('Aloo', 'daily-veg'), ('Pyaz', 'daily-veg'), ('Tamatar', 'daily-veg'),
  ('Kela', 'seasonal-fruit'), ('Seb (Kala Kullu)', 'seasonal-fruit'), ('Plastic Jug 2 Liter', 'jug-balti'),
  ('Plastic Balti 16 Liter', 'jug-balti'), ('Disposable Cup (50 pcs)', 'cups'), ('Disposable Plate (50 pcs)', 'plates')
) AS x(pname, cslug)
JOIN categories c ON c.slug = x.cslug
WHERE pr.name = x.pname AND c.vertical_id = pr.vertical_id
  AND pr.store_id IN ('aaaaaaaa-0000-0000-0000-000000000041','aaaaaaaa-0000-0000-0000-000000000042','aaaaaaaa-0000-0000-0000-000000000043');

-- The older grocery test shop: atta and doodh get boxes too.
UPDATE products pr SET category_id = c.id
FROM (VALUES ('Atta', 'atta'), ('Doodh (Milk)', 'doodh')) AS x(pname, cslug)
JOIN categories c ON c.slug = x.cslug
WHERE pr.name = x.pname AND c.vertical_id = pr.vertical_id AND pr.category_id IS NULL
  AND pr.store_id = 'aaaaaaaa-0000-0000-0000-000000000002';
