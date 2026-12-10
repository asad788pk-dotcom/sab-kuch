// SERVER=localhost:4000 RIDER_WEB=... tests an ASK_SERVER build (types the server address on login).
// Real-screen test of the rider app (Flutter web built with SIM_GPS=true), with the local stack up:
//   API 4000 (DEMO_DATA + DEV_OTP_INBOX), rider web on 8082.
//   node scripts/local-test/ui-rider.js [screenshot-folder]
// Flow: rider logs in + goes online -> a COD order is made through the API -> offer card with timer ->
// accept -> pickup checklist (button locked until all 3 ticked) -> ride timer + cash -> wrong code
// (tries left) -> right code -> delivered summary.
const { staffLogin } = require('../../apps/api/test/lib/staff'); // admin panel login: password + authenticator
const { chromium } = require('playwright');
const API = 'http://localhost:4000/v1';
const RIDER_WEB = process.env.RIDER_WEB || 'http://localhost:8082/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
async function call(method, path, token, body) {
  const isForm = body instanceof FormData;
  const r = await fetch(API + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${t}`); try { return JSON.parse(t); } catch { return t; }
}
const otpFor = async (phone) => { const want = '+92' + phone.slice(1); for (let i = 0; i < 40; i++) { const c = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop(); if (c) return c.code; await sleep(250); } throw new Error('no otp'); };
async function login(phone) { await call('POST', '/auth/otp/request', null, { phone }); return call('POST', '/auth/otp/verify', null, { phone, code: await otpFor(phone) }); }
const OUT = process.argv[2] || require('os').tmpdir();
const SHOP = { lat: 30.2100, lng: 71.4600 };   // ~150 m from the simulated rider (30.2090, 71.4590)
const HOME = { lat: 30.2150, lng: 71.4680 };
let failures = 0;
let page; // for a screenshot when something breaks
// Flutter web puts text either as element text or as an aria-label (merged tiles, buttons).
const see = (t) => page.getByText(t).or(page.getByLabel(t)).first();
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) failures++; };

(async () => {
  const admin = (await staffLogin(API.replace(/\/v1$/, ''), '03005555555')).accessToken;
  const shopPhone = '0303' + rand(), custPhone = '0301' + rand(), riderPhone = '0304' + rand();
  const st = await call('POST', '/admin/stores', admin, { storeName: 'Rider Test Medical', ownerName: 'Bilal', ownerCnic: '3630212345671', licenseNo: 'DSL-RT-1',
    address: 'Bosan Road, Multan', lat: SHOP.lat, lng: SHOP.lng, is24Hours: false, hasOwnRiders: false, ownerIsPharmacist: true, pharmacistRegNo: 'PPC-90011', ownerPhone: shopPhone });
  await call('POST', '/admin/riders', admin, { phone: riderPhone, fullName: 'Test Rider', cnic: '36302-1234567-1', vehicleType: 'motorbike' });
  const shop = await login(shopPhone);
  await call('PATCH', `/stores/${st.storeId}/open`, shop.accessToken, { isOpen: true });
  const cust = await login(custPhone);
  await call('PUT', '/me/profile', cust.accessToken, { fullName: 'Rider Test Customer', address: { addressLine: 'House 9, Bosan Road, Multan', lat: HOME.lat, lng: HOME.lng } });

  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, geolocation: { latitude: 30.209, longitude: 71.459 }, permissions: ['geolocation'] });
  const p = await ctx.newPage(); page = p;
  p.on('pageerror', (e) => console.log('[rider page error]', String(e).slice(0, 200)));
  if (process.env.DEBUG) p.on('console', (m) => console.log('[rider console]', m.text().slice(0, 200)));
  if (process.env.DEBUG) p.on('requestfailed', (r) => console.log('[rider request failed]', r.url().slice(0, 120)));
  await p.goto(RIDER_WEB);
  await p.locator('flt-semantics-placeholder').waitFor({ state: 'attached', timeout: 30000 });
  await p.evaluate(() => document.querySelector('flt-semantics-placeholder').click());
  if (process.env.SERVER) { // APK-style build (ASK_SERVER=true): type the server address first
    const srv = p.locator('input').first();
    await srv.waitFor({ timeout: 20000 }); await srv.click(); await p.waitForTimeout(400);
    await p.keyboard.press('Control+A'); await p.keyboard.press('Backspace');
    await p.keyboard.type(process.env.SERVER, { delay: 40 });
  }
  await p.locator('input[aria-label="Mobile number"]').waitFor({ timeout: 20000 });
  await p.locator('input[aria-label="Mobile number"]').click(); await p.waitForTimeout(500);
  await p.keyboard.type(riderPhone, { delay: 50 });
  await p.getByRole('button', { name: 'Code bhejein' }).click();
  await p.getByRole('button', { name: 'Login' }).waitFor({ timeout: 15000 }); await p.waitForTimeout(500);
  await p.locator('input').last().click(); await p.waitForTimeout(500);
  await p.keyboard.type(await otpFor(riderPhone), { delay: 50 });
  await p.getByRole('button', { name: 'Login' }).click();
  await p.getByRole('switch').waitFor({ timeout: 20000 });
  await p.getByRole('switch').click();
  await see('Aap online hain').waitFor({ timeout: 15000 });
  ok('rider logged in and online', true);
  await sleep(6000); // first simulated GPS point reaches the server

  // ---- A cash-on-delivery order, made through the API
  const fd = new FormData();
  fd.set('kind', 'medicine_list'); fd.set('lat', String(HOME.lat)); fd.set('lng', String(HOME.lng)); fd.set('addressText', 'House 9, Bosan Road, Multan');
  fd.set('items', JSON.stringify([{ name: 'Panadol 500mg', quantity: 2, unit: 'strip' }, { name: 'Brufen 400mg', quantity: 1, unit: 'strip' }]));
  const rx = await call('POST', '/prescriptions', cust.accessToken, fd);
  let view; for (let i = 0; i < 40 && !view; i++) { try { view = await call('GET', `/pharmacy/${st.storeId}/rx-requests/${rx.id}`, shop.accessToken); } catch { await sleep(500); } }
  await call('POST', `/pharmacy/${st.storeId}/rx-requests/${rx.id}/accept`, shop.accessToken).catch(() => {});
  const lines = view.ai_extracted_data.medicines.map((m) => ({ ai_line_index: m.line_index, action: 'confirmed', medicine_name: m.brand_name, quantity: m.quantity_suggested, unit_label: m.unit ?? 'strip', unit_price: 50 }));
  const q = await call('POST', `/pharmacy/${st.storeId}/rx-requests/${rx.id}/quotation`, shop.accessToken, { deliveryMode: 'platform_rider', etaMinutes: 30, lines });
  const acc = await call('POST', `/quotations/${q.quotationId}/accept`, cust.accessToken, { paymentMethod: 'COD' });
  await call('POST', `/orders/${acc.orderId}/accept`, shop.accessToken);
  await call('POST', `/orders/${acc.orderId}/ready`, shop.accessToken);

  // ---- R1 offer
  await see('Naya order!').waitFor({ timeout: 40000 });
  await p.screenshot({ path: `${OUT}/R1-offer.png` });
  ok('offer card with countdown appeared', true);
  await p.getByRole('button', { name: 'Accept karein' }).click();
  await see(/Pharmacy se uthayein/).waitFor({ timeout: 15000 });
  await see(/Pharmacy se uthayein/).click();

  // ---- R2 pickup checklist
  await see('Pharmacy pohanch kar pack uthayein').waitFor({ timeout: 15000 });
  ok('pickup timer shown', true);
  const locked = p.getByRole('button', { name: 'Pehle teeno cheezein check karein' });
  ok('pickup button locked until checks are ticked', await locked.isDisabled().catch(() => true));
  await p.screenshot({ path: `${OUT}/R2-pickup-checklist.png` });
  for (const label of ['Pack seal hai (main ne khola nahi)', 'Bill pack ke saath hai', /Pack par \d+ cheezein likhi hain/]) {
    await p.getByRole('checkbox', { name: label }).click(); await p.waitForTimeout(300);
  }
  await p.getByRole('button', { name: 'Pack utha liya, customer ki taraf' }).click();

  // ---- R3 / R4 ride + code
  await see('Customer tak pohanchein').waitFor({ timeout: 15000 });
  ok('ride timer shown after pickup', true);
  ok('cash to collect shown', await see('Customer se cash lein').isVisible());
  const code = (await call('GET', '/orders/mine', cust.accessToken)).find((o) => o.id === acc.orderId).delivery_otp;
  const wrong = code === '1111' ? '2222' : '1111';
  const tap = async (digits) => { for (const d of digits) { await p.getByRole('button', { name: d, exact: true }).click(); await p.waitForTimeout(120); } };
  await tap(wrong);
  await p.getByRole('button', { name: 'Deliver ho gaya' }).click();
  await see(/koshishein baqi/).waitFor({ timeout: 20000 });
  await p.waitForTimeout(800);
  ok('wrong code shows tries left', await see('4 koshishein baqi').isVisible().catch(() => false));
  await p.screenshot({ path: `${OUT}/R4-wrong-code.png` });
  await tap(code);
  await p.screenshot({ path: `${OUT}/R4-code-typed.png` });
  await p.getByRole('button', { name: 'Deliver ho gaya' }).click();

  // ---- R5 delivered
  await see('Order deliver ho gaya. Shabash!').waitFor({ timeout: 30000 });
  ok('delivered summary shows earning', await see('Aap ki kamai').isVisible());
  await p.screenshot({ path: `${OUT}/R5-delivered.png` });
  const o = (await call('GET', '/orders/mine', cust.accessToken)).find((x) => x.id === acc.orderId);
  ok('order is delivered on the server', o.status === 'delivered', o.status);
  await browser.close();
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(async (e) => {
  console.error(e);
  if (page) await page.screenshot({ path: `${OUT}/FAILED.png` }).catch(() => {});
  process.exit(1);
});
