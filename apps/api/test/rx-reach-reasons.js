// Admin "Sent to whom?" view for a prescription: each pharmacy's reason, in the one-at-a-time line.
// A closed pharmacy never gets it, even when it is the nearest. Usage: node test/rx-reach-reasons.js (DEV_OTP_INBOX=true)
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
const waitFor = async (fn, ms = 15000, step = 200) => { for (let t = 0; t < ms; t += step) { const v = await fn(); if (v) return v; await sleep(step); } return null; };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

(async () => {
  const admin = (await staffLogin(BASE, '03005555555')).accessToken;
  const cust = await login('0301' + rand());
  await call('PUT', '/me/profile', cust.accessToken, { fullName: 'Reach Customer' });
  const RUN = rand();
  const AT = { lat: 29.9000 + (Number(RUN) % 10) * 0.03, lng: 71.1000 + (Math.floor(Number(RUN) / 10) % 10) * 0.035 };
  // D nearest but never opened; A open, nobody watching; W farthest, open and watching.
  const shops = {};
  for (const [k, dy, open] of [['D', 0.0018, false], ['A', 0.0036, true], ['W', 0.0072, true]]) {
    const phone = '0303' + rand();
    const d = await call('POST', '/admin/stores', admin, { storeName: `Reach ${k} ${RUN}`, ownerName: `Owner ${k}`, ownerCnic: '3630212345679', licenseNo: `DSL-R-${k}`,
      address: 'Test Road, Multan', lat: AT.lat + dy, lng: AT.lng, is24Hours: false, hasOwnRiders: false, ownerIsPharmacist: true, pharmacistRegNo: `PPC-7900${k}`, ownerPhone: phone });
    await call('PATCH', `/admin/stores/${d.storeId}`, admin, { serviceRadiusM: 3000 });
    const t = await login(phone);
    if (open) await call('PATCH', `/stores/${d.storeId}/open`, t.accessToken, { isOpen: true });
    shops[k] = { id: d.storeId, token: t.accessToken, ev: [] };
  }
  const W = shops.W;
  W.s = io(BASE + '/rt', { auth: { token: W.token } }); W.s.onAny((e, p) => W.ev.push([e, p]));
  await sleep(800);
  const fd = new FormData();
  for (const [k, v] of Object.entries({ kind: 'prescription', lat: String(AT.lat), lng: String(AT.lng), addressText: 'House 1, Test Road, Multan' })) fd.append(k, v);
  fd.append('images', new Blob([PNG], { type: 'image/png' }), 'rx.png');
  const rx = await call('POST', '/prescriptions', cust.accessToken, fd);
  const gotW = await waitFor(() => W.ev.some((e) => e[0] === 'rx.new_request' && e[1].requestId === rx.id), 5000);
  ok('open panel (W) gets it first', !!gotW);
  const reason = async () => Object.fromEntries((await call('GET', `/admin/prescriptions/${rx.id}/reach`, admin)).stores
    .filter((s) => s.store_name.endsWith(RUN)).map((s) => [s.store_name.split(' ')[1], s]));
  let r = await reason();
  console.log(Object.entries(r).map(([k, s]) => `  ${k}: ${s.reason}`).join('\n'));
  ok('W shows received, panel open', r.W.got && /panel open now/.test(r.W.reason));
  ok('A shows in line number 1', !r.A.got && /In line, number 1/.test(r.A.reason));
  ok('D shows closed', !r.D.got && /closed/.test(r.D.reason));
  await call('POST', `/pharmacy/${W.id}/rx-requests/${rx.id}/decline`, W.token, { reason: 'not_available' });
  const inbox = async (s) => (await call('GET', `/pharmacy/${s.id}/rx-requests`, s.token)).some((x) => x.id === rx.id);
  ok('after W says no, A gets it', !!(await waitFor(() => inbox(shops.A), 8000)));
  ok('closed D never gets it', !(await inbox(shops.D)));
  r = await reason();
  ok('D still closed in the view', !r.D.got && /closed/.test(r.D.reason));
  W.s.close();
  for (const k of ['A', 'W']) await call('PATCH', `/stores/${shops[k].id}/open`, shops[k].token, { isOpen: false }).catch(() => {});
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
