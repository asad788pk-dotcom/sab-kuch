-- Phase 1 phone testing (local test data only, DEMO_DATA=true): put the 5 "Pharmacy Test" shops
-- (logins 03000003001 to 03000003005) close together in Gulgasht Colony, Multan, a few hundred metres
-- apart, and close the older demo pharmacies, so a prescription sent from anywhere in Multan goes only
-- to these 5 and the tester sees it on the phone where a test pharmacy is logged in.
-- Each older demo pharmacy can be opened again from its own panel. Pharmacies people registered
-- themselves are not touched.

UPDATE stores s
   SET location = ST_SetSRID(ST_MakePoint(71.4822 + ((n - 1) % 2) * 0.0008, 30.2162 + (n - 1) * 0.0008), 4326)::geography,
       address = 'Pharmacy Test ' || n || ', Gulgasht Colony, Multan',
       is_open = TRUE, is_verified = TRUE, service_radius_m = 15000
  FROM (SELECT s2.id, substr(s2.phone, 13, 1)::int AS n
          FROM stores s2 JOIN verticals v ON v.id = s2.vertical_id
         WHERE v.slug = 'pharmacy' AND s2.phone ~ '^\+92300000300[1-5]$') t
 WHERE s.id = t.id;

UPDATE stores s
   SET is_open = FALSE
  FROM verticals v
 WHERE v.id = s.vertical_id AND v.slug = 'pharmacy'
   AND s.id::text LIKE 'aaaaaaaa-0000-0000-0000-%';
