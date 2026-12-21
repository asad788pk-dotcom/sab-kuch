// Rider money (Dec 21): credit (udhaar) or advance (peshgi) balance, chosen per rider by the office.
// Checks: the company's accounts show in the rider app; an advance rider below his minimum gets no order;
// top-up by receipt (TID once only, photo needed), office approves / turns down; an advance order tells the rider
// what to pay the shop, the company's part comes off his balance, the shop is paid in cash (nothing to pay out),
// no cash limit is used, and the advance balance is not paid out weekly. Switching back to credit works.
// Needs the API running with DEV_OTP_INBOX=true and DEMO_DATA=true (local-test setup) and DATABASE_URL in the env.
const { staffLogin } = require('./lib/staff');
const { io } = require('socket.io-client');
const { Client } = require('pg');
const BASE = process.env.API_URL ?? 'http://localhost:4000', B = BASE + '/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) failures++; };
async function raw(method, path, token, body) {
  const form = body instanceof FormData;
  const r = await fetch(B + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body && !form ? { 'content-type': 'application/json' } : {}) },
    body: body ? (form ? body : JSON.stringify(body)) : undefined });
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
// The smallest real JPEG (1x1): the server checks the file really is a picture.
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
function topup(amount, method, ref, photo = true) {
  const f = new FormData();
  f.append('amount', String(amount)); f.append('method', method);
  if (ref) f.append('referenceNo', ref);
  f.append('sentFrom', '0300 1234567');
  if (photo) f.append('receipt', new Blob([JPEG], { type: 'image/jpeg' }), 'receipt.jpg');
  return f;
}
const G = 'aaaaaaaa-0000-0000-0000-000000000002';           // Usman Karyana (grocery, demo)
const RIDER = 'bbbbbbbb-0000-0000-0000-000000000021';

