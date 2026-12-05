// Smoke test of both flows. Needs: fresh DB + seeds + test/fixtures.sql, API running with NODE_ENV=development
// (OTP codes are read from the API log file). Usage: node test/e2e-smoke.js <path-to-api.log>
const fs = require('fs'); const { io } = require('socket.io-client');
const B = (process.env.API_URL ?? 'http://localhost:4000') + '/v1', LOG = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(method, path, token, body, isForm) {
  const r = await fetch(B + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t) } catch { j = t }
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${t}`); return j;
}
async function login(phone) {
  await call('POST', '/auth/otp/request', null, { phone });
  await sleep(200);
  const m = [...fs.readFileSync(LOG, 'utf8').matchAll(new RegExp(`SMS to \\+92${phone.slice(1)}\\] Your SAB KUCH code is (\\d{6})`, 'g'))].pop();
  return (await call('POST', '/auth/otp/verify', null, { phone, code: m[1] })).accessToken;
}
const sock = (token, events, name) => { const s = io((process.env.API_URL ?? 'http://localhost:4000') + '/rt', { auth: { token } });
  s.onAny((e, p) => events.push([name, e, p])); return s; };
(async () => {
  const ev = [];
  const cust = await login('03001111111'), pharm = await login('03002222222'), rider = await login('03003333333'),
        grocer = await login('03004444444'), admin = await login('03005555555');
  const sockets = [sock(cust, ev, 'customer'), sock(pharm, ev, 'pharmacy'), sock(rider, ev, 'rider'), sock(grocer, ev, 'grocer')];
  await sleep(800);
  const G = 'aaaaaaaa-0000-0000-0000-000000000002', PH = 'aaaaaaaa-0000-0000-0000-000000000001';

  console.log('--- FLOW 2: grocery cart');
  const prod = await call('POST', `/stores/${G}/products`, grocer, { name: 'Tomatoes', variants: [
    { label: '500 g', unitType: 'gram', unitValue: 500, price: 80, stockQuantity: 10 },
    { label: '1 kg', unitType: 'kg', unitValue: 1, price: 150, discountPrice: 140, stockQuantity: 5 }] });
  const cat = await call('GET', `/stores/${G}/products?q=tomato`);
  const kg = cat[0].variants.find((v) => v.label === '1 kg');
  console.log('catalog variants:', cat[0].variants.map((v) => `${v.label}=Rs${v.discountPrice ?? v.price}`).join(', '));
  console.log('nearby grocery:', (await call('GET', '/stores/nearby?lat=30.20&lng=71.47&vertical=grocery')).map((s) => `${s.store_name} ${s.distance_m}m`));
  await call('PUT', `/carts/${G}/items`, cust, { variantId: kg.id, quantity: 3 });
  const order = await call('POST', '/orders/checkout', cust, { storeId: G, addressText: 'House 12, Gulgasht', lat: 30.199, lng: 71.47, paymentMethod: 'COD' });
  console.log('order:', order.order_number, order.status, 'total', order.total_amount);
  try { await call('PUT', `/carts/${G}/items`, cust, { variantId: kg.id, quantity: 3 });
        await call('POST', '/orders/checkout', cust, { storeId: G, addressText: 'x house', lat: 30.199, lng: 71.47, paymentMethod: 'COD' }); }
  catch (e) { console.log('second checkout (only 2 kg left):', e.message.includes('OUT_OF_STOCK') ? 'OUT_OF_STOCK as expected' : e.message); }
  await call('POST', `/orders/${order.id}/accept`, grocer);
  await call('POST', `/orders/${order.id}/ready`, grocer);
  await sleep(500);
  const offer = ev.find((e) => e[1] === 'dispatch.offer');
  console.log('rider got offer:', !!offer, offer && `fee Rs${offer[2].riderFee}, COD Rs${offer[2].codAmount}`);
  await call('POST', `/rider/offers/${offer[2].offerId}/respond`, rider, { accept: true });
  await call('POST', `/rider/orders/${order.id}/picked-up`, rider);
  const otp = (await call('GET', '/orders/mine', cust)).find((o) => o.id === order.id).delivery_otp;
  try { await call('POST', `/rider/orders/${order.id}/deliver`, rider, { otp: otp === '0000' ? '1111' : '0000' }); } catch (e) { console.log('wrong OTP rejected:', e.message.includes('Wrong OTP')); }
  console.log('deliver with customer OTP', otp, '->', (await call('POST', `/rider/orders/${order.id}/deliver`, rider, { otp })).ok);
  console.log('rider wallet:', JSON.stringify(await call('GET', '/rider/wallet', rider).then((w) => ({ cash_in_hand: w.cash_in_hand, balance: w.balance }))));
  console.log('store wallet balance:', (await call('GET', `/stores/${G}/wallet`, grocer)).balance);

  console.log('--- FLOW 1: prescription (Gemini key invalid -> manual fallback)');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const fd = new FormData(); fd.append('images', new Blob([png], { type: 'image/png' }), 'rx.png');
  fd.append('lat', '30.199'); fd.append('lng', '71.461'); fd.append('addressText', 'House 5, Gulgasht');
  const rx = await call('POST', '/prescriptions', cust, fd, true);
  console.log('rx request:', rx.status);
  for (let i = 0; i < 30 && !ev.find((e) => e[1] === 'rx.new_request'); i++) await sleep(500);
  console.log('pharmacy got rx.new_request:', !!ev.find((e) => e[1] === 'rx.new_request'));
  const inbox = await call('GET', `/pharmacy/${PH}/rx-requests`, pharm);
  const view = await call('GET', `/pharmacy/${PH}/rx-requests/${rx.id}`, pharm);
  console.log('inbox:', inbox.length, 'status', view.status);
  const q = await call('POST', `/pharmacy/${PH}/rx-requests/${rx.id}/quotation`, pharm, { deliveryMode: 'platform_rider', etaMinutes: 35,
    lines: [{ ai_line_index: null, action: 'added', medicine_name: 'Panadol', strength: '500mg', variant_id: 'dddddddd-0000-0000-0000-000000000001', quantity: 2, unit_label: 'Strip of 10', unit_price: 1 }] });
  console.log('quotation total (server priced 2 x Rs45 + delivery):', q.total);
  await sleep(300);
  console.log('customer got rx.quotation_received:', !!ev.find((e) => e[1] === 'rx.quotation_received'));
  const acc = await call('POST', `/quotations/${q.quotationId}/accept`, cust, { paymentMethod: 'COD' });
  console.log('rx order:', acc.orderNumber, acc.status);
  await sleep(300);
  console.log('events:', [...new Set(ev.map((e) => e[0] + ':' + e[1]))].join(' '));
  try { await call('PATCH', '/admin/cities/1/verticals/3', cust, { isActive: true }); } catch (e) { console.log('customer toggling vertical blocked:', e.message.includes('403')); }
  console.log('admin toggles Cosmetics ON:', (await call('PATCH', '/admin/cities/1/verticals/3', admin, { isActive: true })).is_active);

  console.log('--- TRACKING + ADMIN (step 3-5 additions)');
  const det = await call('GET', `/orders/${order.id}`, cust);
  console.log('customer order view has map points + names:', det.drop_lat != null && det.store_lat != null && !!det.store_name && !!det.rider_name, 'no raw PostGIS:', det.delivery_location === undefined);
  const riderView = await call('GET', `/orders/${acc.orderId}`, grocer).catch(() => null);
  console.log('other store cannot read the rx order:', riderView === null);
  const ov = await call('GET', '/admin/cities/1/overview', admin);
  console.log('admin overview: orders', ov.orders.orders_today, 'delivered', ov.orders.delivered_today, 'gmv', ov.orders.gmv_today, 'rx', ov.prescriptions.rx_today, 'riders online', ov.riders.online);
  console.log('admin lists: orders', (await call('GET', '/admin/cities/1/orders', admin)).length, 'delivered', (await call('GET', '/admin/cities/1/orders?status=delivered', admin)).length,
    'riders', (await call('GET', '/admin/cities/1/riders', admin)).length, 'stores', (await call('GET', '/admin/cities/1/stores', admin)).length);
  try { await call('GET', '/admin/cities/1/overview', cust); } catch (e) { console.log('customer blocked from admin overview:', e.message.includes('403')); }
  const RID = 'bbbbbbbb-0000-0000-0000-000000000001';
  console.log('admin un-verifies rider:', (await call('PATCH', `/admin/riders/${RID}/verify`, admin, { isVerified: false })).is_verified === false,
    '-> rider offline:', (await call('GET', '/admin/cities/1/riders', admin)).find((r) => r.id === RID).is_online === false);
  console.log('admin re-verifies rider:', (await call('PATCH', `/admin/riders/${RID}/verify`, admin, { isVerified: true })).is_verified);
  sockets.forEach((s) => s.close()); process.exit(0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
