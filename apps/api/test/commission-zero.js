// Launch with no commission (Dec 18): one "all businesses" rule at 0% in Admin > Commission, and a later rate
// planned with a start date. Checks that 0% wins over every other rule, that an order then has no commission,
// that the shop's share is the whole bill, that the rider fee and delivery fee are as before, and that the shop
// sees its rate now and the coming one.
// Needs the API running with DEV_OTP_INBOX=true and DEMO_DATA=true (local-test setup) and DATABASE_URL in the env.
const { staffLogin } = require('./lib/staff');
const { io } = require('socket.io-client');
const { Client } = require('pg');
const BASE = process.env.API_URL ?? 'http://localhost:4000', B = BASE + '/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) failures++; };
async function raw(method, path, token, body) {
  const r = await fetch(B + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined });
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
const G = 'aaaaaaaa-0000-0000-0000-000000000002';           // Usman Karyana (grocery, demo)
const PH = 'aaaaaaaa-0000-0000-0000-000000000001';          // Gulgasht Pharmacy (demo)
const RIDER = 'bbbbbbbb-0000-0000-0000-000000000021';
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

(async () => {
  const admin = (await staffLogin(BASE, '03005555555')).accessToken;
  const pg = new Client({ connectionString: process.env.DATABASE_URL });
  await pg.connect();
  const made = [];

  console.log('--- 1. One rule for all businesses');
  // A shop with its own higher rule and its own % on the business: the "all" rule must still win.
  made.push((await call('POST', '/admin/commission/plans', admin, { scope: 'store', storeId: G, commissionType: 'percent', rate: 12, minAmount: 20, note: 'test: own rule' })).id);
  const before = await call('GET', `/admin/commission/preview?storeId=${G}&amount=1000`, admin);
  ok('before: the shop\'s own 12% rule applies', before.commission === 120, JSON.stringify(before.rule));
  const zero = await call('POST', '/admin/commission/plans', admin, { scope: 'all', commissionType: 'percent', rate: 0, note: 'test: launch 0%' });
  made.push(zero.id);
  const bad = await raw('POST', '/admin/commission/plans', admin, { scope: 'all', commissionType: 'percent', rate: -1 });
  ok('a negative rate is refused', bad.status === 400);
  const stores = (await pg.query(`SELECT id FROM stores`)).rows.map((r) => r.id);
  let allZero = true, sample = '';
  for (const id of stores) {
    const p = await call('GET', `/admin/commission/preview?storeId=${id}&amount=1234.5`, admin);
    if (p.commission !== 0 || p.businessGets !== 1234.5 || !String(p.rule?.source).startsWith('plan:all')) { allZero = false; sample = JSON.stringify(p); }
  }
  ok(`0% for all: every business (${stores.length}) pays nothing and gets the whole bill`, allZero, sample);
  const ov = await call('GET', '/admin/commission', admin);
  ok('the rule shows in the list as active for all businesses', ov.plans.some((p) => p.id === zero.id && p.scope === 'all' && p.state === 'active'));

  console.log('--- 2. A later rate, planned now');
  const later = await call('POST', '/admin/commission/plans', admin, { scope: 'all', commissionType: 'percent', rate: 5, validFrom: day(10), note: 'test: 5% later' });
  made.push(later.id);
  const pv = await call('GET', `/admin/commission/preview?storeId=${PH}&amount=1000`, admin);
  ok('now still 0%, and the preview shows 5% from the start date', pv.commission === 0 && pv.next?.rule?.rate === 5 && pv.next?.commission === 50
    && pv.next?.from === new Date(`${day(10)}T00:00:00+05:00`).toISOString(),
    JSON.stringify(pv.next));
  const pharm = await login('03002222222');
  const acc = await call('GET', `/stores/${PH}/account`, pharm);
  ok('the pharmacy sees its rate now (0%) and the coming one (5%)', acc.commission?.now?.rate === 0 && acc.commission?.next?.rate === 5, JSON.stringify(acc.commission));
  ok('the shop does not see which internal rule it is', !JSON.stringify(acc.commission).includes('plan:'));

  console.log('--- 3. An order at 0%: shop gets the whole bill, rider and delivery as before');
  await pg.query(`UPDATE riders SET is_online = FALSE WHERE id <> $1`, [RIDER]);
  await pg.query(`UPDATE riders SET is_busy = FALSE, cash_in_hand = 0 WHERE id = $1`, [RIDER]);
  const cust = await login('0315' + rand());
  await call('PUT', '/me/profile', cust, { fullName: 'Test Customer', address: { addressLine: 'House 5, Street 2, Bosan Road, Multan', lat: 30.199, lng: 71.47 } });
  const grocer = await login('03004444444');
  const rider = await login('03000000021');
  const ev = [];
  const rs = io(BASE + '/rt', { auth: { token: rider } }); rs.onAny((e, p) => ev.push([e, p]));
  await sleep(700);
  const prods = await call('GET', `/stores/${G}/products?q=atta`);
  await call('PUT', `/carts/${G}/items`, cust, { variantId: prods[0].variants[0].id, quantity: 3 });
  const order = await call('POST', '/orders/checkout', cust, { storeId: G, addressText: 'House 5, Street 2, Bosan Road', lat: 30.199, lng: 71.47, paymentMethod: 'COD' });
  const o = (await pg.query(`SELECT * FROM orders WHERE id = $1`, [order.id])).rows[0];
  ok('order froze 0% from the "all" rule', Number(o.commission_rate) === 0 && Number(o.commission_amount) === 0 && String(o.commission_source).startsWith('plan:all'),
    `${o.commission_rate}% = Rs ${o.commission_amount} of ${o.commission_base} (${o.commission_source})`);
  const expectRider = Math.round(Number(o.delivery_fee) * 80) / 100;
  ok('delivery fee and rider share unchanged', Number(o.delivery_fee) > 0 && Number(o.rider_fee) === expectRider && Number(o.total_amount) === Number(o.subtotal) + Number(o.delivery_fee),
    `delivery Rs ${o.delivery_fee}, rider Rs ${o.rider_fee}`);
  await call('POST', '/rider/online', rider, { online: true });
  await call('POST', '/rider/location', rider, { points: [{ lat: 30.2, lng: 71.47 }] });
  await call('POST', `/orders/${order.id}/accept`, grocer);
  await call('POST', `/orders/${order.id}/ready`, grocer);
  let offer = null;
  for (let i = 0; i < 40 && !offer; i++) { offer = ev.find((e) => e[0] === 'dispatch.offer' && e[1].orderId === order.id); await sleep(250); }
  if (!offer) throw new Error('no offer: is another rider online nearby?');
  await call('POST', `/rider/offers/${offer[1].offerId}/respond`, rider, { accept: true });
  await call('POST', `/rider/orders/${order.id}/picked-up`, rider);
  const otp = (await call('GET', '/orders/mine', cust)).find((x) => x.id === order.id).delivery_otp;
  await call('POST', `/rider/orders/${order.id}/deliver`, rider, { otp });
  rs.close();
  const e = (await pg.query(
    `SELECT w.owner_type, w.system_code, e.entry_type, e.amount::float AS amount FROM ledger_entries e JOIN ledger_journals j ON j.id = e.journal_id
     JOIN wallets w ON w.id = e.wallet_id WHERE j.order_id = $1 AND j.journal_type = 'order_settlement'`, [order.id])).rows;
  const get = (f) => e.filter(f).reduce((s, x) => s + x.amount, 0);
  const S = Number(o.subtotal), D = Number(o.delivery_fee), F = Number(o.rider_fee);
  ok('ledger: shop credited the whole bill', get((x) => x.owner_type === 'store') === S, `shop +${get((x) => x.owner_type === 'store')} of bill ${S}`);
  ok('ledger: company keeps only delivery minus rider share', Math.abs(get((x) => x.system_code === 'platform_revenue') - (D - F)) < 0.001, `company +${get((x) => x.system_code === 'platform_revenue')}`);
  ok('ledger: rider holds the cash and earns its share', get((x) => x.owner_type === 'rider' && x.entry_type === 'rider_earning') === F);
  ok('ledger balances to zero', Math.abs(e.reduce((s, x) => s + x.amount, 0)) < 0.001);
  const sl = await call('GET', `/stores/${G}/ledger`, grocer);
  const so = sl.orders.find((x) => x.order_number === order.order_number);
  ok('shop account: commission 0, share = whole bill', !!so && so.commission === 0 && so.your_share === so.bill, so ? `bill ${so.bill}, share ${so.your_share}` : '');

  console.log('--- 4. Ending the 0% rule brings back the normal rules');
  await call('PATCH', `/admin/commission/plans/${zero.id}`, admin, { action: 'end_now' });
  const after = await call('GET', `/admin/commission/preview?storeId=${G}&amount=1000`, admin);
  ok('after ending: the shop\'s own 12% rule applies again', after.commission === 120 && String(after.rule?.source).startsWith('plan:store'), JSON.stringify(after.rule));

  for (const id of made) await raw('PATCH', `/admin/commission/plans/${id}`, admin, { action: 'switch_off' });
  await pg.end();
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
