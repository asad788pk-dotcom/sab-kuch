-- Base seed: Multan + 4 verticals (Phase 1: only Pharmacy ON in Multan) + system wallets
INSERT INTO verticals (name, slug, default_flow, requires_prescription, is_active, display_order, default_commission_rate) VALUES
  ('Pharmacy',      'pharmacy',      'prescription_quote', TRUE,  TRUE, 1, 8.00),
  ('Grocery',       'grocery',       'direct_cart',        FALSE, TRUE, 2, 10.00),
  ('Cosmetics',     'cosmetics',     'direct_cart',        FALSE, TRUE, 3, 15.00),
  ('Fresh Produce', 'fresh-produce', 'direct_cart',        FALSE, TRUE, 4, 12.00)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO cities (name, slug, province, center, is_active) VALUES
  ('Multan', 'multan', 'Punjab', ST_SetSRID(ST_MakePoint(71.4782, 30.1575), 4326)::geography, TRUE)
ON CONFLICT (slug) DO NOTHING;

-- Phase 1 toggles: Pharmacy ON, the rest OFF until launch
INSERT INTO city_verticals (city_id, vertical_id, is_active, search_radius_m, launched_at)
SELECT c.id, v.id, v.slug = 'pharmacy', 3000, CASE WHEN v.slug = 'pharmacy' THEN NOW() END
FROM cities c CROSS JOIN verticals v
WHERE c.slug = 'multan'
ON CONFLICT DO NOTHING;

INSERT INTO wallets (owner_type, system_code) VALUES
  ('platform', 'platform_revenue'),
  ('platform', 'gateway_clearing'),
  ('platform', 'platform_bank')
ON CONFLICT DO NOTHING;
