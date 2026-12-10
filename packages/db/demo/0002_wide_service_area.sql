-- Local testing: the one test pharmacy serves the whole of Multan, so any address picked on the map works.
UPDATE stores SET service_radius_m = 15000 WHERE id = 'aaaaaaaa-0000-0000-0000-000000000001';
UPDATE city_verticals SET search_radius_m = 15000
WHERE city_id = (SELECT id FROM cities WHERE slug = 'multan') AND vertical_id = (SELECT id FROM verticals WHERE slug = 'pharmacy');
