// Every business sees only its own work, and the pharmacy bill adds up right. Uses the ready test accounts
// of packages/db/demo (DEMO_DATA=true) and their test password (TEST_APP_PASSWORD, 786786 on the test PC).
//  1. a food shop, plumber or pharmacy is refused the pages of another kind of business (server, not only menu)
//  2. one owner with a pharmacy and a food shop gets both, each with its own pages
//  3. pharmacy bill: a medicine changed to a substitute (from the catalog or typed), one not given, one removed:
//     only those lines change, the total is right, and a wrong catalog link or a missing price is refused
//  4. the same sums in packages/shared (what the partner panel shows)
// Usage: API running with DEMO_DATA=true and TEST_APP_PASSWORD set, psql access as in test/handover.js:
//   TEST_APP_PASSWORD=786786 node test/partner-modules.js
const shared = require('@sab/shared');
const BASE = process.env.API_URL ?? 'http://localhost:4000', B = BASE + '/v1';
const PASS = process.env.TEST_APP_PASSWORD || '786786';
let failures = 0;
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) failures++; };
async function call(method, path, token, body) {
  const isForm = body instanceof FormData;
  const r = await fetch(B + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  if (!r.ok) { const e = new Error(`${method} ${path} -> ${r.status} ${t.slice(0, 300)}`); e.status = r.status; e.body = j; throw e; }
  return j;
}
const status = async (fn) => { try { await fn(); return 200; } catch (e) { return e.status ?? -1; } };
const login = async (phone) => (await call('POST', '/auth/password/login', null, { phone, password: PASS, deviceId: 'partner-modules-test' })).accessToken;
const { execSync } = require('child_process');
// The "plumber" sub-type's id, read from the database (psql access as in test/handover.js).
const psqlCat = () => Number(execSync(`sudo -u postgres psql -d ${process.env.DB_NAME ?? 'sabkuch'} -qAtc "select id from categories where slug = 'plumber'"`).toString().trim());
const S = (n) => `aaaaaaaa-0000-0000-0000-0000000000${n}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

(async () => {
  console.log('--- 4. Bill sums (same code as the partner panel)');
  const bill = shared.rxBill([
    { action: 'confirmed', quantity: 2, unit_price: 42 },                       // Panadol 2 x 42
    { action: 'edited', quantity: 1, unit_price: 160 },                         // substitute
    { action: 'confirmed', quantity: 3, unit_price: 58, is_available: false },  // not given
    { action: 'rejected', quantity: 5, unit_price: 999 },                       // removed
  ]);
  ok('total counts only given lines (84 + 160)', bill.subtotal === 244, JSON.stringify(bill));
  ok('counts: 2 given, 1 not given, 1 removed', bill.given === 2 && bill.notGiven === 1 && bill.removed === 1);
  ok('Risek -> Omeprazole is another medicine (substitute)', shared.rxIsOtherMedicine(['Risek'], 'Omeprazole 20mg'));
  ok('Panadol -> Panadol Extra is the same brand', !shared.rxIsOtherMedicine(['Panadol 500mg'], 'Panadol Extra'));
  ok('half-typed name decides nothing', !shared.rxIsOtherMedicine(['Risek'], '2'));

  const pharmacy = await login('03000000013'), food = await login('03000000044'), plumber = await login('03000000031'),
        shop = await login('03000000043'), two = await login('03000000050');

  console.log('--- 1. Each business only its own kind of pages');
  ok('food shop: own orders open', (await status(() => call('GET', `/orders/store/${S(44)}`, food))) === 200);
  ok('food shop: pharmacy prescription inbox refused', (await status(() => call('GET', `/pharmacy/${S(44)}/rx-requests`, food))) === 403);
  ok('food shop: service jobs refused', (await status(() => call('GET', `/provider/${S(44)}/bookings/open`, food))) === 403);
  ok('food shop: another business\'s orders refused', (await status(() => call('GET', `/orders/store/${S(13)}`, food))) === 403);
  ok('plumber: own open jobs', (await status(() => call('GET', `/provider/${S(31)}/bookings/open`, plumber))) === 200);
  ok('plumber: shop orders page refused', (await status(() => call('GET', `/orders/store/${S(31)}`, plumber))) === 403);
  ok('plumber: prescriptions refused', (await status(() => call('GET', `/pharmacy/${S(31)}/rx-requests`, plumber))) === 403);
  ok('plumber: cannot add products', (await status(() => call('POST', `/stores/${S(31)}/products`, plumber, { name: 'Pipe', variants: [{ label: '1', unitType: 'piece', unitValue: 1, price: 10, stockQuantity: 1 }] }))) === 403);
  ok('pharmacy: own prescriptions', (await status(() => call('GET', `/pharmacy/${S(13)}/rx-requests`, pharmacy))) === 200);
  ok('pharmacy: service jobs refused', (await status(() => call('GET', `/provider/${S(13)}/bookings/open`, pharmacy))) === 403);
  ok('plastic shop: prescriptions refused', (await status(() => call('GET', `/pharmacy/${S(43)}/rx-requests`, shop))) === 403);
  const foodCat = (await call('GET', `/stores/${S(44)}/products`, null)).find((p) => p.category_id)?.category_id;
  const plasticCat = (await call('GET', `/stores/${S(43)}/products`, null)).find((p) => p.category_id)?.category_id;
  ok('plastic shop: item in a food category refused', (await status(() => call('POST', `/stores/${S(43)}/products`, shop, {
    name: 'Test item', categoryId: foodCat, variants: [{ label: '1 piece', unitType: 'piece', unitValue: 1, price: 50, stockQuantity: 5 }] }))) === 400, `cat ${foodCat}`);
  ok('plastic shop: item in its own category accepted', (await status(() => call('POST', `/stores/${S(43)}/products`, shop, {
    name: `Test jug ${Date.now()}`, categoryId: plasticCat, variants: [{ label: '1 piece', unitType: 'piece', unitValue: 1, price: 50, stockQuantity: 5 }] }))) === 200);

  console.log('--- 1b. A plumber job goes only to plumbers');
  const plumber2 = await login('03000000034'), electric2 = await login('03000000035');
  const plumbCat = psqlCat();
  const custB = await login('03000000006');
  const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const job = await call('POST', '/bookings', custB, { typeSlug: 'home-services', categoryId: plumbCat, addressText: 'House 6, Gulgasht, Multan',
    lat: 30.2045, lng: 71.4705, preferredDate: day, timeSlot: 'asap', description: 'Kitchen ka nalka tapak raha hai' });
  const sees = async (tok, n) => (await call('GET', `/provider/${S(n)}/bookings/open`, tok)).some((x) => x.id === job.id);
  ok('plumber 031 sees the plumbing job', await sees(plumber, 31));
  ok('plumber 034 sees it too', await sees(plumber2, 34));
  ok('electrician 035 does not see a plumbing job', !(await sees(electric2, 35)));

  console.log('--- 2. One owner, two businesses');
  const me = await call('GET', '/me', two);
  const kinds = (me.stores ?? []).map((s) => s.vertical_kind).sort();
  ok('owner 050 has a pharmacy and a food shop', kinds.join(',') === 'rx,shop', JSON.stringify(kinds));
  ok('050 pharmacy: prescriptions open', (await status(() => call('GET', `/pharmacy/${S(50)}/rx-requests`, two))) === 200);
  ok('050 food shop: orders open', (await status(() => call('GET', `/orders/store/${S(51)}`, two))) === 200);
  ok('050 food shop: prescriptions refused', (await status(() => call('GET', `/pharmacy/${S(51)}/rx-requests`, two))) === 403);

  console.log('--- 3. Pharmacy bill: change, substitute, not given, removed');
  const cust = await login('03000000005');
  const fd = new FormData();
  for (const [k, v] of Object.entries({ kind: 'prescription', lat: '30.2040', lng: '71.4705', addressText: 'House 5, Gulgasht, Multan' })) fd.append(k, v);
  fd.append('images', new Blob([PNG], { type: 'image/png' }), 'rx.png');
  const rx = await call('POST', '/prescriptions', cust, fd);
  await call('POST', `/pharmacy/${S(13)}/rx-requests/${rx.id}/accept`, pharmacy);
  const prods = await call('GET', `/stores/${S(13)}/products?q=`, null);
  const variantOf = (name) => { const p = prods.find((x) => x.name === name); return p && (p.variants?.[0]?.id ?? p.variants?.[0]?.variant_id); };
  const risek = variantOf('Risek 20mg'), omep = variantOf('Omeprazole 20mg'), panadol = variantOf('Panadol 500mg');
  ok('test pharmacy catalog has Risek, Omeprazole, Panadol', !!(risek && omep && panadol));
  const line = (o) => ({ ai_line_index: null, action: 'added', strength: null, quantity: 1, unit_label: 'strip', unit_price: 0, ...o });
  const quote = (lines) => call('POST', `/pharmacy/${S(13)}/rx-requests/${rx.id}/quotation`, pharmacy, { lines, deliveryMode: 'platform_rider' });
  const refused = async (label, lines, re) => {
    try { await quote(lines); ok(label, false, '(was accepted)'); } catch (e) { ok(label, e.status === 400 && re.test(JSON.stringify(e.body)), e.message.slice(0, 160)); }
  };
  await refused('substitute name typed over a catalog line (old link) refused',
    [line({ medicine_name: 'Nexum 40mg', variant_id: risek, quantity: 1, unit_price: 255 })], /NAME_NOT_CATALOG/);
  await refused('medicine given without a price refused', [line({ medicine_name: 'Brufen 400mg', quantity: 2, unit_price: 0 })], /price|قیمت/i);
  const q = await quote([
    line({ medicine_name: 'Panadol 500mg', variant_id: panadol, quantity: 2, unit_price: 42 }),                    // as asked
    line({ medicine_name: 'Omeprazole 20mg', variant_id: omep, quantity: 1, unit_price: 160, is_substitute: true, note: 'Risek کی جگہ' }), // from catalog
    line({ medicine_name: 'Nexum 40mg', quantity: 1, unit_price: 310, is_substitute: true, note: 'typed by hand' }), // typed, no catalog
    line({ medicine_name: 'Brufen 400mg', quantity: 3, unit_price: 0, is_available: false }),                     // not given, no price
    // "Hydryllin Syrup" was added and then removed ("نکال دیں"): the panel does not send it at all.
  ]);
  ok('bill accepted', !!q.quotationId);
  const view = await call('GET', `/prescriptions/${rx.id}`, cust);
  const qb = view.quotations.find((x) => x.id === q.quotationId);
  ok('customer total = 84 + 160 + 310 = 554', Number(qb.subtotal) === 554, String(qb.subtotal));
  const names = qb.items.map((i) => i.medicine_name);
  ok('substitutes are on the bill under their new names', names.includes('Omeprazole 20mg') && names.includes('Nexum 40mg'), names.join(', '));
  ok('removed medicine is not on the bill', !names.includes('Hydryllin Syrup'));
  const brufen = qb.items.find((i) => i.medicine_name === 'Brufen 400mg');
  ok('not-given medicine shown as not available', brufen && brufen.is_available === false);
  const pan = qb.items.find((i) => i.medicine_name === 'Panadol 500mg');
  ok('the other lines are unchanged (Panadol 2 x 42)', pan && pan.quantity === 2 && Number(pan.unit_price) === 42);
  ok('substitute carries its note and mark', qb.items.some((i) => i.medicine_name === 'Omeprazole 20mg' && i.is_substitute && /Risek/.test(i.note ?? '')));
  // The customer accepts: the order's total is the bill's total.
  const ord = await call('POST', `/quotations/${q.quotationId}/accept`, cust, { paymentMethod: 'COD' });
  const o = await call('GET', `/orders/${ord.orderId}`, pharmacy);
  ok('order items = given medicines only (3)', o.items.length === 3, o.items.map((i) => i.product_name).join(', '));
  ok('order subtotal = 554', Number(o.subtotal) === 554, String(o.subtotal));

  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