(async () => {
  const admin = (await staffLogin(BASE, '03005555555')).accessToken;
  const pg = new Client({ connectionString: process.env.DATABASE_URL });
  await pg.connect();
  const rider = await login('03000000021');
  const plans = [];

  console.log('--- 1. Company accounts and the rider\'s money page');
  const bad = await raw('PUT', '/admin/rider-money/settings', admin, { accounts: [{ method: 'easypaisa', title: 'X', number: '1' }] });
  ok('a too-short account is refused', bad.status === 400);
  await call('PUT', '/admin/rider-money/settings', admin, { accounts: [
    { method: 'easypaisa', title: 'SAB KUCH Test', number: '03001112223' },
    { method: 'bank', title: 'SAB KUCH Test', number: 'PK00TEST0000000000000000', bank: 'Test Bank' },
  ] });
  let m = await call('GET', '/rider/money', rider);
  ok('rider sees the company accounts', m.accounts.length === 2 && m.accounts[0].number === '03001112223');
  ok('new rider starts on credit (udhaar)', m.mode === 'credit');

  console.log('--- 2. Admin switches the rider to advance; below the minimum no orders');
  await pg.query(`UPDATE riders SET is_online = FALSE WHERE id <> $1`, [RIDER]);
  await pg.query(`UPDATE riders SET is_busy = FALSE, cash_in_hand = 0 WHERE id = $1`, [RIDER]);
  const rcust = await raw('PATCH', `/admin/riders/${RIDER}/money`, admin, { mode: 'cash' });
  ok('a wrong mode is refused', rcust.status === 400);
  const sw = await call('PATCH', `/admin/riders/${RIDER}/money`, admin, { mode: 'advance', minBalance: 500 });
  ok('admin set advance with minimum Rs 500', sw.money_mode === 'advance' && sw.min_balance === 500);
  // Start below the minimum: make the balance exactly 100 with an adjustment journal.
  const w0 = (await pg.query(`SELECT COALESCE(balance, 0)::float AS b FROM wallets WHERE owner_type = 'rider' AND owner_id = $1`, [RIDER])).rows[0]?.b ?? 0;
  if (w0 !== 100) {
    const rw = (await pg.query(`INSERT INTO wallets (owner_type, owner_id) VALUES ('rider', $1) ON CONFLICT (owner_type, owner_id) DO UPDATE SET owner_type = EXCLUDED.owner_type RETURNING id`, [RIDER])).rows[0].id;
    const bank = (await pg.query(`SELECT id FROM wallets WHERE system_code = 'platform_bank'`)).rows[0].id;
    const j = (await pg.query(`INSERT INTO ledger_journals (journal_type, idempotency_key, description) VALUES ('adjustment', $1, 'test: start at 100') RETURNING id`, ['test-rm-' + Date.now()])).rows[0].id;
    await pg.query(`INSERT INTO ledger_entries (journal_id, wallet_id, amount, entry_type) VALUES ($1,$2,$3,'adjustment'), ($1,$4,$5,'adjustment')`, [j, rw, 100 - w0, bank, w0 - 100]);
  }
  m = await call('GET', '/rider/money', rider);
  ok('rider sees advance, balance 100, cannot take orders, needs Rs 400', m.mode === 'advance' && m.balance === 100 && !m.canTakeOrders && m.needToAdd === 400, JSON.stringify({ b: m.balance, c: m.canTakeOrders, n: m.needToAdd }));

  // A commission so the company's part is clear: 10% on this shop.
  plans.push((await call('POST', '/admin/commission/plans', admin, { scope: 'store', storeId: G, commissionType: 'percent', rate: 10, note: 'test: rider money' })).id);
  const cust = await login('0315' + rand());
  await call('PUT', '/me/profile', cust, { fullName: 'Test Customer', address: { addressLine: 'House 5, Street 2, Bosan Road, Multan', lat: 30.199, lng: 71.47 } });
  const grocer = await login('03004444444');
  const ev = [];
  const rs = io(BASE + '/rt', { auth: { token: rider } }); rs.onAny((e, p) => ev.push([e, p]));
  await sleep(700);
  await call('POST', '/rider/online', rider, { online: true });
  await call('POST', '/rider/location', rider, { points: [{ lat: 30.2, lng: 71.47 }] });
  const prods = await call('GET', `/stores/${G}/products?q=atta`);
  await call('PUT', `/carts/${G}/items`, cust, { variantId: prods[0].variants[0].id, quantity: 2 });
  const order = await call('POST', '/orders/checkout', cust, { storeId: G, addressText: 'House 5, Street 2, Bosan Road', lat: 30.199, lng: 71.47, paymentMethod: 'COD' });
  await call('POST', `/orders/${order.id}/accept`, grocer);
  await call('POST', `/orders/${order.id}/ready`, grocer);
  await sleep(3000);
  ok('below the minimum: no order offered', !ev.some((e) => e[0] === 'dispatch.offer' && e[1].orderId === order.id));

  console.log('--- 3. Top-up by receipt');
  const noPhoto = await raw('POST', '/rider/money/requests', rider, topup(1000, 'easypaisa', 'TID' + rand(), false));
  ok('no receipt photo: refused', noPhoto.status === 400 && noPhoto.body.field === 'receipt', JSON.stringify(noPhoto.body));
  const noTid = await raw('POST', '/rider/money/requests', rider, topup(1000, 'easypaisa', ''));
  ok('no transaction number: refused', noTid.status === 400 && noTid.body.field === 'referenceNo');
  const tid = 'TID' + rand();
  const req1 = await call('POST', '/rider/money/requests', rider, topup(1000, 'easypaisa', tid));
  ok('top-up sent, waiting for the office, marked as top-up', req1.status === 'pending' && req1.purpose === 'topup' && req1.amount === 1000);
  const dup = await raw('POST', '/rider/money/requests', rider, topup(1000, 'easypaisa', tid.toLowerCase()));
  ok('the same transaction number again: refused', dup.status === 409, JSON.stringify(dup.body));
  const req2 = await call('POST', '/rider/money/requests', rider, topup(700, 'jazzcash', 'JC' + rand()));
  m = await call('GET', '/rider/money', rider);
  ok('balance unchanged until the office approves; 2 waiting', m.balance === 100 && m.pendingCount === 2 && m.pendingAmount === 1700);

  const board = await call('GET', '/admin/rider-money', admin);
  const br = board.requests.find((x) => x.id === req1.id);
  ok('office sees the request with its receipt link', !!br && br.status === 'pending' && /\/v1\/files\/rider-money\//.test(br.receipt_url ?? ''), br?.receipt_url);
  const pic = await fetch(br.receipt_url);
  ok('receipt link opens the picture', pic.status === 200 && (pic.headers.get('content-type') ?? '').startsWith('image/'));
  ok('office sees the rider as advance with balance 100', board.riders.some((r) => r.id === RIDER && r.money_mode === 'advance' && r.balance === 100));
  const byRider = await raw('POST', `/admin/rider-money/requests/${req1.id}/approve`, rider);
  ok('a rider cannot approve his own request', byRider.status === 403);
  const noReason = await raw('POST', `/admin/rider-money/requests/${req2.id}/reject`, admin, { note: '' });
  ok('turning down needs a reason', noReason.status === 400);
  await call('POST', `/admin/rider-money/requests/${req2.id}/reject`, admin, { note: 'Not in our JazzCash statement' });
  await call('POST', `/admin/rider-money/requests/${req1.id}/approve`, admin);
  const again = await raw('POST', `/admin/rider-money/requests/${req1.id}/approve`, admin);
  ok('approving twice is refused (no double credit)', again.status === 409);
  await sleep(300);
  ok('rider app told: approved and turned down', ev.some((e) => e[0] === 'rider.money' && e[1].status === 'verified') && ev.some((e) => e[0] === 'rider.money' && e[1].status === 'rejected' && e[1].note));
  m = await call('GET', '/rider/money', rider);
  ok('balance 1100 now, can take orders', m.balance === 1100 && m.canTakeOrders, `balance ${m.balance}`);
  ok('rider sees the turned-down request with the reason', m.requests.some((x) => x.id === req2.id && x.status === 'rejected' && x.office_note === 'Not in our JazzCash statement'));
  ok('ledger entry shows as a top-up', m.entries.some((e) => e.entry_type === 'balance_topup' && e.amount === 1000));

  console.log('--- 4. An advance order');
  let offer = null;
  for (let i = 0; i < 120 && !offer; i++) { offer = ev.find((e) => e[0] === 'dispatch.offer' && e[1].orderId === order.id); await sleep(250); }
  if (!offer) throw new Error('no offer after top-up: is another rider online nearby?');
  const o = (await pg.query(`SELECT * FROM orders WHERE id = $1`, [order.id])).rows[0];
  const S = Number(o.subtotal) - Number(o.discount_amount), C = Number(o.commission_amount), D = Number(o.delivery_fee), F = Number(o.rider_fee), T = Number(o.total_amount);
  ok('offer tells the rider to pay the shop bill - commission', offer[1].payStoreAmount === Math.round((S - C) * 100) / 100 && C > 0, `pay ${offer[1].payStoreAmount}, bill ${S}, commission ${C}`);
  await call('POST', `/rider/offers/${offer[1].offerId}/respond`, rider, { accept: true });
  const job = (await call('GET', '/rider/jobs', rider)).find((j) => j.id === order.id);
  ok('job shows advance, pay the shop, company cut', job.money_mode === 'advance' && job.pay_store_amount === S - C && Math.abs(job.company_cut - (C + D - F)) < 0.001,
    `pay ${job.pay_store_amount}, cut ${job.company_cut}`);
  const shopView = await call('GET', `/orders/${order.id}`, grocer);
  ok('shop sees the order is paid in cash by the rider', shopView.rider_money_mode === 'advance');
  // Switching the rider now must not change this order.
  await call('PATCH', `/admin/riders/${RIDER}/money`, admin, { minBalance: 600 });
  await call('POST', `/rider/orders/${order.id}/picked-up`, rider);
  const otp = (await call('GET', '/orders/mine', cust)).find((x) => x.id === order.id).delivery_otp;
  await call('POST', `/rider/orders/${order.id}/deliver`, rider, { otp });
  const e = (await pg.query(
    `SELECT w.owner_type, w.system_code, e.entry_type, e.amount::float AS amount FROM ledger_entries e JOIN ledger_journals j ON j.id = e.journal_id
     JOIN wallets w ON w.id = e.wallet_id WHERE j.order_id = $1 AND j.journal_type = 'order_settlement'`, [order.id])).rows;
  const get = (f) => Math.round(e.filter(f).reduce((s, x) => s + x.amount, 0) * 100) / 100;
  ok('ledger: shop nets 0 (paid in cash at pickup)', get((x) => x.owner_type === 'store') === 0);
  ok('ledger: company part comes off the rider balance', Math.abs(get((x) => x.owner_type === 'rider') + (C + D - F)) < 0.001, `rider ${get((x) => x.owner_type === 'rider')}`);
  ok('ledger: company earns commission + delivery - rider share', Math.abs(get((x) => x.system_code === 'platform_revenue') - (C + D - F)) < 0.001);
  ok('ledger balances to zero', Math.abs(e.reduce((s, x) => s + x.amount, 0)) < 0.001);
  const r = (await pg.query(`SELECT cash_in_hand::float AS c FROM riders WHERE id = $1`, [RIDER])).rows[0];
  ok('advance rider holds no company cash (no cash limit)', r.c === 0);
  m = await call('GET', '/rider/money', rider);
  ok(`balance 1100 - ${C + D - F} = ${1100 - (C + D - F)}`, Math.abs(m.balance - (1100 - (C + D - F))) < 0.001, `balance ${m.balance}`);
  const acc = await call('GET', `/stores/${G}/account`, grocer);
  const so = acc.orders.find((x) => x.id === order.id);
  ok('shop account: cash with the shop, nothing owed by the company for it', so?.cash_with === 'shop');
  const led = await call('GET', '/rider/ledger', rider);
  const ld = led.deliveries.find((x) => x.order_id === order.id);
  ok('rider ledger: cash status "from balance"', !!ld && /balance|بیلنس/.test(ld.cash_status), ld?.cash_status);

  console.log('--- 5. Weekly payout leaves the advance balance alone; back to credit');
  await call('POST', '/admin/payouts/generate', admin);
  const wid = (await pg.query(`SELECT id FROM wallets WHERE owner_type = 'rider' AND owner_id = $1`, [RIDER])).rows[0].id;
  const p = (await pg.query(`SELECT count(*)::int AS n FROM payouts WHERE wallet_id = $1 AND status = 'draft'`, [wid])).rows[0];
  ok('no weekly payout sheet for the advance balance', p.n === 0);
  await call('PATCH', `/admin/riders/${RIDER}/money`, admin, { mode: 'credit' });
  m = await call('GET', '/rider/money', rider);
  ok('back on credit', m.mode === 'credit');
  const audit = (await pg.query(`SELECT count(*)::int AS n FROM audit_logs WHERE entity_id = $1 AND action = 'rider.money_mode'`, [RIDER])).rows[0];
  ok('every switch is in the audit log', audit.n >= 3);

  rs.close();
  for (const id of plans) await raw('PATCH', `/admin/commission/plans/${id}`, admin, { action: 'switch_off' });
  await call('POST', '/rider/online', rider, { online: false });
  await pg.end();
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
