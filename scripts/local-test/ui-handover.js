// Real-screen test: pharmacy A refuses an accepted prescription order -> pharmacy B's panel shows it with the
// customer's list, B changes the bill ("Augmentin nahi thi, is ki jagah Amoxil"), the customer approves it in the app.
// Run: CUSTOMER_WEB=... [SERVER=127.0.0.1 for ASK_SERVER builds] node scripts/local-test/ui-handover.js [screens dir]
// (API 4000 with DEV_OTP_INBOX, pharmacy panel 3001, psql via sudo -u postgres)
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const { staffLogin } = require('../../apps/api/test/lib/staff'); // admin panel login: password + authenticator
const API = 'http://localhost:4000/v1';
const WEB = process.env.CUSTOMER_WEB || 'http://localhost:8081/';
const OUT = process.argv[2] || '/tmp/e2e/handover';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
async function call(method, path, token, body, form) {
  const r = await fetch(API + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form || (body ? JSON.stringify(body) : undefined) });
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${t}`); try { return JSON.parse(t); } catch { return t; }
}
const otpFor = async (phone) => { const want = '+92' + phone.slice(1); for (let i = 0; i < 40; i++) { const c = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop(); if (c) return c.code; await sleep(250); } throw new Error('no otp'); };
async function login(phone) { await call('POST', '/auth/otp/request', null, { phone }); return call('POST', '/auth/otp/verify', null, { phone, code: await otpFor(phone) }); }
const check = (name, cond) => { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) process.exitCode = 1; };
const sql = (q) => execSync(`sudo -u postgres psql -d ${process.env.DB_NAME ?? 'sabkuch'} -qAtc "${q}"`).toString().trim();
const CUST = { latitude: 30.0500, longitude: 71.2500 };

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const admin = (await staffLogin(API.replace(/\/v1$/, ''), '03005555555')).accessToken;
  sql(`update stores set is_open = false where store_name like 'Handover Pharmacy %'`);
  const shops = [];
  for (const [i, dLat] of [[1, 0.0027], [2, 0.0072]]) {
    const phone = '0303' + rand();
    const d = await call('POST', '/admin/stores', admin, { storeName: `Handover Pharmacy ${'AB'[i - 1]}`, ownerName: 'Owner', ownerCnic: '36302123456' + (80 + i), licenseNo: 'DSL-HU-' + i,
      address: 'Test Colony, Multan', lat: CUST.latitude + dLat, lng: CUST.longitude, is24Hours: false, hasOwnRiders: false, ownerIsPharmacist: true, pharmacistRegNo: 'PPC-8900' + i, ownerPhone: phone });
    await call('PATCH', `/admin/stores/${d.storeId}`, admin, { serviceRadiusM: 3000 });
    const tok = (await login(phone)).accessToken;
    await call('PATCH', `/stores/${d.storeId}/open`, tok, { isOpen: true });
    shops.push({ id: d.storeId, tok, phone });
  }
  const [A, B] = shops;
  const custPhone = '0301' + rand();
  const c = await login(custPhone);
  await call('PUT', '/me/profile', c.accessToken, { fullName: 'Test Customer' });
  const fd = new FormData();
  for (const [k, v] of Object.entries({ kind: 'medicine_list', lat: String(CUST.latitude), lng: String(CUST.longitude), addressText: 'House 9, Test Colony, Multan',
    items: JSON.stringify([{ name: 'Panadol 500mg', quantity: 2, unit: 'strip' }, { name: 'Augmentin 625mg', quantity: 1, unit: 'pack' }]) })) fd.append(k, v);
  const rx = await call('POST', '/prescriptions', c.accessToken, null, fd);
  for (let i = 0; i < 30 && !(await call('GET', `/pharmacy/${A.id}/rx-requests`, A.tok)).some((x) => x.id === rx.id); i++) await sleep(1000);
  await call('POST', `/pharmacy/${A.id}/rx-requests/${rx.id}/accept`, A.tok);
  const q = await call('POST', `/pharmacy/${A.id}/rx-requests/${rx.id}/quotation`, A.tok, {
    lines: [{ ai_line_index: 0, action: 'confirmed', medicine_name: 'Panadol 500mg', quantity: 2, unit_label: 'strip', unit_price: 60 },
            { ai_line_index: 1, action: 'confirmed', medicine_name: 'Augmentin 625mg', quantity: 1, unit_label: 'pack', unit_price: 500 }],
    deliveryMode: 'platform_rider', etaMinutes: 40 });
  const order = await call('POST', `/quotations/${q.quotationId ?? q.id}/accept`, c.accessToken, { paymentMethod: 'COD' });
  await call('POST', `/orders/${order.orderId}/reject`, A.tok, { reason: 'Augmentin khatam' });

  const browser = await chromium.launch();
  // ---- Pharmacy B panel
  const ph = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  ph.on('pageerror', (e) => console.log('[panel error]', String(e).slice(0, 300)));
  await ph.goto('http://localhost:3001/login/');
  await ph.locator('input[inputmode="tel"]').fill(B.phone);
  await ph.getByRole('button', { name: 'Code bhejein' }).click();
  await ph.locator('input[inputmode="numeric"]').waitFor();
  await ph.locator('input[inputmode="numeric"]').fill(await otpFor(B.phone));
  await ph.getByRole('button', { name: 'Login' }).click();
  await ph.waitForURL(/prescriptions/, { timeout: 15000 });
  await ph.goto('http://localhost:3001/orders/');
  await ph.getByText('Yeh order dusri pharmacy se aap ko bheja gaya hai.').waitFor({ timeout: 15000 }).catch(async (e) => { await ph.screenshot({ path: OUT + '/0-debug.png', fullPage: true }); throw e; });
  check('B panel: handed-over order with banner', true);
  check('B panel: customer\'s own list shown', await ph.getByText(/Customer ne likha: Panadol 500mg/).isVisible());
  await ph.screenshot({ path: `${OUT}/1-panel-handover.png`, fullPage: true });
  await ph.getByRole('button', { name: 'Bill badlein' }).click();
  const names = ph.getByLabel('Dawai');
  await names.nth(1).fill('Amoxil 500mg');
  await ph.getByLabel('Qeemat').nth(1).fill('420');
  await ph.screenshot({ path: `${OUT}/2-panel-change.png`, fullPage: true });
  await ph.getByRole('button', { name: 'Customer ko manzoori ke liye bhejein' }).click();
  await ph.getByText('Naya bill customer ko bheja hai. Manzoori ka intezar…').waitFor({ timeout: 10000 });
  check('B panel: waiting for customer', true);

  // ---- Customer app
  const p = await (await browser.newContext({ viewport: { width: 420, height: 900 }, geolocation: CUST, permissions: ['geolocation'] })).newPage();
  await p.goto(WEB);
  await p.locator('flt-semantics-placeholder').waitFor({ state: 'attached', timeout: 30000 });
  await p.evaluate(() => document.querySelector('flt-semantics-placeholder').click());
  if (process.env.SERVER) { const srv = p.locator('input').first(); await srv.waitFor({ timeout: 20000 }); await srv.click(); await p.waitForTimeout(400); await p.keyboard.type(process.env.SERVER, { delay: 40 }); }
  await p.locator('input[aria-label="Mobile number"]').click(); await p.waitForTimeout(500);
  await p.keyboard.type(custPhone, { delay: 50 });
  await p.getByRole('button', { name: 'Code bhejein' }).click();
  await p.getByRole('button', { name: 'Login' }).waitFor({ timeout: 15000 }); await p.waitForTimeout(500);
  await p.locator('input').last().click(); await p.waitForTimeout(400);
  await p.keyboard.type(await otpFor(custPhone), { delay: 50 });
  await p.getByRole('button', { name: 'Login' }).click();
  await p.waitForTimeout(4000);
  await p.goto(WEB.replace(/\/$/, '') + '/#/order/' + order.orderId);
  const see = (t) => p.getByText(t).or(p.getByLabel(t)).first();
  await see('Bill mein tabdeeli: aap ki manzoori chahiye').waitFor({ timeout: 20000 });
  check('customer: change card shown', true);
  check('customer: note "available nahi thi" shown', await see('Augmentin 625mg available nahi thi, is ki jagah yeh').isVisible().catch(() => false));
  check('customer: still sees pharmacy A name', await see(/Handover Pharmacy A/).isVisible().catch(() => false));
  await p.waitForTimeout(800); await p.screenshot({ path: `${OUT}/3-customer-change.png`, fullPage: true });
  await p.getByRole('button', { name: 'Manzoor' }).click();
  await see('Pharmacy pack kar rahi hai').waitFor({ timeout: 15000 }).catch(() => {});
  check('customer: approved -> pharmacy packs', await see('Pharmacy pack kar rahi hai').isVisible().catch(() => false));
  await p.screenshot({ path: `${OUT}/4-customer-approved.png`, fullPage: true });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
