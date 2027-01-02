// Pilot with shops that have their own riders (Jan 2027): admin switch "SAB KUCH riders on / off".
//   Off: a new order is made as "own rider" even at a shop without own riders, nothing is offered to SAB KUCH
//   riders, the shop's "call a SAB KUCH rider" button is refused, the shop delivers with the customer's code,
//   and an order already waiting for a SAB KUCH rider goes back to the shop. On again: orders go to riders as before.
//   Only staff with settings.manage can flip it; the shop panel can read it.
// Needs the API running with DEV_OTP_INBOX=true and DEMO_DATA=true (local-test setup). Usage: node test/own-delivery.js
const { staffLogin } = require('./lib/staff');
const BASE = process.env.API_URL ?? 'http://localhost:4000', B = BASE + '/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) failures++; };
async function call(method, path, token, body) {
  const r = await fetch(B + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined });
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
const VEG = 'aaaaaaaa-0000-0000-0000-000000000042';   // demo sabzi shop, no own riders
const AT = { lat: 30.207, lng: 71.474 };

async function placeOrder(cust) {
  const v = (await call('GET', `/stores/${VEG}/products?q=Aloo`))[0].variants[0];
  await call('PUT', `/carts/${VEG}/items`, cust, { variantId: v.id, quantity: 2 });
  return call('POST', '/orders/checkout', cust, { storeId: VEG, addressText: 'House 9, Gulgasht Colony, Multan', ...AT, paymentMethod: 'COD' });
}

(async () => {
  const admin = (await staffLogin(BASE, '03005555555')).accessToken;
  const shop = await login('03000000042');
  const cust = await login('0301' + rand());
  await call('PUT', '/me/profile', cust, { fullName: 'Own Delivery Customer' });
  await call('PATCH', `/stores/${VEG}/open`, shop, { isOpen: true });

  console.log('--- 1. Switch is on by default; only staff may change it');
  let s = await call('GET', '/admin/delivery-settings', admin);
  ok('admin reads the switch (on by default)', s.platformRiders === true);
  try { await call('PUT', '/admin/delivery-settings', shop, { platformRiders: false }); ok('a shop cannot flip the switch', false); }
  catch (e) { ok('a shop cannot flip the switch', e.status === 401 || e.status === 403, String(e.status)); }
  const before = await placeOrder(cust);
  const b0 = await call('GET', `/orders/${before.id}`, cust);
  ok('riders on: order at a shop without own riders goes to a SAB KUCH rider', b0.delivery_mode === 'platform_rider');
  await call('POST', `/orders/${before.id}/accept`, shop);

  console.log('--- 2. Riders off');
  await call('PUT', '/admin/delivery-settings', admin, { platformRiders: false });
  s = await call('GET', '/admin/delivery-settings', admin);
  ok('switch is now off', s.platformRiders === false);
  const sp = await call('GET', `/delivery-settings?store=${VEG}`, shop);
  ok('shop panel reads it (riders off, shop has no own riders)', sp.platformRiders === false && sp.ownRiders === false);

  const o = await placeOrder(cust);
  const d = await call('GET', `/orders/${o.id}`, cust);
  ok('new order is made as own rider', d.delivery_mode === 'store_rider', d.delivery_mode);
  ok('delivery fee still charged to the customer (goes to the shop)', Number(d.delivery_fee) > 0, `Rs ${d.delivery_fee}`);
  const ds = await call('GET', `/orders/${o.id}`, shop);
  ok('no SAB KUCH rider fee on it', ds.rider_fee == null || Number(ds.rider_fee) === 0, `shop sees rider_fee ${ds.rider_fee}`);
  await call('POST', `/orders/${o.id}/accept`, shop);
  try { await call('POST', `/orders/${o.id}/request-platform-rider`, shop); ok('"call a SAB KUCH rider" is refused', false); }
  catch (e) { ok('"call a SAB KUCH rider" is refused', e.status === 400, e.message.slice(-90)); }
  await call('POST', `/orders/${o.id}/ready`, shop);
  await call('POST', `/orders/${o.id}/deliver`, shop, { otp: d.delivery_otp });
  const done = await call('GET', `/orders/${o.id}`, cust);
  ok('shop delivers it with the customer\'s 4-digit code', done.status === 'delivered', done.status);

  console.log('--- 3. An order made while riders were on goes back to the shop');
  await call('POST', `/orders/${before.id}/ready`, shop);
  let back = null;
  for (let i = 0; i < 40 && !back; i++) { const x = await call('GET', `/orders/${before.id}`, cust); if (x.delivery_mode === 'store_rider') back = x; else await sleep(1000); }
  ok('waiting order switched to own rider', !!back);
  if (back) {
    await call('POST', `/orders/${before.id}/deliver`, shop, { otp: back.delivery_otp });
    ok('and the shop delivers it', (await call('GET', `/orders/${before.id}`, cust)).status === 'delivered');
  }

  console.log('--- 4. Riders on again');
  await call('PUT', '/admin/delivery-settings', admin, { platformRiders: true });
  const again = await placeOrder(cust);
  ok('order goes to a SAB KUCH rider again', (await call('GET', `/orders/${again.id}`, cust)).delivery_mode === 'platform_rider');
  await call('POST', `/orders/${again.id}/cancel`, cust, { reason: 'test' }).catch(() => {});

  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch(async (e) => {
  console.error(e);
  try { const a = (await staffLogin(BASE, '03005555555')).accessToken; await call('PUT', '/admin/delivery-settings', a, { platformRiders: true }); } catch { /* leave */ }
  process.exit(1);
});
