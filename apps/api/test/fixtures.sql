INSERT INTO zones (city_id, name, boundary) SELECT id, 'Multan Central', ST_Multi(ST_Buffer(center::geometry, 0.2))::geography FROM cities WHERE slug='multan';
UPDATE city_verticals SET is_active = TRUE WHERE vertical_id = (SELECT id FROM verticals WHERE slug='grocery');
INSERT INTO users (id, phone, full_name, role) VALUES
 ('11111111-1111-1111-1111-111111111111','+923001111111','Customer Ali','customer'),
 ('22222222-2222-2222-2222-222222222222','+923002222222','Pharmacist Sana','vendor'),
 ('33333333-3333-3333-3333-333333333333','+923003333333','Rider Bilal','rider'),
 ('44444444-4444-4444-4444-444444444444','+923004444444','Grocer Usman','vendor'),
 ('55555555-5555-5555-5555-555555555555','+923005555555','Admin','admin');
INSERT INTO stores (id, owner_user_id, vertical_id, city_id, store_name, address, location, is_verified, is_open)
SELECT 'aaaaaaaa-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222222', v.id, c.id, 'Gulgasht Pharmacy','Gulgasht Colony', ST_SetSRID(ST_MakePoint(71.4600, 30.2000),4326)::geography, TRUE, TRUE FROM verticals v, cities c WHERE v.slug='pharmacy';
INSERT INTO stores (id, owner_user_id, vertical_id, city_id, store_name, address, location, is_verified, is_open)
SELECT 'aaaaaaaa-0000-0000-0000-000000000002','44444444-4444-4444-4444-444444444444', v.id, c.id, 'Usman Karyana','Bosan Road', ST_SetSRID(ST_MakePoint(71.4650, 30.2050),4326)::geography, TRUE, TRUE FROM verticals v, cities c WHERE v.slug='grocery';
INSERT INTO store_staff (store_id, user_id, role, pharmacist_reg_no) VALUES ('aaaaaaaa-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222222','pharmacist','PPC-12345');
INSERT INTO riders (id, user_id, rider_type, city_id, is_verified, is_online, current_location, location_updated_at)
SELECT 'bbbbbbbb-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333333','platform', id, TRUE, TRUE, ST_SetSRID(ST_MakePoint(71.4660, 30.2040),4326)::geography, NOW() FROM cities WHERE slug='multan';
INSERT INTO products (id, store_id, vertical_id, name) SELECT 'cccccccc-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001', id, 'Panadol 500mg' FROM verticals WHERE slug='pharmacy';
INSERT INTO product_variants (id, product_id, label, unit_type, unit_value, price, stock_quantity, is_default) VALUES ('dddddddd-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000001','Strip of 10','strip',10,45,100,TRUE);
