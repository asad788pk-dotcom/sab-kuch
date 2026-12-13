// Customer accepted pharmacy A's bill; A refuses (or lets the timer run out) -> the same order moves to the next
// pharmacy with a longer timer, the customer only sees "process mein". The new pharmacy may change the bill;
// the customer approves or declines. Needs the API with DEV_OTP_INBOX=true (local-test setup) and psql access
// (sudo -u postgres) to fake an expired timer.
// Usage: node test/handover.js
const { execSync } = require('child_process');
const { staffLogin } = require('./lib/staff'); // admin panel login: password + authenticator
const B = (process.env.API_URL ?? 'http://localhost:4000') + '/v1';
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
const sql = (q) => execSync(`sudo -u postgres psql -d ${process.env.DB_NAME ?? 'sabkuch'} -qAtc "${q}"`).toString().trim();
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
const waitFor = async (fn, ms = 40000) => { for (let t = 0; t < ms; t += 1000) { const v = await fn(); if (v) return v; await sleep(1000); } return null; };

// Far from the demo pharmacies, so only the test shops are in reach.
const CUST = { lat: 30.0500, lng: 71.2500 };
const sendList = (token) => { const fd = new FormData();
  for (const [k, v] of Object.entries({ kind: 'medicine_list', lat: String(CUST.lat), lng: String(CUST.lng), addressText: 'House 9, Test Colony, Multan',
    items: JSON.stringify([{ name: 'Panadol 500mg', quantity: 2, unit: 'strip' }, { name: 'Augmentin 625mg', quantity: 1, unit: 'pack' }]) })) fd.append(k, v);
  return call('POST', '/prescriptions', token, fd); };

