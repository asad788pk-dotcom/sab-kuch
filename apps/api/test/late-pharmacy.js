// A pharmacy that opens its shop (or is approved, or gets a bigger delivery area) AFTER a customer
// sent a prescription must still get that prescription in its panel while it is live.
// Needs the API running with DEV_OTP_INBOX=true and DEMO_DATA=true (local-test setup).
// Usage: node test/late-pharmacy.js
const { staffLogin } = require('./lib/staff'); // admin panel login: password + authenticator
const BASE = process.env.API_URL ?? 'http://localhost:4000', B = BASE + '/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) failures++; };
async function call(method, path, token, body) {
  const isForm = body instanceof FormData;
  const r = await fetch(B + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${t}`);
  return j;
}
async function login(phone) {
  await call('POST', '/auth/otp/request', null, { phone });
  const want = '+92' + phone.slice(1);
  const code = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop().code;
  return call('POST', '/auth/otp/verify', null, { phone, code });
}
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
const waitFor = async (fn, ms = 40000) => { for (let t = 0; t < ms; t += 1000) { const v = await fn(); if (v) return v; await sleep(1000); } return null; };
const sendList = (token, at) => { const fd = new FormData();
  for (const [k, v] of Object.entries({ kind: 'medicine_list', lat: String(at.lat), lng: String(at.lng), addressText: 'House 5, Shah Rukn-e-Alam Colony, Multan',
    items: JSON.stringify([{ name: 'Panadol 500mg', quantity: 1, unit: 'strip' }]) })) fd.append(k, v);
  return call('POST', '/prescriptions', token, fd); };

(async () => {
  const admin = (await staffLogin(BASE, '03005555555')).accessToken;
  const cust = await login('0301' + rand());
  await call('PUT', '/me/profile', cust.accessToken, { fullName: 'Late Test Customer' });

  // Shop in Shah Rukn-e-Alam Colony; the customer is 300 m away.
  const SHOP = { lat: 30.1840, lng: 71.4310 }, NEAR = { lat: 30.1867, lng: 71.4310 }, FAR = { lat: 30.2250, lng: 71.4310 }; // FAR ~4.5 km
  const shopPhone = '0303' + rand();
  const d = await call('POST', '/admin/stores', admin, { storeName: 'Late Opener Pharmacy', ownerName: 'Owner Late', ownerCnic: '3630212345679', licenseNo: 'DSL-LATE-1',
    address: 'Shah Rukn-e-Alam Colony, Multan', lat: SHOP.lat, lng: SHOP.lng, is24Hours: false, hasOwnRiders: false,
    ownerIsPharmacist: true, pharmacistRegNo: 'PPC-77001', ownerPhone: shopPhone });
  // Live servers give a new pharmacy 3 km (local test gives 15 km): test the live size.
  await call('PATCH', `/admin/stores/${d.storeId}`, admin, { serviceRadiusM: 3000 });
  const shop = await login(shopPhone);
  const inbox = () => call('GET', `/pharmacy/${d.storeId}/rx-requests`, shop.accessToken);

  console.log('--- 1. Shop is approved but still closed when the customer sends');
  const r1 = await sendList(cust.accessToken, NEAR);
  ok('customer sees "sent to nearby pharmacies" (another shop got it)', r1.status === 'broadcasted');
  ok('closed shop has nothing yet', !(await inbox()).some((x) => x.id === r1.id));
  const list = await call('GET', '/admin/cities/1/prescriptions', admin);
  ok('admin sees the prescription before any order', list.some((x) => x.id === r1.id && x.sent_to >= 1 && !x.order_number));
  const why = (await call('GET', `/admin/prescriptions/${r1.id}/reach`, admin)).stores.find((x) => x.id === d.storeId);
  ok('admin sees why this shop did not get it', !!why && !why.got && why.reason.startsWith('Dukaan band'), why?.reason);

  console.log('--- 2. Shop opens: the live prescription must appear');
  await call('PATCH', `/stores/${d.storeId}/open`, shop.accessToken, { isOpen: true });
  const got = await waitFor(async () => (await inbox()).find((x) => x.id === r1.id));
  ok('prescription appears after opening', !!got, got ? `${got.distance_m} m` : '');
  const after = (await call('GET', `/admin/prescriptions/${r1.id}/reach`, admin)).stores.find((x) => x.id === d.storeId);
  ok('admin now sees it reached the shop', !!after && after.got, after?.reason);
  if (got) ok('pharmacist can open it', !!(await call('GET', `/pharmacy/${d.storeId}/rx-requests/${r1.id}`, shop.accessToken)).id);

  console.log('--- 3. Customer 4.5 km away, shop delivers 3 km: admin widens the area');
  const r2 = await sendList(cust.accessToken, FAR);
  ok('far customer: other shop got it', r2.status === 'broadcasted');
  ok('far prescription not in this shop yet', !(await inbox()).some((x) => x.id === r2.id));
  const far = (await call('GET', `/admin/prescriptions/${r2.id}/reach`, admin)).stores.find((x) => x.id === d.storeId);
  ok('admin sees "too far" with the distance', !!far && far.reason.startsWith('Door hai'), far?.reason);
  await call('PATCH', `/admin/stores/${d.storeId}`, admin, { serviceRadiusM: 6000 });
  const got2 = await waitFor(async () => (await inbox()).find((x) => x.id === r2.id));
  ok('far prescription appears after the area is widened', !!got2);

  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
