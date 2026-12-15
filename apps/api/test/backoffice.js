// Back office check (API level): commission form drives the money, rider + business ledgers, order trail,
// complaints (call center), one-click sheets, staff with limited views, one-time staff password,
// and privacy (customer never sees the shop or any phone number; rider and shop never see each other's numbers).
// Needs the API running with DEV_OTP_INBOX=true and DEMO_DATA=true (local-test setup) and DATABASE_URL in the env
// (only to send other test riders offline so the offer comes to ours).
const { staffLogin, totp } = require('./lib/staff');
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
  return { status: r.status, body: j, headers: r.headers };
}
async function call(method, path, token, body) {
  const r = await raw(method, path, token, body);
  if (r.status >= 400) { const e = new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(r.body)}`); e.status = r.status; e.body = r.body; throw e; }
  return r.body;
}
const status = async (method, path, token, body) => (await raw(method, path, token, body)).status;
async function login(phone) {
  await sleep(1100);
  await call('POST', '/auth/otp/request', null, { phone });
  const want = '+92' + phone.slice(1);
  // Fixed test numbers (03000000xx) use the shared test code instead of an SMS.
  const code = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop()?.code ?? (process.env.TEST_LOGIN_CODE || '123456');
  return (await call('POST', '/auth/otp/verify', null, { phone, code })).accessToken;
}
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
const hasPhone = (o) => JSON.stringify(o).match(/"[a-z_]*phone[a-z_]*":"[^"]+"/i);
const G = 'aaaaaaaa-0000-0000-0000-000000000002';           // Usman Karyana (grocery, demo)
const OTHER = 'aaaaaaaa-0000-0000-0000-000000000001';       // Gulgasht Pharmacy (another business)

(async () => {
  const admin = (await staffLogin(BASE, '03005555555')).accessToken;
  const custPhone = '0315' + rand();
  const cust = await login(custPhone);
  await call('PUT', '/me/profile', cust, { fullName: 'Sana Tariq', address: { addressLine: 'House 5, Street 2, Bosan Road, Multan', lat: 30.199, lng: 71.47 } });
  const cust2 = await login('0316' + rand());
  const grocer = await login('03004444444');
  const rider = await login('03000000021');
  const pharm = await login('03002222222');

  console.log('--- 1. Commission form');
  const ov = await call('GET', '/admin/commission', admin);
  const grocery = ov.types.find((t) => t.slug === 'grocery');
  ok('commission page lists every business type with its rule', ov.types.length >= 5 && !!grocery, `${ov.types.length} types`);
  const plan = await call('POST', '/admin/commission/plans', admin, { scope: 'store', storeId: G, commissionType: 'percent', rate: 12, minAmount: 20, note: 'test: shop rate' });
  const prev = await call('GET', `/admin/commission/preview?storeId=${G}&amount=1000`, admin);
  ok('store plan wins and drives the preview', prev.effectivePercent === 12 && prev.commission === 120 && String(prev.rule?.source).startsWith('plan:store'), JSON.stringify(prev));
  const bad = await raw('POST', '/admin/commission/plans', admin, { scope: 'store', storeId: G, commissionType: 'percent', rate: 150 });
  ok('impossible rate refused', bad.status === 400);
  ok('customer cannot open the commission form', await status('GET', '/admin/commission', cust) === 403);

  console.log('--- 2. Order with a discount-free bill, delivered by a platform rider');
  const pg = new Client({ connectionString: process.env.DATABASE_URL });
  await pg.connect();
  await pg.query(`UPDATE riders SET is_online = FALSE WHERE id <> 'bbbbbbbb-0000-0000-0000-000000000021'`);
  await pg.query(`UPDATE riders SET is_busy = FALSE, cash_in_hand = 0 WHERE id = 'bbbbbbbb-0000-0000-0000-000000000021'`);
  const ev = [];
  const rs = io(BASE + '/rt', { auth: { token: rider } }); rs.onAny((e, p) => ev.push([e, p]));
  await sleep(700);
  const prods = await call('GET', `/stores/${G}/products?q=atta`);
  const variant = prods[0].variants[0];
  await call('PUT', `/carts/${G}/items`, cust, { variantId: variant.id, quantity: 2 });
  const order = await call('POST', '/orders/checkout', cust, { storeId: G, addressText: 'House 5, Street 2, Bosan Road', lat: 30.199, lng: 71.47, paymentMethod: 'COD' });
  const placed = (await pg.query(`SELECT commission_rate, commission_amount, commission_base, commission_source FROM orders WHERE id = $1`, [order.id])).rows[0];
  ok('order froze the plan from the form', Number(placed.commission_rate) === 12 && String(placed.commission_source).startsWith('plan:store'),
    `${placed.commission_rate}% = Rs ${placed.commission_amount} of ${placed.commission_base}`);
  await call('POST', '/rider/online', rider, { online: true });
  await call('POST', '/rider/location', rider, { points: [{ lat: 30.2, lng: 71.47 }] });
  await call('POST', `/orders/${order.id}/accept`, grocer);
  await call('POST', `/orders/${order.id}/ready`, grocer);
  let offer = null;
  for (let i = 0; i < 40 && !offer; i++) { offer = ev.find((e) => e[0] === 'dispatch.offer' && e[1].orderId === order.id); await sleep(250); }
  ok('rider got the job offer', !!offer);
  if (!offer) throw new Error('no offer: is another rider online nearby?');
  await call('POST', `/rider/offers/${offer[1].offerId}/respond`, rider, { accept: true });

  console.log('--- 3. Privacy');
  const jobs = await call('GET', '/rider/jobs', rider);
  const job = jobs.find((j) => j.id === order.id);
  ok('rider job: shop address to pick up, no phone numbers', !!job?.store_address && !hasPhone(jobs), job ? `${job.store_name}, customer "${job.customer_first_name}"` : '');
  const riderOrder = await call('GET', `/orders/${order.id}`, rider);
  ok('rider order view: no phones, no commission, no customer id', !hasPhone(riderOrder) && riderOrder.commission_amount === undefined && riderOrder.customer_id === undefined);
  const shopOrder = await call('GET', `/orders/${order.id}`, grocer);
  ok('shop order view: no customer address, no phones, no customer id',
    !hasPhone(shopOrder) && shopOrder.delivery_address === undefined && shopOrder.drop_lat === undefined && shopOrder.customer_id === undefined);
  const custOrder = await call('GET', `/orders/${order.id}`, cust);
  ok('customer order view: shop shown only as a code name', /#[0-9A-F]{4}$/.test(custOrder.store_name) && !custOrder.store_name.includes('Usman'), custOrder.store_name);
  ok('customer order view: no phones, no shop location, rider first name only',
    !hasPhone(custOrder) && custOrder.store_lat === undefined && custOrder.commission_amount === undefined && !String(custOrder.rider_name ?? '').includes(' '),
    `rider "${custOrder.rider_name}"`);
  const mine = await call('GET', '/orders/mine', cust);
  ok('customer order list: code name only', mine.every((o) => /#[0-9A-F]{4}$/.test(o.store_name)));
  const near = [...await call('GET', '/stores/nearby?lat=30.20&lng=71.47&vertical=grocery'),
    ...await call('GET', '/businesses/nearby?type=grocery&lat=30.20&lng=71.47')];
  ok('shop list for customers: code names, no address', near.length > 0 && near.every((s) => /#[0-9A-F]{4}$/.test(s.store_name) && s.address === undefined));
  const found = await call('GET', '/search?q=usman&lat=30.2&lng=71.47').catch(() => null);
  ok('searching the real shop name finds nothing', !found || !(found.businesses ?? []).some((b) => b.id === G));
  ok('another customer cannot open this order', await status('GET', `/orders/${order.id}`, cust2) === 403);
  ok('another business cannot open this order', await status('GET', `/orders/${order.id}`, pharm) === 403);

  await call('POST', `/rider/orders/${order.id}/picked-up`, rider);
  const otp = (await call('GET', '/orders/mine', cust)).find((o) => o.id === order.id).delivery_otp;
  await call('POST', `/rider/orders/${order.id}/deliver`, rider, { otp });
  rs.close();

  console.log('--- 4. Ledgers');
  const rl = await call('GET', '/rider/ledger', rider);
  const rd = rl.deliveries.find((d) => d.order_number === order.order_number);
  ok("rider app 'Mera hisaab': today's delivery with pickup and drop times", !!rd && !!rd.picked_up_at && !!rd.delivered_at && rl.summary.deliveries >= 1,
    rd ? `${rd.pickup_from} -> ${rd.ride_minutes} min, earned Rs ${rd.earning}, cash Rs ${rd.cash_collected} (${rd.cash_status})` : '');
  ok('rider ledger has no phone numbers', !hasPhone(rl));
  const ar = await call('GET', '/admin/ledgers/riders', admin);
  ok('admin sees every rider with today\'s deliveries', ar.riders.some((r) => r.rider_id === 'bbbbbbbb-0000-0000-0000-000000000021' && r.deliveries >= 1));
  const ard = await call('GET', '/admin/ledgers/riders/bbbbbbbb-0000-0000-0000-000000000021', admin);
  ok('admin one click: rider ledger with pickup place and times', ard.deliveries.some((d) => d.order_number === order.order_number && d.assigned_at && d.pickup_address));
  const csv = await raw('GET', '/admin/ledgers/riders/bbbbbbbb-0000-0000-0000-000000000021?format=csv', admin);
  ok('rider ledger downloads as a sheet', csv.status === 200 && String(csv.headers.get('content-type')).includes('text/csv') && String(csv.body).includes(order.order_number));
  const sl = await call('GET', `/stores/${G}/ledger`, grocer);
  const so = sl.orders.find((o) => o.order_number === order.order_number);
  ok('shop account: bill, commission and its share per order', !!so && so.commission === Number(placed.commission_amount) && so.your_share === so.bill - so.commission,
    so ? `bill ${so.bill}, commission ${so.commission}, share ${so.your_share}, balance now ${sl.summary.balanceNow}` : '');
  ok('shop account has no customer details', !hasPhone(sl) && !JSON.stringify(sl).includes('Sana'));
  ok('a shop cannot open another shop\'s account', await status('GET', `/stores/${OTHER}/ledger`, grocer) === 403);
  ok('a rider cannot open the admin ledgers', await status('GET', '/admin/ledgers/riders', rider) === 403);
  const trail = await call('GET', `/admin/orders/${order.id}/trail`, admin);
  ok('order trail: every step, who and when, and the money split', trail.steps.length >= 5 && trail.money && trail.money.companyIncome > 0,
    `${trail.steps.map((s) => s.to_status).join(' > ')}; company Rs ${trail.money?.companyIncome}`);
  const st = await call('GET', '/admin/ledgers/stores', admin);
  ok('admin sees every business account', st.stores.some((s) => s.store_id === G && s.orders >= 1));

  console.log('--- 5. Collections from businesses that keep the cash');
  const owed = await call('GET', '/admin/collections', admin);
  ok('collections sheet opens', Array.isArray(owed.owed));
  const tooMuch = await raw('POST', '/admin/collections', admin, { storeId: G, amount: 999999, method: 'cash_office' });
  ok('cannot collect more than a business owes', tooMuch.status === 400);

  console.log('--- 6. Complaints (call center)');
  const t1 = await call('POST', '/support/tickets', cust, { orderNumber: order.order_number, category: 'late', subject: 'Order late', description: 'Rider was 20 minutes late' });
  ok('customer opens a complaint on own order', /^TKT-\d{6}-\d{5}$/.test(t1.ticketNumber), t1.ticketNumber);
  const t2 = await raw('POST', '/support/tickets', cust2, { orderNumber: order.order_number, subject: 'x', description: 'trying another customer order' });
  ok("customer cannot attach someone else's order", t2.status === 400);
  const evil = await call('POST', '/support/tickets', cust, { subject: '=HYPERLINK("http://evil")', description: '+cmd' });
  const list = await call('GET', '/admin/tickets?status=open', admin);
  ok('call center sees open complaints with answer-by time', list.tickets.some((t) => t.id === t1.id && t.due_at) && list.counts.open >= 1);
  await call('POST', `/admin/tickets/${t1.id}/events`, admin, { body: 'Rider ko warning de di', internal: true });
  await call('POST', `/admin/tickets/${t1.id}/events`, admin, { body: 'Maazrat, rider ko samjha diya hai.', internal: false });
  const unresolved = await raw('PATCH', `/admin/tickets/${t1.id}`, admin, { status: 'resolved' });
  ok('cannot close without writing the solution', unresolved.status === 400);
  await call('PATCH', `/admin/tickets/${t1.id}`, admin, { status: 'resolved', resolution: 'Rider warned, Rs 50 voucher' });
  const seen = await call('GET', `/support/tickets/${t1.id}`, cust);
  ok('customer sees the reply but not the internal note or staff names',
    seen.messages.some((m) => m.body.includes('Maazrat')) && !JSON.stringify(seen).includes('warning de di') && seen.messages.every((m) => ['you', 'SAB KUCH'].includes(m.by)));
  ok('another customer cannot read it', await status('GET', `/support/tickets/${t1.id}`, cust2) === 404);
  const dial = await call('POST', `/admin/tickets/${t1.id}/dial`, admin, { who: 'customer' });
  ok('call center can dial the customer (written to the audit log)', String(dial.dial).endsWith(custPhone.slice(-7)));
  const rt = await call('POST', '/support/tickets', rider, { orderNumber: order.order_number, category: 'payment', subject: 'Cash short', description: 'Customer paid Rs 100 less' });
  ok('rider can complain about own delivery', !!rt.ticketNumber);

  console.log('--- 7. Sheets');
  for (const kind of ['riders', 'businesses', 'customers', 'staff', 'orders', 'bookings', 'tickets', 'commission']) {
    const r = await raw('GET', `/admin/export/${kind}`, admin);
    ok(`sheet: ${kind}`, r.status === 200 && String(r.headers.get('content-type')).includes('text/csv'));
  }
  const tk = String((await raw('GET', '/admin/export/tickets', admin)).body);
  ok('a formula typed by someone becomes plain text in the sheet', tk.includes(`"'=HYPERLINK`) && !tk.includes(',"=HYPERLINK'));
  const me = await call('GET', '/me', cust);
  const file = await call('GET', `/admin/people/${me.id}/file`, admin);
  ok('one person, one file: orders and complaints', file.orders.length >= 1 && file.complaints.length >= 2);
  ok('customer cannot download sheets', await status('GET', '/admin/export/customers', cust) === 403);

  console.log('--- 8. Email / Facebook doors (closed by default)');
  const ig = await call('GET', '/admin/integrations', admin);
  ok('integrations listed and all off', ig.integrations.length >= 4 && ig.integrations.every((i) => !i.enabled || i.key === 'email'));
  ok('a password in the settings is refused', await status('PATCH', '/admin/integrations/email', admin, { config: { smtpPassword: 'x' } }) === 400);
  await call('PATCH', '/admin/integrations/email', admin, { enabled: true, events: ['ticket.created'], config: { fromName: 'SAB KUCH' } });
  await call('POST', '/support/tickets', cust, { subject: 'Test email door', description: 'outbox check' });
  const ig2 = await call('GET', '/admin/integrations', admin);
  ok('switched-on door queues the event (nothing is sent yet)', ig2.recent.some((e) => e.integration === 'email' && e.event === 'ticket.created'));
  ok('queued event carries no phone or name', ig2.recent.every((e) => !hasPhone(e.payload)));
  await call('PATCH', '/admin/integrations/email', admin, { enabled: false });

  console.log('--- 9. Staff with limited views + one-time password');
  const accPhone = '0317' + rand(), supPhone = '0318' + rand();
  const acc = await call('POST', '/admin/staff', admin, { phone: accPhone, fullName: 'Accounts Test', role: 'accounts' }).catch((e) => e);
  ok('only the owner adds staff (admin cannot)', acc.status === 403);
  const owner = (await staffLogin(BASE, '03009999999')).accessToken;
  const a = await call('POST', '/admin/staff', owner, { phone: accPhone, fullName: 'Accounts Test', role: 'accounts' });
  const s = await call('POST', '/admin/staff', owner, { phone: supPhone, fullName: 'Call Center Test', role: 'support' });
  const staffId = a.id ?? a.userId ?? a.user?.id;
  const otpw = await call('POST', `/admin/staff/${staffId}/one-time-password`, owner);
  ok('owner gets a one-time password to hand over', /^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/.test(otpw.oneTimePassword));
  let st1 = await call('POST', '/staff/login', null, { phone: accPhone, password: otpw.oneTimePassword });
  ok('first login asks for a new password', st1.step === 'change');
  ok('authenticator step cannot be skipped with that ticket', await status('POST', '/staff/login/totp', null, { ticket: st1.ticket, code: '123456' }) === 401);
  ok('weak new password refused', await status('POST', '/staff/login/new-password', null, { ticket: st1.ticket, newPassword: 'abc' }) === 400);
  const enroll = await call('POST', '/staff/login/new-password', null, { ticket: st1.ticket, newPassword: 'Hisaab-Kitaab-2026!' });
  ok('then the authenticator QR', enroll.step === 'enroll' && !!enroll.secret);
  const accLogin = await call('POST', '/staff/login/totp', null, { ticket: enroll.ticket, code: totp(enroll.secret) });
  const accTok = accLogin.accessToken;
  ok('old one-time password no longer works', await status('POST', '/staff/login', null, { phone: accPhone, password: otpw.oneTimePassword }) === 401);
  ok('accounts: sees commission and ledgers', await status('GET', '/admin/commission', accTok) === 200 && await status('GET', '/admin/ledgers/stores', accTok) === 200);
  ok('accounts: cannot manage staff or answer complaints', await status('GET', '/admin/staff', accTok) === 403 && await status('POST', `/admin/tickets/${t1.id}/events`, accTok, { body: 'x' }) === 403);
  const supPw = await call('POST', `/admin/staff/${s.id}/one-time-password`, owner);
  const sp1 = await call('POST', '/staff/login', null, { phone: supPhone, password: supPw.oneTimePassword });
  const sp2 = await call('POST', '/staff/login/new-password', null, { ticket: sp1.ticket, newPassword: 'Call-Center-Desk-77' });
  const supTok = (await call('POST', '/staff/login/totp', null, { ticket: sp2.ticket, code: totp(sp2.secret) })).accessToken;
  const supView = await call('GET', `/admin/tickets/${t1.id}`, supTok);
  ok('call center: phone numbers masked on screen', String(supView.person_phone ?? '').includes('*'), supView.person_phone);
  ok('call center: no money pages, no sheets', await status('GET', '/admin/commission', supTok) === 403 && await status('GET', '/admin/export/customers', supTok) === 403);
  const tr = await call('GET', `/admin/orders/${order.id}/trail`, supTok);
  ok('call center order trail: no commission figures', tr.money === undefined && tr.commission === undefined);

  // Clean up the test plan so the shop's rate is back to normal.
  await call('PATCH', `/admin/commission/plans/${plan.id}`, admin, { action: 'switch_off' });
  await pg.end();
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
