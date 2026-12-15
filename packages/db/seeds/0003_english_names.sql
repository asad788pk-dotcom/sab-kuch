-- English names for the built-in business types and boxes (Urdu stays in name_ur / tagline_ur).
-- Only rows still holding the first wording are changed, so nothing the admin edited is touched.
UPDATE verticals SET tagline = 'Send a prescription, medicine at home', tagline_ur = 'نسخہ بھیجیں، دوا گھر پر'
 WHERE slug = 'pharmacy' AND tagline = 'Nuskha bhejein, dawai ghar par';
UPDATE verticals SET tagline = 'Groceries, milk, flour and household items', tagline_ur = 'کریانہ، دودھ، آٹا، گھر کا سامان'
 WHERE slug = 'grocery' AND tagline = 'Karyana, doodh, aata, ghar ka saman';
UPDATE verticals SET tagline = 'Makeup, skin care, fragrance', tagline_ur = 'میک اپ، اسکن کیئر، خوشبو'
 WHERE slug = 'cosmetics' AND tagline = 'Makeup, skin care, khushbu';
UPDATE verticals SET tagline = 'Fresh vegetables and fruit every day', tagline_ur = 'آج کی تازہ سبزی اور پھل'
 WHERE slug = 'fresh-produce' AND tagline = 'Aaj ki taza sabzi aur phal';
UPDATE verticals SET tagline = 'Plumber, electrician, painter at home', tagline_ur = 'پلمبر، الیکٹریشن، پینٹر گھر پر',
       description = CASE WHEN description = 'Ghar ke kaam ke liye tasdeeq shuda mistri. Customer kaam batata hai, qareeb ka mistri qubool karta hai.'
                          THEN 'Verified workers for jobs at home. The customer describes the job and a nearby worker accepts it.' ELSE description END
 WHERE slug = 'home-services' AND tagline = 'Plumber, electrician, painter ghar par';
UPDATE verticals SET tagline = 'Repair of mobiles, bikes, UPS and generators', tagline_ur = 'موبائل، بائیک، یو پی ایس، جنریٹر کی مرمت',
       description = CASE WHEN description = 'Cheezon ki marammat: mobile, bike, UPS, generator, solar.'
                          THEN 'Repairs: mobile, bike, UPS, generator, solar.' ELSE description END
 WHERE slug = 'repair' AND tagline = 'Mobile, bike, UPS, generator ki marammat';
UPDATE verticals SET tagline = 'Goods in bulk, plastic ware', tagline_ur = 'بڑی مقدار میں سامان، پلاسٹک کے برتن',
       description = CASE WHEN description = 'Dukaanon aur gharon ke liye thok saman aur plastic ki cheezein.'
                          THEN 'Bulk goods and plastic items for shops and homes.' ELSE description END
 WHERE slug = 'wholesale' AND tagline = 'Bari miqdar mein saman, plastic ke bartan';
UPDATE verticals SET provider_label = 'Shop' WHERE provider_label = 'Dukaan';
UPDATE verticals SET provider_label = 'Technician' WHERE provider_label = 'Mistri';

UPDATE categories c SET name = x.en
FROM (VALUES
  ('staples', 'Atta, Chawal, Daal', 'Flour, Rice, Lentils'),
  ('dairy', 'Doodh aur Dahi', 'Milk & Yogurt'),
  ('oil', 'Ghee aur Tail', 'Ghee & Oil'),
  ('spices', 'Masalay', 'Spices'),
  ('cleaning', 'Safai ka saman', 'Cleaning Supplies'),
  ('snacks', 'Snacks aur Drinks', 'Snacks & Drinks'),
  ('hair-care', 'Baal (Hair Care)', 'Hair Care'),
  ('fragrance', 'Khushbu', 'Fragrance'),
  ('vegetables', 'Sabzi', 'Vegetables'),
  ('fruits', 'Phal', 'Fruits'),
  ('greens', 'Hari sabzi aur Salad', 'Greens & Salad'),
  ('ac-fridge', 'AC aur Fridge', 'AC & Fridge'),
  ('home-cleaning', 'Safai (Cleaning)', 'Home Cleaning'),
  ('plastic-ware', 'Plastic ke bartan', 'Plastic Ware'),
  ('packing', 'Shopper aur Packing', 'Shopping Bags & Packing'),
  ('bulk-grocery', 'Thok Karyana', 'Bulk Grocery')
) AS x(slug, old, en)
WHERE c.slug = x.slug AND c.name = x.old;
