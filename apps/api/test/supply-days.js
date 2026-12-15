// "Kitne din ki dawai": the customer picks with one tap how many days of medicine they want from a
// prescription (1, 3, 7 days, 1 or 2 months, any number of days, or the full course). The pharmacy sees the
// choice, and the server refuses a bill with more than that many days' worth of any medicine.
// Needs the API running with DEV_OTP_INBOX=true and DEMO_DATA=true. Usage: node test/supply-days.js
const { staffLogin } = require('./lib/staff');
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
async function login(phone) {
  await call('POST', '/auth/otp/request', null, { phone });
  const want = '+92' + phone.slice(1);
  const code = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop().code;
  return call('POST', '/auth/otp/verify', null, { phone, code });
}
const fails = async (label, fn, check = () => true) => {
  try { await fn(); ok(label, false, '(was accepted)'); } catch (e) { ok(label, e.status === 400 && check(e.body), e.message.slice(0, 200)); }
};
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
const AT = { lat: 30.1800 + Math.random() * 0.01, lng: 71.4700 };
// A tiny PNG: the photo is only stored (no AI key here), the pharmacist reads it "by eye".
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const sendRx = (token, supplyDays) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ kind: 'prescription', lat: String(AT.lat), lng: String(AT.lng), addressText: 'House 9, Gulgasht, Multan' })) fd.append(k, v);
  if (supplyDays !== undefined) fd.append('supplyDays', String(supplyDays));
  fd.append('images', new Blob([PNG], { type: 'image/png' }), 'rx.png');
  return call('POST', '/prescriptions', token, fd);
};
const added = (name, qty, unit, price, extra = {}) => ({ ai_line_index: null, action: 'added', medicine_name: name, quantity: qty, unit_label: unit, unit_price: price, ...extra });

