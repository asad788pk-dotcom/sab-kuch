// Pharmacies whose screen is open come first. A prescription goes to one pharmacy at a time, each with
// RX_ACCEPT_SEC (1 min) to answer. Test pharmacies marked open with nobody at the screen used to hold each new
// prescription for a whole minute each before a working pharmacy got it. Now an open screen goes first.
// Usage: node test/rx-screen-open-first.js   (API with DEV_OTP_INBOX=true)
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
  await call('PUT', '/me/profile', cust.accessToken, { fullName: 'Screen Open Customer' });
  // Three fresh pharmacies far from the demo shops, 300 / 600 / 900 m from the customer. A and B are marked
  // open but nobody has their screen open (like most test pharmacies); only C, the farthest, is watching.
  // A spot of its own each run (100 spots, 3+ km apart), so shops left open by a stopped run can't interfere.
  const RUN = rand(); const shops = [];
  const AT = { lat: 30.5200 + (Number(RUN) % 10) * 0.03, lng: 71.8200 + (Math.floor(Number(RUN) / 10) % 10) * 0.035 };
  for (const [i, dy] of [[1, 0.0027], [2, 0.0054], [3, 0.0081]]) {
    const phone = '0303' + rand();
    const d = await call('POST', '/admin/stores', admin, { storeName: `Screen Pharmacy ${i} ${RUN}`, ownerName: `Owner ${i}`, ownerCnic: '3630212345679', licenseNo: `DSL-S-${i}`,
      address: 'Bosan Road, Multan', lat: AT.lat + dy, lng: AT.lng, is24Hours: false, hasOwnRiders: false, ownerIsPharmacist: true, pharmacistRegNo: `PPC-7800${i}`, ownerPhone: phone });
    await call('PATCH', `/admin/stores/${d.storeId}`, admin, { serviceRadiusM: 3000 });
    const t = await login(phone);
    await call('PATCH', `/stores/${d.storeId}/open`, t.accessToken, { isOpen: true });
    shops.push({ id: d.storeId, token: t.accessToken, ev: [], s: null });
  }
  const [A, Bs, C] = shops;
  const watch = (shop) => { shop.s = io(BASE + '/rt', { auth: { token: shop.token } }); shop.s.onAny((e, p) => shop.ev.push([e, p, Date.now()])); };
  const inbox = async (shop, id) => (await call('GET', `/pharmacy/${shop.id}/rx-requests`, shop.token)).some((x) => x.id === id);
  watch(C);
  await sleep(800);

  console.log('--- 1. The pharmacy with its screen open gets it at once, though two others are nearer');
  const t0 = Date.now();
  const rx = await sendPhoto(cust.accessToken, AT);
  ok('C (screen open, farthest) gets the popup', !!(await waitFor(() => got(C, rx.id), 5000)), `${Date.now() - t0} ms`);
  ok('...within 3 seconds, not after the nearer shops\' minutes', Date.now() - t0 < 3000);
  ok('A and B (screens closed) do not hold it', !(await inbox(A, rx.id)) && !(await inbox(Bs, rx.id)));

  console.log('--- 2. C says no: the nearest closed-screen pharmacy (A) is still tried next');
  await call('POST', `/pharmacy/${C.id}/rx-requests/${rx.id}/decline`, C.token, { reason: 'not_available' });
  ok('A gets it after C says no', !!(await waitFor(() => inbox(A, rx.id), 8000, 300)));
  ok('B still waits its turn', !(await inbox(Bs, rx.id)));

  console.log('--- 3. Nobody watching: nearest first, as before');
  C.s.close(); await sleep(800);
  const rx2 = await sendPhoto(cust.accessToken, AT);
  ok('A (nearest) gets it when no screen is open', !!(await waitFor(() => inbox(A, rx2.id), 5000, 300)));
  ok('C does not get it first', !(await inbox(C, rx2.id)));

  for (const s of shops) { await call('PATCH', `/stores/${s.id}/open`, s.token, { isOpen: false }).catch(() => {}); s.s?.close(); }
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
