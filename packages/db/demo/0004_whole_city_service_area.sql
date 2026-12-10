-- Local testing: every pharmacy (also ones registered later) delivers across the whole of Multan.
-- On a home computer the browser's "GPS" is often a guess from the internet line, kilometres off,
-- so a 3 km area made test prescriptions miss the owner's own test pharmacy. Live servers keep 3 km.
ALTER TABLE stores ALTER COLUMN service_radius_m SET DEFAULT 15000;
UPDATE stores SET service_radius_m = 15000 WHERE service_radius_m < 15000;
