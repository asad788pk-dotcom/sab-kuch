// Run with the local stack up (API 4000, pharmacy panel 3001, customer web 8081, DEMO_DATA + DEV_OTP_INBOX):
//   node scripts/local-test/ui-e2e.js [screenshot-folder]
// Real-screen test: pharmacy panel + customer app, the way the owner uses them.
const { staffLogin } = require('../../apps/api/test/lib/staff'); // admin panel login: password + authenticator
const { chromium } = require('playwright');
const API = 'http://localhost:4000/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
async function call(method, path, token, body) {
  const r = await fetch(API + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${t}`); try { return JSON.parse(t); } catch { return t; }
}
const otpFor = async (phone) => { const want = '+92' + phone.slice(1); for (let i = 0; i < 40; i++) { const c = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop(); if (c) return c.code; await sleep(250); } throw new Error('no otp'); };
async function login(phone) { await call('POST', '/auth/otp/request', null, { phone }); return call('POST', '/auth/otp/verify', null, { phone, code: await otpFor(phone) }); }
const OUT = process.argv[2] || require('os').tmpdir();
const SHOP = { lat: 30.1985, lng: 71.4700 };          // Ahsan Medical (test copy)
const CUST = { latitude: 30.2010, longitude: 71.4712 }; // customer ~300 m away

(async () => {
  const admin = (await staffLogin(API.replace(/\/v1$/, ''), '03005555555')).accessToken;
  const shopPhone = '0303' + rand(), custPhone = '0301' + rand();
  const st = await call('POST', '/admin/stores', admin, { storeName: 'Ahsan Medical (test)', ownerName: 'Ahsan', ownerCnic: '3630212345679', licenseNo: 'DSL-AH-1',
    address: 'Hussain Agahi, Multan', lat: SHOP.lat, lng: SHOP.lng, is24Hours: false, hasOwnRiders: false, ownerIsPharmacist: true, pharmacistRegNo: 'PPC-90001', ownerPhone: shopPhone });
  const c = await login(custPhone);
  await call('PUT', '/me/profile', c.accessToken, { fullName: 'Test Customer', address: { addressLine: 'House 1, Hussain Agahi, Multan', lat: CUST.latitude, lng: CUST.longitude } });

  const browser = await chromium.launch();
  // ---- Pharmacy panel
  const pctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  const ph = await pctx.newPage();
  ph.on('console', (m) => m.type() === 'error' && console.log('[panel console]', m.text().slice(0, 160)));
  await ph.goto('http://localhost:3001/login/');
  await ph.locator('input[inputmode="tel"]').fill(shopPhone);
  await ph.getByRole('button', { name: 'Code bhejein' }).click();
  await ph.locator('input[inputmode="numeric"]').waitFor();
  await ph.locator('input[inputmode="numeric"]').fill(await otpFor(shopPhone));
  await ph.getByRole('button', { name: 'Login' }).click();
  await ph.waitForURL(/prescriptions/, { timeout: 15000 });
  await ph.getByRole('switch').waitFor({ timeout: 10000 });
  await ph.screenshot({ path: `${OUT}/1-panel-closed.png` });
  await ph.getByRole('switch').click();
  await ph.getByText('Dukaan khuli hai').waitFor();
  console.log('panel: logged in, shop opened');

  // ---- Customer app (Flutter web)
  const cctx = await browser.newContext({ viewport: { width: 420, height: 860 }, geolocation: CUST, permissions: ['geolocation'] });
  const cu = await cctx.newPage();
  await cu.goto('http://localhost:8081/');
  await cu.locator('flt-semantics-placeholder').waitFor({ state: 'attached', timeout: 30000 }); await cu.evaluate(() => document.querySelector('flt-semantics-placeholder').click());
  await cu.locator('input[aria-label="Mobile number"]').waitFor({ timeout: 20000 });
  await cu.locator('input[aria-label="Mobile number"]').click(); await cu.waitForTimeout(600);
  await cu.keyboard.type(custPhone, { delay: 60 });
  await cu.getByRole('button', { name: 'Code bhejein' }).click();
  await cu.locator('input[aria-label="SMS code"]').waitFor({ timeout: 15000 });
  await cu.locator('input[aria-label="SMS code"]').click(); await cu.waitForTimeout(600);
  await cu.keyboard.type(await otpFor(custPhone), { delay: 60 });
  await cu.getByRole('button', { name: 'Login' }).click();
  await cu.waitForTimeout(4000);
  const order = cu.getByRole('button', { name: /Nuskhay ki photo/ }).first();
  await order.waitFor({ timeout: 20000 });
  await order.click();
  await cu.getByRole('button', { name: 'Gallery' }).waitFor({ timeout: 15000 });
  const [fc] = await Promise.all([cu.waitForEvent('filechooser'), cu.getByRole('button', { name: 'Gallery' }).click()]);
  await fc.setFiles(process.env.RX_PHOTO || require('path').join(__dirname, 'rx-sample.jpg'));
  await cu.getByText('1/5 photos').waitFor({ timeout: 15000 }).catch(() => {});
  await sleep(1500);
  await cu.screenshot({ path: `${OUT}/2-customer-upload.png` });
  const t0 = Date.now();
  await cu.getByRole('button', { name: 'Bhejein' }).click();
  console.log('customer: sent');

  // ---- Popup on the pharmacy panel
  await ph.getByText('Naya nuskha aaya').waitFor({ timeout: 15000 });
  console.log(`panel: popup after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await sleep(2500);
  await ph.screenshot({ path: `${OUT}/3-panel-popup.png` });

  await sleep(2500);
  await cu.screenshot({ path: `${OUT}/4-customer-waiting.png` });
  await ph.getByRole('button', { name: 'Qubool karein' }).click();
  await ph.getByText('Qeemat bhejne ka waqt').waitFor({ timeout: 15000 });
  await sleep(1500);
  await ph.screenshot({ path: `${OUT}/5-panel-accepted.png` });
  await sleep(2500);
  await cu.screenshot({ path: `${OUT}/6-customer-pricing.png` });

  // ---- Prices (API, same call the panel makes), customer accepts
  const shopTok = (await login(shopPhone)).accessToken;
  const rid = (await call('GET', `/pharmacy/${st.storeId}/rx-requests`, shopTok))[0].id;
  const q = await call('POST', `/pharmacy/${st.storeId}/rx-requests/${rid}/quotation`, shopTok, {
    lines: [{ ai_line_index: null, action: 'added', medicine_name: 'Panadol 500mg', quantity: 1, unit_label: 'strip', unit_price: 60 }], deliveryMode: 'platform_rider', etaMinutes: 40 });
  const ord = await call('POST', `/quotations/${q.quotationId}/accept`, c.accessToken, { paymentMethod: 'COD' });
  await ph.getByText('Naya order aaya').waitFor({ timeout: 15000 });
  await sleep(1000);
  await ph.screenshot({ path: `${OUT}/7-panel-order-popup.png` });
  await ph.getByRole('button', { name: 'Qubool karein' }).click();
  await ph.waitForURL(/orders/, { timeout: 15000 });
  await ph.getByText('Pharmacy dawai pack kar rahi hai').waitFor({ timeout: 15000 });
  await sleep(1500);
  await ph.screenshot({ path: `${OUT}/8-panel-pack-timer.png` });
  await cu.goto(`http://localhost:8081/#/order/${ord.orderId}`);
  await cu.waitForTimeout(3000); await cu.evaluate(() => document.querySelector('flt-semantics-placeholder')?.click());
  await cu.waitForTimeout(4000);
  await sleep(2000);
  await cu.screenshot({ path: `${OUT}/9-customer-order-timer.png` });
  console.log('ALL UI STEPS PASSED');
  await browser.close();
})().catch(async (e) => { console.error('FAIL', e.message); process.exit(1); });
