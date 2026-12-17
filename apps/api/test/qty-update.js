// "Order update": on a pharmacist's bill the customer can raise or lower a medicine's quantity (1 patta -> 2)
// and order at once. The order reaches the pharmacy marked as updated: each line keeps the bill's quantity
// next to the new one, removed medicines are listed, the bill total follows the new quantities, and the
// socket event says "updated". The pharmacist then accepts and packs the new quantity (or changes the bill).
// Short of a raised medicine, the pharmacy sends what it has (never below the bill's quantity): the bill,
// commission and stock follow, and the customer is told which medicine is short and what is coming.
// Needs the API running with DEV_OTP_INBOX=true and DEMO_DATA=true (local-test setup). Usage: node test/qty-update.js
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
const PH = 'aaaaaaaa-0000-0000-0000-000000000001';
const AT = { lat: 30.2171, lng: 71.4831 };   // right next to the demo pharmacy: a prescription goes to the nearest pharmacy first
const line = (i, name, qty, price) => ({ ai_line_index: i, action: 'confirmed', medicine_name: name, quantity: qty, unit_label: 'strip', unit_price: price });

async function billFor(cust, pharm, items, lines) {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ kind: 'medicine_list', lat: String(AT.lat), lng: String(AT.lng), addressText: 'House 9, Gulgasht Colony, Multan',
    items: JSON.stringify(items) })) fd.append(k, v);
  const rx = await call('POST', '/prescriptions', cust, fd);
  await call('POST', `/pharmacy/${PH}/rx-requests/${rx.id}/accept`, pharm);
  const qr = await call('POST', `/pharmacy/${PH}/rx-requests/${rx.id}/quotation`, pharm, { lines, deliveryMode: 'platform_rider' });
  const view = await call('GET', `/prescriptions/${rx.id}`, cust);
  return { quotationId: qr.quotationId, items: view.quotations.find((x) => x.id === qr.quotationId).items };
}

