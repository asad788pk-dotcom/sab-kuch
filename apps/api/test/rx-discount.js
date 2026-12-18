// Pharmacy discount on the medicine bill (Dec 18): the bill shows the full medicine rate, then the pharmacy's
// discount as its own line, then delivery, then the total. The admin sets a minimum percent a pharmacy agreed to;
// the pharmacy's bill starts there and may go higher, never lower. The discount follows quantity changes, and
// commission and the ledger use the medicines after discount. Rider share and delivery fee stay as before.
// Needs the API running with DEV_OTP_INBOX=true and DEMO_DATA=true (local-test setup) and DATABASE_URL in the env.
const { staffLogin } = require('./lib/staff');
const { io } = require('socket.io-client');
const { Client } = require('pg');
const BASE = process.env.API_URL ?? 'http://localhost:4000', B = BASE + '/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) failures++; };
async function raw(method, path, token, body) {
  const isForm = body instanceof FormData;
  const r = await fetch(B + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j };
}
async function call(method, path, token, body) {
  const r = await raw(method, path, token, body);
  if (r.status >= 400) throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
async function login(phone) {
  await sleep(1100);
  await call('POST', '/auth/otp/request', null, { phone });
  const want = '+92' + phone.slice(1);
  const code = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop()?.code ?? (process.env.TEST_LOGIN_CODE || '123456');
  return (await call('POST', '/auth/otp/verify', null, { phone, code })).accessToken;
}
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
const PH = 'aaaaaaaa-0000-0000-0000-000000000001';          // Gulgasht Pharmacy (demo)
const G = 'aaaaaaaa-0000-0000-0000-000000000002';           // Usman Karyana (grocery, demo)
const RIDER = 'bbbbbbbb-0000-0000-0000-000000000021';
const AT = { lat: 30.2171, lng: 71.4831 };
const line = (i, name, qty, price) => ({ ai_line_index: i, action: 'confirmed', medicine_name: name, quantity: qty, unit_label: 'strip', unit_price: price });
// Risek 2 x 260 + Augmentin 1 x 380 + Panadol 1 x 100 = Rs 1,000 at full rate.
const ITEMS = [{ name: 'Risek 20mg', quantity: 2, unit: 'strip' }, { name: 'Augmentin 625mg', quantity: 1, unit: 'strip' }, { name: 'Panadol 500mg', quantity: 1, unit: 'strip' }];
const LINES = [line(0, 'Risek 20mg', 2, 260), line(1, 'Augmentin 625mg', 1, 380), line(2, 'Panadol 500mg', 1, 100)];

async function newRequest(cust, pharm) {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ kind: 'medicine_list', lat: String(AT.lat), lng: String(AT.lng), addressText: 'House 9, Gulgasht Colony, Multan',
    items: JSON.stringify(ITEMS) })) fd.append(k, v);
  const rx = await call('POST', '/prescriptions', cust, fd);
  await call('POST', `/pharmacy/${PH}/rx-requests/${rx.id}/accept`, pharm);
  return rx.id;
}
async function bill(cust, pharm, extra) {
  const id = await newRequest(cust, pharm);
  const qr = await call('POST', `/pharmacy/${PH}/rx-requests/${id}/quotation`, pharm, { lines: LINES, deliveryMode: 'platform_rider', ...extra });
  const view = await call('GET', `/prescriptions/${id}`, cust);
  return { requestId: id, quotationId: qr.quotationId, total: qr.total, q: view.quotations.find((x) => x.id === qr.quotationId) };
}

