-- Local testing only: the demo boxes and test businesses in English (Urdu names stay in name_ur).
UPDATE categories c SET name = x.en
FROM (VALUES
  ('atta', 'Atta', 'Flour'), ('chawal', 'Chawal', 'Rice'), ('daal', 'Daal', 'Lentils'), ('cheeni', 'Cheeni', 'Sugar'),
  ('doodh', 'Doodh', 'Milk'), ('dahi-makhan', 'Dahi aur Makhan', 'Yogurt & Butter'),
  ('eye-makeup', 'Aankhon ka makeup', 'Eye Makeup'), ('face-makeup', 'Foundation aur Powder', 'Foundation & Powder'),
  ('cream-sunblock', 'Cream aur Sunblock', 'Cream & Sunblock'), ('daily-veg', 'Roz ki sabzi', 'Everyday Vegetables'),
  ('seasonal-fruit', 'Mausmi phal', 'Seasonal Fruit'), ('jug-balti', 'Jug aur Balti', 'Jugs & Buckets'),
  ('cups', 'Cup aur Glass', 'Cups & Glasses'), ('plates', 'Plate aur Dabba', 'Plates & Boxes')
) AS x(slug, old, en)
WHERE c.slug = x.slug AND c.name = x.old;

UPDATE stores s SET description = x.en
FROM (VALUES
  ('Pipe, tonti, motor aur tanki ka har kaam.', 'Every job on pipes, taps, motors and tanks.'),
  ('Wiring, fan, light aur AC service.', 'Wiring, fans, lights and AC service.'),
  ('Bike tuning, puncture aur engine ka kaam.', 'Bike tuning, punctures and engine work.'),
  ('Original makeup aur skin care.', 'Original makeup and skin care.'),
  ('Roz subah mandi se taza sabzi aur phal.', 'Fresh vegetables and fruit from the market every morning.'),
  ('Plastic bartan, shopper aur disposable thok mein.', 'Plastic ware, shopping bags and disposables in bulk.')
) AS x(old, en)
WHERE s.description = x.old;
