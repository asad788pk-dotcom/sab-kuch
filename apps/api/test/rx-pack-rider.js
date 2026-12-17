// After the customer accepts a pharmacy's bill, the pharmacy does not accept again: packing starts at once
// (ORDER_PACK_MIN). While packing, the pharmacy can call the nearest rider, who travels while it packs; the rider
// can't pick up until the pack is marked ready. If no rider was called, marking it packed calls one (as before).
// A bill whose quantities the customer changed still waits for the pharmacist's check.
// Needs the API with DEV_OTP_INBOX=true and DEMO_DATA=true (local-test setup). Usage: node test/rx-pack-rider.js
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
  if (!r.ok) { const e = new Error(`${method} ${path} -> ${r.status} ${t}`); e.status = r.status; e.body = j; throw e; }
  return j;
}
async function login(phone) {
  try { await call('POST', '/auth/otp/request', null, { phone }); }
  catch (e) { if (e.status !== 429) throw e; await sleep((Number(e.body?.retryAfterSec) || 60) * 1000 + 500); await call('POST', '/auth/otp/request', null, { phone }); }
  const want = '+92' + phone.slice(1);
  const code = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop().code;
  return (await call('POST', '/auth/otp/verify', null, { phone, code })).accessToken;
}
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
const waitFor = async (fn, ms = 15000, step = 200) => { for (let t = 0; t < ms; t += step) { const v = await fn(); if (v) return v; await sleep(step); } return null; };
const PH = 'aaaaaaaa-0000-0000-0000-000000000001';
const NEAR_PH = { lat: 30.2171, lng: 71.4831 };   // right next to the demo pharmacy, so it is asked first