(async () => {
  const admin = (await staffLogin(BASE, '03005555555')).accessToken;
  const pg = new Client({ connectionString: process.env.DATABASE_URL });
  await pg.connect();
  const was = (await pg.query(`SELECT rx_discount_pct FROM stores WHERE id = $1`, [PH])).rows[0].rx_discount_pct;
  const pharm = await login('03002222222');
  await call('PATCH', `/stores/${PH}/open`, pharm, { isOpen: true });
  const cust = await login('0316' + rand());
  await call('PUT', '/me/profile', cust, { fullName: 'Discount Customer' });

  console.log('--- 1. Admin sets the agreed minimum discount on a pharmacy');
  const set = await call('PATCH', `/admin/businesses/${PH}/rx-discount`, admin, { rxDiscountPct: 5 });
  ok('pharmacy minimum discount saved (5%)', set.rx_discount_pct === 5, JSON.stringify(set));
  const notRx = await raw('PATCH', `/admin/businesses/${G}/rx-discount`, admin, { rxDiscountPct: 5 });
  ok('a grocery shop cannot get a medicine discount', notRx.status === 400);
  const tooMuch = await raw('PATCH', `/admin/businesses/${PH}/rx-discount`, admin, { rxDiscountPct: 60 });
  ok('more than 50% is refused', tooMuch.status === 400);
  const pharmNo = await raw('PATCH', `/admin/businesses/${PH}/rx-discount`, pharm, { rxDiscountPct: 0 });
  ok('the pharmacy cannot change its own agreed minimum', pharmNo.status === 403 || pharmNo.status === 401, String(pharmNo.status));
  const list = await call('GET', `/admin/businesses?type=pharmacy`, admin);
  ok('the business list shows the discount', list.find((b) => b.id === PH)?.rx_discount_pct === 5);

  console.log('--- 2. The pharmacist\'s bill form');
  const rid = await newRequest(cust, pharm);
  const view = await call('GET', `/pharmacy/${PH}/rx-requests/${rid}`, pharm);
  ok('form starts at the agreed 5% and knows the customer\'s delivery fee', view.discount?.min_pct === 5 && view.discount?.delivery_fee > 0, JSON.stringify(view.discount));
  ok('the form does not show the customer\'s location', view.lat === undefined && view.lng === undefined);
  const low = await raw('POST', `/pharmacy/${PH}/rx-requests/${rid}/quotation`, pharm, { lines: LINES, deliveryMode: 'platform_rider', discountPct: 3 });
  ok('a discount below the agreed minimum is refused', low.status === 400 && low.body?.code === 'DISCOUNT_BELOW_AGREED', JSON.stringify(low.body));
  const def = await call('POST', `/pharmacy/${PH}/rx-requests/${rid}/quotation`, pharm, { lines: LINES, deliveryMode: 'platform_rider' });
  const cv = (await call('GET', `/prescriptions/${rid}`, cust)).quotations.find((x) => x.id === def.quotationId);
  const fee = Number(cv.delivery_fee);
  ok('no percent sent: the agreed 5% is used (Rs 50 off Rs 1,000)', Number(cv.discount_pct) === 5 && Number(cv.discount_amount) === 50, `${cv.discount_pct}% Rs ${cv.discount_amount}`);
  ok('total = medicines - discount + delivery', Number(cv.total_amount) === 1000 - 50 + fee && def.total === 1000 - 50 + fee, `total ${cv.total_amount}, delivery ${fee}`);
  ok('the customer still sees the full medicine rate', Number(cv.subtotal) === 1000);

  console.log('--- 3. A pharmacy gives more than the minimum; the customer orders the bill as it is');
  const b1 = await bill(cust, pharm, { discountPct: 12.5 });
  ok('12.5% of Rs 1,000 = Rs 125 off', Number(b1.q.discount_amount) === 125 && Number(b1.q.total_amount) === 1000 - 125 + fee, JSON.stringify({ d: b1.q.discount_amount, t: b1.q.total_amount }));
  const o1 = await call('POST', `/quotations/${b1.quotationId}/accept`, cust, { paymentMethod: 'COD' });
  const r1 = (await pg.query(`SELECT * FROM orders WHERE id = $1`, [o1.orderId])).rows[0];
  ok('order keeps the discount line', Number(r1.discount_amount) === 125 && Number(r1.discount_pct) === 12.5 && Number(r1.subtotal) === 1000);
  ok('order total = 1000 - 125 + delivery', Number(r1.total_amount) === 875 + Number(r1.delivery_fee), `total ${r1.total_amount}`);
  ok('commission is on the medicines after discount (Rs 875)', Number(r1.commission_base) === 875, `base ${r1.commission_base}`);
  ok('delivery fee and rider share as before', Number(r1.delivery_fee) === fee && Number(r1.rider_fee) === Math.round(fee * 80) / 100, `delivery ${r1.delivery_fee}, rider ${r1.rider_fee}`);
  const co = await call('GET', `/orders/${o1.orderId}`, cust);
  ok('the customer\'s order shows the discount', Number(co.discount_amount) === 125);

  console.log('--- 4. Deliver it: the pharmacy\'s share is the medicines after discount');
  await pg.query(`UPDATE riders SET is_online = FALSE WHERE id <> $1`, [RIDER]);
  await pg.query(`UPDATE riders SET is_busy = FALSE, cash_in_hand = 0 WHERE id = $1`, [RIDER]);
  const rider = await login('03000000021');
  const ev = [];
  const rs = io(BASE + '/rt', { auth: { token: rider } }); rs.onAny((e, p) => ev.push([e, p]));
  await sleep(700);
  await call('POST', '/rider/online', rider, { online: true });
  await call('POST', '/rider/location', rider, { points: [{ lat: AT.lat, lng: AT.lng }] });
  const st = (await pg.query(`SELECT status FROM orders WHERE id = $1`, [o1.orderId])).rows[0].status;
  if (st === 'placed') await call('POST', `/orders/${o1.orderId}/accept`, pharm);
  await call('POST', `/orders/${o1.orderId}/ready`, pharm);
  let offer = null;
  for (let i = 0; i < 40 && !offer; i++) { offer = ev.find((e) => e[0] === 'dispatch.offer' && e[1].orderId === o1.orderId); await sleep(250); }
  if (!offer) throw new Error('no offer: is another rider online nearby?');
  await call('POST', `/rider/offers/${offer[1].offerId}/respond`, rider, { accept: true });
  await call('POST', `/rider/orders/${o1.orderId}/picked-up`, rider);
  const otp = (await call('GET', '/orders/mine', cust)).find((x) => x.id === o1.orderId).delivery_otp;
  await call('POST', `/rider/orders/${o1.orderId}/deliver`, rider, { otp });
  rs.close();
  const e = (await pg.query(
    `SELECT w.owner_type, w.system_code, e.entry_type, e.amount::float AS amount FROM ledger_entries e JOIN ledger_journals j ON j.id = e.journal_id
     JOIN wallets w ON w.id = e.wallet_id WHERE j.order_id = $1 AND j.journal_type = 'order_settlement'`, [o1.orderId])).rows;
  const get = (f) => e.filter(f).reduce((s, x) => s + x.amount, 0);
  const shop = get((x) => x.owner_type === 'store');
  ok('ledger: pharmacy gets medicines after discount minus commission', Math.abs(shop - (875 - Number(r1.commission_amount))) < 0.001, `shop +${shop}, commission ${r1.commission_amount}`);
  ok('ledger: rider earns its share of delivery', Math.abs(get((x) => x.owner_type === 'rider' && x.entry_type === 'rider_earning') - Number(r1.rider_fee)) < 0.001);
  ok('ledger balances to zero', Math.abs(e.reduce((s, x) => s + x.amount, 0)) < 0.001);

  console.log('--- 5. The customer changes quantities: the same percent follows');
  const b2 = await bill(cust, pharm, { discountPct: 10 });
  const rId = b2.q.items.find((i) => /risek/i.test(i.medicine_name)).id;
  const o2 = await call('POST', `/quotations/${b2.quotationId}/accept`, cust, { paymentMethod: 'COD', items: [{ id: rId, quantity: 1 }] });
  const r2 = (await pg.query(`SELECT * FROM orders WHERE id = $1`, [o2.orderId])).rows[0];
  ok('Risek 2 -> 1: medicines Rs 740, 10% = Rs 74 off', Number(r2.subtotal) === 740 && Number(r2.discount_amount) === 74
    && Number(r2.total_amount) === 740 - 74 + Number(r2.delivery_fee), `sub ${r2.subtotal} disc ${r2.discount_amount} total ${r2.total_amount}`);
  await call('POST', `/orders/${o2.orderId}/reject`, pharm, { reason: 'test' }).catch(() => {});

  console.log('--- 6. Raised but short: the pharmacy sends the bill quantity, the discount follows');
  const b3 = await bill(cust, pharm, { discountPct: 10 });
  const r3Id = b3.q.items.find((i) => /risek/i.test(i.medicine_name)).id;
  const o3 = await call('POST', `/quotations/${b3.quotationId}/accept`, cust, { paymentMethod: 'COD', items: [{ id: r3Id, quantity: 4 }] });
  const before3 = await call('GET', `/orders/${o3.orderId}`, pharm);
  ok('raised: Risek 4 -> medicines Rs 1,520, Rs 152 off', Number(before3.subtotal) === 1520 && Number(before3.discount_amount) === 152);
  const ri = before3.items.find((i) => /risek/i.test(i.product_name));
  await call('POST', `/orders/${o3.orderId}/accept`, pharm, { trims: [{ itemId: ri.id, quantity: 2 }] });
  const after3 = (await pg.query(`SELECT * FROM orders WHERE id = $1`, [o3.orderId])).rows[0];
  ok('sent 2: medicines Rs 1,000, Rs 100 off, total follows', Number(after3.subtotal) === 1000 && Number(after3.discount_amount) === 100
    && Number(after3.total_amount) === 900 + Number(after3.delivery_fee) && Number(after3.commission_base) === 900,
    `sub ${after3.subtotal} disc ${after3.discount_amount} total ${after3.total_amount} base ${after3.commission_base}`);
  await pg.query(`UPDATE orders SET status = 'cancelled' WHERE id = $1 AND status NOT IN ('delivered','cancelled')`, [o3.orderId]);

  console.log('--- 7. No agreed discount: bills are as before');
  await call('PATCH', `/admin/businesses/${PH}/rx-discount`, admin, { rxDiscountPct: 0 });
  const b4 = await bill(cust, pharm, {});
  ok('0%: no discount line, total = medicines + delivery', Number(b4.q.discount_amount) === 0 && Number(b4.q.total_amount) === 1000 + fee);

  await pg.query(`UPDATE stores SET rx_discount_pct = $2 WHERE id = $1`, [PH, was]);
  await pg.end();
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
