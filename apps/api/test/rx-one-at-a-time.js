// One pharmacy at a time: a prescription goes to the nearest pharmacy only. If it says no, or its accept
// timer runs out, the next nearest gets it. Pharmacies that are not holding it can't accept it, so two
// shops never accept the same prescription. A bill the customer rejects moves it on to the next shop.
// Run the API with RX_ACCEPT_SEC=30 (shortest) so the "missed" case finishes quickly.
// Usage: node test/rx-one-at-a-time.js
const { staffLogin } = require('./lib/staff');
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
const waitFor = async (fn, ms = 15000, step = 200) => { for (let t = 0; t < ms; t += step) { const v = await fn(); if (v) return v; await sleep(step); } return null; };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const sendPhoto = (token, at) => { const fd = new FormData();
  for (const [k, v] of Object.entries({ kind: 'prescription', lat: String(at.lat), lng: String(at.lng), addressText: 'House 9, Bosan Road, Multan' })) fd.append(k, v);
  fd.append('images', new Blob([PNG], { type: 'image/png' }), 'rx.png');
  return call('POST', '/prescriptions', token, fd); };
const accept = (s, id) => call('POST', `/pharmacy/${s.id}/rx-requests/${id}/accept`, s.token);
const got = (s, id) => s.ev.some((e) => e[0] === 'rx.new_request' && e[1].requestId === id);

