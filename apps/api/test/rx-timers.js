// Speed + timers: a prescription photo reaches the nearby pharmacy at once (before the AI reading),
// the pharmacy has an accept timer (popup) then a price timer, a pharmacy that misses its timer loses
// the request (it moves on to the next pharmacy, one at a time), the customer sees a live timer at every stage,
// and orders carry accept/pack/rider timers.
// Run the API with RX_ACCEPT_SEC=30 (shortest) so the "missed" case finishes quickly.
// Usage: node test/rx-timers.js
const { staffLogin } = require('./lib/staff'); // admin panel login: password + authenticator
const { io } = require('socket.io-client');
const BASE = process.env.API_URL ?? 'http://localhost:4000', B = BASE + '/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) failures++; };
async function call(method, path, token, body) {
  const isForm = body instanceof FormData;
  const r = await fetch(B + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  if (!r.ok) { const e = new Error(`${method} ${path} -> ${r.status} ${t}`); e.status = r.status; throw e; }
  return j;
}
async function login(phone) {
  await call('POST', '/auth/otp/request', null, { phone });
  const want = '+92' + phone.slice(1);
  const code = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop().code;
  return call('POST', '/auth/otp/verify', null, { phone, code });
}
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
const waitFor = async (fn, ms = 15000, step = 100) => { for (let t = 0; t < ms; t += step) { const v = await fn(); if (v) return v; await sleep(step); } return null; };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const sendPhoto = (token, at) => { const fd = new FormData();
  for (const [k, v] of Object.entries({ kind: 'prescription', lat: String(at.lat), lng: String(at.lng), addressText: 'House 9, Bosan Road, Multan' })) fd.append(k, v);
  fd.append('images', new Blob([PNG], { type: 'image/png' }), 'rx.png');
  return call('POST', '/prescriptions', token, fd); };

(async () => {
  const admin = (await staffLogin(BASE, '03005555555')).accessToken;
  const cust = await login('0301' + rand());
  await call('PUT', '/me/profile', cust.accessToken, { fullName: 'Timer Test Customer' });
  // Two fresh pharmacies far from the demo shops, 300 m from the customer; only they are in reach (3 km).
  const AT = { lat: 30.5500, lng: 71.8500 }; // far from every demo shop: only our two are in reach
  // Customers see pharmacies only by code name, so pick ours by id.
  const RUN = rand(); const shops = []; const mine = (v) => v.pharmacies.filter((p) => shops.some((s) => s.id === p.store_id));
  for (const [i, dy] of [[1, 0.0027], [2, -0.0054]]) {
    const phone = '0303' + rand();
    const d = await call('POST', '/admin/stores', admin, { storeName: `Timer Pharmacy ${i} ${RUN}`, ownerName: `Owner ${i}`, ownerCnic: '3630212345679', licenseNo: `DSL-T-${i}`,
      address: 'Bosan Road, Multan', lat: AT.lat + dy, lng: AT.lng, is24Hours: false, hasOwnRiders: false, ownerIsPharmacist: true, pharmacistRegNo: `PPC-8800${i}`, ownerPhone: phone });
    await call('PATCH', `/admin/stores/${d.storeId}`, admin, { serviceRadiusM: 3000 });
    const t = await login(phone);
    await call('PATCH', `/stores/${d.storeId}/open`, t.accessToken, { isOpen: true });
    const ev = []; const s = io(BASE + '/rt', { auth: { token: t.accessToken } }); s.onAny((e, p) => ev.push([e, p, Date.now()]));
    shops.push({ id: d.storeId, token: t.accessToken, ev, s });
  }
  await sleep(500);

  console.log('--- 1. Photo reaches the nearest pharmacy at once');
  const t0 = Date.now();
  const rx = await sendPhoto(cust.accessToken, AT);
  ok('customer told "sent to pharmacies" right away', rx.status === 'broadcasted', `${Date.now() - t0} ms`);
  const hit = await waitFor(() => shops[0].ev.find((e) => e[0] === 'rx.new_request' && e[1].requestId === rx.id));
  ok('pharmacy popup event within 2 s', !!hit && hit[2] - t0 < 2000, hit ? `${hit[2] - t0} ms` : 'never');
  let row = (await call('GET', `/pharmacy/${shops[0].id}/rx-requests`, shops[0].token)).find((x) => x.id === rx.id);
  if (!row) console.log('inbox:', JSON.stringify(await call('GET', `/pharmacy/${shops[0].id}/rx-requests`, shops[0].token)).slice(0, 400));
  ok('inbox row has the accept timer', !!row && !row.accepted_at && new Date(row.accept_by) > new Date(), row && row.accept_by);

  let view = await call('GET', `/prescriptions/${rx.id}`, cust.accessToken);
  ok('customer sees one pharmacy waiting + a timer', mine(view).length === 1 && mine(view)[0].state === 'waiting' && !!view.timer, view.timer && view.timer.label);

  console.log('--- 2. Pharmacy 1 accepts; pharmacy 2 never gets it while pharmacy 1 holds it');
  const acc = await call('POST', `/pharmacy/${shops[0].id}/rx-requests/${rx.id}/accept`, shops[0].token);
  ok('accept starts the price timer', !!acc.quoteBy, acc.quoteBy);
  view = await call('GET', `/prescriptions/${rx.id}`, cust.accessToken);
  ok('customer sees "preparing the price"', view.timer && view.timer.label.includes('preparing the price'), mine(view).map((p) => p.state).join(','));
  await sleep(6000);
  ok('pharmacy 2 has nothing', !(await call('GET', `/pharmacy/${shops[1].id}/rx-requests`, shops[1].token)).some((x) => x.id === rx.id));
  try { await call('POST', `/pharmacy/${shops[1].id}/rx-requests/${rx.id}/accept`, shops[1].token); ok('pharmacy 2 accept refused', false); }
  catch (e) { ok('pharmacy 2 accept refused', e.status === 404 || e.status === 409); }

  console.log('--- 3. Pharmacy 1 sends prices, customer orders, order timers');
  const q = await call('POST', `/pharmacy/${shops[0].id}/rx-requests/${rx.id}/quotation`, shops[0].token, {
    lines: [{ ai_line_index: null, action: 'added', medicine_name: 'Panadol 500mg', quantity: 1, unit_label: 'strip', unit_price: 50 }],
    deliveryMode: 'platform_rider', etaMinutes: 40 });
  view = await call('GET', `/prescriptions/${rx.id}`, cust.accessToken);
  ok('customer sees "choose a price" timer', view.status === 'quoted' && view.timer && view.timer.label.startsWith('Choose a price'));
  const order = await call('POST', `/quotations/${q.quotationId}/accept`, cust.accessToken, { paymentMethod: 'COD' });
  let o = await call('GET', `/orders/${order.orderId}`, cust.accessToken);
  ok('placed order: pharmacy accept timer', o.status === 'placed' && o.timer_label === 'Pharmacy to accept the order' && !!o.timer_due_at, o.timer_due_at);
  const list = await call('GET', `/orders/store/${shops[0].id}`, shops[0].token);
  ok('pharmacy order list carries the timer', !!list.find((x) => x.id === order.orderId)?.timer_due_at);
  await call('POST', `/orders/${order.orderId}/accept`, shops[0].token);
  o = await call('GET', `/orders/${order.orderId}`, cust.accessToken);
  const packMin = Math.round((new Date(o.timer_due_at) - new Date(o.timer_started_at)) / 60000);
  ok('accepted order: pack timer', o.timer_label.includes('pack') && packMin === 15, `${packMin} min`);
  await call('POST', `/orders/${order.orderId}/ready`, shops[0].token);
  o = await call('GET', `/orders/${order.orderId}`, cust.accessToken);
  ok('packed order: rider timer', o.status === 'ready_for_pickup' && o.timer_label.includes('rider') && !!o.timer_due_at, o.timer_label);

  console.log('--- 4. Nobody accepts: customer is told early, not after 45 minutes');
  const rx2 = await sendPhoto(cust.accessToken, AT);
  const left = Math.round((new Date((await call('GET', `/pharmacy/${shops[0].id}/rx-requests`, shops[0].token)).find((x) => x.id === rx2.id).accept_by) - Date.now()) / 1000);
  const acceptSec = Number(process.env.RX_ACCEPT_SEC ?? 30);
  console.log(`      waiting ~${left + acceptSec + 10} s (pharmacy 1 misses, pharmacy 2 gets it and misses)...`);
  const second = await waitFor(() => shops[1].ev.find((e) => e[0] === 'rx.new_request' && e[1].requestId === rx2.id), (left + 10) * 1000, 500);
  ok('pharmacy 2 gets it after pharmacy 1 misses', !!second);
  const closed = await waitFor(async () => (await call('GET', `/prescriptions/${rx2.id}`, cust.accessToken)).status === 'expired', (acceptSec + 15) * 1000, 1000);
  ok('request closed once every pharmacy missed its timer', !!closed);

  for (const s of shops) { await call('PATCH', `/stores/${s.id}/open`, s.token, { isOpen: false }).catch(() => {}); s.s.close(); }
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
