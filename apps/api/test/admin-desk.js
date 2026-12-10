// Admin registration desk (API level): admin registers a customer, a rider and a pharmacy (with documents),
// finds them, edits their records, closes/opens a login, and each person then logs in with their own number.
// Needs the API running with DEV_OTP_INBOX=true and DEMO_DATA=true (local-test setup).
const { staffLogin } = require('./lib/staff'); // admin panel login: password + authenticator
const BASE = process.env.API_URL ?? 'http://localhost:4000', B = BASE + '/v1';
let failures = 0;
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) failures++; };
async function call(method, path, token, body) {
  const isForm = body instanceof FormData;
  const r = await fetch(B + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  if (!r.ok) { const e = new Error(`${method} ${path} -> ${r.status} ${t}`); e.status = r.status; e.body = j; throw e; }
  return j;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function login(phone) {
  await sleep(1300);
  await call('POST', '/auth/otp/request', null, { phone });
  const want = '+92' + phone.slice(1);
  const code = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop().code;
  return call('POST', '/auth/otp/verify', null, { phone, code });
}
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const docs = (n) => { const fd = new FormData(); for (let i = 0; i < n; i++) fd.append('docs', new Blob([PNG], { type: 'image/png' }), `doc${i}.png`); return fd; };

(async () => {
  const custPhone = '0311' + rand(), riderPhone = '0312' + rand(), ownerPhone = '0313' + rand();
  const admin = (await staffLogin(BASE, '03005555555')).accessToken;

  console.log('--- 1. Admin registers a customer');
  const c = await call('POST', '/admin/customers', admin, { phone: custPhone, fullName: 'Rukhsana Bibi', gender: 'female',
    address: { addressLine: 'H# 9, Gali 2, Model Town, Multan', landmark: 'Near park', lat: 30.2240, lng: 71.4700 } });
  let p = await call('GET', `/admin/users/${c.userId}`, admin);
  ok('customer saved with address', p.full_name === 'Rukhsana Bibi' && p.role === 'customer' && p.addresses.length === 1 && !!p.registered_at, `zone ${p.addresses[0]?.zone_id}`);
  try { await call('POST', '/admin/customers', admin, { phone: '03005555555', fullName: 'Admin as customer' }); ok('admin number refused as customer', false); }
  catch (e) { ok('admin number refused as customer', e.status === 409, e.body.message); }
  p = await call('PATCH', `/admin/users/${c.userId}`, admin, { fullName: 'Rukhsana Bibi Qureshi', cnic: '36302-7654321-2', altPhone: '03221234567' });
  ok('customer record edited', p.full_name === 'Rukhsana Bibi Qureshi' && p.cnic === '36302-7654321-2' && p.alt_phone === '+923221234567');
  const cl = await login(custPhone);
  const me = await call('GET', '/me', cl.accessToken);
  ok('customer logs in: already registered, address there', me.is_registered && me.addresses.length === 1);

  console.log('--- 2. Admin registers a rider with documents');
  const r = await call('POST', '/admin/riders', admin, { phone: riderPhone, fullName: 'Asif Mehmood', cnic: '36302-1112223-3', vehicleType: 'motorbike', vehicleRegNo: 'MNA-23-5521' });
  p = await call('POST', `/admin/riders/${r.riderId}/docs`, admin, docs(2));
  ok('rider docs uploaded', p.rider.doc_urls.length === 2);
  const docRes = await fetch(BASE + p.rider.doc_urls[0].replace(/^https?:\/\/[^/]+/, ''));
  ok('document link opens', docRes.ok, String(docRes.status));
  p = await call('PATCH', `/admin/riders/${r.riderId}`, admin, { vehicleRegNo: 'MNA-23-9999', codLimit: 8000 });
  ok('rider record edited', p.rider.vehicle_reg_no === 'MNA-23-9999' && p.rider.cod_limit === 8000 && p.rider.kyc_status === 'approved');
  const rl = await login(riderPhone);
  const rme = await call('GET', '/me', rl.accessToken);
  ok('rider logs in and is approved', rme.role === 'rider' && rme.rider?.kyc_status === 'approved');

  console.log('--- 3. Admin registers a pharmacy with documents');
  const s = await call('POST', '/admin/stores', admin, { storeName: 'Madina Medical Store', licenseNo: 'DSL-MLT-7781', ownerPhone, ownerName: 'Haji Rafiq',
    ownerCnic: '36302-4445556-5', address: 'Shop 3, Hussain Agahi Bazaar, Multan', lat: 30.1985, lng: 71.4720, pharmacistRegNo: 'PPC-77881', ownerIsPharmacist: true });
  p = await call('POST', `/admin/stores/${s.storeId}/docs`, admin, docs(1));
  ok('pharmacy docs uploaded', p.stores[0].doc_urls.length === 1 && p.stores[0].kyc_status === 'approved');
  p = await call('PATCH', `/admin/stores/${s.storeId}`, admin, { isOpen: true, is24Hours: true, lat: 30.1990, lng: 71.4725, licenseExpiry: '2028-06-30' });
  ok('pharmacy edited + opened + moved', p.stores[0].is_open && p.stores[0].is_24_hours && Math.abs(p.stores[0].lat - 30.199) < 1e-6 && p.stores[0].license_expiry?.startsWith('2028'));
  const ol = await login(ownerPhone);
  const ome = await call('GET', '/me', ol.accessToken);
  ok('owner logs in to pharmacy panel', ome.stores.length === 1 && ome.stores[0].is_open, ome.stores[0]?.store_name);

  console.log('--- 4. Find people, close and open a login');
  const found = await call('GET', `/admin/people?q=${riderPhone}`, admin);
  ok('search by mobile finds the rider', found.length === 1 && found[0].role === 'rider' && found[0].rider_status === 'approved');
  const byName = await call('GET', `/admin/people?q=madina&role=vendor`, admin);
  ok('search pharmacy by name', byName.some((x) => (x.stores ?? '').includes('Madina')));
  await call('PATCH', `/admin/users/${r.userId}`, admin, { isActive: false });
  try { await call('POST', '/auth/refresh', null, { refreshToken: rl.refreshToken }); ok('closed login: refresh refused', false); }
  catch (e) { ok('closed login: refresh refused', e.status === 401, e.body.message); }
  try { await login(riderPhone); ok('closed login: OTP login refused', false); }
  catch (e) { ok('closed login: OTP login refused', e.status === 401 || e.status === 403, e.body?.message); }
  await call('PATCH', `/admin/users/${r.userId}`, admin, { isActive: true });
  ok('opened again: rider logs in', !!(await login(riderPhone)).accessToken);
  const me2 = (await call('GET', '/me', admin)).id;
  try { await call('PATCH', `/admin/users/${me2}`, admin, { isActive: false }); ok('admin cannot close own login', false); }
  catch (e) { ok('admin cannot close own login', e.status === 400); }
  const audit = await call('GET', '/admin/audit?limit=50', admin);
  ok('every change in the audit log', ['customer.create', 'rider.docs', 'store.update', 'user.deactivate'].every((a) => audit.rows.some((x) => x.action === a)));

  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