(async () => {
  const admin = (await staffLogin(B.replace(/\/v1$/, ''), '03005555555')).accessToken;
  sql(`update stores set is_open = false where store_name like 'Handover Pharmacy %'`); // shops left open by earlier runs
  const shops = [];
  for (const [i, dLat] of [[1, 0.0027], [2, 0.0072], [3, 0.0135]]) { // ~300 m, ~800 m, ~1.5 km
    const phone = '0303' + rand();
    const d = await call('POST', '/admin/stores', admin, { storeName: `Handover Pharmacy ${'ABC'[i - 1]}`, ownerName: 'Owner', ownerCnic: '36302123456' + (70 + i), licenseNo: 'DSL-HO-' + i,
      address: 'Test Colony, Multan', lat: CUST.lat + dLat, lng: CUST.lng, is24Hours: false, hasOwnRiders: false, ownerIsPharmacist: true, pharmacistRegNo: 'PPC-8800' + i, ownerPhone: phone });
    await call('PATCH', `/admin/stores/${d.storeId}`, admin, { serviceRadiusM: 3000 });
    const tok = (await login(phone)).accessToken;
    await call('PATCH', `/stores/${d.storeId}/open`, tok, { isOpen: true });
    shops.push({ id: d.storeId, tok, name: `Handover Pharmacy ${'ABC'[i - 1]}` });
  }
  const [A, Bs, C] = shops;
  const cust = await login('0301' + rand());
  await call('PUT', '/me/profile', cust.accessToken, { fullName: 'Handover Customer' });

  async function orderAtA() {
    const rx = await sendList(cust.accessToken);
    await waitFor(async () => (await call('GET', `/pharmacy/${A.id}/rx-requests`, A.tok)).some((x) => x.id === rx.id));
    await call('POST', `/pharmacy/${A.id}/rx-requests/${rx.id}/accept`, A.tok);
    const q = await call('POST', `/pharmacy/${A.id}/rx-requests/${rx.id}/quotation`, A.tok, {
      lines: [{ ai_line_index: 0, action: 'confirmed', medicine_name: 'Panadol 500mg', quantity: 2, unit_label: 'strip', unit_price: 60 },
              { ai_line_index: 1, action: 'confirmed', medicine_name: 'Augmentin 625mg', quantity: 1, unit_label: 'pack', unit_price: 500 }],
      deliveryMode: 'platform_rider', etaMinutes: 40 });
    const qid = q.quotationId ?? q.id;
    const o = await call('POST', `/quotations/${qid}/accept`, cust.accessToken, { paymentMethod: 'COD' });
    return { rx, orderId: o.orderId };
  }
  const storeHas = async (s, id) => (await call('GET', `/orders/store/${s.id}`, s.tok)).some((x) => x.id === id && x.status === 'placed');

  console.log('--- 1. Pharmacy A refuses: order moves to B, customer sees nothing new');
  const o1 = await orderAtA();
  const before = await call('GET', `/orders/${o1.orderId}`, cust.accessToken);
  ok('order is at A', await storeHas(A, o1.orderId));
  const c0 = await call('GET', `/orders/${o1.orderId}`, cust.accessToken); // the code name the customer knows (never the real name)
  await call('POST', `/orders/${o1.orderId}/reject`, A.tok, { reason: 'Augmentin khatam' });
  ok('A no longer has it', !(await storeHas(A, o1.orderId)));
  ok('B has it now', await storeHas(Bs, o1.orderId));
  const c1 = await call('GET', `/orders/${o1.orderId}`, cust.accessToken);
  ok('customer: still placed', c1.status === 'placed', c1.status);
  ok('customer: same pharmacy code name as the bill they accepted', c1.store_name === c0.store_name && c1.store_name !== A.name && /#[0-9A-F]{4}$/.test(c1.store_name), c1.store_name);
  ok('customer: same total', c1.total_amount === before.total_amount, c1.total_amount);
  ok('customer: label "Order process mein hai"', c1.timer_label === 'Order process mein hai', c1.timer_label);
  ok('customer: no handover details leak', c1.handover_count === undefined && c1.original_store_id === undefined);
  const mins = (new Date(c1.timer_due_at) - new Date(c1.timer_started_at)) / 60000;
  ok('B gets the longer timer (8 min)', mins === 8, `${mins} min`);
  const b1 = await call('GET', `/orders/${o1.orderId}`, Bs.tok);
  ok('B sees the verified list with prices', b1.items.length === 2 && b1.items.some((i) => i.product_name.startsWith('Panadol') && Number(i.unit_price) === 60));
  ok('B sees the customer\'s own list / photos', !!b1.rx && (b1.rx.customer_items?.length === 2 || b1.rx.image_urls?.length > 0));
  ok('B learns it came from another pharmacy, not which one', b1.handovers.length === 1 && !b1.handovers[0].from_store);
  const list = await call('GET', '/admin/cities/1/orders', admin).catch(() => []);
  const row = list.find((x) => x.id === o1.orderId);
  ok('admin sees the switch', !!row && row.handover_count === 1 && /Handover Pharmacy A \(mana kiya\)/.test(row.handover_trail ?? ''), row?.handover_trail);
  const audit = sql(`select count(*) from audit_logs where entity_id='${o1.orderId}' and action='order.handover'`);
  ok('audit log has the switch', audit === '1');

  console.log('--- 2. B changes the bill: customer must approve');
  const ch = await call('POST', `/orders/${o1.orderId}/changes`, Bs.tok, { lines: [
    { name: 'Panadol 500mg', label: 'strip', quantity: 2, unitPrice: 60 },
    { name: 'Amoxil 500mg', label: 'pack', quantity: 1, unitPrice: 420, note: 'Augmentin 625mg available nahi thi, is ki jagah yeh' }] });
  let blocked = false; try { await call('POST', `/orders/${o1.orderId}/accept`, Bs.tok); } catch { blocked = true; }
  ok('B cannot accept while the customer decides', blocked);
  const c2 = await call('GET', `/orders/${o1.orderId}`, cust.accessToken);
  ok('customer sees the change with the note', c2.pending_change?.id === ch.changeId && c2.pending_change.new_items.some((l) => /available nahi/.test(l.note ?? '')));
  ok('new total = 120 + 420 + delivery', Number(c2.pending_change.new_total) === 540 + Number(c2.delivery_fee), c2.pending_change.new_total);
  await call('POST', `/orders/${o1.orderId}/changes/${ch.changeId}/approve`, cust.accessToken);
  const c3 = await call('GET', `/orders/${o1.orderId}`, cust.accessToken);
  ok('approved: order accepted with the new bill', c3.status === 'accepted' && c3.items.some((i) => i.product_name === 'Amoxil 500mg') && Number(c3.total_amount) === 540 + Number(c3.delivery_fee), `${c3.status} ${c3.total_amount}`);

  console.log('--- 3. A refuses, B lets the timer run out -> C; C refuses -> closed');
  const o2 = await orderAtA();
  await call('POST', `/orders/${o2.orderId}/reject`, A.tok, {});
  ok('B has order 2', await storeHas(Bs, o2.orderId));
  sql(`update orders set placed_at = now() - interval '30 minutes' where id='${o2.orderId}'`);
  ok('after B\'s timer: C has it', !!(await waitFor(() => storeHas(C, o2.orderId), 30000)));
  await call('POST', `/orders/${o2.orderId}/reject`, C.tok, {});
  const c4 = await call('GET', `/orders/${o2.orderId}`, cust.accessToken);
  ok('no pharmacy left: customer told kindly', c4.status === 'rejected' && /koi pharmacy/.test(c4.cancel_reason ?? ''), `${c4.status} ${c4.cancel_reason}`);

  console.log('--- 4. Customer declines a change -> order cancelled');
  const o3 = await orderAtA();
  await call('POST', `/orders/${o3.orderId}/reject`, A.tok, {});
  const ch3 = await call('POST', `/orders/${o3.orderId}/changes`, Bs.tok, { lines: [{ name: 'Panadol 500mg', label: 'strip', quantity: 1, unitPrice: 60, note: 'Sirf 1 strip hai' }] });
  await call('POST', `/orders/${o3.orderId}/changes/${ch3.changeId}/decline`, cust.accessToken);
  const c5 = await call('GET', `/orders/${o3.orderId}`, cust.accessToken);
  ok('declined: order cancelled', c5.status === 'cancelled', c5.status);

  console.log(failures ? `\n${failures} FAILED` : '\nALL PASS');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