(async () => {
  const cust = await login('0301' + rand());
  await call('PUT', '/me/profile', cust, { fullName: 'Qty Update Customer' });
  const pharm = await login('03002222222');
  await call('PATCH', `/stores/${PH}/open`, pharm, { isOpen: true });
  const ev = [];
  const sock = io(BASE + '/rt', { auth: { token: pharm } });
  sock.onAny((e, p) => ev.push([e, p]));
  await sleep(600);

  console.log('--- 1. Customer raises Risek 1 -> 2, lowers Augmentin 2 -> 1, removes Panadol, orders at once');
  const q = await billFor(cust, pharm,
    [{ name: 'Risek 20mg', quantity: 1, unit: 'strip' }, { name: 'Augmentin 625mg', quantity: 2, unit: 'strip' }, { name: 'Panadol 500mg', quantity: 1, unit: 'strip' }],
    [line(0, 'Risek 20mg', 1, 260), line(1, 'Augmentin 625mg', 2, 380), line(2, 'Panadol 500mg', 1, 35)]);
  const id = (re) => q.items.find((i) => re.test(i.medicine_name)).id;
  const ord = await call('POST', `/quotations/${q.quotationId}/accept`, cust, { paymentMethod: 'COD',
    items: [{ id: id(/risek/i), quantity: 2 }, { id: id(/augmentin/i), quantity: 1 }, { id: id(/panadol/i), quantity: 0 }] });
  ok('raised order is placed (not refused)', ord.status === 'placed', JSON.stringify(ord));

  console.log('--- 2. Pharmacy sees "order update hua" with the changes and the new bill');
  const ev1 = await (async () => { for (let t = 0; t < 40; t++) { const e = ev.find(([n, p]) => n === 'order.new' && p.orderId === ord.orderId); if (e) return e; await sleep(250); } return null; })();
  ok('pharmacy gets order.new marked updated', ev1?.[1]?.updated === true, JSON.stringify(ev1?.[1]));
  const list = await call('GET', `/orders/store/${PH}`, pharm);
  ok('order list row marked customer_changed', list.find((o) => o.id === ord.orderId)?.customer_changed === true);
  const o = await call('GET', `/orders/${ord.orderId}`, pharm);
  const it = (re) => o.items.find((i) => re.test(i.product_name));
  ok('Risek: bill 1, now 2', it(/risek/i)?.quoted_quantity === 1 && it(/risek/i)?.quantity === 2);
  ok('Augmentin: bill 2, now 1', it(/augmentin/i)?.quoted_quantity === 2 && it(/augmentin/i)?.quantity === 1);
  ok('Panadol listed as removed', o.removed_items?.some((r) => /panadol/i.test(r.name) && r.quantity === 1), JSON.stringify(o.removed_items));
  ok('bill follows the new quantities (2x260 + 1x380 = 900)', Number(o.subtotal) === 900, `subtotal ${o.subtotal}`);
  const c = await call('GET', `/orders/${ord.orderId}`, cust);
  ok('customer sees the same updated bill', Number(c.subtotal) === 900 && c.items.length === 2);

  console.log('--- 3. Pharmacist accepts the updated order and packs the new quantity');
  await call('POST', `/orders/${ord.orderId}/accept`, pharm);
  const a = await call('GET', `/orders/${ord.orderId}`, pharm);
  ok('accepted with the new quantities', a.status === 'accepted' && a.items.find((i) => /risek/i.test(i.product_name)).quantity === 2);

  console.log('--- 4. An unchanged bill is a normal order (not marked updated)');
  const q2 = await billFor(cust, pharm, [{ name: 'Brufen 400mg', quantity: 1, unit: 'strip' }], [line(0, 'Brufen 400mg', 1, 90)]);
  const ord2 = await call('POST', `/quotations/${q2.quotationId}/accept`, cust, { paymentMethod: 'COD' });
  const o2 = await call('GET', `/orders/${ord2.orderId}`, pharm);
  ok('same bill -> not marked updated', o2.customer_changed === false && o2.items[0].quoted_quantity === 1 && (o2.removed_items ?? []).length === 0);
  await call('POST', `/orders/${ord2.orderId}/reject`, pharm, { reason: 'test' }).catch(() => {});

  console.log('--- 5. A medicine that is not on the bill is refused');
  const q3 = await billFor(cust, pharm, [{ name: 'Risek 20mg', quantity: 1, unit: 'strip' }], [line(0, 'Risek 20mg', 1, 260)]);
  try { await call('POST', `/quotations/${q3.quotationId}/accept`, cust, { paymentMethod: 'COD', items: [{ id: q.items[0].id, quantity: 3 }] }); ok('foreign line refused', false); }
  catch (e) { ok('foreign line refused', e.status === 400); }

  console.log('--- 6. Pharmacy is short of raised medicines: sends what it has, the customer is told');
  const cev = [];
  const csock = io(BASE + '/rt', { auth: { token: cust } });
  csock.onAny((e, p) => cev.push([e, p]));
  await sleep(600);
  const q4 = await billFor(cust, pharm,
    [{ name: 'Risek 20mg', quantity: 1, unit: 'strip' }, { name: 'Augmentin 625mg', quantity: 1, unit: 'strip' }, { name: 'Brufen 400mg', quantity: 1, unit: 'strip' }],
    [line(0, 'Risek 20mg', 1, 260), line(1, 'Augmentin 625mg', 1, 380), line(2, 'Brufen 400mg', 1, 90)]);
  const id4 = (re) => q4.items.find((i) => re.test(i.medicine_name)).id;
  const ord4 = await call('POST', `/quotations/${q4.quotationId}/accept`, cust, { paymentMethod: 'COD',
    items: [{ id: id4(/risek/i), quantity: 4 }, { id: id4(/augmentin/i), quantity: 3 }, { id: id4(/brufen/i), quantity: 1 }] });
  const o4 = await call('GET', `/orders/${ord4.orderId}`, pharm);
  const oi = (re) => o4.items.find((i) => re.test(i.product_name));
  ok('raised bill: 4x260 + 3x380 + 90 = 2270', Number(o4.subtotal) === 2270, `subtotal ${o4.subtotal}`);
  const tryAccept = async (trims) => { try { await call('POST', `/orders/${ord4.orderId}/accept`, pharm, { trims }); return 200; } catch (e) { return e.status; } };
  ok('cannot send less than the bill said', await tryAccept([{ itemId: oi(/risek/i).id, quantity: 0 }]) === 400);
  ok('cannot "cut" a medicine the customer did not raise', await tryAccept([{ itemId: oi(/brufen/i).id, quantity: 1 }]) === 400);
  ok('cannot send more than the customer asked', await tryAccept([{ itemId: oi(/risek/i).id, quantity: 4 }]) === 400);
  const still = await call('GET', `/orders/${ord4.orderId}`, pharm);
  ok('refused tries change nothing', still.status === 'placed' && Number(still.subtotal) === 2270);
  const acc = await call('POST', `/orders/${ord4.orderId}/accept`, pharm,
    { trims: [{ itemId: oi(/risek/i).id, quantity: 1 }, { itemId: oi(/augmentin/i).id, quantity: 2 }] });
  ok('accepted with what the pharmacy has', acc.ok === true && /Risek/.test(acc.notice ?? ''), JSON.stringify(acc));
  const a4 = await call('GET', `/orders/${ord4.orderId}`, pharm);
  const ai = (re) => a4.items.find((i) => re.test(i.product_name));
  ok('Risek back to the bill quantity 1, Augmentin 2, Brufen 1', ai(/risek/i).quantity === 1 && ai(/augmentin/i).quantity === 2 && ai(/brufen/i).quantity === 1);
  ok('line totals follow', Number(ai(/risek/i).line_total) === 260 && Number(ai(/augmentin/i).line_total) === 760);
  ok('bill follows: 260 + 760 + 90 = 1110', Number(a4.subtotal) === 1110 && Number(a4.total_amount) === Number(o4.total_amount) - 1160,
    `subtotal ${a4.subtotal} total ${a4.total_amount} (was ${o4.total_amount})`);
  ok('commission follows the smaller bill', Number(a4.commission_amount) < Number(o4.commission_amount), `${o4.commission_amount} -> ${a4.commission_amount}`);
  ok('order accepted', a4.status === 'accepted');
  const c4 = await call('GET', `/orders/${ord4.orderId}`, cust);
  ok('customer notice: Risek not available, bill quantity 1 coming', /Risek.*1 se barha kar 4.*maujood nahi.*1 hi bheji/.test(c4.customer_notice ?? ''), c4.customer_notice);
  ok('customer notice: Augmentin only 2 coming', /Augmentin.*sirf 2 hai/.test(c4.customer_notice ?? ''));
  ok('customer sees the new bill', Number(c4.subtotal) === 1110);
  const sev = await (async () => { for (let t = 0; t < 40; t++) { const e = cev.find(([n, p]) => n === 'order.status' && p.orderId === ord4.orderId && p.status === 'accepted'); if (e) return e; await sleep(250); } return null; })();
  ok('customer told live (order.status with the note)', /not in stock/.test(sev?.[1]?.note ?? ''), JSON.stringify(sev?.[1]));
  try { await call('POST', `/orders/${ord.orderId}/accept`, pharm, { trims: [{ itemId: a.items[0].id, quantity: 1 }] }); ok('no trims after accept', false); }
  catch (e) { ok('no trims after accept', e.status === 409 || e.status === 400); }
  csock.close();

  sock.close();
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