(async () => {
  const admin = (await staffLogin(BASE, '03005555555')).accessToken;
  const cust = await login('0301' + rand());
  await call('PUT', '/me/profile', cust.accessToken, { fullName: 'One At A Time Customer' });
  // Three fresh pharmacies far from the demo shops, 300 / 600 / 900 m from the customer.
  const AT = { lat: 30.4500, lng: 71.7500 }; // far from every demo shop: only these three are in reach
  const RUN = rand(); const shops = [];
  for (const [i, dy] of [[1, 0.0027], [2, 0.0054], [3, 0.0081]]) {
    const phone = '0303' + rand();
    const d = await call('POST', '/admin/stores', admin, { storeName: `Queue Pharmacy ${i} ${RUN}`, ownerName: `Owner ${i}`, ownerCnic: '3630212345679', licenseNo: `DSL-Q-${i}`,
      address: 'Bosan Road, Multan', lat: AT.lat + dy, lng: AT.lng, is24Hours: false, hasOwnRiders: false, ownerIsPharmacist: true, pharmacistRegNo: `PPC-7700${i}`, ownerPhone: phone });
    await call('PATCH', `/admin/stores/${d.storeId}`, admin, { serviceRadiusM: 3000 });
    const t = await login(phone);
    await call('PATCH', `/stores/${d.storeId}/open`, t.accessToken, { isOpen: true });
    const ev = []; const s = io(BASE + '/rt', { auth: { token: t.accessToken } }); s.onAny((e, p) => ev.push([e, p, Date.now()]));
    shops.push({ id: d.storeId, token: t.accessToken, ev, s });
  }
  const [A, Bs, C] = shops;
  await sleep(500);

  console.log('--- 1. Only the nearest pharmacy gets it');
  const rx = await sendPhoto(cust.accessToken, AT);
  ok('nearest pharmacy (A) gets the popup', !!(await waitFor(() => got(A, rx.id))));
  await sleep(1500);
  ok('B and C get nothing yet', !got(Bs, rx.id) && !got(C, rx.id));
  ok('B inbox is empty', !(await call('GET', `/pharmacy/${Bs.id}/rx-requests`, Bs.token)).some((x) => x.id === rx.id));
  const row = (await call('GET', `/pharmacy/${A.id}/rx-requests`, A.token)).find((x) => x.id === rx.id);
  const secs = Math.round((new Date(row.accept_by) - new Date(row.notified_at)) / 1000);
  ok('A has the accept timer from RX_ACCEPT_SEC', secs === Number(process.env.RX_ACCEPT_SEC ?? 30), `${secs} s`);
  try { await accept(Bs, rx.id); ok('B cannot accept what it was not sent', false); } catch (e) { ok('B cannot accept what it was not sent', e.status === 404); }

  console.log('--- 2. A says no: B gets it at once');
  await call('POST', `/pharmacy/${A.id}/rx-requests/${rx.id}/decline`, A.token, { reason: 'not_available' });
  ok('B gets the popup right after A says no', !!(await waitFor(() => got(Bs, rx.id), 3000)));
  ok('C still nothing', !got(C, rx.id));
  try { await accept(A, rx.id); ok('A cannot accept after saying no', false); } catch (e) { ok('A cannot accept after saying no', e.status === 409); }

  console.log('--- 3. B lets the 30 s run out: C gets it');
  const t0 = Date.now();
  ok('C gets it after B misses its time', !!(await waitFor(() => got(C, rx.id), 45000, 500)), `${Math.round((Date.now() - t0) / 1000)} s`);
  try { await accept(Bs, rx.id); ok('B late accept refused', false); } catch (e) { ok('B late accept refused', e.status === 409); }

  console.log('--- 4. Two accepts at the same moment: only the holder wins');
  const res = await Promise.allSettled([accept(C, rx.id), accept(Bs, rx.id), accept(A, rx.id)]);
  ok('C accepts, A and B are refused', res[0].status === 'fulfilled' && res[1].status === 'rejected' && res[2].status === 'rejected',
    res.map((x) => x.status).join(','));
  const view = await call('GET', `/prescriptions/${rx.id}`, cust.accessToken);
  const mine = view.pharmacies.filter((p) => shops.some((s) => s.id === p.store_id));
  ok('customer sees one pharmacy pricing, others out', mine.filter((p) => p.state === 'pricing').length === 1, mine.map((p) => p.state).join(','));

  console.log('--- 5. Customer rejects the bill, nobody left: customer told');
  const q = await call('POST', `/pharmacy/${C.id}/rx-requests/${rx.id}/quotation`, C.token, {
    lines: [{ ai_line_index: null, action: 'added', medicine_name: 'Panadol 500mg', quantity: 1, unit_label: 'strip', unit_price: 50 }],
    deliveryMode: 'platform_rider', etaMinutes: 40 });
  try {
    await call('POST', `/pharmacy/${Bs.id}/rx-requests/${rx.id}/quotation`, Bs.token, {
      lines: [{ ai_line_index: null, action: 'added', medicine_name: 'Panadol 500mg', quantity: 1, unit_label: 'strip', unit_price: 40 }],
      deliveryMode: 'platform_rider', etaMinutes: 40 });
    ok('B cannot send a bill while C holds it', false);
  } catch (e) { ok('B cannot send a bill while C holds it', e.status === 409); }
  await call('POST', `/quotations/${q.quotationId}/reject`, cust.accessToken);
  const closed = await waitFor(async () => (await call('GET', `/prescriptions/${rx.id}`, cust.accessToken)).status === 'expired', 15000, 500);
  ok('request closed once no pharmacy is left', !!closed);

  console.log('--- 6. Rejected bill moves it to the next pharmacy');
  const rx2 = await sendPhoto(cust.accessToken, AT);
  await waitFor(() => got(A, rx2.id));
  await accept(A, rx2.id);
  const q2 = await call('POST', `/pharmacy/${A.id}/rx-requests/${rx2.id}/quotation`, A.token, {
    lines: [{ ai_line_index: null, action: 'added', medicine_name: 'Panadol 500mg', quantity: 1, unit_label: 'strip', unit_price: 50 }],
    deliveryMode: 'platform_rider', etaMinutes: 40 });
  ok('B has nothing while A\'s bill waits', !got(Bs, rx2.id));
  await call('POST', `/quotations/${q2.quotationId}/reject`, cust.accessToken);
  ok('B gets it after the customer rejects A\'s bill', !!(await waitFor(() => got(Bs, rx2.id), 3000)));

  // Close the test shops so a later run starts with only its own three in reach.
  for (const s of shops) { await call('PATCH', `/stores/${s.id}/open`, s.token, { isOpen: false }).catch(() => {}); s.s.close(); }
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