(async () => {
  const cust = await login('0301' + rand());
  await call('PUT', '/me/profile', cust, { fullName: 'Pack Rider Customer' });
  const pharm = await login('03002222222'), r1 = await login('03003333333'), r2 = await login('03007777777');
  await call('PATCH', `/stores/${PH}/open`, pharm, { isOpen: true });
  const ev = [];
  for (const [name, t] of [['r1', r1], ['r2', r2], ['ph', pharm]]) { const s = io(BASE + '/rt', { auth: { token: t } }); s.onAny((e, p) => ev.push([name, e, p])); }
  for (const r of [r1, r2]) {
    await call('POST', '/rider/online', r, { online: true });
    await call('POST', '/rider/location', r, { points: [{ lat: 30.205, lng: 71.474 }] });
  }
  await sleep(600);

  const billFor = async (items) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ kind: 'medicine_list', lat: String(NEAR_PH.lat), lng: String(NEAR_PH.lng), addressText: 'House 9, Gulgasht Colony, Multan',
      items: JSON.stringify(items.map(([name, quantity]) => ({ name, quantity, unit: 'strip' }))) })) fd.append(k, v);
    const rx = await call('POST', '/prescriptions', cust, fd);
    await call('POST', `/pharmacy/${PH}/rx-requests/${rx.id}/accept`, pharm);
    const lines = items.map(([name, qty], i) => ({ ai_line_index: i, action: 'confirmed', medicine_name: name, quantity: qty, unit_label: 'strip', unit_price: 200 + i * 50 }));
    const q = await call('POST', `/pharmacy/${PH}/rx-requests/${rx.id}/quotation`, pharm, { lines, deliveryMode: 'platform_rider' });
    return { rx, quotationId: q.quotationId };
  };
  const row = async (id) => (await call('GET', `/orders/store/${PH}`, pharm)).find((o) => o.id === id);

  console.log('--- 1. Customer accepts the bill: packing starts, no second accept');
  const a = await billFor([['Risek 20mg', 2], ['Augmentin 625mg', 1]]);
  const o1 = await call('POST', `/quotations/${a.quotationId}/accept`, cust, { paymentMethod: 'COD' });
  ok('order goes straight to packing', o1.status === 'accepted', o1.status);
  ok('pharmacy is told to pack', !!(await waitFor(() => ev.find((e) => e[0] === 'ph' && e[1] === 'order.new' && e[2].orderId === o1.orderId && e[2].packNow))));
  let r = await row(o1.orderId);
  const packMin = (new Date(r.timer_due_at) - new Date(r.timer_started_at)) / 60000;
  ok('pharmacy sees the packing timer (9 min)', r.status === 'accepted' && Math.round(packMin) === 9, `${r.timer_label}, ${packMin} min`);
  try { await call('POST', `/orders/${o1.orderId}/accept`, pharm); ok('no second accept is asked', false); }
  catch (e) { ok('no second accept is asked', e.status === 409); }

  console.log('--- 2. Pharmacy calls a rider while packing');
  ok('"call rider" shows (no rider yet)', r.has_rider === false && r.rider_called === false);
  await Promise.all([1, 2, 3].map(() => call('POST', `/orders/${o1.orderId}/request-platform-rider`, pharm).catch(() => null)));
  const off = await waitFor(() => ev.find((e) => e[1] === 'dispatch.offer' && e[2].orderId === o1.orderId));
  ok('nearest rider is asked at once, while packing', !!off);
  await sleep(800);
  ok('only one rider is asked at a time', ev.filter((e) => e[1] === 'dispatch.offer' && e[2].orderId === o1.orderId).length === 1);
  r = await row(o1.orderId);
  ok('panel shows "asking a rider"', r.rider_called === true && r.has_rider === false);
  const rider = off[0] === 'r1' ? r1 : r2, other = off[0] === 'r1' ? r2 : r1;
  await call('POST', `/rider/offers/${off[2].offerId}/respond`, rider, { accept: true });
  r = await row(o1.orderId);
  ok('rider has it, pharmacy still packing', r.status === 'accepted' && r.has_rider === true, r.status);
  const jobs = await call('GET', '/rider/jobs', rider);
  ok('rider app shows the job (go to the pharmacy)', jobs.some((j) => j.id === o1.orderId));
  try { await call('POST', `/rider/orders/${o1.orderId}/picked-up`, rider); ok('rider cannot pick up before it is packed', false); }
  catch (e) { ok('rider cannot pick up before it is packed', e.status === 409); }
  await call('POST', `/orders/${o1.orderId}/ready`, pharm);
  r = await row(o1.orderId);
  ok('packed: goes to the rider already coming (no new search)', r.status === 'rider_assigned', r.status);
  await sleep(500);
  ok('no second rider asked', ev.filter((e) => e[1] === 'dispatch.offer' && e[2].orderId === o1.orderId).length === 1);
  await call('POST', `/rider/orders/${o1.orderId}/picked-up`, rider);
  const otp = (await call('GET', `/orders/${o1.orderId}`, cust)).delivery_otp;
  await call('POST', `/rider/orders/${o1.orderId}/deliver`, rider, { otp });
  ok('delivered', (await row(o1.orderId)).status === 'delivered');

  console.log('--- 3. Pharmacy never calls a rider: packing done calls one, as before');
  const b = await billFor([['Panadol 500mg', 1]]);
  const o2 = await call('POST', `/quotations/${b.quotationId}/accept`, cust, { paymentMethod: 'COD' });
  ok('straight to packing', o2.status === 'accepted');
  await sleep(1000);
  ok('no rider asked while packing', !ev.some((e) => e[1] === 'dispatch.offer' && e[2].orderId === o2.orderId));
  await call('POST', `/orders/${o2.orderId}/ready`, pharm);
  const off2 = await waitFor(() => ev.find((e) => e[1] === 'dispatch.offer' && e[2].orderId === o2.orderId));
  ok('packed: a rider is asked', !!off2);
  if (off2) await call('POST', `/rider/offers/${off2[2].offerId}/respond`, off2[0] === 'r1' ? r1 : r2, { accept: true });
  ok('rider assigned', (await row(o2.orderId)).status === 'rider_assigned');
  if (off2) {   // finish the trip so the riders are free for other tests
    const rt = off2[0] === 'r1' ? r1 : r2;
    await call('POST', `/rider/orders/${o2.orderId}/picked-up`, rt);
    await call('POST', `/rider/orders/${o2.orderId}/deliver`, rt, { otp: (await call('GET', `/orders/${o2.orderId}`, cust)).delivery_otp });
  }

  console.log('--- 4. Customer changed quantities: pharmacist still checks first');
  const c = await billFor([['Brufen 400mg', 1]]);
  const view = await call('GET', `/prescriptions/${c.rx.id}`, cust);
  const item = view.quotations.find((x) => x.id === c.quotationId).items[0];
  const o3 = await call('POST', `/quotations/${c.quotationId}/accept`, cust, { paymentMethod: 'COD', items: [{ id: item.id, quantity: 3 }] });
  ok('changed bill waits for the pharmacist', o3.status === 'placed', o3.status);
  await call('POST', `/orders/${o3.orderId}/accept`, pharm);
  ok('pharmacist accepts it, then packing', (await row(o3.orderId)).status === 'accepted');
  await call('POST', `/orders/${o3.orderId}/reject`, pharm, { reason: 'test cleanup' }).catch(() => null);

  for (const t of [r1, r2]) await call('POST', '/rider/online', t, { online: false }).catch(() => null);
  console.log(failures ? `\n${failures} FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
