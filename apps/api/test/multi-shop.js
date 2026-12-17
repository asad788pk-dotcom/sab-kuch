// One cart, several shops, one payment ("Meri cart").
//   A customer fills carts at a cosmetics shop, a sabzi shop and a pharmacy (medicine without prescription),
//   keeps a pharmacist's prescription bill in the same cart, checks out ONCE (cash), and gets one bill per shop.
//   Each shop accepts its own part; one rider collects from the shops (asked first for the next shop); a shop
//   whose pack goes with another rider pays that rider the normal fee. Each shop's account gets only its own bill.
// Needs the API running with DEV_OTP_INBOX=true and DEMO_DATA=true (local-test setup). Usage: node test/multi-shop.js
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
  // A number asked for a code a moment ago (an earlier test run) waits for the resend timer.
  try { await call('POST', '/auth/otp/request', null, { phone }); }
  catch (e) { if (e.status !== 429) throw e; await sleep((Number(e.body?.retryAfterSec) || 60) * 1000 + 500); await call('POST', '/auth/otp/request', null, { phone }); }
  const want = '+92' + phone.slice(1);
  const code = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop().code;
  return (await call('POST', '/auth/otp/verify', null, { phone, code })).accessToken;
}
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
const waitFor = async (fn, ms = 15000) => { for (let t = 0; t < ms; t += 250) { const v = fn(); if (v) return v; await sleep(250); } return null; };
const COS = 'aaaaaaaa-0000-0000-0000-000000000041', VEG = 'aaaaaaaa-0000-0000-0000-000000000042', PH = 'aaaaaaaa-0000-0000-0000-000000000001';
const AT = { lat: 30.207, lng: 71.474 };   // a house between the demo shops in Multan