(async () => {
  const admin = (await staffLogin(BASE, '03005555555')).accessToken;
  const shopPhone = '0303' + rand();
  const st = await call('POST', '/admin/stores', admin, { storeName: `Days Test Pharmacy ${rand()}`, ownerName: 'Owner', ownerCnic: '3630212345671', licenseNo: 'DSL-D-1',
    address: 'Gulgasht, Multan', lat: AT.lat + 0.002, lng: AT.lng, is24Hours: false, hasOwnRiders: false, ownerIsPharmacist: true, pharmacistRegNo: 'PPC-55555', ownerPhone: shopPhone });
  await call('PATCH', `/admin/stores/${st.storeId}`, admin, { serviceRadiusM: 3000 });
  const shop = (await login(shopPhone)).accessToken;
  await call('PATCH', `/stores/${st.storeId}/open`, shop, { isOpen: true });
  const cust = await login('0301' + rand());
  await call('PUT', '/me/profile', cust.accessToken, { fullName: 'Days Customer' });
  const quote = (id, lines) => call('POST', `/pharmacy/${st.storeId}/rx-requests/${id}/quotation`, shop, { lines, deliveryMode: 'platform_rider' });

  console.log('--- 1. Customer picks "3 din" under the prescription photo');
  await fails('0 days refused', () => sendRx(cust.accessToken, 0));
  await fails('366 days refused', () => sendRx(cust.accessToken, 366));
  const r = await sendRx(cust.accessToken, 3);
  ok('request keeps 3 days', r.supply_days === 3, JSON.stringify(r));
  const full = await sendRx(cust.accessToken, 'full');
  ok('"full" = full course (no limit)', full.supply_days === null);
  const none = await sendRx(cust.accessToken);
  ok('no choice = full course (old apps keep working)', none.supply_days === null);

  console.log('--- 2. Pharmacy sees the choice');
  const inbox = await call('GET', `/pharmacy/${st.storeId}/rx-requests`, shop);
  ok('inbox row shows 3 days', inbox.find((x) => x.id === r.id)?.supply_days === 3);
  await call('POST', `/pharmacy/${st.storeId}/rx-requests/${r.id}/accept`, shop);
  const v = await call('GET', `/pharmacy/${st.storeId}/rx-requests/${r.id}`, shop);
  ok('detail shows 3 days', v.supply_days === 3);

  console.log('--- 3. The cap: 3 days x 2 a day = 6 goli; strip of 10 -> 1 strip');
  await fails('dose missing refused', () => quote(r.id, [added('Augmentin 625mg', 1, 'strip of 6', 400)]),
    (b) => b.code === 'SUPPLY_LIMIT' && b.lines[0].reason === 'dose_missing');
  await fails('2 strips of 10 for 3 days refused', () => quote(r.id, [added('Augmentin 625mg', 2, 'strip of 10', 400, { per_day: 2, per_unit: 10 })]),
    (b) => b.code === 'SUPPLY_LIMIT' && b.lines[0].max === 1 && /3 din ki dawai/.test(b.message));
  await fails('7 goli for 3 days at 2 a day refused', () => quote(r.id, [added('Panadol 500mg', 7, 'goli', 3, { per_day: 2, per_unit: 1 })]),
    (b) => b.lines[0].max === 6);
  const q1 = await quote(r.id, [
    added('Augmentin 625mg', 1, 'strip of 10', 400, { per_day: 2, per_unit: 10 }),
    added('Panadol 500mg', 6, 'goli', 3, { per_day: 2, per_unit: 1 }),
    added('Brufen syrup', 1, 'bottle', 120, { per_day: 3, per_unit: 24 }),
    added('Out of stock cream', 5, 'tube', 90, { is_available: false }),   // not billed, so no dose needed
  ]);
  ok('bill inside the limit accepted', !!q1.quotationId);

  console.log('--- 4. Customer sees the days on the bill; a raised quantity goes to the pharmacy as an update');
  const cv = await call('GET', `/prescriptions/${r.id}`, cust.accessToken);
  ok('customer view shows 3 days', cv.supply_days === 3);
  const bill = cv.quotations.find((x) => x.id === q1.quotationId);
  ok('bill carries 3 days', bill?.supply_days === 3);
  const pan = bill.items.find((i) => i.medicine_name.startsWith('Panadol'));
  ok('line keeps the working (2 a day, 1 per unit, max 6)', Number(pan.per_day) === 2 && pan.per_unit === 1 && pan.max_quantity === 6, JSON.stringify(pan));
  // The customer may raise a quantity; the pharmacy sees the order as "updated", with the days limit flagged.
  const ord = await call('POST', `/quotations/${q1.quotationId}/accept`, cust.accessToken, { paymentMethod: 'COD', items: [{ id: pan.id, quantity: 7 }] });
  const o = await call('GET', `/orders/${ord.orderId}`, shop);
  ok('pharmacy order page shows 3 days', o.rx?.supply_days === 3);
  const op = o.items.find((i) => i.product_name.startsWith('Panadol'));
  ok('raised line reaches the pharmacy flagged (7, bill 6, days max 6)', o.customer_changed === true && op.quantity === 7 && op.quoted_quantity === 6 && op.supply_max === 6, JSON.stringify(op));

  console.log('--- 5. A changed bill on the order cannot add days either');
  const lines = o.items.map((i) => ({ name: i.product_name, label: i.variant_label, quantity: i.quantity, unitPrice: Number(i.unit_price) }));
  await fails('change with more Panadol refused', () => call('POST', `/orders/${ord.orderId}/changes`, shop, {
    lines: lines.map((l) => (l.name.startsWith('Panadol') ? { ...l, quantity: l.quantity + 4 } : l)) }), (b) => /3 din ki dawai/.test(b.message));
  const ch = await call('POST', `/orders/${ord.orderId}/changes`, shop, {
    lines: lines.map((l) => (l.name.startsWith('Panadol') ? { ...l, quantity: 4, note: 'Sirf 4 goli hain' } : l)) });
  ok('change with less allowed', !!ch.changeId);

  console.log('--- 6. Full course: no dose needed, no cap (as before)');
  await call('POST', `/pharmacy/${st.storeId}/rx-requests/${full.id}/accept`, shop);
  const q2 = await quote(full.id, [added('Augmentin 625mg', 5, 'strip of 10', 400)]);
  ok('full-course bill with any quantity accepted', !!q2.quotationId);

  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