(async () => {
  const cust = await login('0301' + rand());
  await call('PUT', '/me/profile', cust, { fullName: 'Multi Shop Customer' });
  const cos = await login('03000000041'), veg = await login('03000000042'), pharm = await login('03002222222');
  const r1 = await login('03003333333'), r2 = await login('03007777777');
  for (const [t, s] of [[cos, COS], [veg, VEG], [pharm, PH]]) await call('PATCH', `/stores/${s}/open`, t, { isOpen: true });
  const ev = [];
  for (const [name, t] of [['r1', r1], ['r2', r2], ['cust', cust]]) { const s = io(BASE + '/rt', { auth: { token: t } }); s.onAny((e, p) => ev.push([name, e, p])); }
  await sleep(600);
  const variant = async (store, name) => (await call('GET', `/stores/${store}/products?q=${encodeURIComponent(name)}`))[0].variants[0];

  console.log('--- 1. Three shops in one cart, plus a pharmacist bill');
  const lip = await variant(COS, 'Lipstick'), aloo = await variant(VEG, 'Aloo'), pan = await variant(PH, 'Panadol');
  await call('PUT', `/carts/${COS}/items`, cust, { variantId: lip.id, quantity: 1 });
  await call('PUT', `/carts/${VEG}/items`, cust, { variantId: aloo.id, quantity: 2 });
  await call('PUT', `/carts/${PH}/items`, cust, { variantId: pan.id, quantity: 2 });
  const fd = new FormData();
  // A prescription goes to the nearest pharmacy first: send it from right next to the demo pharmacy so it gets it.
  const NEAR_PH = { lat: 30.2171, lng: 71.4831 };
  for (const [k, v] of Object.entries({ kind: 'medicine_list', lat: String(NEAR_PH.lat), lng: String(NEAR_PH.lng), addressText: 'House 9, Gulgasht Colony, Multan',
    items: JSON.stringify([{ name: 'Risek 20mg', quantity: 2, unit: 'strip' }, { name: 'Augmentin 625mg', quantity: 1, unit: 'strip' }]) })) fd.append(k, v);
  const rx = await call('POST', '/prescriptions', cust, fd);
  await call('POST', `/pharmacy/${PH}/rx-requests/${rx.id}/accept`, pharm);
  const line = (i, name, qty, price) => ({ ai_line_index: i, action: 'confirmed', medicine_name: name, quantity: qty, unit_label: 'strip', unit_price: price });
  const qr = await call('POST', `/pharmacy/${PH}/rx-requests/${rx.id}/quotation`, pharm, { lines: [line(0, 'Risek 20mg', 2, 260), line(1, 'Augmentin 625mg', 1, 380)], deliveryMode: 'platform_rider' });
  const view = await call('GET', `/prescriptions/${rx.id}`, cust);
  const q = { quotationId: qr.quotationId, items: view.quotations.find((x) => x.id === qr.quotationId).items };
  const risek = q.items.find((i) => /risek/i.test(i.medicine_name));
  let waiting = await call('GET', '/me/waiting-answers', cust);
  ok('bill rings before it is in the cart', waiting.quotes.some((x) => x.quotation_id === q.quotationId));
  // More than the pharmacist quoted is allowed now: the order reaches the pharmacy marked "updated" for a check.
  await call('PUT', `/basket/quotations/${q.quotationId}`, cust, { items: [{ id: risek.id, quantity: 5 }] });
  let kept = await call('GET', '/basket', cust);
  ok('raising a quantity in the cart is accepted (Risek 5)', kept.parts.find((p) => p.kind === 'rx')?.items.some((i) => /risek/i.test(i.name) && i.quantity === 5 && i.quotedQuantity === 2));
  await call('PUT', `/basket/quotations/${q.quotationId}`, cust, { items: [{ id: risek.id, quantity: 1 }] });
  waiting = await call('GET', '/me/waiting-answers', cust);
  ok('bill kept in the cart stops ringing', !waiting.quotes.some((x) => x.quotation_id === q.quotationId));

  console.log('--- 2. The one cart, with delivery for the address');
  let b = await call('GET', `/basket?lat=${AT.lat}&lng=${AT.lng}`, cust);
  ok('4 parts (3 shops + 1 prescription bill)', b.parts.length === 4, b.parts.map((p) => `${p.storeName}=${p.subtotal}+${p.deliveryFee}`).join(', '));
  ok('customer sees only code names', b.parts.every((p) => /#[0-9A-F]{4}$/.test(p.storeName)));
  ok('rx part shows only the kept quantity (Risek 1 + Augmentin 1 = 640)', b.parts.find((p) => p.kind === 'rx')?.subtotal === 640);
  const full = b.parts.filter((p) => p.deliveryFee === p.deliveryFeeNormal && p.deliveryFeeNormal > b.stopFee);
  ok('one main delivery, the rest small extra stops', full.length === 1 && b.parts.filter((p) => p !== full[0]).every((p) => p.deliveryFee <= b.stopFee), `stopFee ${b.stopFee}`);
  ok('saving shown', b.deliverySaving > 0, `saving Rs ${b.deliverySaving}`);
  ok('one total = saman + delivery', b.total === Math.round((b.subtotal + b.deliveryFee) * 100) / 100, `total Rs ${b.total}`);
  ok('no internal fields leak', !('_lines' in b.parts[0]) && !('_citySlug' in b.parts[0]));

  console.log('--- 3. A closed shop blocks only with its name, nothing is ordered');
  await call('PATCH', `/stores/${VEG}/open`, veg, { isOpen: false });
  try { await call('POST', '/basket/checkout', cust, { addressText: 'House 9, Gulgasht Colony, Multan', ...AT, paymentMethod: 'COD' }); ok('closed shop refuses the checkout', false); }
  catch (e) { ok('closed shop refuses the checkout, naming the shop', e.status === 400 && /#[0-9A-F]{4}: Dukaan abhi band/.test(e.message), e.message.slice(-90)); }
  ok('nothing was ordered', (await call('GET', '/order-groups/mine', cust)).length === 0);
  await call('PATCH', `/stores/${VEG}/open`, veg, { isOpen: true });
  try { await call('POST', '/basket/checkout', cust, { addressText: 'House 9, Gulgasht', ...AT, paymentMethod: 'JAZZCASH' }); ok('online payment off for now', false); }
  catch (e) { ok('online payment off for now (cash only)', e.status === 400); }

  console.log('--- 4. Checkout once');
  const g = await call('POST', '/basket/checkout', cust, { addressText: 'House 9, Gulgasht Colony, Multan', ...AT, paymentMethod: 'COD', note: 'Gate par bell' });
  ok('one order, four bills', g.orders.length === 4 && new Set(g.orders.map((o) => o.orderNumber)).size === 4, `${g.groupNumber}: ${g.orders.map((o) => o.orderNumber).join(', ')}`);
  ok('group number', /^G-MUL-\d{6}-\d{5}$/.test(g.groupNumber));
  ok('total matches the cart', g.total === b.total, `Rs ${g.total}`);
  b = await call('GET', '/basket', cust);
  ok('cart is empty after the order', b.parts.length === 0);
  const gv = await call('GET', `/order-groups/${g.groupId}`, cust);
  ok('each shop has its own bill with its items', gv.orders.every((o) => o.items.length >= 1 && o.store_name));
  ok('sum of bills = one payment', Math.abs(gv.orders.reduce((t, o) => t + o.total_amount, 0) - gv.total_amount) < 0.01);
  ok('rx bill became an accepted quotation order', gv.orders.some((o) => o.order_flow === 'prescription_quote'));
  const mine = await call('GET', '/orders/mine', cust);
  ok('order list shows the group number', mine.filter((o) => o.group_number === g.groupNumber).length === 4);
  try { await call('GET', `/order-groups/${g.groupId}`, await login('0301' + rand())); ok('stranger cannot open the order', false); }
  catch (e) { ok('stranger cannot open the order', e.status === 403); }

  console.log('--- 5. Each shop approves its own part; one rider collects');
  const parts = [];
  for (const o of gv.orders) {
    const full = await call('GET', `/orders/${o.id}`, pharm).catch(() => null) ?? await call('GET', `/orders/${o.id}`, cos).catch(() => null) ?? await call('GET', `/orders/${o.id}`, veg).catch(() => null);
    parts.push({ ...o, storeToken: full.store_id === COS ? cos : full.store_id === VEG ? veg : pharm, storeId: full.store_id });
  }
  for (const r of [r1, r2]) {
    await call('POST', '/rider/online', r, { online: true });
    await call('POST', '/rider/location', r, { points: [{ lat: 30.205, lng: 71.474 }] });
  }
  // The customer changed a quantity on the pharmacist's bill (step 2), so the pharmacist checks it before packing.
  ok('changed rx bill waits for the pharmacist', parts.filter((p) => p.order_flow === 'prescription_quote').every((p) => p.status === 'placed'));
  for (const p of parts) if (p.status === 'placed') await call('POST', `/orders/${p.id}/accept`, p.storeToken);
  // First shop ready: any nearby rider. Take whoever got it.
  await call('POST', `/orders/${parts[0].id}/ready`, parts[0].storeToken);
  const o1 = await waitFor(() => ev.find((e) => e[1] === 'dispatch.offer' && e[2].orderId === parts[0].id));
  ok('first shop: a rider is offered the job', !!o1);
  // The shop presses "find a rider" again while the offer is open: still one rider at a time.
  await Promise.all([1, 2, 3].map(() => call('POST', `/orders/${parts[0].id}/request-platform-rider`, parts[0].storeToken).catch(() => null)));
  await sleep(800);
  ok('only one rider is offered it at a time', ev.filter((e) => e[1] === 'dispatch.offer' && e[2].orderId === parts[0].id).length === 1);
  const lead = o1[0] === 'r1' ? r1 : r2, leadName = o1[0], other = o1[0] === 'r1' ? r2 : r1, otherName = o1[0] === 'r1' ? 'r2' : 'r1';
  await call('POST', `/rider/offers/${o1[2].offerId}/respond`, lead, { accept: true });
  // Second shop ready: the same rider is asked first (same trip), with the small extra-stop fee.
  await call('POST', `/orders/${parts[1].id}/ready`, parts[1].storeToken);
  const o2 = await waitFor(() => ev.find((e) => e[1] === 'dispatch.offer' && e[2].orderId === parts[1].id));
  ok('second shop: the same rider is asked first', o2?.[0] === leadName && o2[2].sameTrip === true, o2 && `fee Rs ${o2[2].riderFee}`);
  await call('POST', `/rider/offers/${o2[2].offerId}/respond`, lead, { accept: true });
  let d2 = await call('GET', `/orders/${parts[1].id}`, parts[1].storeToken);
  ok('same-trip rider keeps the small extra-stop share', Number(d2.rider_fee) <= b.stopFee && Number(d2.rider_fee_solo) > Number(d2.rider_fee),
    `fee ${d2.rider_fee} (solo ${d2.rider_fee_solo})`);
  // Third shop: the same rider says no -> another rider takes it and earns the normal (solo) fee.
  await call('POST', `/orders/${parts[2].id}/ready`, parts[2].storeToken);
  const o3 = await waitFor(() => ev.find((e) => e[1] === 'dispatch.offer' && e[2].orderId === parts[2].id));
  ok('third shop: same rider asked first again', o3?.[0] === leadName && o3[2].sameTrip === true);
  await call('POST', `/rider/offers/${o3[2].offerId}/respond`, lead, { accept: false });
  const o3b = await waitFor(() => ev.find((e) => e[1] === 'dispatch.offer' && e[2].orderId === parts[2].id && e[0] === otherName));
  ok('after a no, another rider is offered it with the full fee', !!o3b && !o3b[2].sameTrip && o3b[2].riderFee > b.stopFee, o3b && `fee Rs ${o3b[2].riderFee}`);
  if (o3b) await call('POST', `/rider/offers/${o3b[2].offerId}/respond`, other, { accept: true });
  const d3 = await call('GET', `/orders/${parts[2].id}`, parts[2].storeToken);
  const third = gv.orders.find((o) => o.id === parts[2].id);
  ok('separate rider earns the normal fee, company pays the difference', Number(d3.rider_fee) === Number(d3.rider_fee_solo) && Number(d3.rider_fee) > Number(third.delivery_fee) * 0.8 - 0.01,
    `rider ${d3.rider_fee}, customer paid ${third.delivery_fee}`);
  await call('POST', `/orders/${parts[3].id}/ready`, parts[3].storeToken);
  const o4 = await waitFor(() => ev.find((e) => e[1] === 'dispatch.offer' && e[2].orderId === parts[3].id));
  await call('POST', `/rider/offers/${o4[2].offerId}/respond`, o4[0] === 'r1' ? r1 : r2, { accept: true });

  console.log('--- 6. Deliver each pack with its code; each shop gets exactly its own bill');
  const before = {};
  for (const s of [COS, VEG, PH]) before[s] = Number((await call('GET', `/stores/${s}/wallet`, s === COS ? cos : s === VEG ? veg : pharm)).balance);
  let v2 = await call('GET', `/order-groups/${g.groupId}`, cust);
  for (const o of v2.orders) {
    const tok = (await riderOf(o.id)) === 'r1' ? r1 : r2;
    await call('POST', `/rider/orders/${o.id}/picked-up`, tok);
    const otp = (await call('GET', `/order-groups/${g.groupId}`, cust)).orders.find((x) => x.id === o.id).delivery_otp;
    await call('POST', `/rider/orders/${o.id}/deliver`, tok, { otp });
  }
  v2 = await call('GET', `/order-groups/${g.groupId}`, cust);
  ok('whole order delivered', v2.status === 'delivered', v2.status);
  for (const s of [COS, VEG, PH]) {
    const after = Number((await call('GET', `/stores/${s}/wallet`, s === COS ? cos : s === VEG ? veg : pharm)).balance);
    const ords = [];
    for (const o of v2.orders) { const f = await call('GET', `/orders/${o.id}`, s === COS ? cos : s === VEG ? veg : pharm).catch(() => null); if (f && f.store_id === s) ords.push(f); }
    const want = ords.reduce((t, f) => t + Number(f.subtotal) - Number(f.discount_amount ?? 0) - Number(f.commission_amount), 0);
    ok(`shop ${s.slice(-2)}: account got only its own bills (after commission)`, Math.abs(after - before[s] - want) < 0.01, `+${(after - before[s]).toFixed(2)} for ${ords.length} bill(s)`);
  }

  console.log('--- 7. Cancel a whole new order before shops start');
  await call('PUT', `/carts/${COS}/items`, cust, { variantId: lip.id, quantity: 1 });
  await call('PUT', `/carts/${VEG}/items`, cust, { variantId: aloo.id, quantity: 1 });
  const g2 = await call('POST', '/basket/checkout', cust, { addressText: 'House 9, Gulgasht Colony, Multan', ...AT, paymentMethod: 'COD' });
  const c2 = await call('POST', `/order-groups/${g2.groupId}/cancel`, cust, { reason: 'test' });
  ok('both shops cancelled', c2.cancelled === 2 && (await call('GET', `/order-groups/${g2.groupId}`, cust)).status === 'cancelled');

  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);

  async function riderOf(orderId) {
    const accepted = ev.filter((e) => e[1] === 'dispatch.offer' && e[2].orderId === orderId);
    for (const e of accepted.reverse()) {
      const tok = e[0] === 'r1' ? r1 : r2;
      try { const o = await call('GET', `/orders/${orderId}`, tok); if (o) return e[0]; } catch { /* not this rider's */ }
    }
    return 'r1';
  }
})().catch((e) => { console.error(e); process.exit(1); });
